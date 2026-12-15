//! Unreal projects, editor discovery and native verification. Project data
//! never supplies an executable path. Source builds can set ULTRA_UNREAL_EDITOR.
use std::{fs,path::{Path,PathBuf},ffi::OsStr};
use serde_json::Value;
use crate::{sources,store::Store};
pub mod mcp;
pub mod background;
pub(crate) mod package;
pub(crate) mod smoke;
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
const EDITOR_BINARY:&str=if cfg!(windows){"Engine/Binaries/Win64/UnrealEditor.exe"}else if cfg!(target_os="macos"){
        "Engine/Binaries/Mac/UnrealEditor.app/Contents/MacOS/UnrealEditor"
    }else{"Engine/Binaries/Linux/UnrealEditor"};
const UAT_SCRIPT:&str=if cfg!(windows){"Build/BatchFiles/RunUAT.bat"}else{"Build/BatchFiles/RunUAT.sh"};
fn numeric_version(ver:&str)->bool{
    ver.len()<12&&ver.contains('.')&&ver.split('.').all(|n|!n.is_empty()&&n.bytes().all(|b|b.is_ascii_digit()))
}
fn install_data(path:&Path)->Value{
    if path.symlink_metadata().is_ok_and(|m|sources::regular(&m)&&m.is_file()&&m.len()<=4*1024*1024){
        json(path)
    }else{Value::Null}
}
struct InstallPaths{
    explicit:Option<PathBuf>,
    launcher:Option<PathBuf>,
    bases:Vec<(PathBuf,&'static str)>,
}
impl InstallPaths{
    fn local()->Self{
        let path=|key:&str|std::env::var_os(key).map(PathBuf::from).filter(|p|p.is_absolute());
        let mut bases=Vec::new();
        for key in ["ProgramFiles","USERPROFILE"]{
            if let Some(root)=path(key){bases.push((root.join("Epic Games"),"UE_"))}
        }
        if cfg!(target_os="macos"){bases.push(("/Users/Shared/Epic Games".into(),"UE_"))}
        if cfg!(target_os="linux"){bases.push(("/opt".into(),"UnrealEngine_"))}
        Self{
            explicit:path("ULTRA_UNREAL_EDITOR"),
            launcher:path("ProgramData").map(|p|p.join("Epic/UnrealEngineLauncher/LauncherInstalled.dat")),
            bases,
        }
    }
    // Only enumerate immediate install directories for a new project.
    // Existing projects still resolve their exact EngineAssociation.
    fn candidates(&self,required:Option<&str>)->Vec<(PathBuf,String)>{
        let mut paths=Vec::new();
        if let Some(explicit)=&self.explicit{paths.push((explicit.clone(),String::new()))}
        if required.is_some_and(|v|!numeric_version(v)){return paths}
        if let Some(launcher)=&self.launcher{
            let data=install_data(launcher);
            for item in data["InstallationList"].as_array().into_iter().flatten().take(2048){
                let Some(ver)=item["AppName"].as_str().and_then(|s|s.strip_prefix("UE_")) else{continue};
                if !numeric_version(ver)||required.is_some_and(|v|v!=ver){continue}
                if let Some(path)=item["InstallLocation"].as_str(){
                    paths.push((Path::new(path).join(EDITOR_BINARY),ver.into()));
                }
            }
        }
        for (base,prefix) in &self.bases{
            if let Some(ver)=required{
                paths.push((base.join(format!("{prefix}{ver}")).join(EDITOR_BINARY),ver.into()));
            }else if let Ok(entries)=base.read_dir(){
                for entry in entries.take(512).flatten(){
                    let name=entry.file_name();
                    if let Some(ver)=name.to_str().and_then(|s|s.strip_prefix(*prefix)).filter(|s|numeric_version(s)){
                        paths.push((entry.path().join(EDITOR_BINARY),ver.into()));
                    }
                }
            }
        }
        paths
    }
}

#[derive(serde::Serialize,Debug)]
pub struct UnrealInstallation{
    pub(crate) version:String,
    pub(crate) editor:PathBuf,
    #[serde(skip_serializing_if="Option::is_none")]
    pub(crate) uat:Option<PathBuf>,
    #[serde(skip)]
    pub(crate) explicit:bool,
    #[serde(skip)]
    verified_version:bool,
}
pub(crate) fn engine_root(editor:&Path)->Option<&Path>{
    editor.ancestors().take(8).find(|p|p.file_name().is_some_and(|s|s.eq_ignore_ascii_case("Engine")))
}
fn installations(paths:&InstallPaths)->Vec<UnrealInstallation>{
    let mut seen=std::collections::HashSet::new();
    let mut result=Vec::new();
    for (editor,mut version) in paths.candidates(None){
        if !editor.is_absolute()||!editor.metadata().is_ok_and(|m|m.is_file()&&m.len()>0){continue}
        let identity=editor.canonicalize().unwrap_or_else(|_|editor.clone());
        if !seen.insert(identity.clone()){continue}
        let engine=engine_root(&identity);
        let explicit=paths.explicit.as_ref()==Some(&editor);
        let mut verified_version=false;
        if let Some(dir)=engine{
            let data=install_data(&dir.join("Build/Build.version"));
            if let (Some(major),Some(minor))=(data["MajorVersion"].as_u64(),data["MinorVersion"].as_u64()){
                version=format!("{major}.{minor}");
                verified_version=true;
            }else if version.is_empty(){
                let folder=dir.parent().and_then(Path::file_name).and_then(OsStr::to_str).unwrap_or_default();
                version=folder.strip_prefix("UE_").or_else(||folder.strip_prefix("UnrealEngine_"))
                    .filter(|s|numeric_version(s)).unwrap_or_default().to_owned();
            }
        }
        let uat=engine.map(|dir|engine_path(&dir.join(UAT_SCRIPT))).filter(|p|p.is_file());
        result.push(UnrealInstallation{version,editor,uat,explicit,verified_version});
        if result.len()==32{break}
    }
    result
}
pub(crate) fn installed()->Vec<UnrealInstallation>{
    installations(&InstallPaths::local())
}
#[tauri::command]
pub async fn unreal_installations()->Vec<UnrealInstallation>{
    installed()
}
// A custom EngineAssociation can be a GUID, or empty for an in-tree
// project. Approval is limited to this Studio session and to this project,
// association, editor binary and installed version. No .uproject writes.
static CONFIRMED:std::sync::LazyLock<std::sync::Mutex<std::collections::HashSet<String>>>=
    std::sync::LazyLock::new(Default::default);
pub(crate) struct Selection<'a>{
    pub(crate) selected:Option<&'a UnrealInstallation>,
    pub(crate) notice:Option<String>,
    pub(crate) approval:Option<String>,
    pub(crate) missing:String,
}
fn custom_key(project:&Path,association:&str,installation:&UnrealInstallation)->Option<String>{
    use sha2::{Digest,Sha256};
    let path=installation.editor.canonicalize().ok()?;
    let meta=path.metadata().ok()?;
    let identity=(project.canonicalize().ok()?,association,path,meta.modified().ok()?,meta.len(),&installation.version);
    Some(Sha256::digest(format!("{identity:?}").as_bytes()).iter().map(|b|format!("{b:02x}")).collect())
}
pub(crate) fn select<'a>(project:&Path,list:&'a [UnrealInstallation])->Selection<'a>{
    let ver=version(project);
    let numeric=numeric_version(&ver);
    let expected=if numeric {ver.as_str()}else{"custom source build"};
    let mut result=Selection{
        selected:list.iter().find(|item|!item.explicit && numeric && item.version==ver),
        notice:None,approval:None,
        missing:format!("No matching Unreal Editor ({expected}). Install the associated version or configure ULTRA_UNREAL_EDITOR and restart Studio."),
    };
    if let Some(explicit)=list.iter().find(|item|item.explicit){
        if numeric && explicit.verified_version {
            if explicit.version==ver {result.selected=Some(explicit)}
            else{
                let action=if result.selected.is_some(){"Studio will use the matching installed editor."}else{"Install the matching editor."};
                result.notice=Some(format!("ULTRA_UNREAL_EDITOR points to {}. This project requests {ver}. {action}",explicit.version));
            }
        }else{
            let key=custom_key(project,&ver,explicit);
            if key.as_ref().is_some_and(|key|CONFIRMED.lock().is_ok_and(|keys|keys.contains(key))){
                result.selected=Some(explicit);
                result.notice=Some("Custom editor confirmed for this project until Studio exits.".into());
            }else{
                let detected=if explicit.verified_version{explicit.version.as_str()}else{"unverified version"};
                let fallback=if result.selected.is_some(){" Studio will use the matching installed editor unless you confirm the override."}else{""};
                result.notice=Some(format!("Studio cannot verify the override ({detected}) against this project ({expected}). Confirm only a compatible source build.{fallback}"));
                result.approval=key;
            }
        }
    }
    result
}
#[tauri::command]
pub(crate) fn unreal_confirm_source(store:tauri::State<'_,Store>,project_id:i64,confirmation:String)->Result<(),String>{
    if crate::probing_disabled(){return Err("Editor overrides are disabled for this session.".into())}
    let project=descriptor(Path::new(&store.project(project_id)?.path))?;
    let list=installed();
    if select(&project,&list).approval.as_ref()!=Some(&confirmation){
        return Err("The project or override changed. Recheck the editor before confirming.".into())
    }
    CONFIRMED.lock().map_err(|_|"Cannot confirm the editor.")?.insert(confirmation);
    Ok(())
}
pub fn editor(project:&Path,cmd:bool)->Result<PathBuf,String>{
    let list=installed();
    let choice=select(project,&list);
    let Some(found)=choice.selected else{
        return Err(choice.notice.map_or_else(||choice.missing.clone(),|why|format!("{why} {}",choice.missing)))
    };
    if cfg!(windows)&&cmd{
        let cli=found.editor.with_file_name("UnrealEditor-Cmd.exe");
        let root=found.editor.canonicalize().ok().and_then(|p|engine_root(&p).map(Path::to_path_buf));
        if cli.is_file()&&root.is_some()&&cli.canonicalize().is_ok_and(|p|engine_root(&p)==root.as_deref()){return Ok(cli)}
    }
    Ok(found.editor.clone())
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
    fn override_mismatch_uses_matching_version_and_custom_sources_require_confirmation(){
        let root=std::env::temp_dir().join(format!("studio-versions-{:x}",getrandom::u64().unwrap()));
        for minor in [8,9]{
            let dir=root.join(format!("UE_5.{minor}"));
            let editor=dir.join(EDITOR_BINARY);
            fs::create_dir_all(editor.parent().unwrap()).unwrap();
            fs::write(editor,b"fixture").unwrap();
            fs::create_dir_all(dir.join("Engine/Build")).unwrap();
            fs::write(dir.join("Engine/Build/Build.version"),format!(r#"{{"MajorVersion":5,"MinorVersion":{minor}}}"#)).unwrap();
        }
        let list=installations(&InstallPaths{
            explicit:Some(root.join("UE_5.8").join(EDITOR_BINARY)),
            launcher:None,bases:vec![(root.clone(),"UE_")],
        });
        let project=root.join("Game.uproject");
        let data=r#"{"FileVersion":3,"EngineAssociation":"5.9"}"#;
        fs::write(&project,data).unwrap();
        let selected=select(&project,&list);
        assert_eq!(selected.selected.unwrap().version,"5.9");
        let warning=selected.notice.unwrap();
        assert!(warning.contains("5.8")&&warning.contains("5.9")&&selected.approval.is_none());
        assert!(select(&project,&list[..1]).selected.is_none());
        assert_eq!(fs::read_to_string(&project).unwrap(),data);
        fs::write(&project,r#"{"FileVersion":3,"EngineAssociation":"StudioSource"}"#).unwrap();
        let source=select(&project,&list);
        assert!(source.selected.is_none());
        let key=source.approval.unwrap();
        CONFIRMED.lock().unwrap().insert(key.clone());
        assert_eq!(select(&project,&list).selected.unwrap().version,"5.8");
        fs::write(&list[0].editor,b"different build").unwrap();
        assert!(select(&project,&list).selected.is_none());
        CONFIRMED.lock().unwrap().remove(&key);
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn discovers_installed_tools_before_a_project_exists(){
        let root=std::env::temp_dir().join(format!("ultra-install-{}",std::process::id()));
        fs::create_dir(&root).unwrap();
        let home=root.join("Epic Games");
        let default=home.join("UE_5.11");
        let custom=root.join("Custom install");
        let explicit=root.join("Source");
        for install in [&default,&custom,&explicit,&home.join("UE_unknown")]{
            let editor=install.join(EDITOR_BINARY);
            fs::create_dir_all(editor.parent().unwrap()).unwrap();
            fs::write(editor,b"fixture").unwrap();
        }
        let uat=default.join("Engine").join(UAT_SCRIPT);
        fs::create_dir_all(uat.parent().unwrap()).unwrap();
        fs::write(&uat,b"fixture").unwrap();
        fs::create_dir_all(explicit.join("Engine/Build")).unwrap();
        fs::write(explicit.join("Engine/Build/Build.version"),r#"{"MajorVersion":5,"MinorVersion":12,"PatchVersion":3}"#).unwrap();
        fs::create_dir(home.join("UE_5.13")).unwrap(); // incomplete download
        let launcher=root.join("LauncherInstalled.dat");
        fs::write(&launcher,serde_json::json!({"InstallationList":[
            {"AppName":"UE_5.10","InstallLocation":custom},
            {"AppName":"UE_5.11","InstallLocation":default},
            {"AppName":"UE_5.14","InstallLocation":"relative/location"},
        ]}).to_string()).unwrap();
        let mut paths=InstallPaths{
            explicit:Some(explicit.join(EDITOR_BINARY)),
            launcher:Some(launcher),
            bases:vec![(home,"UE_")],
        };
        let result=installations(&paths);
        assert_eq!(result.len(),3);
        assert_eq!(result[0].version,"5.12");
        assert_eq!(result[1].editor,custom.join(EDITOR_BINARY));
        assert_eq!(result[1].version,"5.10");
        assert!(result[1].uat.is_none());
        // CI temp roots may be symlinked on macOS or use a short Windows username.
        assert_eq!(result[2].uat.as_ref().unwrap().canonicalize().unwrap(),uat.canonicalize().unwrap());
        paths.explicit=None;
        paths.launcher=None;
        let fallback=installations(&paths);
        assert_eq!(fallback.len(),1);
        assert_eq!(fallback[0].version,"5.11");
        assert_eq!(fallback[0].editor,default.join(EDITOR_BINARY));
        assert!(paths.candidates(Some("5../outside")).is_empty());
        assert!(paths.candidates(Some("5.10")).iter().all(|(p,_)|p!=&default.join(EDITOR_BINARY)));
        fs::remove_dir_all(root).unwrap();
    }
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
