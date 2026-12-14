//! Unreal projects, editor discovery and native verification. Project data
//! never supplies an executable path. Source builds can set ULTRA_UNREAL_EDITOR.
use std::{fs,path::{Path,PathBuf},ffi::OsStr};
use serde_json::Value;
use crate::{sources,store::Store};
pub mod mcp;
pub mod background;
pub(crate) mod visual;
// A standalone game or automation run must not claim the user's default MCP port.
const NO_AUTO_MCP: &str = "-ini:EditorPerProjectUserSettings:[/Script/ModelContextProtocol.ModelContextProtocolSettings]:bAutoStartServer=False";

pub fn descriptor(root:&Path)->Result<PathBuf,String>{
    let mut found=vec![];
    for entry in root.read_dir().map_err(|_|"Project folder unavailable")?.flatten(){
        let path=entry.path();
        if !path.extension().is_some_and(|e|e.eq_ignore_ascii_case("uproject")){continue}
        if !path.symlink_metadata().is_ok_and(|m|sources::regular(&m)&&m.is_file()&&m.len()>0&&m.len()<=1024*1024){continue}
        if path.file_name().and_then(OsStr::to_str).is_none_or(|s|s.starts_with(['.','-'])||s.chars().any(char::is_control)){continue}
        if json(&path).get("FileVersion").is_some_and(Value::is_number){found.push(path)}
    }
    if found.len()!=1{return Err("Open a folder with exactly one Unreal .uproject at its root.".into())}
    Ok(found.remove(0))
}
fn json(path:&Path)->Value{
    fs::read_to_string(path).ok().and_then(|s|serde_json::from_str(s.trim_start_matches('\u{feff}')).ok()).unwrap_or_default()
}
// Windows canonical paths use a verbatim prefix that UE's project argument
// parser does not understand. Keep canonical paths for identity comparisons.
pub(super) fn engine_path(project:&Path)->PathBuf{
    #[cfg(windows)]
    if let Some(s)=project.to_str().and_then(|s|s.strip_prefix(r"\\?\")){
        if let Some(share)=s.strip_prefix(r"UNC\"){return PathBuf::from(format!(r"\\{share}"))}
        if s.as_bytes().get(1)==Some(&b':'){return PathBuf::from(s)}
    }
    project.to_path_buf()
}
fn version(project:&Path)->String{
    json(project)["EngineAssociation"].as_str().unwrap_or_default().to_owned()
}
pub fn editor(project:&Path,cmd:bool)->Result<PathBuf,String>{
    let ver=version(project);
    let binary=if cfg!(windows){"Engine/Binaries/Win64/UnrealEditor.exe"}else if cfg!(target_os="macos"){
        "Engine/Binaries/Mac/UnrealEditor.app/Contents/MacOS/UnrealEditor"
    }else{"Engine/Binaries/Linux/UnrealEditor"};
    let mut candidates=Vec::new();
    if let Some(explicit)=std::env::var_os("ULTRA_UNREAL_EDITOR").map(PathBuf::from).filter(|p|p.is_absolute()){
        candidates.push(explicit);
    }
    if ver.starts_with("5.")&&ver.len()<12&&ver.bytes().all(|b|b.is_ascii_digit()||b==b'.'){
        if let Some(program_data)=std::env::var_os("ProgramData"){
            let data=json(&PathBuf::from(program_data).join("Epic/UnrealEngineLauncher/LauncherInstalled.dat"));
            for item in data["InstallationList"].as_array().into_iter().flatten(){
                if item["AppName"]==format!("UE_{ver}"){
                    if let Some(path)=item["InstallLocation"].as_str(){candidates.push(Path::new(path).join(binary))}
                }
            }
        }
        if let Some(program_files)=std::env::var_os("ProgramFiles"){
            candidates.push(PathBuf::from(program_files).join(format!("Epic Games/UE_{ver}")).join(binary));
        }
        if let Some(home)=std::env::var_os("USERPROFILE"){
            candidates.push(PathBuf::from(home).join(format!("Epic Games/UE_{ver}")).join(binary));
        }
        if cfg!(target_os="macos"){candidates.push(PathBuf::from(format!("/Users/Shared/Epic Games/UE_{ver}")).join(binary))}
        if cfg!(target_os="linux"){candidates.push(PathBuf::from(format!("/opt/UnrealEngine_{ver}")).join(binary))}
    }
    for path in candidates{
        if !path.is_absolute()||!path.is_file(){continue}
        if cfg!(windows)&&cmd{
            let cli=path.with_file_name("UnrealEditor-Cmd.exe");
            if cli.is_file(){return Ok(cli)}
        }
        return Ok(path)
    }
    Err(format!("Unreal Editor {ver} was not found. Install the matching engine or set ULTRA_UNREAL_EDITOR to its absolute executable path and restart Studio."))
}
pub fn automation(root:&Path,output:&Path)->Result<tokio::process::Command,String>{
    let project=descriptor(root)?;
    let mut cmd=tokio::process::Command::new(editor(&project,true)?);
    cmd.arg(engine_path(&project)).args([NO_AUTO_MCP,"-unattended","-nosplash","-nosound","-nullrhi","-stdout","-FullStdOutLogOutput","-ExecCmds=Automation RunTest Project;Quit"])
        .arg(format!("-ReportExportPath={}",output.display()));
    Ok(cmd)
}
pub fn passed(output:&Path)->bool{
    let path=output.join("index.json");
    if !path.symlink_metadata().is_ok_and(|m|m.is_file()&&sources::regular(&m)&&m.len()<=64*1024*1024){return false}
    let report=json(&path);
    let clear=|name:&str|report.get(name).is_none_or(|n|n.as_u64()==Some(0));
    report["failed"].as_u64()==Some(0) && clear("inProcess") && clear("notRun")
        && ["succeeded","succeededWithWarnings"].iter().any(|name|report[*name].as_u64().is_some_and(|n|n>0))
}

#[tauri::command]
pub async fn unreal_status(store:tauri::State<'_,Store>,project_id:i64,action:String,port:u16)->Result<Value,String>{
    let root=PathBuf::from(store.project(project_id)?.path).canonicalize().map_err(|_|"Missing Unreal project")?;
    let project=descriptor(&root)?;
    let editor=editor(&project,false).ok();
    let mut response=serde_json::json!({"project":project.file_name().and_then(OsStr::to_str),"version":version(&project),
        "editor":editor,"active":mcp::active(&root)});
    match action.as_str(){
        "status"=>{},
        "disconnect"=>{
            mcp::disable(&root);
            background::preference_changed(&root);
            response["active"]=Value::Null;
        },
        "probe"|"connect"=>{
            let allowed=||background::Mode::load(&store,project_id)!=background::Mode::Headless;
            if !allowed(){return Err("Live editor access is disabled in Headless only.".into())}
            let result=mcp::probe(&root,port).await?;
            if action=="connect"{
                background::check_report(&result)?;
                if !allowed(){return Err("Live editor access was disabled while connecting.".into())}
                if background::owned_port(&root,port){return Err("Studio already manages this editor. Choose your own editor's port.".into())}
                mcp::enable(root.clone(),port);
                background::preference_changed(&root);
                response["active"]=port.into();
            }
            response["connection"]=result;
        },
        _=>return Err("Unknown Unreal action".into())
    }
    Ok(response)
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn engine_and_automation_are_evidence_based(){
        let root=std::env::temp_dir().join(format!("ultra-ue-{}",std::process::id()));
        fs::create_dir(&root).unwrap();
        fs::write(root.join("Sky.uproject"),r#"{"FileVersion":3,"EngineAssociation":"5.9"}"#).unwrap();
        assert_eq!(crate::jobs::inspect(&root).engine,"Unreal");
        assert_eq!(version(&descriptor(&root).unwrap()),"5.9");
        let p=root.join("index.json");
        for data in [r#"{}"#,r#"{"succeeded":0,"failed":0}"#,r#"{"succeeded":2,"failed":1}"#,r#"{"succeeded":1,"failed":0,"notRun":1}"#]{
            fs::write(&p,data).unwrap();assert!(!passed(&root))
        }
        fs::write(p,r#"{"succeeded":2,"failed":0}"#).unwrap();assert!(passed(&root));
        fs::write(root.join("Other.uproject"),r#"{"FileVersion":3}"#).unwrap();
        assert!(descriptor(&root).is_err());
        fs::remove_dir_all(root).unwrap();
    }
}
