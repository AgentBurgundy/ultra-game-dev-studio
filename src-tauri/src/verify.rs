//! Project checks run on demand or at the start of a native playtest.
//! Retain metrics, outcomes and bounded test identifiers with classified causes.
//! Never persist arbitrary process output, which can contain secrets.
use crate::{sources,store::Store,spawn,detect,process_tree};
use serde::{Serialize,Deserialize};
use std::{collections::{BTreeMap,HashSet},path::{Path,PathBuf},time::{Instant,Duration,SystemTime,UNIX_EPOCH},process::Stdio,sync::Mutex};
use tokio::{io::AsyncReadExt,process::Command};
use crate::unreal::background::{self,Mode};
pub(crate) mod roblox;
mod unity_setup;
pub(crate) mod unity_replay;
pub(crate) use unity_setup::{default_unity_editor,unity_setup_editor,unity_setup_missing,unity_files_valid};
#[cfg(test)]
mod unity_live;

#[derive(Default)]
pub struct Running(std::sync::Arc<Mutex<HashSet<PathBuf>>>,unity_setup::Tickets,roblox::Sessions);

#[tauri::command]
pub(crate) async fn prepare_unity_project(
    store:tauri::State<'_,Store>,running:tauri::State<'_,Running>,hub:tauri::State<'_,crate::jobs::Hub>,
    project_id:i64,ticket:String,cancel:bool
)->Result<(),String>{
    unity_setup::prepare(&store,&running,&hub,project_id,ticket,cancel).await
}
#[tauri::command]
pub(crate) async fn repair_unity_project(
    store:tauri::State<'_,Store>,running:tauri::State<'_,Running>,hub:tauri::State<'_,crate::jobs::Hub>,
    project_id:i64,confirmation:String,ticket:String
)->Result<(),String>{
    unity_setup::prepare_checked(&store,&running,&hub,project_id,ticket,false,Some(confirmation)).await
}
impl Running {
    pub fn busy(&self)->bool{self.0.lock().map_or(true,|active|!active.is_empty())}
    pub fn includes(&self,root:&Path)->bool{
        root.canonicalize().is_ok_and(|p|self.0.lock().map_or(true,|active|active.contains(&p)))
    }
    pub(crate) fn reserve(&self,root:&Path)->Result<Guard,String>{
        let path=root.canonicalize().map_err(|_|"Project unavailable.")?;
        if !self.0.lock().map_err(|e|e.to_string())?.insert(path.clone()){
            return Err("A check is already running for this project.".into());
        }
        Ok(Guard{running:self.0.clone(),path})
    }
}
pub(crate) struct Guard{running:std::sync::Arc<Mutex<HashSet<PathBuf>>>,path:PathBuf}
impl Guard {
    pub(crate) fn path(&self)->&Path{&self.path}
}
impl Drop for Guard{
    fn drop(&mut self){if let Ok(mut s)=self.running.lock(){s.remove(&self.path);}}
}
#[derive(Serialize,Deserialize,Debug)]
pub struct Run {
    check:String, seed:u32, at:u64, ms:u64, status:String, detail:String,
    metrics:BTreeMap<String,f64>, revision:String,
    #[serde(default,skip_serializing_if="Vec::is_empty")]
    failures:Vec<Failure>,
    #[serde(default,skip_serializing_if="Option::is_none")]
    target:Option<String>,
}
#[derive(Serialize,Deserialize,Debug)]
struct Failure{
    name:String,
    reason:String,
    targeted:bool,
}
#[derive(Clone,Serialize,Deserialize,Debug)]
pub struct NativeCheck {
    pub check:String, pub status:String, pub detail:String,
}
impl NativeCheck {
    pub fn new(check:&str,status:&str,detail:impl Into<String>)->Self {
        Self{check:check.into(),status:status.into(),detail:detail.into()}
    }
}
pub fn history(store:&Store,project:i64)->Result<Vec<Run>,String>{
    let db=store.conn.lock().map_err(|e|e.to_string())?;
    let mut s=db.prepare("SELECT payload FROM studio_runs WHERE project_id=?1 ORDER BY id DESC LIMIT 40").map_err(|e|e.to_string())?;
    let items=s.query_map([project],|r|r.get::<_,String>(0)).map_err(|e|e.to_string())?;
    items.map(|v|serde_json::from_str(&v.map_err(|e|e.to_string())?).map_err(|e|e.to_string())).collect()
}
fn bin(name:&str)->Result<PathBuf,String>{
    detect::find_on_path(name).filter(|p|p.is_absolute()).ok_or_else(||format!("{name} was not found on PATH."))
}
pub(crate) fn unity(root:&Path)->Result<PathBuf,String>{
    // Shared by Play latest and batch tests. Never remove a lock, even a stale one.
    if root.join("Temp/UnityLockfile").try_exists().unwrap_or(true){
        return Err("Unity has this project locked. Skipped opening another editor.".into())
    }
    let version=unity_version(root)?;
    let (matched,exe)=unity_setup_editor(root)?;
    if matched!=version{return Err("Unity project version changed. Check the project and try again.".into())}
    Ok(exe)
}
pub(crate) fn unity_version(root:&Path)->Result<String,String>{
    let p=sources::resolve(root,"ProjectSettings/ProjectVersion.txt")?;
    if !p.metadata().is_ok_and(|m|m.len()<=16384){return Err("Invalid Unity version file.".into())}
    let s=std::fs::read_to_string(p).map_err(|e|e.to_string())?;
    let version=s.trim_start_matches('\u{feff}').lines().find_map(|l|l.strip_prefix("m_EditorVersion: ")).ok_or("Missing Unity version.")?.trim();
    if version.is_empty() || !version.chars().all(|c|c=='.'||c.is_ascii_alphanumeric())||!version.starts_with(|c:char|c.is_ascii_digit()){
        return Err("Invalid Unity version.".into());
    }
    Ok(version.to_owned())
}
fn unity_command(exe:&Path,root:&Path,platform:&str,output:&Path,render:bool)->Command{
    let mut c=Command::new(exe);
    // A PlayMode simulation needs the player loop, not necessarily a GPU.
    // Only a manually requested PlayMode run in Manual mode enables graphics.
    if platform!="PlayMode"||!render{c.arg("-nographics");}
    // Test Framework exits when the suite finishes. -quit can exit earlier.
    c.args(["-batchmode","-projectPath"]).arg(root).args(["-runTests","-testPlatform",platform,"-testResults"])
        .arg(output.join("results.xml")).arg("-logFile").arg("-");
    c
}
fn command(root:&Path,check:&str,output:&Path,render_unity:bool)->Result<Command,String>{
    let mut cmd=match check {
        "Unreal Automation"=>crate::unreal::automation(root,output)?,
        "Rojo build"|"Roblox Studio smoke"=>{
            sources::resolve(root,"default.project.json")?;
            let mut c=Command::new(bin("rojo")?);
            c.args(["build","default.project.json","-o"]).arg(output.join("game.rbxl"));
            c
        }
        "Unity EditMode"|"Unity PlayMode"=>unity_command(&unity(root)?,root,&check[6..],output,render_unity),
        "Seeded smoke"=>{
            sources::resolve(root,"ugds.smoke.mjs")?;
            let mut c=Command::new(bin("node")?);
            c.arg("ugds.smoke.mjs");
            c
        }
        _=>{
            if !crate::jobs::inspect(root).checks.iter().any(|s|s==check) {return Err("This check is unavailable.".into());}
            let name=check.strip_prefix("npm run ").ok_or("Unknown runner.")?;
            let mut c=Command::new(bin("npm")?);
            c.args(["run",name]);
            c
        }
    };
    spawn::hide_window_async(&mut cmd);
    cmd.current_dir(root).kill_on_drop(true).stdin(Stdio::null()).stderr(Stdio::null()).stdout(Stdio::piped());
    Ok(cmd)
}
fn metrics(out:&[u8])->BTreeMap<String,f64>{
    let text=String::from_utf8_lossy(out);
    text.lines().rev().find_map(|line|{
        let json=line.strip_prefix("UGDS_METRICS ")?;
        let mut m=serde_json::from_str::<BTreeMap<String,f64>>(json).ok()?;
        m.retain(|k,v|k.len()<=48 && !k.is_empty() && k.chars().all(|c|c.is_ascii_alphanumeric()||c=='_') && v.is_finite());
        Some(m.into_iter().take(24).collect())
    }).unwrap_or_default()
}
// Read only the NUnit summary. A log line, XML comment or partial report
// containing a passing tag must not count as a completed test run.
fn unity_passed(xml:&str)->Option<u32>{
    use quick_xml::{events::Event,Reader};
    let mut reader=Reader::from_str(xml);
    reader.config_mut().trim_text(true);
    let mut passed=None;
    loop{
        match reader.read_event().ok()?{
            Event::Decl(_)|Event::Comment(_)=>{},
            Event::Start(tag) if passed.is_none()&&tag.name().as_ref()=="test-run"=>{
                if tag.try_get_attribute("result").ok()??.value!="Passed"||
                    tag.try_get_attribute("failed").ok()?.is_some_and(|a|a.value!="0"){return None}
                let total=tag.try_get_attribute("passed").ok()??.value.parse::<u32>().ok()?;
                if total==0{return None}
                reader.read_to_end(tag.name()).ok()?;
                passed=Some(total);
            }
            Event::Eof=>return passed,
            _=>return None
        }
    }
}
fn unity_report(output:&Path)->Option<String>{
    let report=output.join("results.xml");
    let metadata=report.symlink_metadata().ok()?;
    if !metadata.is_file()||!sources::regular(&metadata)||metadata.len()>64*1024*1024{return None}
    std::fs::read_to_string(report).ok()
}

fn case_name(name:&str)->bool{
    !name.is_empty()&&name.len()<=144&&name.split('.').all(|part|
        !part.is_empty()&&part.len()<=64&&part.starts_with(|c:char|c.is_ascii_alphabetic()||c=='_')&&
        part.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'_')&&
        !["ghp_","github_pat_","sk_","AKIA","Bearer","password","token_"].iter().any(|prefix|part.starts_with(prefix)))
}
fn short_reason(message:&[u8])->&'static str{
    let text=String::from_utf8_lossy(&message[..message.len().min(4096)]).to_ascii_lowercase();
    if text.contains("nullreferenceexception"){"Null reference"}
    else if text.contains("timeout")||text.contains("timed out"){"Test timed out"}
    else if text.contains("outofrangeexception")||text.contains("out of bounds"){"Index out of bounds"}
    else if text.contains("expected")||text.contains("assert"){"Assertion failed"}
    else if text.contains("exception"){"Unhandled exception"}
    else if text.contains("missing")||text.contains("not found"){"Missing input or dependency"}
    else{"Test failed"}
}
// Do not retain arbitrary NUnit parameter strings, stack traces, logs or paths.
// A filtered pass must prove exactly one matching case ran, even if the
// installed framework ignores the filter or treats it as a pattern.
fn case_report(xml:&str,target:Option<&str>)->(Vec<Failure>,bool){
    use quick_xml::{events::Event,Reader};
    let mut reader=Reader::from_str(xml);
    let mut failures=Vec::new();
    let mut total=0;
    let mut matches=false;
    let mut current=None;
    let mut in_failure=false;
    let mut in_message=false;
    loop{
        match reader.read_event(){
            Ok(Event::Start(ref tag)|Event::Empty(ref tag)) if tag.name().as_ref()=="test-case"=>{
                current=None;
                total+=1;
                let attribute=|key:&str|tag.try_get_attribute(key).ok().flatten()
                    .and_then(|a|(a.value.len()<=256).then(||a.value.to_string()));
                let full=attribute("fullname").filter(|s|case_name(s));
                let result=attribute("result");
                matches=target.is_some()&&full.as_deref()==target&&result.as_deref()==Some("Passed");
                if result.as_deref()==Some("Failed")&&failures.len()<8{
                    let targeted=full.as_ref().is_some_and(|s|s.contains('.'));
                    let name=full.or_else(||attribute("name").filter(|s|case_name(s)))
                        .unwrap_or_else(||format!("Case {total}"));
                    current=Some(failures.len());
                    failures.push(Failure{name,reason:"Test failed".into(),targeted});
                }
            }
            Ok(Event::Start(tag)) if tag.name().as_ref()=="failure"=>in_failure=true,
            Ok(Event::Start(tag)) if tag.name().as_ref()=="message"&&in_failure=>in_message=true,
            Ok(Event::End(tag))=>match tag.name().as_ref(){
                "message"=>in_message=false,
                "failure"=>in_failure=false,
                "test-case"=>current=None,
                _=>{}
            },
            Ok(Event::Text(text)) if in_message=>{
                if let Some(i)=current{failures[i].reason=short_reason(text.as_bytes()).into()}
            }
            Ok(Event::CData(text)) if in_message=>{
                if let Some(i)=current{failures[i].reason=short_reason(text.as_bytes()).into()}
            }
            Ok(Event::Eof)=>return (failures,total==1&&matches),
            Err(_)=>return (failures,false),
            _=>{}
        }
    }
}

fn automation_failures(output:&Path)->Vec<Failure>{
    let path=output.join("index.json");
    if !path.symlink_metadata().is_ok_and(|m|m.is_file()&&sources::regular(&m)&&m.len()<=16*1024*1024){return vec![]}
    let Some(report)=std::fs::read(path).ok().and_then(|bytes|serde_json::from_slice::<serde_json::Value>(&bytes).ok()) else{return vec![]};
    report["tests"].as_array().into_iter().flatten()
        .filter(|test|matches!(test["state"].as_str(),Some("Fail"|"Failed"))).take(8).enumerate().map(|(i,test)|{
            let name=test["fullTestPath"].as_str().filter(|s|case_name(s))
                .map(str::to_owned).unwrap_or_else(||format!("Automation failure {}",i+1));
            let reason=test["entries"].as_array().into_iter().flatten().take(64)
                .find_map(|entry|{let event=&entry["event"];
                    if event["type"]!="Error"{return None}
                    Some(short_reason(event["message"].as_str()?.as_bytes()))
                }).unwrap_or("Test failed");
            Failure{name,reason:reason.into(),targeted:false}
        }).collect()
}
struct Scratch(PathBuf);
impl Drop for Scratch{
    fn drop(&mut self){
        for name in ["results.xml","game.rbxl","game.rbxlx","inspect.luau","studio.log"]{
            let _=std::fs::remove_file(self.0.join(name));
        }
        // Keep Unreal's report if there is one. Never recursively remove a folder.
        let _=std::fs::remove_dir(&self.0);
    }
}
fn plan(engine:&str,mode:Mode,rojo:bool,studio:bool)->Vec<&'static str>{
    if mode==Mode::Manual{return vec![]}
    match engine{
        "Unity"|"Unity Web"=>vec!["Unity EditMode","Unity PlayMode"],
        "Unreal"=>vec!["Unreal Automation"],
        "Roblox" if mode==Mode::Auto&&studio=>vec!["Roblox Studio smoke"],
        "Roblox" if rojo=>vec!["Rojo build"],
        _=>vec![],
    }
}
fn confirmed_engine<'a>(profile:&'a crate::jobs::Profile,selected:&'a str)->Result<&'a str,&'static str>{
    let selected=if selected=="Unity Web"{"Unity"}else{selected};
    let mixed=profile.markers.iter().any(|m|m=="ProjectSettings/ProjectVersion.txt")&&
        profile.markers.iter().any(|m|m.to_ascii_lowercase().ends_with(".uproject"));
    match selected{
        "Auto" if mixed=>Err("Both Unity and Unreal are present. Choose the engine for this root before running native checks."),
        "Auto"=>Ok(&profile.engine),
        "Unity"|"Unreal" if mixed=>Ok(selected),
        engine if profile.engine==engine=>Ok(selected),
        _=>Err("The project folder does not match the selected engine."),
    }
}
pub async fn automatic(store:&Store,running:&Running,id:i64,engine:&str,mode:Mode,headless_request:bool,mut activity:impl FnMut(&str))->Vec<NativeCheck>{
    if mode==Mode::Manual{return vec![]}
    let Ok(project)=store.project(id) else{return vec![]};
    let root=Path::new(&project.path);
    let profile=crate::jobs::inspect(root);
    let engine=match confirmed_engine(&profile,engine){
        Ok(engine)=>engine,
        Err(e)=>return vec![NativeCheck::new(engine,"Skipped",e)],
    };
    let studio=profile.checks.iter().any(|c|c=="Roblox Studio smoke");
    let effective=if headless_request{Mode::Headless}else{mode};
    let checks=plan(engine,effective,root.join("default.project.json").is_file(),studio);
    if engine=="Roblox"&&checks.is_empty(){
        let reason=if effective==Mode::Headless{"Headless Roblox checks require a Rojo default.project.json."}
            else if roblox::studio().is_none(){"Roblox Studio is unavailable and there is no Rojo default.project.json."}
            else{"Provide a Rojo default.project.json or one local .rbxl or .rbxlx place."};
        activity("Roblox check skipped");
        return vec![NativeCheck::new("Roblox","Skipped",reason)]
    }
    let mut report=Vec::new();
    for check in checks{
        if Mode::load(store,id)!=mode{
            report.push(NativeCheck::new(check,"Skipped","Engine settings changed."));
            break
        }
        activity(&format!("Running {check}{}",if check.starts_with("Unity "){" in the background"}else{""}));
        let result=match run_inner(store,running,id,check.into(),42,Some(mode),None).await{
            Ok(run)=>NativeCheck::new(check,&run.status,run.detail),
            Err(e)=>NativeCheck::new(check,"Skipped",e)
        };
        activity(&format!("{check} · {}",result.status));
        report.push(result);
    }
    report
}
pub async fn run(store:&Store,running:&Running,id:i64,check:String,seed:u32)->Result<Run,String>{
    run_inner(store,running,id,check,seed,None,None).await
}
#[tauri::command]
pub(crate) async fn rerun_failed_test(
    store:tauri::State<'_,Store>,running:tauri::State<'_,Running>,
    project_id:i64,check:String,seed:u32,target:String
)->Result<Run,String>{
    if !matches!(check.as_str(),"Unity EditMode"|"Unity PlayMode")||!case_name(&target)||
        !history(&store,project_id)?.iter().any(|r|r.check==check&&r.seed==seed&&r.status=="Failed"&&
            r.failures.iter().any(|f|f.targeted&&f.name==target)){
        return Err("This case is unavailable for a targeted rerun. Run the full suite instead.".into())
    }
    run_inner(&store,&running,project_id,check,seed,None,Some(target)).await
}
fn permit(mode:Mode,automatic:Option<Mode>,check:&str)->Result<(),String>{
    if automatic.is_some_and(|selected|selected!=mode||mode==Mode::Manual){
        return Err("Engine settings changed. Skipped this automatic check.".into())
    }
    if mode==Mode::Headless&&check=="Roblox Studio smoke"{
        return Err(format!("{check} requires graphics. Choose Automatic or Manual to run it."))
    }
    Ok(())
}
async fn run_inner(store:&Store,running:&Running,id:i64,check:String,seed:u32,automatic:Option<Mode>,target:Option<String>)->Result<Run,String>{
    let root=PathBuf::from(store.project(id)?.path);
    let guard=running.reserve(&root)?;
    let allowed=||permit(Mode::load(store,id),automatic,&check);
    allowed()?;
    let expected=match check.as_str(){
        "Unity EditMode"|"Unity PlayMode"=>"Unity",
        "Unreal Automation"=>"Unreal",
        "Rojo build"|"Roblox Studio smoke"=>"Roblox",
        _=>"",
    };
    if !expected.is_empty(){
        let profile=crate::jobs::inspect(&root);
        if profile.engine!="Auto"{confirmed_engine(&profile,expected)?;}
    }
    let _offline=if check=="Unreal Automation"{
        crate::unreal::descriptor(&root)?;
        Some(background::offline(&guard.path).await?)
    }else{None};
    let now=SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default();
    let output=std::env::temp_dir().join(format!("ugds-run-{}-{}",std::process::id(),now.as_nanos()));
    let revision=crate::changes::revision(&root);
    std::fs::create_dir(&output).map_err(|e|e.to_string())?;
    let _scratch=Scratch(output.clone());
    let start=Instant::now();
    let smoke=check=="Roblox Studio smoke";
    let mut place=output.join("game.rbxl");
    let (mut passed,mut detail,values)=if smoke&&!root.join("default.project.json").is_file(){
        let source=roblox::place(&root).ok_or("Choose a single local .rbxl or .rbxlx place.")?;
        if source.extension().is_some_and(|ext|ext.eq_ignore_ascii_case("rbxlx")){place.set_extension("rbxlx");}
        std::fs::copy(source,&place).map_err(|_|"Could not copy the place for verification.")?;
        (true,String::new(),BTreeMap::new())
    }else{
        let render_unity=automatic.is_none()&&Mode::load(store,id)==Mode::Manual;
        let mut cmd=command(&root,&check,&output,render_unity)?;
        if let Some(name)=&target{cmd.arg("-testFilter").arg(name);}
        allowed()?;
        if check=="Unity PlayMode"&&render_unity&&Mode::load(store,id)!=Mode::Manual{
            return Err("Engine settings changed. Rerun the check.".into())
        }
        let limit=if check.starts_with("Unity ")||check=="Unreal Automation"{600}else{120};
        execute(cmd,seed,Duration::from_secs(limit),check.starts_with("Unity ")).await?
    };
    if passed && check=="Seeded smoke" && values.is_empty(){passed=false;detail="No UGDS_METRICS observation received.".into();}
    if passed && (check=="Rojo build"||smoke) && !place.metadata().is_ok_and(|m|m.len()>0){passed=false;detail="No place was produced.".into();}
    if passed && smoke{
        allowed()?;
        match roblox::smoke(&output,&place).await{
            Ok(())=>detail="Roblox Studio loaded the local place. Gameplay still needs verification.".into(),
            Err(e)=>{passed=false;detail=e;}
        }
    }
    let mut failures=vec![];
    if check.starts_with("Unity "){
        let xml=unity_report(&output).unwrap_or_default();
        let (cases,matched)=case_report(&xml,target.as_deref());
        failures=cases;
        if passed{
            if let Some(count)=unity_passed(&xml).filter(|_|failures.is_empty()){
                if target.is_some()&&(!matched||count!=1){
                    passed=false;
                    detail="Unity did not confirm the requested test in isolation. Run the full suite.".into();
                }else{
                    detail=format!("Unity reported {count} passing test{}.",if count==1{""}else{"s"});
                }
            }else{
                passed=false;detail="No complete passing Unity test run was reported.".into();
            }
        }
    }
    if check=="Unreal Automation"{
        if passed&&!crate::unreal::passed(&output){passed=false;detail="No complete passing Project automation suite. Verify that tests are registered.".into();}
        if !passed{failures=automation_failures(&output)}
        if output.join("index.json").is_file(){detail.push_str(" The automation report was retained in the local temporary folder.");}
    }
    if let Some(name)=&target{detail=format!("Single case {name}. {detail}")}
    if let Some(failure)=failures.first(){detail.push_str(&format!(" {} · {}.",failure.name,failure.reason));}
    let run=Run{check,seed,at:now.as_secs(),ms:start.elapsed().as_millis() as u64,status:if passed{"Passed"}else{"Failed"}.into(),detail,metrics:values,revision,failures,target};
    let payload=serde_json::to_string(&run).map_err(|e|e.to_string())?;
    store.conn.lock().map_err(|e|e.to_string())?.execute("INSERT INTO studio_runs(project_id,payload) VALUES(?1,?2)",rusqlite::params![id,payload]).map_err(|e|e.to_string())?;
    Ok(run)
}
async fn execute(mut cmd:Command,seed:u32,limit:Duration,unity:bool)->Result<(bool,String,BTreeMap<String,f64>),String>{
    cmd.env("UGDS_SEED",seed.to_string()).env("CI","true");
    let (mut child,tree)=process_tree::spawn(&mut cmd)?;
    let mut pipe=child.stdout.take().ok_or("No process pipe.")?;
    let wait=async{
        let mut bytes=Vec::new();
        let mut chunk=[0;8192];
        loop {
            let n=pipe.read(&mut chunk).await.map_err(|e|e.to_string())?;
            if n==0 {break;}
            bytes.extend_from_slice(&chunk[..n]);
            if bytes.len()>131072{bytes.drain(..65536);}
        }
        let exit=child.wait().await.map_err(|e|e.to_string())?;
        Ok::<_,String>((exit,bytes))
    };
    // A stalled check must not block the Playtester session from starting.
    // The caller can also drop this future on Stop, which drops this process tree.
    let result=tokio::time::timeout(limit,wait).await;
    drop(tree);
    Ok(match result {
        Ok(Ok((exit,bytes)))=>{
            let reason=if unity&&!exit.success(){unity_setup::diagnostic(&bytes)}else{None};
            let detail=reason.map(str::to_owned).unwrap_or_else(||format!("Process exited with code {}",exit.code().unwrap_or(-1)));
            (exit.success(),detail,metrics(&bytes))
        },
        Ok(Err(e))=>(false,e,BTreeMap::new()),
        Err(_)=>{let _=child.kill().await;(false,format!("Timed out after {} seconds.",limit.as_secs()),BTreeMap::new())}
    })
}

#[test]
fn engine_policy_limits_automatic_work(){
    for engine in ["Unity","Unity Web","Roblox","Unreal","Auto"]{assert!(plan(engine,Mode::Manual,true,true).is_empty());}
    assert_eq!(plan("Unity",Mode::Headless,false,false),["Unity EditMode","Unity PlayMode"]);
    assert_eq!(plan("Unity",Mode::Auto,false,false),["Unity EditMode","Unity PlayMode"]);
    assert_eq!(plan("Unity Web",Mode::Auto,false,false),["Unity EditMode","Unity PlayMode"]);
    assert_eq!(plan("Unreal",Mode::Headless,false,false),["Unreal Automation"]);
    assert_eq!(plan("Roblox",Mode::Headless,true,true),["Rojo build"]);
    assert_eq!(plan("Roblox",Mode::Auto,true,false),["Rojo build"]);
    assert_eq!(plan("Roblox",Mode::Auto,true,true),["Roblox Studio smoke"]);
    assert!(plan("Roblox",Mode::Headless,false,true).is_empty());
    assert!(plan("three.js",Mode::Auto,true,true).is_empty());
    for check in ["Unity PlayMode","Roblox Studio smoke"]{
        assert_eq!(permit(Mode::Headless,None,check).is_ok(),check=="Unity PlayMode");
        assert!(permit(Mode::Manual,None,check).is_ok());
        assert!(permit(Mode::Manual,Some(Mode::Auto),check).is_err());
        assert!(permit(Mode::Headless,Some(Mode::Auto),check).is_err());
    }
}

#[test]
fn failures_are_classified_and_filtered_results_cannot_claim_a_full_suite(){
    let xml=r#"<test-run result="Failed" passed="1" failed="1">
        <test-case fullname="Sky.TryAgain" result="Passed"/>
        <test-case fullname="Sky.Respawn" result="Failed"><failure>
        <message><![CDATA[Expected 3. Actual: 5 /private/local/file]]></message>
        <stack-trace>private</stack-trace></failure></test-case></test-run>"#;
    let (failures,matched)=case_report(xml,Some("Sky.TryAgain"));
    assert!(!matched);
    assert_eq!(failures.len(),1);
    assert_eq!(failures[0].name,"Sky.Respawn");
    assert!(failures[0].targeted);
    assert_eq!(failures[0].reason,"Assertion failed");
    assert!(!serde_json::to_string(&failures).unwrap().contains("private"));
    let one=r#"<test-run result="Passed" passed="1"><test-case fullname="Sky.Respawn" result="Passed"/></test-run>"#;
    assert!(case_report(one,Some("Sky.Respawn")).1);
    assert!(!case_report(one,Some("Sky.TryAgain")).1);
    assert!(!case_name("Sky.Action(secret)"));
    assert!(!case_name("Sky.Something;Other"));
}

#[test]
fn mixed_native_project_requires_the_selected_engine(){
    let profile=crate::jobs::Profile{engine:"Unreal".into(),markers:vec!["Sky.uproject".into(),
        "ProjectSettings/ProjectVersion.txt".into()],checks:vec!["Unreal Automation".into()]};
    assert!(confirmed_engine(&profile,"Auto").is_err());
    let selected=confirmed_engine(&profile,"Unity").unwrap();
    assert_eq!(plan(selected,Mode::Auto,false,false),["Unity EditMode","Unity PlayMode"]);
    assert_eq!(confirmed_engine(&profile,"Unity Web").unwrap(),"Unity");
    assert_eq!(confirmed_engine(&profile,"Unreal").unwrap(),"Unreal");
    assert!(confirmed_engine(&profile,"Roblox").is_err());
}

#[test]
fn unity_evidence_needs_a_complete_nonempty_nunit_summary(){
    assert_eq!(unity_passed(r#"<?xml version="1.0"?>
        <test-run passed="3" result="Passed" failed="0">
            <test-suite name="TestAssembly"/>
        </test-run>"#),Some(3));
    for xml in [
        r#"<test-run result="Passed" passed="1">"#,
        r#"<test-run result="Passed" passed="0"></test-run>"#,
        r#"<test-run result="Failed" passed="4"></test-run>"#,
        r#"<test-run result="Passed" failed="1" passed="4"></test-run>"#,
        r#"<!-- <test-run result="Passed" passed="3"></test-run> -->"#,
        r#"<log><test-run result="Passed" passed="1"></test-run></log>"#,
    ]{assert_eq!(unity_passed(xml),None,"{xml}");}
}

#[test]
fn unity_batch_modes_separate_graphics_and_wait_for_results(){
    for (platform,render) in [("EditMode",false),("PlayMode",false),("EditMode",true),("PlayMode",true)]{
        let cmd=unity_command(Path::new("Unity"),Path::new("Test Project"),platform,Path::new("Test Output"),render);
        let args=cmd.as_std().get_args().map(|arg|arg.to_str().unwrap()).collect::<Vec<_>>();
        assert!(args.contains(&"-batchmode")&&args.contains(&"-runTests")&&!args.contains(&"-quit"));
        assert_eq!(args.contains(&"-nographics"),platform=="EditMode"||!render);
        assert!(args.windows(2).any(|a|a==["-testPlatform",platform]));
        assert!(args.windows(2).any(|a|a==["-projectPath","Test Project"]));
        assert!(args.windows(2).any(|a|a[0]=="-testResults"&&Path::new(a[1])==Path::new("Test Output/results.xml")));
    }
}

#[tokio::test]
async fn locked_unity_project_is_left_intact_and_reservations_are_released(){
    let root=std::env::temp_dir().join(format!("studio-lock-{}",getrandom::u64().unwrap()));
    std::fs::create_dir_all(root.join("Temp")).unwrap();
    let lock=root.join("Temp/UnityLockfile");
    std::fs::write(&lock,"busy").unwrap();
    let db=Store::open(Path::new(":memory:")).unwrap();
    let id=db.create_project("Locked",root.to_str().unwrap()).unwrap().id;
    let running=Running::default();
    let reservation=running.reserve(&root).unwrap();
    assert!(running.includes(&root)&&running.reserve(&root.join(".")).is_err());
    drop(reservation);
    let blocked=run(&db,&running,id,"Unity EditMode".into(),42).await.unwrap_err();
    assert!(blocked.contains("locked"));
    assert_eq!(std::fs::read_to_string(&lock).unwrap(),"busy");
    assert!(!running.busy());
    assert!(history(&db,id).unwrap().is_empty());
    db.conn.lock().unwrap().execute("INSERT INTO engine_mode(project_id,mode) VALUES(?1,'headless')",[id]).unwrap();
    for (check,reason) in [("Unity PlayMode","locked"),("Roblox Studio smoke","requires graphics")]{
        assert!(run(&db,&running,id,check.into(),42).await.unwrap_err().contains(reason));
        assert!(!running.busy());
    }
    std::fs::remove_file(lock).unwrap();
    std::fs::remove_dir(root.join("Temp")).unwrap();
    std::fs::remove_dir(root).unwrap();
}

#[tokio::test]
async fn a_stalled_native_check_yields_a_failed_result(){
    let mut cmd=Command::new(bin("node").unwrap());
    spawn::hide_window_async(&mut cmd);
    cmd.args(["-e","setInterval(()=>{},1000)"]).stdout(Stdio::piped());
    let (ok,detail,values)=execute(cmd,42,Duration::from_secs(1),false).await.unwrap();
    assert!(!ok&&detail.contains("Timed out")&&values.is_empty());
}

#[tokio::test]
async fn seed_pass_failure_and_history(){
    let root=std::env::temp_dir().join(format!("studio-verify-{}",std::process::id()));
    std::fs::create_dir_all(&root).unwrap();
    let db=Store::open(&root.join("runs.db")).unwrap();
    let id=db.create_project("Test",root.to_str().unwrap()).unwrap().id;
    let running=Running::default();
    let file=root.join("ugds.smoke.mjs");
    std::fs::write(&file,"console.log('UGDS_METRICS '+JSON.stringify({score:Number(process.env.UGDS_SEED)}))").unwrap();
    let res=run(&db,&running,id,"Seeded smoke".into(),43).await.unwrap();
    assert_eq!(res.status,"Passed");
    assert_eq!(res.metrics["score"],43.0);
    std::fs::write(&file,"process.exit(1)").unwrap();
    assert_eq!(run(&db,&running,id,"Seeded smoke".into(),43).await.unwrap().status,"Failed");
    assert!(run(&db,&running,id,"npm run test & echo".into(),1).await.is_err());
    assert_eq!(history(&db,id).unwrap().len(),2);
    assert!(history(&db,id+1).unwrap().is_empty());
}

#[tokio::test]
async fn imported_three_game_replays_and_rejects_regression(){
    let root=Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap().join("ui/fixtures/relay");
    let profile=crate::workspace::index(&root).unwrap().profile;
    assert_eq!(profile.engine,"three.js");
    assert_eq!(profile.checks,["Seeded smoke","npm run test"]);
    let db=Store::open(Path::new(":memory:")).unwrap();
    let id=db.create_project("Relay",root.to_str().unwrap()).unwrap().id;
    let running=Running::default();
    let a=run(&db,&running,id,"Seeded smoke".into(),42).await.unwrap();
    let b=run(&db,&running,id,"Seeded smoke".into(),42).await.unwrap();
    assert_eq!(a.status,"Passed");
    assert_eq!(a.metrics,b.metrics);
    assert_eq!(a.metrics["gates"],6.0);
    let c=run(&db,&running,id,"npm run test".into(),42).await.unwrap();
    assert_eq!(c.metrics,a.metrics);
    assert_eq!(c.status,"Passed");
    let mut bad=command(&root,"Seeded smoke",Path::new("."),false).unwrap();
    let regression=bad.env("UGDS_SEED","42").arg("--miss-first").output().await.unwrap();
    assert!(!regression.status.success());
}
