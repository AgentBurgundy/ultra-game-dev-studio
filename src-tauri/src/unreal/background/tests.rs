use super::*;
use std::fs;

fn temp_root()->PathBuf {
    let root=std::env::temp_dir().join(format!("studio-engine-{:016x}",getrandom::u64().unwrap()));
    fs::create_dir(&root).unwrap();
    root.canonicalize().unwrap()
}

#[test]
fn file_work_is_the_default_and_rendering_is_explicit() {
    assert_eq!(need("code","Fix a C++ constructor","Source/Game"),Need::Files);
    let hud=r"Source\Sky\UI, Source/Sky/Tests/HUD,Source/Sky/Sky.Build.cs";
    assert_eq!(need("interface","Build the native HUD and run its tests",hud),Need::Files);
    assert_eq!(need("interface","Inspect the HUD with MCP",hud),Need::Edit);
    assert_eq!(need("interface","Capture a gameplay screenshot",hud),Need::Render);
    assert_eq!(need("interface","Bind menu states","Source/Sky/UI,Content/UI"),Need::Edit);
    for role in ["rigging","animation","technical-art"]{
        let scope="Tools/Unreal/Import,Source/Sky/Runtime,Source/Sky/Tests";
        assert_eq!(need(role,"Prepare serial import for integration",scope),Need::Files);
        assert_eq!(need(role,"Use MCP to inspect the skeleton",scope),Need::Edit);
        assert_eq!(need(role,"Check poses","Content/Rigs"),Need::Edit);
    }
    assert_eq!(need("performance","Check an allocation","Source/Game"),Need::Files);
    assert_eq!(need("code","Implement a blueprint","Content"),Need::Edit);
    assert_eq!(need("code","Fix the opening map",r"Content\Maps\Entry.umap"),Need::Edit);
    assert_eq!(need("materials","Preview new lights","Content/Materials"),Need::Render);
    assert_eq!(need("world","Files only, prepare a blueprint script","Content"),Need::Files);
    for role in ["import","review","orchestrator","concept","branding","storyboard"]{
        assert_eq!(need(role,"Inspect Unreal MCP and viewport","Content/Levels"),Need::Files);
    }
    for request in ["Visual QA for this scene","Capture a screenshot of gameplay","Run visual QA"]{
        assert!(visual_qa(request));
    }
    for request in ["QA","Test the logic","No screenshots","Do not take screenshots","Skip visual QA","Screenshot, headless only"]{
        assert!(!visual_qa(request));
    }
}

#[test]
fn editor_launch_uses_one_render_mode_and_an_explicit_local_port(){
    for render in [true,false]{
        let cmd=command(Path::new("UnrealEditor"),Path::new("Path with spaces/Sky.uproject"),46112,render);
        let args=cmd.get_args().map(|s|s.to_str().unwrap()).collect::<Vec<_>>();
        assert_eq!(args[0],"Path with spaces/Sky.uproject");
        assert!(args.contains(&"-ModelContextProtocolPort=46112")&&args.contains(&"-Unattended"));
        assert_eq!(args.contains(&"-RenderOffScreen"),render);
        assert_eq!(args.contains(&"-NullRHI"),!render);
    }
    for bad in [
        json!({"verified":true,"browser":false,"playing":true}),
        json!({"verified":true,"browser":false,"playing":null}),
        json!({"verified":false,"browser":false,"playing":false}),
        json!({"verified":true,"browser":true,"playing":false}),
    ]{assert!(check_report(&bad).is_err());}
}

#[tokio::test]
async fn saved_modes_are_project_scoped_and_invalidate_queued_writers() {
    let root=temp_root();
    let other=temp_root();
    let db=root.join("modes.db");
    let store=Store::open(&db).unwrap();
    let id=store.create_project("First",root.to_str().unwrap()).unwrap().id;
    let second=store.create_project("Second",other.to_str().unwrap()).unwrap().id;
    assert_eq!(control(&store,id,"status").await.unwrap()["mode"],"auto");
    assert!(control(&store,id,"invalid").await.is_err());
    let gate=slot(&root).gate.clone().lock_owned().await;
    let request=Request::new(root.clone(),Need::Edit,Mode::Auto);
    let waiting=tokio::spawn(acquire(request));
    tokio::task::yield_now().await;
    assert!(!waiting.is_finished());
    assert!(release_idle(&root).await.is_err());
    assert!(offline(&root).await.is_err());
    assert!(control(&store,id,"headless").await.is_ok());
    drop(gate);
    assert!(waiting.await.unwrap().err().unwrap().contains("settings changed"));
    drop(store);
    let store=Store::open(&db).unwrap();
    assert_eq!(Mode::load(&store,id),Mode::Headless);
    assert!(Mode::load(&store,id).allow_interactive().is_err());
    assert_eq!(Mode::load(&store,second),Mode::Auto);
    assert_eq!(control(&store,id,"manual").await.unwrap()["mode"],"manual");
    for (mode,need) in [(Mode::Manual,Need::Edit),(Mode::Headless,Need::Render),(Mode::Auto,Need::Files)]{
        assert!(acquire(Request::new(root.clone(),need,mode)).await.is_err());
    }
    drop(store);
    fs::remove_file(db).unwrap();
    fs::remove_dir(root).unwrap();
    fs::remove_dir(other).unwrap();
}

#[cfg(windows)]
#[tokio::test]
async fn a_locked_log_alone_is_not_an_editor_and_stale_warnings_clear(){
    let root=temp_root();
    let logs=root.join("Saved/Logs");
    fs::create_dir_all(&logs).unwrap();
    fs::write(root.join("Sky.uproject"),r#"{"FileVersion":3}"#).unwrap();
    let file=fs::File::create(logs.join("CustomPlaytest.log")).unwrap();
    assert!(locked_log(&root));
    // Real file sharing and the Windows process query, without running UE.
    assert_eq!(project_activity(&root).await,Activity::Free);
    let store=Store::open(&root.join("test.db")).unwrap();
    let id=store.create_project("Sky",root.to_str().unwrap()).unwrap().id;
    let slot=slot(&root);
    slot.show("occupied","Previous commandlet",None,false);
    drop(file);
    assert!(!locked_log(&root));
    assert_eq!(control(&store,id,"status").await.unwrap()["editor"]["phase"],"ready");
    slot.show("checking","Waiting for a background Unreal task to finish",None,false);
    Managed::default().check_available(&root,&slot,false).await.unwrap();
    assert_eq!(slot.status.lock().unwrap()["phase"],"ready");
    slot.show("files","Unrelated connection failure",None,false);
    assert_eq!(control(&store,id,"status").await.unwrap()["editor"]["phase"],"files");
    drop(store);
    fs::remove_dir_all(root).unwrap();
}

#[tokio::test]
async fn unreal_batch_leaves_user_editor_running_and_explains_how_to_retry(){
    let root=temp_root();
    let project=slot(&root);
    let busy=project.gate.lock().await;
    assert!(batch(&root).await.is_err());
    drop(busy);
    // A child waiting for EOF stands in for the user's Play latest window.
    let mut cmd=Command::new("node");
    spawn::hide_window(&mut cmd);
    let mut child=cmd.args(["-e","process.stdin.resume()"]).stdin(Stdio::piped()).spawn().unwrap();
    let stdin=child.stdin.take();
    project.gate.lock().await.interactive=Some(child);
    let reason=batch(&root).await.err().unwrap();
    assert!(reason.contains("Continue build"),"{reason}");
    let mut state=project.gate.try_lock().unwrap();
    assert!(state.tracked_editor());
    drop(stdin);
    assert!(state.interactive.take().unwrap().wait().unwrap().success());
    drop(state);
    fs::remove_dir_all(root).unwrap();
}

#[cfg(windows)]
#[tokio::test]
async fn unreal_game_players_commandlets_and_editors_are_distinct(){
    let project=Path::new(r"\\?\F:\Sample project\Sky.uproject");
    let player=r#"$unreal = @{CommandLine='"C:\Epic Games\UnrealEditor-Cmd.exe" "F:/Sample project/Sky.uproject" -GAME -unattended -stdout'}"#;
    assert_eq!(inspect_processes(project,player).await,Activity::Free);
    assert_eq!(inspect_processes(project,r#"$unreal = @{CommandLine='UnrealEditor.exe "F:\Other\Sky.uproject"'}"#).await,Activity::Free);
    assert_eq!(inspect_processes(project,r#"$unreal = @{CommandLine='UnrealEditor-Cmd.exe -Project="F:\Sample project\Sky.uproject" -run=Cook -game'}"#).await,Activity::Task);
    assert_eq!(inspect_processes(project,r#"$unreal = @{CommandLine='UnrealEditor-Cmd.exe "F:/Sample project/Sky.uproject" "-ExecCmds=Automation RunTest Project;Quit" -nullrhi'}"#).await,Activity::Task);
    let combined=format!(r#"{player}
$unreal = @($unreal, @{{CommandLine='UnrealEditor.exe "F:\Sample project\Sky.uproject" -ExecCmds="echo -game in text"'}})"#);
    assert_eq!(inspect_processes(project,&combined).await,Activity::Editor);
    assert_eq!(inspect_processes(project,r#"$unreal = @{CommandLine='UnrealEditor-Cmd.exe "F:/Sample project/Sky.uproject" -AgentMode -NullRHI'}"#).await,Activity::Editor);
    assert_eq!(inspect_processes(project,"$unreal = @{CommandLine=$null}").await,Activity::Unknown);
}

#[tokio::test]
async fn unreal_batch_owns_the_editor_gate_until_dropped(){
    let root=temp_root();
    let guard=batch(&root).await.unwrap();
    assert!(offline(&root).await.is_err());
    assert!(batch(&root).await.is_err());
    let queued=tokio::spawn(acquire(Request::new(root.clone(),Need::Edit,Mode::Auto)));
    tokio::task::yield_now().await;
    assert!(!queued.is_finished());
    preference_changed(&root);
    drop(guard);
    assert!(queued.await.unwrap().err().unwrap().contains("settings changed"));
    assert!(batch(&root).await.is_ok());
    fs::remove_dir_all(root).unwrap();
}

fn disposable_project()->PathBuf {
    let root = std::env::temp_dir().join(format!("Ultra MCP {}-{}",std::process::id(),getrandom::u64().unwrap()));
    fs::create_dir(&root).unwrap();
    let root = root.canonicalize().unwrap();
    fs::create_dir(root.join("Content")).unwrap();
    fs::write(root.join("UltraSmoke.uproject"),r#"{"FileVersion":3,"EngineAssociation":"5.9"}"#).unwrap();
    println!("Disposable Unreal project at {}",root.display());
    root
}

#[tokio::test]
#[ignore = "Launches installed UE 5.9 in a disposable, content-only project"]
async fn live_editor_to_batch() {
    let root=disposable_project();
    let editor=acquire(Request::new(root.clone(),Need::Edit,Mode::Auto)).await.unwrap();
    assert!(editor.owned);
    assert!(batch(&root).await.is_err());
    drop(editor);
    let guard=batch(&root).await.expect("a verified idle Studio editor must release the project before linking");
    assert!(guard.0.child.is_none());
    assert_eq!(project_activity(&root).await,Activity::Free);
    assert!(offline(&root).await.is_err());
    drop(guard);
    assert_eq!(root.parent().unwrap(),std::env::temp_dir().canonicalize().unwrap());
    fs::remove_dir_all(root).unwrap();
}

#[tokio::test]
#[ignore = "Launches installed UE 5.9 in a disposable, content-only project"]
async fn live_editor_lifecycle() {
    let root=disposable_project();
    let request = || Request::new(root.clone(), Need::Edit, Mode::Auto);
    let first = acquire(request()).await.expect("launch a verified editor");
    let pid = first.report["pid"].clone();
    println!("Verified project and idle editor on port {}, process {}",first.port,pid);
    assert!(first.owned);
    assert!(release_idle(&root).await.is_err());
    assert!(offline(&root).await.is_err());
    let next = tokio::spawn(acquire(request()));
    sleep(Duration::from_millis(200)).await;
    assert!(!next.is_finished());
    drop(first);
    let second = next.await.unwrap().expect("acquire the same editor");
    assert_eq!(pid,second.report["pid"]);
    drop(second);
    // Exercise the real idle timer without relying on a manual release.
    println!("Waiting for the editor to close after 90 idle seconds");
    sleep(IDLE+Duration::from_secs(1)).await;
    assert!(slot(&root).gate.lock().await.child.is_none());
    // Remove only the directory uniquely created by this test.
    assert_eq!(root.parent().unwrap(),std::env::temp_dir().canonicalize().unwrap());
    fs::remove_dir_all(&root).unwrap();
}
