//! Unreal projects, editor discovery and native verification. Project data
//! never supplies an executable path. Source builds can set ULTRA_UNREAL_EDITOR.
use std::{fs,path::{Path,PathBuf},ffi::OsStr};
use serde_json::Value;
use crate::{sources,store::Store};
pub mod mcp;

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
    cmd.arg(project).args(["-unattended","-nosplash","-nosound","-nullrhi","-stdout","-FullStdOutLogOutput","-ExecCmds=Automation RunTest Project;Quit"])
        .arg(format!("-ReportExportPath={}",output.display()));
    Ok(cmd)
}
pub fn passed(output:&Path)->bool{
    let report=json(&output.join("index.json"));
    let n=|s:&str|report[s].as_u64().unwrap_or_default();
    report["failed"].as_u64()==Some(0)&&n("succeeded")+n("succeededWithWarnings")>0&&n("inProcess")==0&&n("notRun")==0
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
        "disconnect"=>{mcp::disable(&root);response["active"]=Value::Null;},
        "probe"|"connect"=>{
            let result=mcp::probe(&root,port).await?;
            if action=="connect"{
                if result["browser"]==true{return Err("Open this project in Unreal Editor before enabling access.".into())}
                mcp::enable(root,port);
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
