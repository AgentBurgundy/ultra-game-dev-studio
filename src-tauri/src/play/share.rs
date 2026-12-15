//! Local tester handoff. Preview and export both walk the verified archive.
//! No renderer-provided file lists, destination paths or shell commands.
use super::{real_folder,unreal::manifest::{inventory,Item},verified_unreal_build};
use crate::{sources,store::Store,verify::Running};
use serde::Serialize;
use sha2::{Digest,Sha256};
use std::{fs,io::{self,Read,Write},path::{Path,PathBuf},time::SystemTime};
use zip::{write::SimpleFileOptions,CompressionMethod,ZipWriter};

const CHANGED:&str="The game changed after preview. Review its files again before exporting.";
const LIMIT:&str="The tester package exceeds 64 GiB or the archive scan limit. Choose a smaller game build.";
const UNSAFE:&str="This build contains linked or unsafe paths. Archive ordinary runtime files and try again.";
const SAVE:&str="Could not finish the tester ZIP. Check free space and permissions in Playtests/Packages.";

#[derive(Serialize)]
pub(crate) struct Preview {
    build_id:String,
    token:String,
    kind:&'static str,
    launch:String,
    files:Vec<Item>,
    bytes:u64,
    excluded:usize,
}

#[derive(Serialize)]
pub(crate) struct Saved {path:String,sha256:String}

fn hex(hash:Sha256)->String{
    hash.finalize().iter().map(|b|format!("{b:02x}")).collect()
}

fn preview(root:&Path,archive:&str)->Result<Preview,String>{
    let target=verified_unreal_build(root,Some(archive),None)?;
    if target.archive.as_deref()!=Some(archive){return Err(CHANGED.into())}
    let project=crate::unreal::descriptor(root)?;
    let game=project.file_stem().and_then(|s|s.to_str()).ok_or(CHANGED)?;
    let launch=target.path.strip_prefix(&format!("{archive}/")).ok_or(CHANGED)?.to_owned();
    let base=root.join(archive);
    let program=target.runtime.as_deref().and_then(|p|p.strip_prefix(&base).ok()).and_then(|p|p.to_str())
        .ok_or(CHANGED)?.replace('\\',"/");
    let (files,excluded)=inventory(&base,game,&launch,&program)?;
    let build_id=target.build_id.ok_or(CHANGED)?;
    let mut hash=Sha256::new();
    hash.update(&build_id);
    let mut bytes=0u64;
    for item in &files{
        bytes=bytes.checked_add(item.bytes).ok_or(LIMIT)?;
        if bytes>64*1024*1024*1024u64{return Err(LIMIT.into())}
        hash.update((item.path.len() as u64).to_le_bytes());
        hash.update(&item.path);
        hash.update(item.bytes.to_le_bytes());
        hash.update(item.modified.duration_since(SystemTime::UNIX_EPOCH).map_err(|_|CHANGED)?.as_nanos().to_le_bytes());
        hash.update([item.executable as u8]);
    }
    Ok(Preview{build_id,token:hex(hash),kind:target.kind,launch,files,bytes,excluded})
}

#[tauri::command]
pub(crate) async fn preview_tester_package(store:tauri::State<'_,Store>,project_id:i64,archive:String)->Result<Preview,String>{
    let root=store.project(project_id)?.path;
    tokio::task::spawn_blocking(move||preview(Path::new(&root),&archive)).await.map_err(|_|CHANGED)?
}

// feedbackForm is a local, standalone page. Allow only the shipped template
// with our own verified ID filled in, never arbitrary HTML from the renderer.
fn approved_form(form:&str,build:&str)->bool{
    // SHA-256 of ui/src/playerFeedback.ts feedbackForm('0'.repeat(64)).
    const APPROVED:&str="0661a8a5c1c5021fc1bf79c364b8cf0168007e754382fde29327d57cd688d944";
    if form.len()>16384||build.len()!=64||!form.contains(build){return false}
    hex(Sha256::new().chain_update(form.replace(build,&"0".repeat(64))))==APPROVED
}

fn readme(p:&Preview,controls:&str,gaps:&str)->String{
    format!("Playtest for {}\nBuild {}\n\nExtract the entire ZIP before playing. Keep all folders together.\nOpen Game/{}\n\nControls and retry\n{}\n\nKnown gaps\n{}\n\nAfter playing, open Feedback.html in your browser. Save one feedback file per attempt and return it to the developer. The form works offline.\n\nSHA256SUMS.txt lists the checksums of the included files.\n",
        p.kind,p.build_id,p.launch,controls.trim(),gaps.trim())
}

fn options(exec:bool,len:u64)->SimpleFileOptions{
    SimpleFileOptions::default().compression_method(CompressionMethod::Stored)
        .large_file(len>=u32::MAX as u64).unix_permissions(if exec{0o755}else{0o644})
}
fn zip_files(base:&Path,package:&Preview,info:&str,form:&str,file:fs::File)->Result<(),String>{
    let mut writer=ZipWriter::new(file);
    let mut sums=String::new();
    let mut buffer=vec![0;1024*1024];
    let canonical=base.canonicalize().map_err(|_|CHANGED)?;
    for item in &package.files{
        let mut current=base.to_owned();
        for part in item.path.split('/'){
            current.push(part);
            if !sources::regular(&current.symlink_metadata().map_err(|_|CHANGED)?){return Err(UNSAFE.into())}
        }
        if !current.canonicalize().map_err(|_|CHANGED)?.starts_with(&canonical){return Err(UNSAFE.into())}
        let mut input=fs::File::open(current).map_err(|_|CHANGED)?;
        let m=input.metadata().map_err(|_|CHANGED)?;
        if !m.is_file()||m.len()!=item.bytes||m.modified().ok()!=Some(item.modified){return Err(CHANGED.into())}
        let path=format!("Game/{}",item.path);
        writer.start_file(&path,options(item.executable,item.bytes)).map_err(|_|SAVE)?;
        let mut digest=Sha256::new();
        let mut left=item.bytes;
        while left>0{
            let n=input.read(&mut buffer).map_err(|_|CHANGED)?;
            if n==0||n as u64>left{return Err(CHANGED.into())}
            writer.write_all(&buffer[..n]).map_err(|_|SAVE)?;
            digest.update(&buffer[..n]);
            left-=n as u64;
        }
        if input.metadata().and_then(|m|m.modified()).ok()!=Some(item.modified){return Err(CHANGED.into())}
        sums.push_str(&format!("{}  {path}\n",hex(digest)));
    }
    for (name,text) in [("README.txt",info),("Feedback.html",form)]{
        writer.start_file(name,options(false,text.len() as u64)).map_err(|_|SAVE)?;
        writer.write_all(text.as_bytes()).map_err(|_|SAVE)?;
        sums.push_str(&format!("{}  {name}\n",hex(Sha256::new().chain_update(text))));
    }
    writer.start_file("SHA256SUMS.txt",options(false,sums.len() as u64)).map_err(|_|SAVE)?;
    writer.write_all(sums.as_bytes()).map_err(|_|SAVE)?;
    writer.finish().map_err(|_|SAVE)?.sync_all().map_err(|_|SAVE.into())
}

fn checksum(path:&Path)->Result<String,String>{
    let mut file=fs::File::open(path).map_err(|_|SAVE)?;
    let mut hash=Sha256::new();
    let mut buffer=vec![0;1024*1024];
    loop{
        let n=file.read(&mut buffer).map_err(|_|SAVE)?;
        if n==0{return Ok(hex(hash))}
        hash.update(&buffer[..n]);
    }
}

fn export(root:&Path,archive:&str,token:&str,controls:&str,gaps:&str,form:&str)->Result<Saved,String>{
    if [controls,gaps].iter().any(|s|s.trim().is_empty()||s.len()>4096||s.contains('\0')){
        return Err("Enter short playing instructions and any known gaps for the tester.".into())
    }
    let package=preview(root,archive)?;
    if token!=package.token{return Err(CHANGED.into())}
    if !approved_form(form,&package.build_id){return Err("The feedback page does not match this build. Reopen the package preview.".into())}
    let info=readme(&package,controls,gaps);
    let mut dir=root.to_owned();
    for part in ["Playtests","Packages"]{
        dir.push(part);
        if let Err(e)=fs::create_dir(&dir){if e.kind()!=io::ErrorKind::AlreadyExists{return Err(SAVE.into())}}
        if !real_folder(&dir){return Err(UNSAFE.into())}
    }
    let nonce=getrandom::u64().map_err(|_|SAVE)?;
    let stem=format!("Tester-{}-{}-{nonce:016x}",package.kind,&package.build_id[..12]);
    let staging=dir.join(format!(".{stem}.partial"));
    let output=dir.join(format!("{stem}.zip"));
    let file=fs::File::create_new(&staging).map_err(|_|SAVE)?;
    let result=(||{
        zip_files(&root.join(archive),&package,&info,form,file)?;
        let sha256=checksum(&staging)?;
        // No replacement if another file appeared at this name.
        fs::hard_link(&staging,&output).map_err(|_|SAVE)?;
        Ok(Saved{path:format!("Playtests/Packages/{stem}.zip"),sha256})
    })();
    let _=fs::remove_file(staging);
    result
}

#[tauri::command]
pub(crate) async fn export_tester_package(window:tauri::WebviewWindow, store:tauri::State<'_,Store>, checks:tauri::State<'_,Running>,
    project_id:i64,archive:String,token:String,controls:String,gaps:String,form:String)->Result<Saved,String>{
    if window.label()!="main"{return Err("Export from the main Studio window.".into())}
    let root=PathBuf::from(store.project(project_id)?.path);
    let guard=checks.reserve(&root)?;
    tokio::task::spawn_blocking(move||{
        let _guard=guard;
        export(&root,&archive,&token,&controls,&gaps,&form)
    }).await.map_err(|_|SAVE)?
}

#[cfg(test)]
fn form_fixture(id:&str)->String{
    // Verify the native template pin tracks the standalone form. No script
    // execution or generated markup from a game enters the archive.
    let source=include_str!("../../../ui/src/playerFeedback.ts").replace("\r\n","\n");
    let tick=char::from(96);
    let raw=source.split_once(&format!("return {tick}")).unwrap().1.split_once(tick).unwrap().0;
    raw.replace("${tag}", &format!("\"{id}\"")).replace("${schema}","ultra-player-session-v1")
}

#[cfg(test)]
pub(super) fn check_export(root:&Path,archive:&str){
    let p=preview(root,archive).unwrap();
    let form=form_fixture(&p.build_id);
    assert!(approved_form(&form,&p.build_id));
    assert!(!approved_form(&(form.clone()+"<script>"),&p.build_id));
    assert!(export(root,archive,"stale","Move","Pending",&form).is_err());
    let result=export(root,archive,&p.token,"Press R to retry","Check the second map",&form).unwrap();
    let path=root.join(result.path);
    assert_eq!(checksum(&path).unwrap(),result.sha256);
    let mut zip=zip::ZipArchive::new(fs::File::open(path).unwrap()).unwrap();
    assert!(zip.file_names().all(|name|name.is_ok_and(|s|
        !s.contains("private")&&!s.contains("secret")&&!s.contains("Source"))));
    assert_eq!(zip.len(),p.files.len()+3);
    let mut info=String::new();
    zip.by_name("README.txt").unwrap().read_to_string(&mut info).unwrap();
    assert!(info.contains("Press R to retry")&&info.contains("Check the second map")&&info.contains(&p.build_id));
    let mut page=String::new();
    zip.by_name("Feedback.html").unwrap().read_to_string(&mut page).unwrap();
    assert_eq!(page,form);
    let mut sums=String::new();
    zip.by_name("SHA256SUMS.txt").unwrap().read_to_string(&mut sums).unwrap();
    let dest=root.join("unpacked");
    zip.extract(&dest).unwrap();
    assert!(dest.join("Game").join(&p.launch).exists());
    for line in sums.lines(){
        let (expected,name)=line.split_once("  ").unwrap();
        assert_eq!(checksum(&dest.join(name)).unwrap(),expected);
    }
}

#[cfg(windows)]
#[test]
#[ignore="Requires an existing disposable Unreal build under TEMP. Does not launch the game."]
fn verify_tester_zip_from_disposable_archive(){
    let temp=std::env::temp_dir();
    let root=PathBuf::from(std::env::var_os("UGDS_TEST_PROJECT").expect("Set UGDS_TEST_PROJECT to a trusted disposable project."));
    assert_eq!(root.parent(),Some(temp.as_path()));
    let archive=std::env::var("UGDS_TEST_ARCHIVE").expect("Set UGDS_TEST_ARCHIVE to the relative packaged folder.");
    let p=preview(&root,&archive).unwrap();
    let scratch=temp.join(format!("studio-tester-check-{:016x}",getrandom::u64().unwrap()));
    fs::create_dir(&scratch).unwrap();
    let path=scratch.join("Tester.zip");
    let form=form_fixture(&p.build_id);
    assert!(approved_form(&form,&p.build_id));
    zip_files(&root.join(&archive),&p,&readme(&p,"Test","Test"),&form,fs::File::create_new(&path).unwrap()).unwrap();
    let output=scratch.join("extract");
    let mut zip=zip::ZipArchive::new(fs::File::open(&path).unwrap()).unwrap();
    zip.extract(&output).unwrap();
    assert!(output.join("Game").join(&p.launch).is_file());
    let sums=fs::read_to_string(output.join("SHA256SUMS.txt")).unwrap();
    assert_eq!(sums.lines().count(),p.files.len()+2);
    for line in sums.lines(){
        let (hash,file)=line.split_once("  ").unwrap();
        assert_eq!(checksum(&output.join(file)).unwrap(),hash);
    }
    println!("Verified {} runtime files and all extracted checksums. {} bytes.",p.files.len(),p.bytes);
    drop(zip);
    assert_eq!(scratch.parent(),Some(temp.as_path()));
    fs::remove_dir_all(scratch).unwrap();
}
