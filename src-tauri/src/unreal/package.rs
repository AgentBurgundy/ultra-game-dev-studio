//! Package the registered project with its installed engine. No command text or output paths
//! cross the IPC boundary. A failed cook can never overwrite a working archive.
use tauri::Emitter;
use crate::{jobs::Hub,play,process_tree,store::Store,spawn,sources,verify::Running};
use super::{background::{self,Mode},descriptor,editor,engine_path,engine_root,UAT_SCRIPT};
use std::{collections::HashMap,fs,path::{Path,PathBuf},process::Stdio,sync::{LazyLock,Mutex},time::Duration};
use tokio::{io::{AsyncRead,AsyncReadExt},process::Command,sync::watch};

type Registry=HashMap<i64,(String,watch::Sender<bool>)>;
static ACTIVE:LazyLock<Mutex<Registry>>=LazyLock::new(Mutex::default);
pub(crate) fn active(id:i64)->bool{ACTIVE.lock().map_or(true,|map|map.contains_key(&id))}
struct Ticket(i64);
impl Drop for Ticket {
    fn drop(&mut self){if let Ok(mut m)=ACTIVE.lock(){m.remove(&self.0);}}
}
fn reserve(id:i64,key:String)->Result<(Ticket,watch::Receiver<bool>),String>{
    if !(12..=80).contains(&key.len())||!key.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'-'){
        return Err("Invalid build ticket.".into())
    }
    let mut m=ACTIVE.lock().map_err(|_|"Build service unavailable.")?;
    if m.contains_key(&id){return Err("Wait for packaging to finish or cancel it first.".into())}
    let (tx,rx)=watch::channel(false);
    m.insert(id,(key,tx));
    Ok((Ticket(id),rx))
}
#[tauri::command]
pub(crate) fn cancel_package(project_id:i64,ticket:String)->bool{
    ACTIVE.lock().is_ok_and(|m|m.get(&project_id).is_some_and(|(key,tx)|key==&ticket&&tx.send(true).is_ok()))
}
fn root_folder(root:&Path)->Result<PathBuf,String>{
    let path=root.join("Builds");
    if let Err(e)=fs::create_dir(&path){
        if e.kind()!=std::io::ErrorKind::AlreadyExists{return Err("Cannot create Builds in the project folder.".into())}
    }
    if !path.symlink_metadata().is_ok_and(|m|m.is_dir()&&sources::regular(&m)){
        return Err("Builds must be a regular project directory. Choose a project without a linked Builds folder.".into())
    }
    Ok(path)
}
fn safe_argument(path:&Path)->Result<String,String>{
    let value=engine_path(path);
    let s=value.to_str().ok_or("Unreal needs a Unicode path.")?;
    if s.chars().any(char::is_control)||s.contains(['"','%','^','!','&','|','<','>'])||s.starts_with(r"\\"){
        return Err("RunUAT needs a local path without shell punctuation. Spaces are supported.".into())
    }
    Ok(s.to_owned())
}
fn build_command(root:&Path)->Result<(Command,String),String>{
    let project=descriptor(root)?;
    let executable=editor(&project,false)?;
    let script=engine_root(&executable).ok_or("Cannot locate the Unreal Engine installation.")?.join(UAT_SCRIPT);
    if !script.is_file(){return Err("Install Unreal AutomationTool for this project's engine version, then retry packaging.".into())}
    let uat=safe_argument(&script)?;
    let project=safe_argument(&project)?;
    let output=root_folder(root)?;
    let name=format!("Studio-{:016x}",getrandom::u64().map_err(|_|"Cannot allocate a new archive.")?);
    let path=output.join(format!(".{name}"));
    let archive=safe_argument(&path)?;
    fs::create_dir(&path).map_err(|_|"Cannot create a separate archive in Builds. Check free space and folder permissions.")?;
    let platform=if cfg!(windows){"Win64"}else if cfg!(target_os="macos"){"Mac"}else{"Linux"};
    let mut command=Command::new(uat);
    command.current_dir(engine_path(script.parent().unwrap()))
        .arg("BuildCookRun").arg(format!("-project={project}")).arg("-nop4").arg(format!("-platform={platform}"))
        .args(["-clientconfig=Development","-build","-cook","-stage","-pak","-archive"])
        .arg(format!("-archivedirectory={archive}"))
        .args(["-unattended","-utf8output","-nullrhi"])
        .stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    spawn::hide_window_async(&mut command);
    Ok((command,name))
}
fn diagnosis(text:&str)->Option<&'static str>{
    let any=|terms:&[&str]|terms.iter().any(|term|text.contains(term));
    if any(&["not enough space","no space left","disk full","insufficient disk","disk space is low"]){Some("Free disk space for the cook and archive, then retry packaging.")}
    else if any(&["lnk1104","lnk1168","live coding is active"]){Some("The linker could not open a game binary. Close any copy of this game or editor that holds it, then retry packaging.")}
    else if any(&["sdk is not installed","sdk is missing","missing sdk","not a valid platform","no valid visual c++","must be installed in order to build"]){Some("Check the host platform SDK and C++ build tools in Engine setup.")}
    else if any(&["error c2","error c1","error lnk","fatal error:"]){Some("Fix the first C++ compile or link error in the Unreal build log before retrying.")}
    else if any(&["cook failed","error_unknowncookfailure","unable to find package for cooking"]){Some("Check the default game map, imports and missing asset references in the cook log.")}
    else{None}
}
// Keep only fixed diagnoses. Never buffer the entire output or forward raw tool logs.
async fn drain(mut io:impl AsyncRead+Unpin,progress:impl Fn(&'static str))->Option<&'static str>{
    let mut buf=[0;8192];
    let mut tail=String::new();
    let mut reason=None;
    let mut phase=0;
    const STEPS:[(&str,&str);5]=[
        ("build command started","Compiling game modules"),
        ("cook command started","Cooking maps and content"),
        ("stage command started","Staging game files"),
        ("pak command started","Packing content"),
        ("archive command started","Creating the game archive"),
    ];
    while let Ok(n)=io.read(&mut buf).await{
        if n==0{break}
        tail.push_str(&String::from_utf8_lossy(&buf[..n]).to_ascii_lowercase());
        for (index,(marker,label)) in STEPS.iter().enumerate().skip(phase){
            if tail.contains(marker){phase=index+1;progress(label)}
        }
        if reason.is_none(){reason=diagnosis(&tail)}
        let start=tail.floor_char_boundary(tail.len().saturating_sub(80));
        tail.drain(..start);
    }
    reason
}
async fn run(root:&Path,progress:impl Fn(&'static str)+Sync)->Result<play::Target,String>{
    let (mut cmd,archive)=build_command(root)?;
    let (mut child,tree)=process_tree::spawn(&mut cmd).map_err(|e|format!("Cannot start Unreal AutomationTool. {e}"))?;
    let out=child.stdout.take().unwrap();
    let err=child.stderr.take().unwrap();
    let (status,stdout,stderr)=tokio::join!(child.wait(),drain(out,&progress),drain(err,|_|{}));
    drop(tree);
    let result=status.map_err(|_|"Lost the packaging process. Check AutomationTool logs.")?;
    if !result.success(){
        return Err(format!("Unreal packaging failed ({result}). {}",stderr.or(stdout).unwrap_or("Inspect the first error in the Unreal AutomationTool log. Your previous builds are preserved.")))
    }
    progress("Checking executable and cooked files");
    let verify_root=root.to_owned();
    let name=archive.clone();
    let target=tokio::task::spawn_blocking(move||play::verify_pending_archive(&verify_root,&name))
        .await.map_err(|_|"Could not verify the new archive.")??;
    // No await after publication. A cancelled or timed-out verification can
    // finish reading in the background but can never expose its archive.
    let folder=root_folder(root)?;
    let staging=folder.join(format!(".{archive}"));
    if !staging.symlink_metadata().is_ok_and(|m|m.is_dir()&&sources::regular(&m)){
        return Err("Unreal did not leave a regular archive directory.".into())
    }
    fs::rename(staging,folder.join(&archive)).map_err(|_|"Cannot finish the new archive. Check the permissions on Builds.")?;
    Ok(target)
}
#[tauri::command]
pub(crate) async fn package_unreal(app:tauri::AppHandle,store:tauri::State<'_,Store>,checks:tauri::State<'_,Running>,hub:tauri::State<'_,Hub>,
    project_id:i64,ticket:String,automatic:bool)->Result<play::Target,String>{
    if crate::probing_disabled(){return Err("Packaging is unavailable in a test session.".into())}
    if automatic&&Mode::load(&store,project_id)==Mode::Manual{
        return Err("Manual engine control is on. Choose Package game beside Play, then continue the build.".into())
    }
    let root=PathBuf::from(store.project(project_id)?.path);
    let guard=checks.reserve(&root)?;
    let (_ticket,mut cancel)=hub.with_idle_project(guard.path(),||reserve(project_id,ticket.clone()))?;
    let work=async{
        let _offline=background::batch(guard.path()).await?;
        run(guard.path(),|phase|{
            let _=app.emit("studio://packaging",serde_json::json!({"ticket":ticket,"phase":phase}));
        }).await
    };
    tokio::select!{
        biased;
        _=cancel.changed()=>Err("Packaging cancelled. Previous archives are preserved.".into()),
        result=tokio::time::timeout(Duration::from_secs(3*3600),work)=>result.map_err(|_|"Packaging exceeded three hours. Check Unreal AutomationTool logs.")?
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn phase_events_are_fixed_and_no_log_contents_escape(){
        let labels=Mutex::new(Vec::new());
        let output=b"UserPrivateData *** COOK COMMAND STARTED\n*** STAGE COMMAND STARTED\nerror LNK1104";
        let error=drain(&output[..],|label|labels.lock().unwrap().push(label)).await.unwrap();
        assert_eq!(labels.into_inner().unwrap(),["Cooking maps and content","Staging game files"]);
        assert!(!error.contains("UserPrivateData"));
        assert!(error.contains("linker"));
    }
    #[test]
    fn cancellation_is_scoped_and_diagnostics_are_bounded(){
        let (t,c)=reserve(-327,"studio-ticket-abc".into()).unwrap();
        assert!(active(-327));
        assert!(!cancel_package(-327,"wrong-ticket-abc".into()));
        assert!(cancel_package(-327,"studio-ticket-abc".into()));
        assert!(*c.borrow());
        drop(t);
        assert!(!active(-327));
        assert!(safe_argument(Path::new("test %TEMP%")).is_err());
        assert!(safe_argument(Path::new("Test Game")).is_ok());
        assert!(diagnosis("lnk1104 private-path").is_some_and(|s|!s.contains("private-path")));
    }
    #[tokio::test]
    #[ignore="Requires a locally installed Unreal Engine. Cooks a disposable empty project and launches the result without rendering."]
    async fn installed_engine_packages_and_starts(){
        let dir=std::env::temp_dir().join(format!("Studio test {:x}",getrandom::u64().unwrap()));
        fs::create_dir(&dir).unwrap();
        fs::create_dir(dir.join("Content")).unwrap();
        fs::create_dir(dir.join("Config")).unwrap();
        let version=std::env::var("UGDS_TEST_ENGINE").expect("Set UGDS_TEST_ENGINE to installed EngineAssociation");
        fs::write(dir.join("StudioTest.uproject"),serde_json::json!({"FileVersion":3,"EngineAssociation":version,"Category":"Games"}).to_string()).unwrap();
        fs::write(dir.join("Config/DefaultEngine.ini"),"[/Script/EngineSettings.GameMapsSettings]\nGameDefaultMap=/Engine/Maps/Entry\n").unwrap();
        let target=run(&dir,|phase|println!("{phase}")).await.unwrap();
        assert!(target.build_id.is_some());
        let mut cmd=Command::new(if cfg!(target_os="macos"){target.runtime.clone().unwrap()}else{dir.join(&target.path)});
        cmd.args(["-nullrhi","-unattended","-nosound","-nosplash","-ExecCmds=Quit"]).current_dir(&dir);
        spawn::hide_window_async(&mut cmd);
        let (mut child,_tree)=process_tree::spawn(&mut cmd).unwrap();
        let status=tokio::time::timeout(Duration::from_secs(120),child.wait()).await.unwrap().unwrap();
        assert!(status.success(),"{status}");
        println!("Launched {} and exited successfully",target.path);
        fs::remove_dir_all(&dir).unwrap();
    }
}
