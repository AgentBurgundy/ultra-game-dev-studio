//! Godot 4 experimental pilot. Inspecting a folder never runs its scripts.
//! Explicit play/export/replay actions target only the selected game root.
use crate::{detect, process_tree, sources, store::Store, verify::Running};
use serde::{Deserialize, Serialize};
use std::{fs, io::{Read, Write},path::{Path,PathBuf},process::Stdio,time::Duration};
use tokio::process::Command;

const SAMPLE: [(&str,&str);4] = [
    ("Main.gd",include_str!("godot/sample/Main.gd")),
    ("Main.tscn",include_str!("godot/sample/Main.tscn")),
    ("export_presets.cfg",include_str!("godot/sample/export_presets.cfg")),
    ("project.godot",include_str!("godot/sample/project.godot")),
];

#[derive(Serialize)]
pub(crate) struct Status {
    installed:bool,
    empty:bool,
    scene:Option<String>,
    preset:Option<&'static str>,
    result:Option<Replay>,
    output:Option<String>,
    message:String,
}

#[derive(Serialize,Deserialize)]
struct Replay {
    #[serde(skip_serializing)]
    ticket:String,
    jump:u32,
    landing:u32,
    cleared:bool,
}

fn editor()->Option<PathBuf>{
    let configured=std::env::var_os("ULTRA_GODOT").map(PathBuf::from);
    let path=configured.or_else(||detect::find_on_path("godot4")).or_else(||detect::find_on_path("godot"))?;
    if !path.is_absolute() || !path.is_file() {return None}
    #[cfg(windows)]
    if !path.extension().is_some_and(|e|e.eq_ignore_ascii_case("exe")) {return None}
    #[cfg(unix)]
    if !detect::executable(&path){return None}
    Some(path)
}

fn empty(root:&Path)->bool{
    root.read_dir().is_ok_and(|mut files|files.all(|e|e.is_ok_and(|file|file.file_name()==".git")))
}

fn create(root:&Path)->Result<(),String>{
    if !empty(root){return Err("Choose an empty project folder for the jump game.".into())}
    for (name,data) in SAMPLE {
        fs::OpenOptions::new().create_new(true).write(true).open(root.join(name))
            .and_then(|mut file|file.write_all(data.as_bytes())).map_err(|e|format!("Could not create {name}. {e}"))?;
    }
    Ok(())
}

fn scene(root:&Path)->Result<String,String>{
    let file=sources::resolve(root,"project.godot").map_err(|_|"Open the folder containing project.godot.")?;
    let mut manifest=String::new();
    fs::File::open(file).and_then(|f|f.take(262145).read_to_string(&mut manifest)).map_err(|_|"Cannot read project.godot.")?;
    let mut app=false;
    let entry=manifest.lines().find_map(|line|{
        let line=line.trim();
        if line.starts_with('['){app=line=="[application]";}
        let (key,value)=line.split_once('=')?;
        if !app||key.trim()!="run/main_scene"{return None}
        value.trim().strip_prefix('"')?.strip_suffix('"')
    }).ok_or("Set the main scene in Godot Project Settings, then recheck.")?;
    if let Some(path)=entry.strip_prefix("res://"){
        if path.ends_with(".tscn") && sources::resolve(root,path).is_ok(){return Ok(path.into())}
    }else if let Some(uid)=entry.strip_prefix("uid://").filter(|u|!u.is_empty()&&u.len()<=32&&u.bytes().all(|c|c.is_ascii_alphanumeric())){
        let needle=format!("uid=\"uid://{uid}\"");
        for (name,_,_) in sources::scan(root)?.0.into_iter().filter(|(name,_,_)|name.ends_with(".tscn")).take(512){
            let path=sources::resolve(root,&name)?;
            let mut header=Vec::new();
            if fs::File::open(path).and_then(|f|f.take(4096).read_to_end(&mut header)).is_ok(){
                let text=String::from_utf8_lossy(&header);
                if text.lines().next().is_some_and(|l|l.starts_with("[gd_scene ")&&l.contains(&needle)){return Ok(name)}
            }
        }
    }
    Err("The pilot needs a main .tscn inside the project. Check its path or UID in Godot.".into())
}

fn output_folder(root:&Path,ticket:&str)->Result<PathBuf,String>{
    let mut dir=root.to_owned();
    for name in ["Builds","Godot",ticket]{
        dir.push(name);
        match fs::create_dir(&dir){
            Ok(())=>{},
            Err(e) if name!=ticket&&e.kind()==std::io::ErrorKind::AlreadyExists=>{},
            Err(e)=>return Err(format!("Cannot create the Godot output folder. {e}")),
        }
        if !dir.symlink_metadata().is_ok_and(|m|m.is_dir()&&sources::regular(&m)){
            return Err("Choose a regular Builds/Godot directory without links.".into())
        }
    }
    Ok(dir)
}

fn report(folder:&Path,ticket:&str)->Result<Replay,String>{
    let file=folder.join("replay.json");
    let missing="Replay unverified. The game must support the pilot jump replay protocol.";
    if !file.symlink_metadata().is_ok_and(|m|m.is_file()&&sources::regular(&m)&&m.len()<=4096){return Err(missing.into())}
    let replay:Replay=serde_json::from_slice(&fs::read(file).map_err(|_|missing)?).map_err(|_|missing)?;
    if replay.ticket!=ticket||replay.jump!=40||replay.landing<=replay.jump||replay.landing>180||!replay.cleared{
        return Err("The replay did not confirm a jump on tick 40, clearance and landing in the same attempt.".into());
    }
    Ok(replay)
}

fn player(exe:&Path,dir:&Path)->Command{
    let mut cmd=Command::new(exe);
    crate::spawn::hide_window_async(&mut cmd);
    cmd.current_dir(dir).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    cmd
}
async fn run(mut command:Command,seconds:u64,failure:&str)->Result<(),String>{
    let (mut child,_tree)=process_tree::spawn(&mut command)?;
    let result=tokio::time::timeout(Duration::from_secs(seconds),child.wait()).await
        .map_err(|_|format!("Godot timed out after {seconds}s. {failure}"))?.map_err(|e|e.to_string())?;
    if !result.success(){return Err(failure.into())}
    Ok(())
}

#[tauri::command]
pub(crate) async fn godot_pilot(store:tauri::State<'_,Store>,running:tauri::State<'_,Running>,
    hub:tauri::State<'_,crate::jobs::Hub>,project_id:i64,action:String,preset:Option<String>)->Result<Status,String>{
    let root=PathBuf::from(store.project(project_id)?.path);
    if !root.is_absolute()||!root.is_dir()||root.parent().is_none(){return Err("Choose the game folder.".into())}
    let lock=if action!="status"{Some(running.reserve(&root)?)}else{None};
    if let Some(guard)=&lock {
        hub.with_idle_project(guard.path(),||if action=="create"{create(&root)}else{Ok(())})?;
    }
    execute(root,action,preset).await
}

async fn execute(root:PathBuf,action:String,preset:Option<String>)->Result<Status,String>{
    let game=scene(&root);
    let program=editor();
    let has_presets=sources::resolve(&root,"export_presets.cfg").is_ok();
    let default_preset=if !has_presets{None}else if cfg!(windows){Some("Windows Desktop")}
        else if cfg!(target_os="linux"){Some("Linux")}else{None};
    let mut status=Status{installed:program.is_some(),scene:game.as_ref().ok().cloned(),empty:empty(&root),
        preset:default_preset,result:None,output:None,message:game.err().unwrap_or_default()};
    if action=="status"||action=="create"{return Ok(status)}
    if status.scene.is_none(){return Err(status.message)}
    let editor=program.ok_or("Set ULTRA_GODOT to the Godot 4 editor executable and restart Studio.")?;
    if action=="play"{
        let mut child=player(&editor,&root).args(["--path","."]).spawn().map_err(|e|e.to_string())?;
        tauri::async_runtime::spawn(async move{let _=child.wait().await;});
        status.message="Started Godot with the project’s main scene. Check the game window.".into();
        return Ok(status)
    }
    if !matches!(action.as_str(),"replay"|"export"|"export_replay"){return Err("Choose a Godot pilot action.".into())}
    let ticket=format!("{:016x}",getrandom::u64().map_err(|_|"Couldn’t create a replay ID.")?);
    let mut command;
    let dir;
    if action=="replay" {
        dir=output_folder(&root,&ticket)?;
        command=player(&editor,&root);
        command.args(["--path","."]);
    }else{
        let preset=preset.as_deref().or(default_preset).filter(|p|!p.trim().is_empty()&&!p.starts_with('-')&&p.len()<=100&&!p.chars().any(char::is_control))
            .ok_or("Enter the name of your Godot desktop export preset.")?;
        if default_preset.is_none(){return Err("Supply export_presets.cfg for Windows or Linux desktop.".into())}
        dir=output_folder(&root,&ticket)?;
        let name=if cfg!(windows){"Jump.exe"}else{"Jump.x86_64"};
        let file=dir.join(name);
        let relative=format!("Builds/Godot/{ticket}/{name}");
        let mut export=player(&editor,&root);
        export.args(["--headless","--path",".","--export-debug",preset,&relative]);
        run(export,180,"Check the export preset and matching Godot export templates.").await?;
        if !file.symlink_metadata().is_ok_and(|m|m.is_file()&&sources::regular(&m)&&m.len()>0){
            return Err("Godot finished without a desktop player. Check export templates.".into())
        }
        status.output=Some(relative);
        status.message="Export created. Keep this folder’s player and data files together.".into();
        if action=="export"{return Ok(status)}
        command=player(&file,&dir);
    }
    let target=if action=="replay"{"scene"}else{"export"};
    command.args(["--headless","--fixed-fps","60","--","--studio-replay",&ticket,target]);
    run(command,25,"Jump replay failed. Check the main scene and replay script.").await?;
    status.result=Some(report(&dir,&ticket)?);
    status.message=if action=="replay"{"Main scene replay passed."}else{"Exported player replay passed."}.into();
    Ok(status)
}

#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn pilot_requires_a_root_and_safe_main_scene_and_preserves_existing_projects(){
        let root=std::env::temp_dir().join(format!("studio-godot-{:016x}",getrandom::u64().unwrap()));
        fs::create_dir(&root).unwrap();
        fs::write(root.join("other.tscn"),"[gd_scene uid=\"uid://demo\"]").unwrap();
        assert_ne!(crate::jobs::inspect(&root).engine,"Godot");
        assert!(create(&root).is_err());
        fs::remove_file(root.join("other.tscn")).unwrap();
        create(&root).unwrap();
        assert_eq!(crate::jobs::inspect(&root).engine,"Godot");
        assert_eq!(scene(&root).unwrap(),"Main.tscn");
        assert!(create(&root).is_err());
        let project=root.join("project.godot");
        fs::write(&project,"[application]\nrun/main_scene=\"res://../outside.tscn\"").unwrap();
        assert!(scene(&root).is_err());
        fs::write(&project,"[application]\nrun/main_scene=\"uid://demo\"").unwrap();
        fs::write(root.join("Main.tscn"),"[gd_scene uid=\"uid://demo\"]").unwrap();
        assert_eq!(scene(&root).unwrap(),"Main.tscn");
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn replay_needs_a_fresh_matching_attempt_and_input_then_landing(){
        let root=std::env::temp_dir().join(format!("studio-godot-{:016x}",getrandom::u64().unwrap()));
        fs::create_dir(&root).unwrap();
        let folder=output_folder(&root,"abc").unwrap();
        assert!(output_folder(&root,"abc").is_err());
        assert!(report(&folder,"abc").is_err());
        for (ticket,jump,landing,cleared,expected) in [
            ("old",40,82,true,false),("abc",40,82,false,false),("abc",40,40,true,false),
            ("abc",0,42,true,false),("abc",40,82,true,true)
        ]{
            let proof=serde_json::json!({"ticket":ticket,"jump":jump,"landing":landing,"cleared":cleared});
            fs::write(folder.join("replay.json"),proof.to_string()).unwrap();
            assert_eq!(report(&folder,"abc").is_ok(),expected);
        }
        fs::remove_dir_all(root).unwrap();
    }

    #[tokio::test]
    #[ignore = "requires a Godot 4 editor and matching desktop export templates"]
    async fn installed_editor_round_trip(){
        let root=std::env::temp_dir().join(format!("studio-godot-{:016x}",getrandom::u64().unwrap()));
        fs::create_dir(&root).unwrap();
        create(&root).unwrap();
        let before=execute(root.clone(),"replay".into(),None).await.unwrap().result.unwrap();
        assert_eq!(before.landing-before.jump,42);
        let script=root.join("Main.gd");
        let change=fs::read_to_string(&script).unwrap().replace("AIR_TICKS := 42","AIR_TICKS := 48");
        fs::write(&script,change).unwrap();
        let exported=execute(root.clone(),"export_replay".into(),None).await.unwrap();
        let after=exported.result.unwrap();
        assert!(root.join(exported.output.unwrap()).is_file());
        assert_eq!(after.landing-after.jump,48);
        fs::remove_dir_all(root).unwrap();
    }
}
