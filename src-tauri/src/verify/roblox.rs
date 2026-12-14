//! Only load a fresh Rojo output or a copy of one unambiguous local place.
//! Run a fixed inspection script, never a command supplied by a project or agent.
use super::{sources,spawn,process_tree,Command,Path,PathBuf,Stdio};
use std::{fs,io::Write,time::Duration};

pub fn place(root:&Path)->Option<PathBuf>{
    let mut files=root.read_dir().ok()?.flatten().map(|entry|entry.path()).filter(|p|{
        p.extension().is_some_and(|ext|ext.eq_ignore_ascii_case("rbxl")||ext.eq_ignore_ascii_case("rbxlx"))
            &&p.file_name().and_then(|s|s.to_str()).is_some_and(|s|!s.starts_with('.')&&!s.to_ascii_lowercase().contains("autosave"))
            &&p.symlink_metadata().is_ok_and(|m|sources::regular(&m)&&m.is_file()&&m.len()>0)
    });
    let only=files.next()?;
    files.next().is_none().then_some(only)
}

pub fn studio()->Option<PathBuf>{
    #[cfg(windows)]
    {
        let folder=PathBuf::from(std::env::var_os("LOCALAPPDATA")?).join("Roblox/Versions");
        if !folder.is_absolute(){return None}
        folder.read_dir().ok()?.flatten().filter(|e|e.file_name().to_string_lossy().starts_with("version-"))
            .map(|e|e.path().join("RobloxStudioBeta.exe")).filter(|p|p.is_file())
            .max_by_key(|p|p.metadata().and_then(|m|m.modified()).ok())
    }
    #[cfg(target_os="macos")]
    {
        let path=PathBuf::from("/Applications/RobloxStudio.app/Contents/MacOS/RobloxStudio");
        path.is_file().then_some(path)
    }
    #[cfg(not(any(windows,target_os="macos")))]
    None
}
fn smoke_command(exe:&Path,output:&Path,place:&Path)->Command{
    let mut cmd=Command::new(exe);
    #[cfg(target_os="macos")]
    cmd.arg("--background");
    cmd.args(["--task","RunScript","--localPlaceFile"]).arg(place)
        .arg("--runScriptFile").arg(output.join("inspect.luau"))
        .arg("--outputFile").arg(output.join("studio.log")).arg("--quitAfterExecution")
        .current_dir(output).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    spawn::hide_window_async(&mut cmd);
    cmd
}
pub async fn smoke(output:&Path,place:&Path)->Result<(),String>{
    let exe=studio().ok_or("Roblox Studio is unavailable.")?;
    if place.parent()!=Some(output)||!place.symlink_metadata().is_ok_and(|m|m.is_file()&&sources::regular(&m)&&m.len()>0){
        return Err("The local place copy is missing.".into())
    }
    let marker=format!("ULTRA_PLACE_LOADED_{:016x}",getrandom::u64().map_err(|_|"Cannot prepare a unique check.")?);
    // RunScript executes after loading in edit mode. game:IsLoaded() is
    // false here even when the local place and its objects are available.
    // Only interpolate the two fixed scratch filenames, never a project path.
    let name=match place.file_name().and_then(|n|n.to_str()){
        Some("game.rbxl")=>"game.rbxl",
        Some("game.rbxlx")=>"game.rbxlx",
        _=>return Err("Unexpected local place filename.".into())
    };
    let script=format!("assert(game.Name == '{name}')\nassert(game:GetService('RunService'):IsEdit())\nassert(game:FindFirstChildOfClass('Workspace'))\nprint('{marker}')\n");
    let log=output.join("studio.log");
    if !log.symlink_metadata().is_err_and(|e|e.kind()==std::io::ErrorKind::NotFound){
        return Err("Expected a fresh Roblox Studio output file.".into())
    }
    fs::File::create_new(output.join("inspect.luau")).and_then(|mut f|f.write_all(script.as_bytes()))
        .map_err(|_|"Could not prepare the local check.")?;
    let (mut child,tree)=process_tree::spawn(&mut smoke_command(&exe,output,place))?;
    // Some Studio sessions print the marker but stall during --quitAfterExecution.
    // Give the disposable process a short shutdown window once loading is proven.
    let result=wait_for_exit(&mut child,&log,&marker,Duration::from_secs(180),Duration::from_secs(20)).await;
    drop(tree);
    let status=if let Ok(status)=result{status}else{
        let _=child.kill().await;
        return Err(if confirmed(&log,&marker){
            "Roblox Studio loaded the place but did not quit. Stopped the temporary check process."
        }else{
            "Roblox Studio timed out loading the place. Check sign-in and Studio updates."
        }.into())
    };
    if !status.is_ok_and(|e|e.success())||!confirmed(&log,&marker){
        return Err("Roblox Studio did not confirm the local place loaded.".into())
    }
    Ok(())
}
async fn wait_for_exit(child:&mut tokio::process::Child,log:&Path,marker:&str,limit:Duration,grace:Duration)
    ->Result<std::io::Result<std::process::ExitStatus>,tokio::time::error::Elapsed>{
    tokio::time::timeout(limit,async{
        loop{
            tokio::select!{
                result=child.wait()=>return Ok(result),
                _=tokio::time::sleep(Duration::from_secs(1))=>{
                    if confirmed(log,marker){
                        return tokio::time::timeout(grace,child.wait()).await
                    }
                }
            }
        }
    }).await?
}
fn confirmed(log:&Path,marker:&str)->bool{
    log.symlink_metadata().is_ok_and(|m|m.is_file()&&sources::regular(&m)&&m.len()<1024*1024)
        &&fs::read_to_string(log).is_ok_and(|s|s.lines().any(|line|line.trim_end().ends_with(marker)))
}

#[test]
fn only_one_local_place_and_no_cloud_target(){
    let root=std::env::temp_dir().join(format!("ugds-local-place-{}",std::process::id()));
    fs::create_dir_all(&root).unwrap();
    let first=root.join("Sample Place.rbxlx");
    fs::write(&first,"test").unwrap();
    assert_eq!(place(&root),Some(first.clone()));
    let cmd=smoke_command(Path::new("Studio"),&root,&first);
    let args=cmd.as_std().get_args().collect::<Vec<_>>();
    assert!(args.windows(2).any(|a|a[0]=="--localPlaceFile"&&a[1]==first.as_os_str()));
    assert_eq!(args.last().unwrap().to_str(),Some("--quitAfterExecution"));
    assert!(!args.iter().any(|a|a.to_string_lossy().contains("placeId")));
    let second=root.join("other.rbxl");
    fs::write(&second,"test").unwrap();
    assert!(place(&root).is_none());
    fs::remove_file(first).unwrap();fs::remove_file(second).unwrap();fs::remove_dir(root).unwrap();
}

#[test]
fn only_the_current_run_can_confirm_a_load(){
    let log=std::env::temp_dir().join(format!("studio-smoke-test-{}.log",std::process::id()));
    fs::write(&log,"[Output] ULTRA_PLACE_LOADED_01\r\n").unwrap();
    assert!(confirmed(&log,"ULTRA_PLACE_LOADED_01"));
    assert!(!confirmed(&log,"ULTRA_PLACE_LOADED_02"));
    fs::write(&log,"print('ULTRA_PLACE_LOADED_01')").unwrap();
    assert!(!confirmed(&log,"ULTRA_PLACE_LOADED_01"));
    fs::remove_file(log).unwrap();
}

#[tokio::test]
async fn a_load_marker_does_not_hide_a_stalled_quit(){
    let log=std::env::temp_dir().join(format!("studio-quit-{}.log",getrandom::u64().unwrap()));
    fs::write(&log,"load_complete\n").unwrap();
    let mut cmd=Command::new(super::bin("node").unwrap());
    spawn::hide_window_async(&mut cmd);
    cmd.args(["-e","setInterval(()=>{},1000)"]);
    let (mut child,_tree)=process_tree::spawn(&mut cmd).unwrap();
    let result=tokio::time::timeout(Duration::from_secs(5),wait_for_exit(
        &mut child,&log,"load_complete",Duration::from_secs(30),Duration::from_millis(20))).await;
    let _=child.kill().await;
    fs::remove_file(log).unwrap();
    assert!(result.unwrap().is_err());
}

#[tokio::test]
#[ignore="launches installed Roblox Studio against a disposable local place"]
async fn local_studio_smoke(){
    let root=std::env::temp_dir().join(format!("ugds-studio-fixture-{}",std::process::id()));
    fs::create_dir(&root).unwrap();
    let _cleanup=super::Scratch(root.clone());
    let source=root.join("game.rbxlx");
    let fixture=r#"<roblox version="4">
      <External>null</External><External>nil</External>
      <Item class="Workspace" referent="RBX0">
        <Properties><string name="Name">Workspace</string></Properties>
        <Item class="Folder" referent="RBX1"><Properties><string name="Name">StudioFixture</string></Properties></Item>
      </Item>
    </roblox>"#;
    fs::write(&source,fixture).unwrap();
    let db=super::Store::open(Path::new(":memory:")).unwrap();
    let id=db.create_project("Local smoke",root.to_str().unwrap()).unwrap().id;
    let run=super::run(&db,&super::Running::default(),id,"Roblox Studio smoke".into(),42).await.unwrap();
    assert_eq!(fs::read_to_string(source).unwrap(),fixture);
    assert_eq!(run.status,"Passed","{}",run.detail);
}
