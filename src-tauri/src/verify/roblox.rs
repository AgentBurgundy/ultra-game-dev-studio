//! Only load a fresh Rojo output or a copy of one unambiguous local place.
//! Run a fixed inspection script, never a command supplied by a project or agent.
use super::{sources,spawn,process_tree,Command,Path,PathBuf,Stdio};
use std::{fs,io::Write,time::Duration};
use sha2::{Digest,Sha256};

// Only an explicit desktop request creates a copy. Neither MCP nor the
// playtester can inject code into a user's open place or start a cloud test.
#[derive(Default)]
pub(super) struct Sessions(std::sync::Mutex<std::collections::HashMap<i64,Session>>);
#[derive(serde::Serialize)]
struct Session{
    file:PathBuf,
    id:String,
    #[serde(skip)]
    hash:[u8;32],
}
impl Drop for Session{
    fn drop(&mut self){
        // Preserve edits if the developer saved the disposable place.
        let Some(dir)=self.file.parent() else{return};
        if dir.parent()!=Some(std::env::temp_dir().as_path())||
            !dir.symlink_metadata().is_ok_and(|m|m.is_dir()&&sources::regular(&m))||
            !self.file.symlink_metadata().is_ok_and(|m|m.is_file()&&sources::regular(&m)&&m.len()<=65*1024*1024){
            return
        }
        if fs::read(&self.file).is_ok_and(|bytes|<[u8;32]>::from(Sha256::digest(bytes))==self.hash){
            let _=fs::remove_file(&self.file);
            let _=fs::remove_dir(dir);
        }
    }
}
fn instrument(xml:&str,id:&str)->Result<String,String>{
    use quick_xml::{events::Event,Reader};
    const INVALID:&str="Choose a Roblox XML place with one Workspace. Binary places need a local .rbxlx export.";
    let mut reader=Reader::from_str(xml);
    let mut depth=0usize;
    let mut workspace=false;
    let mut point=None;
    let mut root=false;
    loop{
        let offset=reader.buffer_position() as usize;
        match reader.read_event().map_err(|_|INVALID)?{
            Event::Start(tag)=>{
                if depth==0{
                    if root||tag.name().as_ref()!="roblox"{return Err(INVALID.into())}
                    root=true;
                }
                if depth==1&&tag.name().as_ref()=="Item"&&
                    tag.try_get_attribute("class").map_err(|_|INVALID)?.is_some_and(|a|a.value=="Workspace"){
                    if point.is_some(){return Err(INVALID.into())}
                    workspace=true;
                }
                depth+=1;
                if depth>1024{return Err(INVALID.into())}
            }
            Event::End(_)=>{
                depth=depth.checked_sub(1).ok_or(INVALID)?;
                if depth==1&&workspace{point=Some(offset);workspace=false;}
            }
            Event::DocType(_)=>return Err(INVALID.into()),
            Event::Eof=>break,
            _=>{}
        }
    }
    let at=point.filter(|_|depth==0).ok_or(INVALID)?;
    let mut copy=xml.to_owned();
    copy.insert_str(at,&include_str!("roblox_probe.xml").replace("ULTRA_SESSION_NONCE",id));
    Ok(copy)
}
fn make_session(source:&Path,work:&Path,id:String)->Result<Session,String>{
    if !source.symlink_metadata().is_ok_and(|m|m.is_file()&&sources::regular(&m)&&m.len()<=64*1024*1024){
        return Err("Local play checks support ordinary XML places up to 64 MB.".into())
    }
    let xml=fs::read_to_string(source).map_err(|_|"Could not read the local XML place.")?;
    let copy=instrument(xml.trim_start_matches('\u{feff}'),&id)?;
    let file=work.join(format!("UltraPlay_{id}.rbxlx"));
    fs::File::create_new(&file).and_then(|mut f|f.write_all(copy.as_bytes()))
        .map_err(|_|"Could not write the disposable local place.")?;
    Ok(Session{file,id,hash:Sha256::digest(copy.as_bytes()).into()})
}
#[tauri::command]
pub(crate) async fn prepare_roblox_session(
    store:tauri::State<'_,super::Store>,running:tauri::State<'_,super::Running>,
    project_id:i64,remove:Option<String>,
)->Result<serde_json::Value,String>{
    if let Some(id)=remove{
        let mut list=running.2.0.lock().map_err(|_|"Check unavailable.")?;
        if list.get(&project_id).is_some_and(|s|s.id==id){list.remove(&project_id);}
        return Ok(serde_json::Value::Null)
    }
    if !cfg!(windows)||crate::probing_disabled(){return Err("Live Roblox checks require the Windows desktop bridge.".into())}
    super::Mode::load(&store,project_id).allow_interactive()?;
    let root=PathBuf::from(store.project(project_id)?.path);
    let _guard=running.reserve(&root)?;
    if crate::jobs::inspect(&root).engine!="Roblox"{return Err("Choose a Roblox project first.".into())}
    let id=format!("{:016x}",getrandom::u64().map_err(|_|"Cannot prepare a session ID.")?);
    let dir=std::env::temp_dir().join(format!("ugds-roblox-{id}"));
    fs::create_dir(&dir).map_err(|_|"Could not create the local test folder.")?;
    let _scratch=super::Scratch(dir.clone());
    let source=if root.join("default.project.json").is_file(){
        sources::resolve(&root,"default.project.json")?;
        let file=dir.join("game.rbxlx");
        let mut cmd=Command::new(super::bin("rojo")?);
        spawn::hide_window_async(&mut cmd);
        cmd.args(["build","default.project.json","-o"]).arg(&file).current_dir(&root)
            .stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).kill_on_drop(true);
        if !super::execute(cmd,42,Duration::from_secs(120),false).await?.0{
            return Err("Rojo could not create a local XML place. Verify the project and retry.".into())
        }
        file
    }else{
        place(&root).filter(|p|p.extension().is_some_and(|e|e.eq_ignore_ascii_case("rbxlx")))
            .ok_or("Choose one local .rbxlx place or a Rojo project. Export binary places as .rbxlx locally.")?
    };
    let session=tokio::task::spawn_blocking(move||make_session(&source,&dir,id)).await
        .map_err(|_|"Could not prepare the test copy.")??;
    let value=serde_json::to_value(&session).map_err(|_|"Could not describe the test copy.")?;
    running.2.0.lock().map_err(|_|"Check unavailable.")?.insert(project_id,session);
    Ok(value)
}

#[test]
fn session_probe_only_instruments_the_disposable_workspace(){
    let source=r#"<roblox version="4"><Item class="Workspace"><Properties/></Item><Item class="Players"></Item></roblox>"#;
    let copy=instrument(source,"abcd").unwrap();
    assert!(copy.contains("abcd")&&copy.contains("OnServerEvent")&&copy.contains("FireServer"));
    assert!(copy.find("FireServer").unwrap()<copy.find("Players\"></Item>").unwrap());
    assert!(copy.contains("IsStudio()")&&copy.contains("CharacterAdded")&&copy.contains("RESET"));
    assert!(!copy.contains("Publish")&&!copy.contains("ULTRA_SESSION_NONCE"));
    assert!(instrument("<roblox></roblox>","abcd").is_err());
    assert!(instrument("<roblox><Item class=\"Workspace\"></Item>","abcd").is_err());
}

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
