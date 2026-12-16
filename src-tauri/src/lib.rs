pub mod acp;
mod blender;
mod starter;
mod github;
mod prerequisites;
mod director_mcp;
pub use director_mcp::run_stdio as run_director_mcp;
pub mod detect;
mod dictation;
mod autopilot;
mod sculta;
pub mod ollama;
mod provider_setup;
pub mod files;
mod sources;
pub mod media;
mod motion_fetch;
mod motion_library;
mod play;
mod mobile;
pub mod workspace;
mod changes;
mod trials;
mod verify;
mod world;
mod assignment;
mod godot;
mod checkpoint;
mod shader_export;
mod provider_policy;
mod unreal;
mod updates;
mod team_invite;
mod bridge;
pub mod jobs;
mod progress;
mod evidence;
pub mod process_tree;
pub mod pricing;
pub mod spawn;
pub mod store;

use acp::Providers;
use pricing::Pricing;
use store::Store;
use tauri::Manager;

#[tauri::command]
async fn list_projects(store: tauri::State<'_, Store>) -> Result<Vec<store::Project>, String> {
    store.list_projects()
}

#[tauri::command]
async fn remove_projects(store:tauri::State<'_,Store>,hub:tauri::State<'_,jobs::Hub>,
    checks:tauri::State<'_,verify::Running>,storage:tauri::State<'_,trials::Storage>,
    ids:Vec<i64>,cleanup:Option<bool>)->Result<(),String>{
    let mut roots=Vec::new();
    for project in store.list_projects()?.iter().filter(|p|ids.contains(&p.id)){
        if checks.includes(std::path::Path::new(&project.path)){return Err("Wait for the current playtest to finish.".into())}
        if let Ok(root)=std::fs::canonicalize(&project.path){roots.push(root);}
    }
    hub.remove_projects_with(&store,&ids,cleanup.unwrap_or(false).then_some(&*storage))?;
    for root in roots{unreal::background::forget(&root).await;}
    Ok(())
}

fn same_folder(a: &str, b: &str) -> bool {
    #[cfg(windows)]
    {
        let norm = |s: &str| s.trim().trim_end_matches(['\\', '/']).to_lowercase();
        norm(a) == norm(b)
    }
    #[cfg(unix)]
    { std::path::Path::new(a) == std::path::Path::new(b) }
}

#[tauri::command]
async fn create_project(
    store: tauri::State<'_, Store>,
    name: String,
    path: String,
    create_folder: bool,
) -> Result<store::Project, String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("Give the project a name.".into());
    }
    if name.chars().count() > 80 {
        return Err("That name is too long (80 characters at most).".into());
    }

    let path = path.trim();
    if path.is_empty() {
        return Err("Choose the folder the agent will work in.".into());
    }
    let dir = std::path::Path::new(path);
    if !dir.is_absolute() {
        return Err("Choose a folder or enter its full path.".into());
    }
    if dir.is_file() {
        return Err("That path is a file, not a folder.".into());
    }
    if !dir.exists() {
        if !create_folder {
            return Err(
                "That folder does not exist yet. Tick \"create the folder\" or pick another one."
                    .into(),
            );
        }
        std::fs::create_dir_all(dir)
            .map_err(|e| format!("Could not create that folder: {e}"))?;
    }

    if store.list_projects()?.iter().any(|p| same_folder(&p.path, path) || dir.canonicalize().is_ok_and(|d| std::path::Path::new(&p.path).canonicalize().is_ok_and(|o|o==d))) {
        return Err("A project already uses that folder.".into());
    }

    store.create_project(name, path)
}

/// Saves generated text (a prompt, a shader) inside a project folder.
///
/// The folder comes from the stored project, never from the UI, so a path
/// that tries to climb out of the project is refused in `files`.
#[tauri::command]
async fn write_project_file(
    store: tauri::State<'_, Store>,
    project_id: i64,
    rel_path: String,
    contents: String,
    overwrite: bool,
) -> Result<files::WrittenFile, String> {
    let project = store
        .list_projects()?
        .into_iter()
        .find(|p| p.id == project_id)
        .ok_or_else(|| "That project is no longer in the list. Reopen it and try again.".to_string())?;

    files::write_in_project(
        std::path::Path::new(&project.path),
        &rel_path,
        &contents,
        overwrite,
    )
}

/// Opens the native folder picker. Returns `None` when the user cancels.
///
/// The blocking picker must not run on the main thread, hence the blocking
/// task: calling it from an async command directly would stall the runtime.
#[tauri::command]
async fn pick_project_folder(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let handle = app.clone();
    let picked = tauri::async_runtime::spawn_blocking(move || {
        use tauri_plugin_dialog::DialogExt;
        handle.dialog().file().blocking_pick_folder()
    })
    .await
    .map_err(|e| e.to_string())?;

    Ok(picked.and_then(|p| p.as_path().map(|p| p.display().to_string())))
}

#[tauri::command]
async fn get_ledger(store: tauri::State<'_, Store>, hub: tauri::State<'_,jobs::Hub>, project_id: i64) -> Result<store::Ledger, String> {
    hub.ledger(&store,project_id)
}

#[tauri::command]
async fn project_totals(store: tauri::State<'_, Store>) -> Result<Vec<store::ProjectTotal>, String> {
    store.project_totals()
}

#[tauri::command]
async fn detect_agents() -> Result<Vec<detect::AgentStatus>, String> {
    tokio::task::spawn_blocking(detect::detect_all).await.map_err(|e|e.to_string())
}

#[tauri::command]
async fn account_status(id:String)->String {
    if probing_disabled(){return "unknown".into()}
    detect::account_status(&id).await.to_owned()
}

#[tauri::command]
async fn probe_agent(
    store: tauri::State<'_, Store>,
    id: String, project_id:Option<i64>,
) -> Result<detect::ProbeResult, String> {
    if probing_disabled(){return Err("Live test messages are disabled on this device.".into())}
    if let Some(pid)=project_id{provider_policy::check(&store,pid,&id,None)?}
    let r = detect::probe(&id).await?;
    let _ = store.save_probe(&r.id, r.ok, &r.detail);
    Ok(r)
}

#[derive(serde::Serialize, Clone, Debug)]
pub struct ProbeState {
    pub id: String,
    pub checked: bool,
    pub ok: bool,
    pub detail: String,
    pub age_seconds: i64,
}

#[derive(serde::Serialize, Clone, Debug)]
pub struct AgentScan {
    pub agents: Vec<detect::AgentStatus>,
    pub probes: Vec<ProbeState>,
    pub probing_disabled: bool,
}

const PROBE_TIMEOUT_SECS: u64 = 60;

fn probing_disabled() -> bool {
    std::env::var("UGDS_DISABLE_PROBE")
        .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
        .unwrap_or(false)
}

#[tauri::command]
async fn autopilot_target() -> Result<String, String> {
    if probing_disabled() { return Ok(String::new()); }
    autopilot::configured_target().await
}

#[tauri::command]
async fn autopilot_request(target: String, request: serde_json::Value) -> Result<serde_json::Value, String> {
    if probing_disabled() { return Err("Live Autopilot requests are disabled on this device.".into()); }
    autopilot::send(&target, &request).await
}

/// Whether a probe has to run. A probe is a real headless turn that costs
/// tokens, so it only runs for an installed agent whose cached result is
/// missing or older than the caller allows.
fn probe_is_due(
    installed: bool,
    disabled: bool,
    has_record: bool,
    age_seconds: i64,
    max_age_seconds: i64,
) -> bool {
    if !installed || disabled {
        return false;
    }
    if !has_record {
        return true;
    }
    age_seconds > max_age_seconds
}

/// Detects the agents and brings their drivability probes up to date.
///
/// `max_age_seconds` bounds how old a cached probe may be; 0 forces a fresh
/// probe of every installed agent. `UGDS_DISABLE_PROBE=1` stops new probes
/// entirely and reports only what is already cached, which is what the test
/// harness uses so a run never calls a real agent.
#[tauri::command]
async fn scan_agents(
    store: tauri::State<'_, Store>,
    max_age_seconds: i64,
) -> Result<AgentScan, String> {
    let agents = detect::detect_all();
    let cached = store.probes()?;
    let disabled = probing_disabled();
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);

    let mut probes = Vec::new();
    for a in &agents {
        let record = cached.iter().find(|r| r.id == a.id);
        let age = record.map(|r| now - r.probed_at).unwrap_or(-1);
        let due = matches!(a.id.as_str(),"mcode"|"codex"|"claude")
            && probe_is_due(a.installed, disabled, record.is_some(), age, max_age_seconds);

        if !due {
            probes.push(ProbeState {
                id: a.id.clone(),
                checked: record.is_some(),
                ok: record.map(|r| r.ok).unwrap_or(false),
                detail: record.map(|r| r.detail.clone()).unwrap_or_default(),
                age_seconds: age,
            });
            continue;
        }

        // One agent at a time, and never forever: a CLI that waits on a login
        // prompt must not hold up the rest of the scan.
        let outcome = tokio::time::timeout(
            std::time::Duration::from_secs(PROBE_TIMEOUT_SECS),
            detect::probe(&a.id),
        )
        .await;

        let (ok, detail) = match outcome {
            Ok(Ok(r)) => (r.ok, r.detail.chars().take(400).collect::<String>()),
            Ok(Err(e)) => (false, e),
            Err(_) => (false, format!("probe timed out after {}s", PROBE_TIMEOUT_SECS)),
        };
        store.save_probe(&a.id, ok, &detail)?;
        probes.push(ProbeState {
            id: a.id.clone(),
            checked: true,
            ok,
            detail,
            age_seconds: 0,
        });
    }

    Ok(AgentScan { agents, probes, probing_disabled: disabled })
}

#[cfg(test)]
mod tests {
    use super::probe_is_due;

    #[test]
    fn piece_chats_have_separate_private_workspaces() {
        let base = std::env::temp_dir().join(format!("ugds-piece-test-{:x}", getrandom::u64().unwrap()));
        let make = |project, id: &str| super::piece_directory(&base, project, id);
        for id in ["", ".", "..", "../game", r"C:\game", "a/b", "a:b", &"a".repeat(97)] {
            assert!(make(0, id).is_err());
        }
        assert!(!base.exists());
        let path = make(0, "fire-8").unwrap();
        assert!(path.is_dir() && path.starts_with(base.join("pieces")));
        assert_eq!(path, make(0, "fire-8").unwrap());
        assert_ne!(path, make(0, "Fire-8").unwrap());
        assert_ne!(path, make(1, "fire-8").unwrap());
        std::fs::remove_dir_all(base).unwrap();
        let providers = super::Providers::default();
        let piece = providers.chat("piece").unwrap();
        assert!(!std::ptr::eq(piece, providers.chat("director").unwrap()));
        assert!(providers.get("piece").is_err(), "cannot change piece permissions via direct chat");
    }

    #[test]
    fn a_probe_runs_only_when_it_is_worth_paying_for() {
        assert!(!probe_is_due(false, false, false, -1, 86400), "missing agent");
        assert!(!probe_is_due(true, true, false, -1, 86400), "probing disabled");
        assert!(probe_is_due(true, false, false, -1, 86400), "never probed");
        assert!(!probe_is_due(true, false, true, 60, 86400), "fresh enough");
        assert!(probe_is_due(true, false, true, 90000, 86400), "stale");
        assert!(probe_is_due(true, false, true, 1, 0), "max age 0 forces a probe");
    }
}

#[tauri::command]
async fn environment_status() -> Result<Vec<detect::EnvironmentStatus>, String> {
    Ok(detect::environment())
}

#[tauri::command]
async fn acp_connect(
    app: tauri::AppHandle,
    providers: tauri::State<'_, Providers>,
    store: tauri::State<'_, Store>,
    mut opts: acp::ConnectOptions,
) -> Result<acp::ConnectInfo, String> {
    let manager = providers.get(&opts.agent_id)?;
    let sink = std::sync::Arc::new(acp::ProviderSink(app,opts.agent_id.clone(),opts.project_id));
    opts.cwd = store.project(opts.project_id)?.path;
    opts.command_override = workspace::override_for(&store,opts.project_id,&opts.agent_id)?;
    opts.permission_mode = Some("default".into());
    opts.effort.get_or_insert_with(|| "medium".into());
    manager.set_policy("ask").await;
    manager.connect_for(&store,sink,opts).await
}

#[tauri::command]
async fn director_tool_reply(
    providers: tauri::State<'_, Providers>, project_id:i64, session_id:String,
    request_id:String, result:String, error:bool,
) -> Result<(), String> {
    providers.chat("director")?.tool_reply(project_id,&session_id,&request_id,result,error).await
}

#[tauri::command]
async fn director_connect(
    app: tauri::AppHandle,
    providers: tauri::State<'_, Providers>,
    store: tauri::State<'_, Store>,
    agent_id: String,
    project_id: i64,
    model: Option<String>,
) -> Result<acp::ConnectInfo, String> {
    discussion(app, &providers, &store, agent_id, project_id, model, None).await
}

fn piece_directory(base: &std::path::Path, project: i64, id: &str) -> Result<std::path::PathBuf, String> {
    use sha2::{Digest, Sha256};
    if id.is_empty() || id.len() > 96 || !id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-') {
        return Err("Invalid piece identifier.".into());
    }
    // Hash even valid IDs so case-insensitive filesystems and Windows device
    // names never alias another workspace. Check each parent before use.
    let hash: String = Sha256::digest(id.as_bytes()).iter().map(|b| format!("{b:02x}")).collect();
    let name = format!("{project}-{hash}");
    let mut dir = base.to_owned();
    std::fs::create_dir_all(&dir).map_err(|e|e.to_string())?;
    for part in ["pieces", &name] {
        dir.push(part);
        if let Err(e) = std::fs::create_dir(&dir) {
            if e.kind() != std::io::ErrorKind::AlreadyExists { return Err(e.to_string()); }
        }
        let meta = dir.symlink_metadata().map_err(|e|e.to_string())?;
        if !meta.is_dir() || !sources::regular(&meta) {
            return Err("The piece chat folder must be an ordinary directory.".into());
        }
    }
    Ok(dir)
}

#[tauri::command]
async fn piece_connect(
    app: tauri::AppHandle,
    providers: tauri::State<'_, Providers>,
    store: tauri::State<'_, Store>,
    agent_id: String,
    project_id: i64,
    model: Option<String>,
    piece_id: String,
) -> Result<acp::ConnectInfo, String> {
    // Before session/new finishes there is no Conn for disconnect() to take.
    // Cancelling the handshake drops the process tree, even for a silent CLI.
    let mut stop = providers.piece_stop.subscribe();
    tokio::select! {
        biased;
        _ = stop.changed() => Err("Piece chat stopped.".into()),
        result = discussion(app, &providers, &store, agent_id, project_id, model, Some(&piece_id)) => result,
    }
}

async fn discussion(
    app: tauri::AppHandle, providers: &Providers, store: &Store,
    agent_id: String, project_id: i64, model: Option<String>, piece: Option<&str>,
) -> Result<acp::ConnectInfo, String> {
    if !detect::BUILTINS.contains(&agent_id.as_str()) {
        return Err("Choose an installed chat provider.".into());
    }
    // Zero is the pre-project sketchbook. Project row IDs start at one.
    if project_id != 0 { store.project(project_id)?; }
    // Brainstorming needs only the brief, not a checkout as its working directory.
    let base = match std::env::var_os("UGDS_DATA_DIR") {
        Some(path) => std::path::PathBuf::from(path),
        None => app.path().app_local_data_dir().map_err(|e| e.to_string())?,
    };
    let channel = if piece.is_some() { "piece" } else { "director" };
    let manager = providers.chat(channel)?;
    let events = acp::ProviderSink(app, channel.into(), project_id);
    let (dir, sink): (_, std::sync::Arc<dyn acp::EventSink>) = if let Some(id) = piece {
        let dir = piece_directory(&base, project_id, id)?;
        let key = format!("piece-{:016x}", getrandom::u64().map_err(|e|e.to_string())?);
        manager.disconnect().await?;
        (dir, std::sync::Arc::new(acp::PieceSink(events, key)))
    } else {
        let dir = base.join("ideas").join(project_id.to_string());
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        (dir, std::sync::Arc::new(events))
    };
    manager.set_policy("deny").await;
    let mode=if matches!(agent_id.as_str(),"deepseek"|"ollama"|"magnitude"){"plan"}else{"default"};
    let opts = acp::ConnectOptions {
        agent_id, project_id, model, cwd: dir.display().to_string(),
        effort: Some("medium".into()), permission_mode: Some(mode.into()),
        context_window: None, command_override: None,
    };
    tokio::time::timeout(std::time::Duration::from_secs(60), manager.connect_for(store,sink,opts))
        .await.map_err(|_| "Chat connection timed out. Check the provider's sign-in.".to_string())?
}

/// Check existing transports only. Never launch probes or spend tokens for a badge.
#[tauri::command]
async fn chat_sessions(providers: tauri::State<'_, Providers>, project_id: i64) -> Result<Vec<String>, String> {
    let mut live = Vec::new();
    for id in ["director","piece","imported"].into_iter().chain(detect::BUILTINS) {
        if providers.chat(id)?.connected_to(project_id).await { live.push(id.to_string()); }
    }
    Ok(live)
}

#[tauri::command]
async fn acp_prompt(
    providers: tauri::State<'_, Providers>, agent_id:String,
    store: tauri::State<'_, Store>,
    pricing: tauri::State<'_, Pricing>,
    text: String,
    attachments:Option<Vec<media::Upload>>,
    project_id:i64,
    session_id:String,
) -> Result<acp::PromptOutcome, String> {
    if agent_id == "piece" && attachments.as_ref().is_some_and(|files| !files.is_empty()) {
        return Err("Piece chats accept text only.".into());
    }
    let files=media::decode(attachments.unwrap_or_default())?;
    providers.chat(&agent_id)?.prompt_files(&text,&store,&pricing,Some((project_id,&session_id)),files,false).await
}

#[tauri::command]
async fn save_inputs(store:tauri::State<'_,Store>,project_id:i64,attachments:Vec<media::Upload>,art:bool)->Result<Vec<String>,String>{
    let root=store.project(project_id)?.path;
    tauri::async_runtime::spawn_blocking(move||media::save(std::path::Path::new(&root),attachments,art)).await.map_err(|e|e.to_string())?
}

#[tauri::command]
async fn acp_set_config(
    providers: tauri::State<'_, Providers>, agent_id:String,
    config_id: String,
    value: String,
) -> Result<Vec<String>, String> {
    providers.get(&agent_id)?.set_config(&config_id, &value).await
}

#[tauri::command]
async fn acp_set_permission_policy(
    providers: tauri::State<'_, Providers>, agent_id:String,
    policy: String,
) -> Result<String, String> {
    Ok(providers.get(&agent_id)?.set_policy(&policy).await)
}

#[tauri::command]
async fn acp_respond_permission(
    providers: tauri::State<'_, Providers>, agent_id:String,
    request_id: u64,
    option_id: String,
) -> Result<(), String> {
    providers.get(&agent_id)?.respond_permission(request_id, option_id).await
}

#[tauri::command]
async fn acp_disconnect(providers: tauri::State<'_, Providers>, agent_id:String) -> Result<(), String> {
    if agent_id == "piece" { providers.piece_stop.send_replace(()); }
    providers.chat(&agent_id)?.disconnect().await
}

#[tauri::command]
async fn list_sources(store:tauri::State<'_,Store>, project_id:i64) -> Result<Vec<String>,String> {
    let root = store.project(project_id)?.path;
    tauri::async_runtime::spawn_blocking(move || sources::list(std::path::Path::new(&root)))
        .await.map_err(|e|e.to_string())?
}

#[tauri::command]
async fn read_source(store:tauri::State<'_,Store>, project_id:i64, path:String) -> Result<String,String> {
    let root = store.project(project_id)?.path;
    tauri::async_runtime::spawn_blocking(move || sources::read(std::path::Path::new(&root), &path))
        .await.map_err(|e|e.to_string())?
}

#[tauri::command]
async fn project_profile(store:tauri::State<'_,Store>,project_id:i64)->Result<jobs::Profile,String>{
    let path = store.project(project_id)?.path;
    tauri::async_runtime::spawn_blocking(move||jobs::inspect(std::path::Path::new(&path))).await.map_err(|e|e.to_string())
}

#[tauri::command]
async fn start_job(app:tauri::AppHandle,store:tauri::State<'_,Store>,hub:tauri::State<'_,jobs::Hub>,spec:jobs::Spec,
    isolate:Option<bool>,budget:Option<f64>,auto_review:Option<bool>,trial:Option<trials::Trial>,
    build_id:Option<i64>,build_slot:Option<i64>,conservative:Option<bool>)->Result<jobs::Job,String>{
    crate::provider_policy::check(&store,spec.project_id,&spec.agent,None)?;
    let work=if let Some(trial)=trial {
        let folders=app.state::<trials::Storage>().folders(&store,spec.project_id)?;
        let work=tauri::async_runtime::spawn_blocking(move||folders.side(trial)).await.map_err(|e|e.to_string())??;
        Some(work)
    }else{None};
    let live=hub.start_dispatch(&store,spec,work,jobs::Dispatch{
        build_id,build_slot,budget:budget.unwrap_or_default(),conservative:conservative.unwrap_or_default(),
    })?;
    let snapshot=live.snapshot();
    tauri::async_runtime::spawn(async move {
        let store=app.state::<Store>();
        let pricing=app.state::<Pricing>();
        live.execute_managed(&store,&pricing,isolate.unwrap_or(false),auto_review.unwrap_or(false),&app.state::<verify::Running>()).await;
        if let Err(e) = app.state::<jobs::Hub>().finish(&store,&live){ eprintln!("Could not save task: {e}"); }
    });
    Ok(snapshot)
}

#[tauri::command]
async fn save_build_state(store:tauri::State<'_,Store>,hub:tauri::State<'_,jobs::Hub>,project_id:i64,plan_id:i64,expected:i64,state:serde_json::Value)->Result<i64,String>{
    hub.checkpoint_build(&store,project_id,plan_id,expected,&state)
}

#[tauri::command]
async fn list_jobs(store:tauri::State<'_,Store>,hub:tauri::State<'_,jobs::Hub>,project_id:i64)->Result<Vec<jobs::Job>,String>{
    hub.list(&store,project_id)
}

#[tauri::command]
fn background_approvals(hub:tauri::State<'_,jobs::Hub>,project_id:i64)->Vec<jobs::PendingJob>{
    hub.pending_elsewhere(project_id)
}

#[tauri::command]
fn worker_auto_approve(hub:tauri::State<'_,jobs::Hub>,project_id:i64)->bool{
    hub.worker_auto_approve(project_id)
}

#[tauri::command]
async fn set_worker_auto_approve(store:tauri::State<'_,Store>,hub:tauri::State<'_,jobs::Hub>,project_id:i64,enabled:bool,build_id:Option<i64>)->Result<bool,String>{
    hub.set_worker_grant(&store,project_id,enabled,build_id)
}

// An older host must reject this narrow grant instead of treating it as a
// project-wide approval after ignoring an unknown argument.
#[tauri::command]
async fn enable_worker_routine(store:tauri::State<'_,Store>,hub:tauri::State<'_,jobs::Hub>,project_id:i64)->Result<bool,String>{
    hub.set_worker_permission(&store,project_id,true,None,true)
}

#[tauri::command]
fn worker_approval_projects(hub:tauri::State<'_,jobs::Hub>)->Result<Vec<jobs::ApprovalProject>,String>{
    hub.worker_approval_projects()
}

#[tauri::command]
fn stop_worker_approvals(hub:tauri::State<'_,jobs::Hub>)->Result<(),String>{
    hub.stop_worker_approvals()
}

#[tauri::command]
async fn worker_permission_history(store:tauri::State<'_,Store>,project_id:i64)->Result<Vec<store::WorkerDecision>,String>{
    store.worker_permission_history(project_id)
}

#[tauri::command]
async fn cancel_job(hub:tauri::State<'_,jobs::Hub>,project_id:i64,id:i64)->Result<(),String>{
    hub.get(id,project_id)?.stop();
    Ok(())
}

#[tauri::command]
async fn answer_job(hub:tauri::State<'_,jobs::Hub>,project_id:i64,id:i64,request_id:u64,option_id:String)->Result<(),String>{
    hub.get(id,project_id)?.answer(request_id,option_id).await
}

#[tauri::command]
async fn inspect_game(path:String)->Result<workspace::Index,String>{
    tauri::async_runtime::spawn_blocking(move || workspace::index(std::path::Path::new(&path))).await.map_err(|e|e.to_string())?
}

#[tauri::command]
async fn export_world(store:tauri::State<'_,Store>,project_id:i64,engine:String,world:String,models:std::collections::BTreeMap<String,String>)->Result<String,String>{
    let root=store.project(project_id)?.path;
    tauri::async_runtime::spawn_blocking(move||world::export(std::path::Path::new(&root),&engine,world,models)).await.map_err(|e|e.to_string())?
}

#[tauri::command]
async fn preview_motion(store:tauri::State<'_,Store>, project_id:Option<i64>, pack_id:String) -> Result<tauri::ipc::Response,String> {
    let root=project_id.map(|id|store.project(id).map(|project|project.path)).transpose()?;
    let bytes=tauri::async_runtime::spawn_blocking(move || motion_library::preview(root.as_deref().map(std::path::Path::new), &pack_id))
        .await.map_err(|e|e.to_string())??;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
async fn install_motion(store:tauri::State<'_,Store>, project_id:i64, pack_id:String) -> Result<motion_library::Installed,String> {
    let root=store.project(project_id)?.path;
    tauri::async_runtime::spawn_blocking(move || motion_library::install(std::path::Path::new(&root), &pack_id))
        .await.map_err(|e|e.to_string())?
}

#[tauri::command]
async fn latest_game_frame(store:tauri::State<'_,Store>,project_id:i64)->Result<Option<workspace::Entry>,String>{
    let root=store.project(project_id)?.path;
    tauri::async_runtime::spawn_blocking(move||workspace::latest_game_frame(std::path::Path::new(&root)))
        .await.map_err(|e|e.to_string())?
}

#[tauri::command]
async fn read_asset(store:tauri::State<'_,Store>,project_id:i64,path:String)->Result<tauri::ipc::Response,String>{
    let root=store.project(project_id)?.path;
    let bytes=tauri::async_runtime::spawn_blocking(move || workspace::asset(std::path::Path::new(&root),&path)).await.map_err(|e|e.to_string())??;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
async fn project_adapter(store:tauri::State<'_,Store>,project_id:i64)->Result<Option<workspace::Adapter>,String>{
    workspace::adapter(&store,project_id)
}

#[tauri::command]
async fn choose_adapter(app:tauri::AppHandle,store:tauri::State<'_,Store>,project_id:i64,remove:bool,acp:bool)->Result<Option<workspace::Adapter>,String>{
    use tauri_plugin_dialog::DialogExt;
    if app.state::<Providers>().get("imported")?.connected_to(project_id).await ||
        app.state::<jobs::Hub>().list(&store,project_id)?.iter().any(|j|j.spec.agent=="imported" && j.ended.is_none() && j.status!="interrupted") {
        return Err("Finish imported tasks and disconnect this project's imported agent first.".into());
    }
    if remove {workspace::register(&store,project_id,None,false)?;}
    else {
        let picked=tauri::async_runtime::spawn_blocking(move || {
            let picker=app.dialog().file().set_title("Choose a trusted local ACP executable");
            #[cfg(windows)]
            let picker=picker.add_filter("ACP executable",&["exe"]);
            picker.blocking_pick_file()
        }).await.map_err(|e|e.to_string())?;
        if let Some(path)=picked.and_then(|p|p.as_path().map(|v|v.display().to_string())){
            workspace::register(&store,project_id,Some(path),acp)?;
        } else {return Ok(None);}
    }
    workspace::adapter(&store,project_id)
}

#[tauri::command]
async fn run_check(store:tauri::State<'_,Store>,running:tauri::State<'_,verify::Running>,project_id:i64,check:String,seed:u32)->Result<verify::Run,String>{
    verify::run(&store,&running,project_id,check,seed).await
}
#[tauri::command]
async fn check_history(store:tauri::State<'_,Store>,project_id:i64)->Result<Vec<verify::Run>,String>{
    verify::history(&store,project_id)
}
#[tauri::command]
async fn review_changes(app:tauri::AppHandle,project_id:i64,id:i64,expected:Option<String>,reverse:bool)->Result<changes::Review,String>{
    tauri::async_runtime::spawn_blocking(move||changes::review(&app.state::<Store>(),project_id,id,expected,reverse)).await.map_err(|e|e.to_string())?
}

#[tauri::command]
async fn studio_tool(store:tauri::State<'_,Store>,project_id:i64,name:String,args:serde_json::Value)->Result<serde_json::Value,String>{
    store.project(project_id)?;
    unreal::background::Mode::load(&store,project_id).allow_interactive()?;
    bridge::invoke(name,args).await
}

#[tauri::command]
async fn check_studio_update() -> Result<Option<updates::Offer>,String> {
    tokio::task::spawn_blocking(updates::check).await.map_err(|e|e.to_string())?
}

#[tauri::command]
fn open_studio_releases() -> Result<(),String> {
    play::open(std::ffi::OsStr::new(updates::RELEASES))
}

#[tauri::command]
async fn install_studio_update(app:tauri::AppHandle, version:String) -> Result<(),String> {
    let state=app.state::<updates::Installer>();
    let _install=state.0.try_lock().map_err(|_|"An update is already in progress.")?;
    let idle=||if app.state::<jobs::Hub>().busy() || app.state::<verify::Running>().busy() || app.state::<Providers>().busy() {
        Err("Wait for all agents, chats and playtests to finish before updating.".to_string())
    }else{Ok(())};
    idle()?;
    #[cfg(windows)]
    {
        let verified=tokio::task::spawn_blocking(move||updates::download(&version)).await.map_err(|e|e.to_string())??;
        idle()?;
        updates::install(verified)?;
        app.exit(0);
        Ok(())
    }
    #[cfg(unix)]
    tokio::task::spawn_blocking(move||updates::open_package(&version)).await.map_err(|e|e.to_string())?
}

pub fn run() {
    let Some(inbox) = team_invite::startup() else { return };
    acp::provider_history_entry();
    #[cfg(unix)]
    if let Some(path) = detect::desktop_path() { std::env::set_var("PATH", path); }
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(inbox)
        .manage(dictation::Dictation::default())
        .setup(|app| {
            // UGDS_DATA_DIR lets the harness run against a throwaway database
            // instead of the user's real project store.
            let dir = std::env::var("UGDS_DATA_DIR")
                .map(std::path::PathBuf::from)
                .unwrap_or_else(|_| {
                    app.path()
                        .app_data_dir()
                        .unwrap_or_else(|_| std::path::PathBuf::from("."))
                });
            let store = Store::open(&dir.join("ugds.sqlite3"))?;
            blender::init(&dir);
            app.manage(trials::Storage(dir));
            app.manage(store);
            let pricing = Pricing::from_json(include_str!("../pricing.json"))?;
            app.manage(pricing);

            // The window is built here instead of from the config so that
            // UGDS_WEBVIEW_DATA_DIR can move the WebView2 profile. WebView2 refuses
            // a second environment on one profile when the browser arguments
            // differ, so without this a test run that opens a DevTools port
            // cannot start while the app is already open.
            let local_revision=option_env!("ULTRA_LOCAL_REVISION").filter(|s|
                (7..=40).contains(&s.len()) && s.bytes().all(|b|b.is_ascii_hexdigit()));
            let mut window = tauri::WebviewWindowBuilder::new(
                app,
                "main",
                tauri::WebviewUrl::App("index.html".into()),
            )
            .on_page_load(|window, payload| {
                if matches!(payload.event(), tauri::webview::PageLoadEvent::Started) {
                    window.state::<dictation::Dictation>().stop();
                    window.state::<play::embedded::Embedded>().close();
                }
            })
            .title(match local_revision {
                Some(rev) => format!("Ultra Game Dev Studio · Local build {rev}"),
                None => format!("Ultra Game Dev Studio v{}", env!("CARGO_PKG_VERSION")),
            })
            .initialization_script(format!("window.__STUDIO_OS__ = '{}';window.__STUDIO_LOCAL_REVISION__ = {};",
                std::env::consts::OS,serde_json::json!(local_revision)))
            .initialization_script(format!("window.__STUDIO_TEAM_LAUNCH__ = {};",
                app.state::<team_invite::Inbox>().pending()))
            // Let the HTML drop target receive user-selected files on Windows.
            .disable_drag_drop_handler()
            .inner_size(1400.0, 900.0)
            .min_inner_size(960.0, 600.0);

            if let Ok(dir) = std::env::var("UGDS_WEBVIEW_DATA_DIR") {
                if !dir.trim().is_empty() {
                    window = window.data_directory(std::path::PathBuf::from(dir));
                }
            }
            // Exercise the packaged WebKit UI and native IPC in an isolated CI profile.
            #[cfg(unix)]
            if probing_disabled() && std::env::var_os("UGDS_DATA_DIR").is_some()
                && std::env::args().any(|arg| arg == "--studio-smoke-test") {
                window = window.initialization_script(r#"
                    window.addEventListener('load', () => {
                        const timer = setInterval(async () => {
                            if (!document.querySelector('.director-room textarea')) return;
                            clearInterval(timer);
                            const projects = await window.__TAURI__.core.invoke('list_projects');
                            if (Array.isArray(projects)) document.title = 'UGDS_SMOKE_READY';
                        }, 100);
                    });"#).on_document_title_changed(|window, title| {
                        if title == "UGDS_SMOKE_READY" {
                            println!("Studio Director and IPC ready");
                            window.app_handle().exit(0);
                        }
                    });
            }
            window.build()?;
            Ok(())
        })
        .manage(Providers::default())
        .manage(jobs::Hub::default())
        .manage(play::Preview::default())
        .manage(play::embedded::Embedded::default())
        .manage(play::unity_web::WebPlayer::default())
        .manage(mobile::Remote::default())
        .on_window_event(|window,event|{
            if window.label()=="main"&&matches!(event,tauri::WindowEvent::Focused(false)|tauri::WindowEvent::CloseRequested{..}|tauri::WindowEvent::Destroyed){
                window.state::<dictation::Dictation>().stop();
            }
            if window.label()=="main"&&matches!(event,tauri::WindowEvent::Destroyed){
                window.state::<play::embedded::Embedded>().close();
                tauri::async_runtime::block_on(window.state::<mobile::Remote>().shutdown());
                window.state::<jobs::Hub>().stop_all();
                tauri::async_runtime::block_on(unreal::background::shutdown());
            }
        })
        .manage(verify::Running::default())
        .manage(updates::Installer::default())
        .invoke_handler(tauri::generate_handler![
            autopilot_target,
            autopilot_request,
            sculta::sculta_available,
            sculta::sculta_export,
            team_invite::take_team_invite,
            team_invite::team_links_enabled,
            team_invite::enable_team_links,
            assignment::output_digests,
            godot::godot_pilot,
            checkpoint::checkpoint_begin,
            checkpoint::checkpoint_finish,
            checkpoint::checkpoint_preview,
            checkpoint::checkpoint_restore,
            shader_export::export_shader,
            provider_policy::project_provider_policy,
            provider_policy::set_project_provider_policy,
            trials::cleanup::trial_storage,
            github::team::team_checkout,
            github::team::preflight::team_preflight,
            github::team::team_manifest,
            github::team::team_move,
            github::team::review::team_packet,
            github::team::review::team_credits,
            github::team::reservations::team_reservation,
            verify::roblox::prepare_roblox_session,
            verify::rerun_failed_test,
            verify::repair_unity_project,
            unreal::unreal_confirm_source,
            worker_approval_projects,
            stop_worker_approvals,
            worker_permission_history,
            save_build_state,
            play::launch_saved,
            play::share::preview_tester_package,
            play::share::export_tester_package,
            unreal::package::package_unreal,
            unreal::package::cancel_package,
            unreal::smoke::smoke_unreal,
            blender::blender_status,
            blender::choose_blender,
            blender::setup::blender_setup,
            starter::install_starters,
            github::cloud::cloud_team_read,
            github::cloud::cloud_team_revision,
            github::cloud::cloud_team_write,
            github::github_status,
            github::github_repos,
            github::github_clone,
            github::github_link,
            github::github_guide,
            github::github_login,
            prerequisites::engine_prerequisites,
            prerequisites::engine_guide,
            director_tool_reply,
            verify::prepare_unity_project,
            dictation::start_dictation,
            dictation::finish_dictation,
            dictation::cancel_dictation,
            mobile::mobile_addresses,
            mobile::mobile_lan_pair,
            mobile::mobile_start,
            mobile::mobile_next,
            mobile::mobile_reply,
            mobile::mobile_stop,
            check_studio_update,
            install_studio_update,
            open_studio_releases,
            studio_tool,
            run_check,
            check_history,
            review_changes,
            inspect_game,
            workspace::verify_unreal_content,
            play::latest_build,
            play::embedded::unity_embed,
            play::unity_web::start_unity_web,
            play::unity_web::stop_unity_web,
            play::open_game_folder,
            play::launch_latest,
            read_asset,
            latest_game_frame,
            preview_motion,
            install_motion,
            export_world,
            unreal::unreal_installations,
            unreal::unreal_status,
            unreal::background::engine_control,
            save_inputs,
            project_adapter,
            choose_adapter,
            list_sources,
            read_source,
            project_profile,
            start_job,
            trials::prepare_trial,
            trials::read_trial,
            trials::import_trial,
            list_jobs,
            background_approvals,
            worker_auto_approve,
            set_worker_auto_approve,
            enable_worker_routine,
            cancel_job,
            answer_job,
            detect_agents,
            provider_setup::provider_catalog,
            provider_setup::provider_guide,
            provider_setup::saved_model_server,
            provider_setup::configure_model_server,
            account_status,
            scan_agents,
            probe_agent,
            environment_status,
            list_projects,
            remove_projects,
            create_project,
            pick_project_folder,
            write_project_file,
            get_ledger,
            project_totals,
            acp_connect,
            director_connect,
            piece_connect,
            chat_sessions,
            acp_prompt,
            acp_set_config,
            acp_set_permission_policy,
            acp_respond_permission,
            acp_disconnect
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|_app, _event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = _event {
                team_invite::opened(_app, &urls);
            }
        });
}
