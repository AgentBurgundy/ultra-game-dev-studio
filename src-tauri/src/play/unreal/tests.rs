use super::*;
use std::time::Duration;

struct Game(PathBuf);
impl Game {
    fn new()->Self{
        let root=std::env::temp_dir().join(format!("studio-package-{:016x}",getrandom::u64().unwrap()));
        fs::create_dir(&root).unwrap();
        write(&root.join("Sky.uproject"),br#"{"FileVersion":3,"EngineAssociation":"5.9"}"#,1);
        Game(root)
    }
}
impl Drop for Game{
    fn drop(&mut self){
        assert_eq!(self.0.parent(),Some(std::env::temp_dir().as_path()));
        fs::remove_dir_all(&self.0).unwrap();
    }
}
const EPOCH:u64=1_600_000_000;
fn write(path:&Path,bytes:&[u8],at:u64){
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path,bytes).unwrap();
    fs::File::options().write(true).open(path).unwrap()
       .set_modified(SystemTime::UNIX_EPOCH+Duration::from_secs(EPOCH+at)).unwrap();
}
fn binary(path:&Path,at:u64){
    // Format-only fixtures. Never launch these.
    let mut data=[0;4096];
    #[cfg(windows)]{
        data[..2].copy_from_slice(b"MZ");
        data[60]=128;
        data[128..134].copy_from_slice(b"PE\0\0\x64\x86");
        data[150]=2;
        data[152..154].copy_from_slice(&[11,2]);
    }
    #[cfg(target_os="linux")]{
        data[..6].copy_from_slice(b"\x7fELF\x02\x01");
        data[16]=3;
        data[18]=if cfg!(target_arch="aarch64"){183}else{62};
    }
    #[cfg(target_os="macos")]{
        data[..4].copy_from_slice(b"\xcf\xfa\xed\xfe");
        data[12]=2;
    }
    write(path,&data,at);
    #[cfg(unix)]{
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(path,fs::Permissions::from_mode(0o755)).unwrap();
    }
}
fn archive(dir:&Path,at:u64)->(PathBuf,PathBuf){
    #[cfg(windows)]
    let runtime=dir.join("Sky/Binaries/Win64/Sky-Win64-Shipping.exe");
    #[cfg(target_os="linux")]
    let runtime=dir.join("Sky/Binaries/Linux/Sky-Linux-Shipping");
    #[cfg(target_os="macos")]
    let runtime=dir.join("Sky.app/Contents/MacOS/Sky-Mac-Shipping");
    #[cfg(target_os="macos")]
    write(&dir.join("Sky.app/Contents/Info.plist"),b"plist",at);
    #[cfg(target_os="macos")]
    let dir=&dir.join("Sky.app/Contents/UE");
    binary(&runtime,at);
    let pak=dir.join("Sky/Content/Paks/Sky.pak");
    let mut data=[0;128];
    data[56..60].copy_from_slice(&[0xe1,0x12,0x6f,0x5a]);
    write(&pak,&data,at);
    (runtime,pak)
}

#[test]
fn pending_verification_cannot_publish_a_cancelled_or_failed_cook(){
    let game=Game::new();
    let root=&game.0;
    let name="Studio-0123456789abcdef";
    let pending=root.join("Builds").join(format!(".{name}"));
    let published=root.join("Builds").join(name);
    let previous="Builds/Previous/Windows";
    archive(&root.join(previous),2);
    let (_,pak)=archive(&pending.join("Windows"),4);
    let before=verified_unreal_build(root,None,None).unwrap();
    assert_eq!(before.archive.as_deref(),Some(previous));
    assert!(verified_unreal_build(root,Some("Builds/.Studio-0123456789abcdef"),None).is_err());
    assert!(verify_pending_archive(root,"Studio-../../Previous").is_err());
    // Cancellation can drop the receiver while the hash worker finishes.
    drop(verify_pending_archive(root,name).unwrap());
    assert!(!published.exists());
    assert_eq!(verified_unreal_build(root,None,None).unwrap(),before);
    fs::remove_file(&pak).unwrap();
    assert!(verify_pending_archive(root,name).is_err());
    assert_eq!(verified_unreal_build(root,None,None).unwrap(),before);
    archive(&pending.join("Windows"),6);
    let receipt=verify_pending_archive(root,name).unwrap();
    fs::rename(&pending,&published).unwrap();
    assert_eq!(receipt,verified_unreal_build(root,None,None).unwrap());
    assert_eq!(receipt.archive.as_deref(),Some("Builds/Studio-0123456789abcdef/Windows"));
}

#[test]
fn custom_archives_are_selectable_and_sorted_by_cook_not_launcher(){
    let game=Game::new();
    let root=&game.0;
    let older="Builds/Demo/Windows";
    let newer="Builds/DemoOther/Windows";
    let staged="Saved/StagedBuilds/Windows";
    archive(&root.join(staged),6);
    archive(&root.join("Builds/.Studio-pending/Windows"),8);
    archive(&root.join(older),2);
    archive(&root.join(newer),3);
    #[cfg(windows)]
    binary(&root.join(older).join("Sky.exe"),100);
    let auto=discover(root,None).unwrap().unwrap();
    assert_eq!(auto.archives,[newer,older,staged]);
    assert_eq!(verified_unreal_build(root,Some(staged),None).unwrap().assets_at,Some(EPOCH+6));
    assert_eq!(auto.archive.as_deref(),Some(newer));
    assert_eq!(auto.build_id,None);
    let chosen=verified_unreal_build(root,Some("Builds/Demo"),None).unwrap();
    assert_eq!(chosen.archive.as_deref(),Some(older));
    assert!(chosen.path.starts_with("Builds/Demo/Windows/"));
    assert_eq!(chosen.kind,KIND);
    assert_eq!(chosen.code_at,Some(EPOCH+2));
    assert_eq!(chosen.assets_at,Some(EPOCH+2));
    assert_eq!(chosen.engine_version.as_deref(),Some("5.9"));
    for bad in ["Builds/De","Builds/Demo/..","../Builds","Builds//Demo","C:/Game","Builds/hidden\\nested","Builds/.Studio-pending/Windows"]{
        assert!(verified_unreal_build(root,Some(bad),None).is_err(),"{bad}");
    }
    assert_eq!(discover(root,Some("Builds/Missing")).unwrap().unwrap().kind,"Unreal project");
}

#[test]
fn tester_zip_contains_only_the_selected_runtime_and_review_files(){
    let game=Game::new();
    let archive_name="Builds/Demo";
    let dir=game.0.join(archive_name);
    let (runtime,pak)=archive(&dir,4);
    write(&runtime.with_file_name("private.cpp"),b"source",4);
    write(&pak.with_file_name("private.txt"),b"test",4);
    write(&dir.join("StudioInputs/secret.dll"),b"test",4);
    write(&dir.join("Saved/Chats/secret.txt"),b"test",4);
    #[cfg(windows)]
    {
        fs::remove_file(runtime).unwrap();
        binary(&dir.join("Engine/Binaries/Win64/UnrealGame.exe"),1);
        assert!(verified_unreal_build(&game.0,None,None).is_err());
        binary(&dir.join("Sky.exe"),4);
    }
    super::super::share::check_export(&game.0,archive_name);
}

#[test]
fn stubs_missing_runtime_and_incomplete_cooks_never_qualify(){
    let game=Game::new();
    let root=&game.0;
    let dir=root.join("Builds/Stable");
    let (runtime,pak)=archive(&dir,4);
    let missing=||{
        assert_eq!(discover(root,None).unwrap().unwrap().kind,"Unreal project");
        assert!(verified_unreal_build(root,None,None).is_err());
    };
    #[cfg(windows)]
    binary(&dir.join("Sky.exe"),4);
    fs::remove_file(&runtime).unwrap();
    missing();
    write(&runtime,&[1;4096],4);
    missing();
    binary(&runtime,4);
    write(&pak,&[1;128],4);
    missing();
    fs::remove_file(&pak).unwrap();
    let mut toc=[0;128];
    toc[..16].copy_from_slice(b"-==--==--==--==-");
    write(&pak.with_extension("utoc"),&toc,4);
    missing();
    write(&pak.with_extension("ucas"),b"data",4);
    missing();
    write(&pak.with_extension("ucas"),&[42;128],4);
    assert_eq!(verified_unreal_build(root,None,None).unwrap().kind,KIND);
    fs::remove_file(pak.with_extension("utoc")).unwrap();
    missing();
}

#[test]
fn same_size_repack_and_dirty_source_change_identity_without_git_or_mtime_changes(){
    let game=Game::new();
    let root=&game.0;
    let source=root.join("Source/Sky/Game.cpp");
    write(&source,b"alpha",1);
    let (runtime,pak)=archive(&root.join("Builds/Demo"),4);
    let target=||verified_unreal_build(root,None,Some(EPOCH+4)).unwrap();
    let first=target();
    assert_eq!(first,target());
    let mut cooked=fs::read(&pak).unwrap();
    cooked[0]=1;
    write(&pak,&cooked,4);
    let next=target();
    assert_ne!(first.build_id,next.build_id);
    assert_ne!(first.content_id,next.content_id);
    assert_eq!(first.code_id,next.code_id);
    write(&source,b"bravo",1);
    let edit=target();
    assert_ne!(edit.source_id,next.source_id);
    assert_ne!(edit.build_id,next.build_id);
    let mut code=fs::read(&runtime).unwrap();
    code[4000]=1;
    write(&runtime,&code,4);
    assert_ne!(target().code_id,edit.code_id);
    let stream=pak.parent().unwrap().parent().unwrap().join("Motion/Run.rcmotion");
    write(&stream,b"start",4);
    let before=target();
    write(&stream,b"other",4);
    let after=target();
    assert_ne!(before.content_id,after.content_id);
    assert_eq!(before.code_id,after.code_id);
    let library=stream.parent().unwrap().parent().unwrap().parent().unwrap().join("Binaries/Plugin.dll");
    write(&library,b"one",4);
    let initial=target();
    write(&library,b"two",4);
    assert_ne!(initial.code_id,target().code_id);
}

#[test]
fn archived_player_survives_source_edits_but_never_counts_as_a_current_package(){
    let game=Game::new();
    let root=&game.0;
    let (_,pak)=archive(&root.join("Builds/Original"),4);
    let current=verified_unreal_build(root,None,None).unwrap();
    let receipt=serde_json::to_value(&current).unwrap();
    write(&root.join("Source/Sky/Main.cpp"),b"new implementation",6);
    assert!(verified_unreal_build(root,None,None).is_err());
    let saved=saved_player(root,&receipt).unwrap();
    assert_eq!(saved.content_id,current.content_id);
    assert!(saved.build_id.is_none());
    let mut bytes=fs::read(&pak).unwrap();
    bytes[0]^=1;
    write(&pak,&bytes,4);
    assert!(saved_player(root,&receipt).is_err());
}

#[test]
fn stale_output_cannot_prove_new_integration(){
    let game=Game::new();
    let root=&game.0;
    let dir=root.join("Builds/Release");
    archive(&dir,3);
    assert!(verified_unreal_build(root,None,Some(EPOCH+4)).unwrap_err().contains("integration"));
    write(&root.join("Saved/Logs/Game.log"),b"later",10);
    write(&root.join("Source/Sky/Tests/Spec.cpp"),b"tests",10);
    assert!(verified_unreal_build(root,None,None).is_ok());
    write(&root.join("Content/Maps/Main.umap"),b"new",4);
    assert!(verified_unreal_build(root,None,None).unwrap_err().contains("Main.umap"));
    archive(&dir,5);
    write(&root.join("Source/Sky/Movement.cpp"),b"new",6);
    assert!(verified_unreal_build(root,None,None).unwrap_err().contains("Movement.cpp"));
    archive(&dir,7);
    assert!(verified_unreal_build(root,None,Some(EPOCH+7)).is_ok());
}

#[test]
fn no_external_archive_or_linked_content(){
    let game=Game::new();
    let external=Game::new();
    let root=&game.0;
    let output=external.0.join("Release");
    archive(&output,3);
    fs::create_dir(root.join("Builds")).unwrap();
    let link=root.join("Builds/Demo");
    #[cfg(unix)]
    std::os::unix::fs::symlink(&output,&link).unwrap();
    #[cfg(windows)]
    if let Err(e)=std::os::windows::fs::symlink_dir(&output,&link){
        if e.raw_os_error()==Some(1314){return}
        panic!("{e}");
    }
    assert!(verified_unreal_build(root,Some("Builds/Demo"),None).is_err());
    assert_eq!(discover(root,None).unwrap().unwrap().kind,"Unreal project");
    let (_,pak)=archive(&root.join("Builds/Local"),3);
    let linked=pak.parent().unwrap();
    fs::remove_file(&pak).unwrap();
    fs::remove_dir(linked).unwrap();
    let other=archive(&output,3).1;
    #[cfg(unix)]
    std::os::unix::fs::symlink(other.parent().unwrap(),linked).unwrap();
    #[cfg(windows)]
    std::os::windows::fs::symlink_dir(other.parent().unwrap(),linked).unwrap();
    assert!(verified_unreal_build(root,None,None).is_err());
}
