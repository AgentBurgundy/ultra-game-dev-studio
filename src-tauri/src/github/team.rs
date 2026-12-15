//! Offline team handoff. Nothing here signs in, executes project scripts or
//! changes Git state. Publishing is a separate decision by the creator.
use crate::{jobs, sources, store::{Project,Store}, workspace};
use serde::{Serialize,Deserialize};
use std::{collections::VecDeque,fs,io::{Read,Write},path::{Path,PathBuf}};

pub(crate) mod review;
pub(crate) mod reservations;
pub(crate) mod preflight;
#[cfg(test)] mod tests;

const BRIEF:&str="StudioBrief.json";
const LIMIT:u64=32*1024;
type Result<T> = std::result::Result<T,String>;
fn folder(root:&Path)->Result<()> {
    if !root.is_absolute() || root.parent().is_none() ||
        !root.symlink_metadata().is_ok_and(|m|m.is_dir() && sources::regular(&m)) {
        return Err("Choose an available game folder without symbolic links.".into())
    }
    Ok(())
}
fn path_ok(rel:&str)->bool{
    !rel.is_empty() && rel.len()<=512 && !rel.chars().any(|c| c.is_control() || "<>:\"|?*\\\x60".contains(c)) &&
    !rel.split('/').next().unwrap().eq_ignore_ascii_case("StudioInputs") &&
    rel.split('/').all(|part| !part.is_empty() && sources::eligible(part))
}
fn binary(rel:&str)->bool{
    path_ok(rel) && matches!(workspace::kind(Path::new(rel)),Some("Model"|"Image"|"Audio"|"GLB"|"Unreal asset"|"Scene"|"Animation"))
}
fn file_text(path:&Path)->Result<Option<String>> {
    let issue="StudioBrief.json must be a regular UTF-8 file up to 32 KB.";
    match path.symlink_metadata() {
        Err(e) if e.kind()==std::io::ErrorKind::NotFound=>return Ok(None),
        Ok(m) if m.is_file()&&sources::regular(&m)&&m.len()<=LIMIT=>{},
        _=>return Err(issue.into())
    }
    let mut text=String::new();
    fs::File::open(path).and_then(|f|f.take(LIMIT+1).read_to_string(&mut text)).map_err(|_|issue)?;
    if text.len() as u64>LIMIT{return Err(issue.into())}
    Ok(Some(text))
}

#[derive(Serialize,Debug,PartialEq)]
pub(crate) struct Candidate {folder:String, engine:&'static str, marker:String}
#[derive(Serialize,Default)]
pub(crate) struct Checkout {
    roots:Vec<Candidate>, partial:bool, assets:Vec<String>, files:Vec<String>,
    branch:Option<String>, conflicts:Vec<String>, missing:Vec<String>, pointers:Vec<String>,
    issues:Vec<String>, brief:Option<String>,
}
fn find_roots(root:&Path,out:&mut Checkout){
    let mut dirs=VecDeque::from([(root.to_owned(),String::new(),0)]);
    let mut budget=12000;
    let mut visited=0;
    while let Some((dir,rel,depth))=dirs.pop_front(){
        visited+=1;
        if visited>600||out.roots.len()>=50 {out.partial=true;break}
        let Ok(entries)=dir.read_dir() else {out.partial=true;continue};
        let mut add=|engine,marker:&str|{
            if !out.roots.iter().any(|c|c.folder==rel&&c.engine==engine) && out.roots.len()<50 {
                out.roots.push(Candidate{folder:rel.clone(),engine,marker:marker.into()})
            }
        };
        if let Some(marker)=["ProjectSettings/ProjectVersion.txt","ProjectSettings/ProjectSettings.asset"].into_iter().find(|m|sources::resolve(&dir,m).is_ok()){
            add("Unity",marker);
        } else if dir.join("Assets").symlink_metadata().is_ok_and(|m|m.is_dir()&&sources::regular(&m)) &&
            sources::resolve(&dir,"Packages/manifest.json").is_ok() {
            add("Unity","Assets + Packages/manifest.json");
        }
        for entry in entries.flatten(){
            if budget==0{out.partial=true;return}
            budget-=1;
            let Some(name)=entry.file_name().to_str().map(str::to_owned) else{continue};
            if !path_ok(&name)||name.contains('/') {continue}
            let Ok(meta)=entry.path().symlink_metadata() else{continue};
            if !sources::regular(&meta){continue}
            let lower=name.to_lowercase();
            if meta.is_dir() {
                if matches!(lower.as_str(),"assets"|"content"|"packages"|"projectsettings"|"saved"|"plugins"|"art"|"playtests"|"engine"|"cache"){continue}
                if depth<5 {
                    dirs.push_back((entry.path(),if rel.is_empty(){name}else{format!("{rel}/{name}")},depth+1));
                } else {out.partial=true}
            } else if meta.is_file() {
                if lower.ends_with(".uproject"){add("Unreal",&name)}
                else if lower.ends_with(".project.json")||lower.ends_with(".rbxlx")||lower.ends_with(".rbxl")||lower=="wally.toml"{add("Roblox",&name)}
                else if lower=="package.json" && meta.len()<=512000 {
                    let mut bytes=Vec::new();
                    if fs::File::open(entry.path()).and_then(|f|f.take(512001).read_to_end(&mut bytes)).is_ok() {
                        if let Ok(data)=serde_json::from_slice::<serde_json::Value>(&bytes) {
                            if ["dependencies","devDependencies"].iter().any(|k|data[k].get("three").is_some()){add("three.js",&name)}
                        }
                    }
                }
            }
        }
    }
    out.roots.sort_by(|a,b|(&a.folder,a.engine).cmp(&(&b.folder,b.engine)));
}
fn scan(root:&Path)->Result<Checkout>{
    folder(root)?;
    let mut out=Checkout::default();
    find_roots(root,&mut out);
    match file_text(&root.join(BRIEF)) {
        Ok(text)=>out.brief=text,
        Err(issue)=>out.issues.push(issue)
    }
    let (files,partial)=sources::scan(root)?;
    out.partial|=partial;
    for (rel,size,_) in files {
        if binary(&rel){
            if (75..=1024).contains(&size) && preflight::pointer(root,&rel) {
                out.pointers.push(rel.clone());
            }
            out.assets.push(rel.clone());
            out.files.push(rel)
        }else if sources::source(Path::new(&rel)) && path_ok(&rel){
            out.files.push(rel)
        }
    }
    Ok(out)
}
#[tauri::command]
pub(crate) async fn team_checkout(path:String)->Result<Checkout>{
    let root=PathBuf::from(path);
    let mut out=tokio::task::spawn_blocking({let root=root.clone();move ||scan(&root)}).await.map_err(|_|"Could not scan the game folder.")??;
    if let Err(message)=review::git_check(&root,&mut out).await{out.issues.push(message)}
    Ok(out)
}

// Compare against the revision the user saw. A fresh temporary file avoids
// truncating the original, which could have additional hard links.
fn save_manifest(root:&Path,expected:Option<String>,text:String)->Result<()>{
    folder(root)?;
    let dst=root.join(BRIEF);
    if text.len() as u64>LIMIT || manifest_id(&text).is_none(){return Err("Invalid Studio brief.".into())}
    let tmp=root.join(format!(".studio-{:016x}.tmp",getrandom::u64().map_err(|_|"Could not prepare a temporary file.")?));
    let mut f=fs::File::create_new(&tmp).map_err(|_|"Could not write a temporary file in this project.")?;
    let result=(||{
        f.write_all(text.as_bytes()).and_then(|_|f.sync_all()).map_err(|_|"Could not finish saving the brief.")?;
        drop(f);
        if file_text(&dst)?!=expected{return Err("The team brief changed. Refresh and review the latest copy.".into())}
        if expected.is_some(){
            fs::rename(&tmp,&dst).map_err(|_|"Could not replace the team brief. Check the file permissions.")?;
        } else {
            fs::hard_link(&tmp,&dst).map_err(|_|"Could not create StudioBrief.json. Check permissions or refresh the folder.")?;
        }
        Ok(())
    })();
    let _=fs::remove_file(tmp);
    result
}
fn manifest_id(text:&str)->Option<String>{
    let data:serde_json::Value=serde_json::from_str(text).ok()?;
    let id=data.get("id")?.as_str()?;
    (data.get("version")?.as_u64()==Some(1)&&id.len()==36&&id.bytes().all(|b|b.is_ascii_hexdigit()||b==b'-')).then(||id.to_owned())
}
#[tauri::command]
pub(crate) async fn team_manifest(store:tauri::State<'_,Store>,project_id:i64,expected:Option<String>,text:String)->Result<()>{
    let root=PathBuf::from(store.project(project_id)?.path);
    tokio::task::spawn_blocking(move||save_manifest(&root,expected,text)).await.map_err(|_|"Could not save the brief.")?
}

fn relocate(store:&Store,old:Project,folder_name:String,identity:Option<String>,engine:String)->Result<Project>{
    let original=Path::new(&old.path);
    if original.try_exists().unwrap_or(true){return Err("Only missing projects can be reconnected.".into())}
    let root=Path::new(&folder_name);
    folder(root)?;
    let canonical=root.canonicalize().map_err(|_|"Cannot resolve the new folder.")?;
    let id=file_text(&root.join(BRIEF))?.as_deref().and_then(manifest_id);
    let known=matches!(engine.as_str(),"Unity"|"Unreal"|"Roblox"|"three.js");
    let mut check=Checkout::default();
    find_roots(root,&mut check);
    if known && !check.roots.iter().any(|r|r.folder.is_empty() && r.engine==engine) {
        return Err("The selected folder does not contain the saved engine markers.".into())
    }
    if identity.is_some(){
        if identity!=id{return Err("The Studio brief belongs to a different project or is missing.".into())}
    }else if original.file_name()!=root.file_name(){
        return Err("Without a saved brief ID, choose the original folder name on the new drive.".into())
    }
    if store.list_projects()?.into_iter().any(|p|p.id!=old.id && Path::new(&p.path).canonicalize().ok().as_ref()==Some(&canonical)){
        return Err("That folder is already open as a different project.".into())
    }
    let db=store.conn.lock().map_err(|_|"Project storage is unavailable.")?;
    let count=db.execute("UPDATE projects SET path=?1 WHERE id=?2 AND path=?3",rusqlite::params![folder_name,old.id,old.path]).map_err(|_|"Could not save the new location.")?;
    if count!=1{return Err("The project changed. Refresh the list and try again.".into())}
    Ok(Project{path:folder_name,..old})
}
#[tauri::command]
pub(crate) async fn team_move(store:tauri::State<'_,Store>,hub:tauri::State<'_,jobs::Hub>,
    checks:tauri::State<'_,crate::verify::Running>,providers:tauri::State<'_,crate::acp::Providers>,
    project_id:i64,previous:String,path:String,identity:Option<String>,engine:String)->Result<Project>{
    let old=store.project(project_id)?;
    if old.path!=previous{return Err("The project moved again. Refresh the list.".into())}
    if !crate::chat_sessions(providers,project_id).await?.is_empty(){
        return Err("Disconnect this project's open chats before changing its folder.".into())
    }
    if hub.list(&store,project_id)?.iter().any(|j|j.ended.is_none()&&j.status!="interrupted")||
        checks.includes(Path::new(&old.path))||checks.includes(Path::new(&path)){
        return Err("Wait for this project's tasks and playtests to stop before moving it.".into())
    }
    relocate(&store,old,path,identity,engine)
}
