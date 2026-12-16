//! End-to-end tests for the ACP core, driven against the scriptable fake agent
//! in harness/fake-agent.mjs.
//!
//! These exercise the same code the app runs — spawn, initialize, session,
//! config, streaming, permissions, usage normalisation and the ledger — with no
//! window and no Tauri runtime, because the core talks to an EventSink.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::{json, Value};
use tokio::sync::mpsc::{UnboundedReceiver, UnboundedSender};
use ugds_lib::acp::{AcpManager, ConnectInfo, ConnectOptions, EventSink, PromptOutcome};
use ugds_lib::pricing::Pricing;
use ugds_lib::store::Store;

const TIMEOUT: Duration = Duration::from_secs(30);

// ---- event sink -------------------------------------------------------------

struct Recorder {
    events: Arc<Mutex<Vec<(String, Value)>>>,
    tx: UnboundedSender<(String, Value)>,
}

impl EventSink for Recorder {
    fn emit(&self, event: &str, payload: Value) {
        let pair = (event.to_string(), payload);
        self.events.lock().unwrap().push(pair.clone());
        let _ = self.tx.send(pair);
    }
}

fn recorder() -> (Arc<Recorder>, UnboundedReceiver<(String, Value)>) {
    let (tx, rx) = tokio::sync::mpsc::unbounded_channel();
    (
        Arc::new(Recorder { events: Arc::new(Mutex::new(Vec::new())), tx }),
        rx,
    )
}

// ---- fixtures ---------------------------------------------------------------

fn workdir(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join("ugds-harness").join(name);
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

fn fake_agent_script() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("harness")
        .join("fake-agent.mjs")
}

fn write_config(dir: &Path, cfg: Value) -> PathBuf {
    let p = dir.join("agent-config.json");
    std::fs::write(&p, serde_json::to_string(&cfg).unwrap()).unwrap();
    p
}

fn agent_command(cfg_path: &Path) -> String {
    format!(
        "node \"{}\" --config \"{}\"",
        fake_agent_script().display(),
        cfg_path.display()
    )
}

fn read_log(path: &Path) -> Vec<Value> {
    std::fs::read_to_string(path)
        .unwrap_or_default()
        .lines()
        .filter(|l| !l.trim().is_empty())
        .map(|l| serde_json::from_str::<Value>(l).expect("log line is JSON"))
        .collect()
}

fn requests(log: &[Value], method: &str) -> Vec<Value> {
    log.iter()
        .filter(|e| {
            e.get("kind").and_then(|k| k.as_str()) == Some("request")
                && e.get("method").and_then(|m| m.as_str()) == Some(method)
        })
        .cloned()
        .collect()
}

fn host_response(log: &[Value]) -> Value {
    log.iter()
        .find(|e| e.get("kind").and_then(|k| k.as_str()) == Some("host-response"))
        .expect("the agent never received an answer to its request")
        .clone()
}

fn opts(project_id: i64, cwd: &str, command: String) -> ConnectOptions {
    ConnectOptions {
        agent_id: "mcode".into(),
        project_id,
        cwd: cwd.into(),
        model: None,
        effort: None,
        permission_mode: None,
        context_window: None,
        command_override: Some(command),
    }
}

fn store(dir: &Path) -> Store {
    Store::open(&dir.join("ugds.sqlite3")).unwrap()
}

fn pricing() -> Pricing {
    Pricing::from_json(include_str!("../pricing.json")).unwrap()
}

async fn connect_ok(mgr: &AcpManager, sink: Arc<dyn EventSink>, o: ConnectOptions) -> ConnectInfo {
    tokio::time::timeout(TIMEOUT, mgr.connect(sink, o))
        .await
        .expect("connect timed out")
        .expect("connect failed")
}

async fn connect_err(mgr: &AcpManager, sink: Arc<dyn EventSink>, o: ConnectOptions) -> String {
    tokio::time::timeout(TIMEOUT, mgr.connect(sink, o))
        .await
        .expect("connect timed out")
        .err()
        .expect("connect should have failed")
}

async fn prompt_ok(mgr: &AcpManager, text: &str, s: &Store, p: &Pricing) -> PromptOutcome {
    tokio::time::timeout(TIMEOUT, mgr.prompt(text, s, p))
        .await
        .expect("prompt timed out")
        .expect("prompt failed")
}

async fn wait_event(rx: &mut UnboundedReceiver<(String, Value)>, name: &str) -> Value {
    let deadline = tokio::time::Instant::now() + TIMEOUT;
    loop {
        let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
        let (ev, payload) = tokio::time::timeout(remaining, rx.recv())
            .await
            .unwrap_or_else(|_| panic!("timed out waiting for {name}"))
            .expect("event channel closed");
        if ev == name {
            return payload;
        }
    }
}

// ---- connect ----------------------------------------------------------------

#[tokio::test]
async fn grok_and_gemini_use_their_advertised_session_controls() {
    for (id,effort) in [("grok","reasoning_effort"),("gemini","thought_level")] {
        let dir=workdir(&format!("session-{id}"));
        let log=dir.join("wire.jsonl");
        let cfg=write_config(&dir,json!({"dialect":id,"models":["basic","full"],"log":log}));
        let mgr=AcpManager::default();
        let (sink,_)=recorder();
        let s=store(&dir);
        let project=s.create_project(id,"C:/work").unwrap();
        let mut o=opts(project.id,"C:/work",agent_command(&cfg));
        o.agent_id=id.into();
        o.permission_mode=Some("default".into());
        o.effort=Some("high".into());
        o.model=Some("full".into());
        let info=connect_ok(&mgr,sink,o).await;
        assert_eq!(info.models,["basic","full"]);
        assert!(info.applied.contains(&format!("{effort}=high")));
        assert_eq!(info.applied.contains(&"mode=default".to_string()),id=="gemini");
        assert!(requests(&read_log(&log),"session/prompt").is_empty());
        assert_eq!(prompt_ok(&mgr,"test",&s,&pricing()).await.model,"full");
        mgr.disconnect().await.unwrap();
    }
}

#[tokio::test]
async fn opencode_pins_the_provider_and_rejects_cross_provider_overrides(){
    let dir=workdir("opencode-models");
    let s=store(&dir);
    let project=s.create_project("example","C:/work").unwrap();
    for kind in ugds_lib::ollama::Kind::ALL{
        let server=serde_json::from_value(json!({"kind":kind.agent(),"url":"http://nas.local:11434","models":["code:q4","code:q8"]})).unwrap();
        s.set_model_server(kind,Some(&server)).unwrap();
    }
    for (id,prefix,role) in [("deepseek","deepseek","plan"),("ollama","studio-ollama","build"),("magnitude","studio-magnitude","build")]{
        let models=[format!("{prefix}/code:q4"),format!("{prefix}/code:q8")];
        let log=dir.join(format!("{id}.jsonl"));
        let cfg=write_config(&dir,json!({"dialect":"opencode","expectedProvider":prefix,"log":log,
            "expectedServer":"http://nas.local:11434/v1","models":["unrelated/default",models[0],models[1],"other/model"]}));
        let mgr=AcpManager::default();
        let (sink,_)=recorder();
        let mut o=opts(project.id,"C:/work",agent_command(&cfg));
        o.agent_id=id.into();
        o.permission_mode=Some(role.into());
        o.effort=Some("medium".into());
        let info=mgr.connect_for(&s,sink.clone(),o.clone()).await.unwrap();
        assert_eq!(info.models,models);
        assert_eq!(info.current_model,Some(models[0].clone()));
        assert!(info.applied.contains(&format!("mode={role}")));
        assert!(!info.settings.to_string().contains("unrelated"));
        assert!(mgr.set_config("model","other/model").await.is_err());
        mgr.set_config("model",&models[1]).await.unwrap();
        assert_eq!(prompt_ok(&mgr,"example",&s,&pricing()).await.model,models[1]);
        mgr.disconnect().await.unwrap();
        o.model=Some("other/model".into());
        assert!(mgr.connect_for(&s,sink,o).await.is_err());
        assert_eq!(requests(&read_log(&log),"session/prompt").len(),1);
    }
}

#[tokio::test]
async fn claude_auto_unavailable_reverts_to_manual_no_bypass() {
    for (name,config) in [
        ("rejected", json!({"rejectConfigValues":["auto"]})),
        ("unavailable", json!({"manualOnly":true})),
    ] {
        let dir=workdir(&format!("claude-mode-{name}"));
        let cfg=write_config(&dir,config);
        let mgr=AcpManager::default();
        let (sink,_rx)=recorder();
        let mut o=opts(1,"C:/work",agent_command(&cfg));
        o.agent_id="claude".into();
        o.permission_mode=Some("auto".into());
        let info=connect_ok(&mgr,sink,o).await;
        assert_eq!(info.applied,["permissionMode=default"]);
        assert!(info.warnings.iter().any(|s|s.contains("Manual")));
        mgr.disconnect().await.unwrap();
    }
}

#[tokio::test]
async fn connect_initializes_and_creates_a_session() {
    let dir = workdir("connect");
    let log_path = dir.join("agent.log");
    let cfg = write_config(&dir, json!({ "log": log_path.to_string_lossy() }));
    let mgr = AcpManager::default();
    let (sink, _rx) = recorder();

    let info = connect_ok(&mgr, sink, opts(1, "C:/work", agent_command(&cfg))).await;

    assert_eq!(info.session_id, "fake-session-1");
    assert_eq!(
        info.models,
        vec!["claude-opus-5-5".to_string(), "claude-sonnet-5-5".to_string()]
    );
    assert_eq!(
        info.agent_info.get("name").and_then(|v| v.as_str()),
        Some("fake-acp-agent")
    );
    assert!(info.warnings.is_empty(), "{:?}", info.warnings);

    let log = read_log(&log_path);
    let init = &requests(&log, "initialize")[0];
    assert_eq!(
        init.pointer("/params/protocolVersion").and_then(|v| v.as_i64()),
        Some(1)
    );
    // We advertise no fs/terminal capabilities, so the agent must not expect them.
    assert_eq!(init.pointer("/params/clientCapabilities"), Some(&json!({})));

    let new_session = &requests(&log, "session/new")[0];
    assert_eq!(
        new_session.pointer("/params/cwd").and_then(|v| v.as_str()),
        Some("C:/work")
    );
    assert_eq!(new_session.pointer("/params/mcpServers"), Some(&json!([])));
}

#[tokio::test]
async fn advertised_short_keys_and_session_binding_are_respected() {
    let dir = workdir("short-keys");
    let log = dir.join("wire.log");
    let cfg = write_config(&dir, json!({"shortKeys":true,"log":log}));
    let mgr = AcpManager::default();
    let (sink, _rx) = recorder();
    let mut o = opts(1, "C:/work", agent_command(&cfg));
    o.agent_id = "claude".into();
    o.effort = Some("medium".into());
    o.permission_mode = Some("default".into());
    let info = connect_ok(&mgr, sink, o).await;
    assert_eq!(info.applied, ["effort=medium", "mode=default"]);
    let db = store(&dir);
    for expected in [(2, info.session_id.as_str()), (1, "old-session")] {
        assert!(mgr.prompt_checked("stale", &db, &pricing(), Some(expected)).await.is_err());
    }
    assert!(requests(&read_log(&log), "session/prompt").is_empty());
    mgr.disconnect().await.unwrap();
}

#[tokio::test]
async fn image_and_design_document_arrive_in_the_bound_prompt() {
    use ugds_lib::media::{decode, Upload};
    let dir = workdir("media");
    let log = dir.join("wire.log");
    let cfg = write_config(&dir, json!({"log":log}));
    let mgr = AcpManager::default();
    let (sink, _rx) = recorder();
    let info = connect_ok(&mgr, sink, opts(1, "C:/work", agent_command(&cfg))).await;
    let db = store(&dir);
    let png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR8cAAAAASUVORK5CYII=";
    let files = decode(vec![
        Upload {name:"hero.png".into(),data:png.into()},
        Upload {name:"game.md".into(),data:"SGVsbG8=".into()},
    ]).unwrap();
    mgr.prompt_files("Check the art", &db, &pricing(), Some((1,&info.session_id)), files, false).await.unwrap();
    let requests = requests(&read_log(&log), "session/prompt");
    let blocks = &requests[0]["params"]["prompt"];
    assert_eq!(blocks[0]["text"], "Check the art");
    assert_eq!(blocks[3], json!({"type":"image","mimeType":"image/png","data":png}));
    assert!(blocks[4]["text"].as_str().unwrap().contains("Hello"));
    mgr.disconnect().await.unwrap();
}

#[tokio::test]
async fn codex_writer_uses_sandboxed_writes_only_when_advertised() {
    for (profile,expected) in [("workspace-write","workspace-write"),("agent","agent"),("","read-only")] {
        let dir = workdir(&format!("writer-mode-{expected}"));
        let cfg = write_config(&dir, json!({"grouped":true,"workspaceMode":profile}));
        let mgr = AcpManager::default();
        let (sink, _rx) = recorder();
        let mut o = opts(1, "C:/work", agent_command(&cfg));
        o.agent_id = "codex".into();
        o.permission_mode = Some("workspace-write".into());
        let info = connect_ok(&mgr, sink, o).await;
        assert_eq!(info.applied, [format!("mode={expected}")]);
        mgr.disconnect().await.unwrap();
    }
}

#[tokio::test]
async fn codex_selects_read_only_from_grouped_modes() {
    let dir = workdir("grouped-modes");
    let cfg = write_config(&dir, json!({"grouped":true,"rejectConfigValues":["default"]}));
    let mgr = AcpManager::default();
    let (sink, _rx) = recorder();
    let mut o = opts(1, "C:/work", agent_command(&cfg));
    o.agent_id = "codex".into();
    o.permission_mode = Some("default".into());
    let info = connect_ok(&mgr, sink, o).await;
    assert_eq!(info.applied, ["mode=read-only"]);
    mgr.disconnect().await.unwrap();
}

#[tokio::test]
async fn model_routes_match_the_current_session_catalog() {
    let dir = workdir("model-routing");
    let log = dir.join("requests.log");
    let cfg = write_config(&dir, json!({
        "log": log, "models":["first","second","both"],
        "nativeModels":["first","both","third[high]"],"rejectConfigValues":["first","both"]
    }));
    let mgr = AcpManager::default();
    let (sink, _rx) = recorder();
    let mut o = opts(1, "C:/work", agent_command(&cfg));
    o.model = Some("first".into());
    let info = connect_ok(&mgr, sink, o).await;
    assert_eq!(info.current_model.as_deref(),Some("first"));
    assert!(requests(&read_log(&log), "session/set_config_option").is_empty());
    assert!(mgr.set_config("model","stale").await.unwrap_err().contains("did not offer"));
    mgr.set_config("model","third[high]").await.unwrap();
    assert!(requests(&read_log(&log), "session/set_config_option").is_empty());
    mgr.set_config("model","second").await.unwrap();
    mgr.set_config("model","both").await.unwrap();
    let events = read_log(&log);
    let sent = requests(&events,"session/set_model");
    assert_eq!(sent.len(),2);
    assert_eq!(sent[0]["params"]["modelId"],"third[high]");
    assert_eq!(sent[1]["params"]["modelId"],"both");
    assert!(requests(&events,"session/prompt").is_empty());
    mgr.disconnect().await.unwrap();
}

#[tokio::test]
async fn model_selector_uses_advertised_key_and_checks_confirmation() {
    for ignore in [false, true] {
        let dir = workdir(if ignore {"ignored-selection"} else {"typed-selection"});
        let cfg = write_config(&dir, json!({
            "models":["first","second"],"nativeModels":["first"],
            "modelKey":"engine_model","typedSelector":true,"ignoreModel":ignore
        }));
        let mgr = AcpManager::default();
        let (sink, _rx) = recorder();
        let mut o = opts(1, "C:/work", agent_command(&cfg));
        o.model = Some("second".into());
        let result = mgr.connect(sink,o).await;
        if ignore {
            assert!(result.err().unwrap().contains("different model"));
        } else {
            assert_eq!(result.unwrap().current_model.as_deref(), Some("second"));
            mgr.disconnect().await.unwrap();
        }
    }
}

#[tokio::test]
async fn config_is_applied_model_first() {
    let dir = workdir("config-order");
    let log_path = dir.join("agent.log");
    let cfg = write_config(&dir, json!({ "log": log_path.to_string_lossy() }));
    let mgr = AcpManager::default();
    let (sink, _rx) = recorder();

    let mut o = opts(1, "C:/work", agent_command(&cfg));
    o.model = Some("claude-sonnet-5-5".into());
    o.effort = Some("low".into());
    o.context_window = Some("400000".into());
    o.permission_mode = Some("default".into());

    let info = connect_ok(&mgr, sink, o).await;

    assert_eq!(
        info.applied,
        vec![
            "model=claude-sonnet-5-5".to_string(),
            "thinkingEffort=low".to_string(),
            "contextWindow=400000".to_string(),
            "permissionMode=default".to_string(),
        ]
    );

    let log = read_log(&log_path);
    let sent = requests(&log, "session/set_config_option");
    let order: Vec<String> = sent
        .iter()
        .map(|r| {
            r.pointer("/params/configId")
                .and_then(|v| v.as_str())
                .unwrap()
                .to_string()
        })
        .collect();
    // Changing the model resets effort and context window, so model must be first.
    assert_eq!(order, ["model", "thinkingEffort", "contextWindow", "permissionMode"]);

    // Real agents only accept the flat shape.
    assert_eq!(
        sent[0].pointer("/params/value").and_then(|v| v.as_str()),
        Some("claude-sonnet-5-5")
    );
    assert!(sent[0].pointer("/params/configOption").is_none());
}

#[tokio::test]
async fn a_rejected_config_value_is_a_warning_not_a_failure() {
    let dir = workdir("config-reject");
    let log_path = dir.join("agent.log");
    let cfg = write_config(
        &dir,
        json!({ "log": log_path.to_string_lossy(), "rejectConfigValues": ["max"] }),
    );
    let mgr = AcpManager::default();
    let (sink, _rx) = recorder();

    let mut o = opts(1, "C:/work", agent_command(&cfg));
    o.effort = Some("max".into());
    o.permission_mode = Some("default".into());

    let info = connect_ok(&mgr, sink, o).await;

    assert_eq!(info.applied, vec!["permissionMode=default".to_string()]);
    assert_eq!(info.warnings.len(), 1, "{:?}", info.warnings);
    assert!(
        info.warnings[0].contains("thinkingEffort not applied"),
        "{}",
        info.warnings[0]
    );
}

#[tokio::test]
async fn an_initialize_error_is_surfaced() {
    let dir = workdir("init-error");
    let cfg = write_config(&dir, json!({ "initError": true }));
    let mgr = AcpManager::default();
    let (sink, _rx) = recorder();

    let err = connect_err(&mgr, sink, opts(1, "C:/work", agent_command(&cfg))).await;
    assert!(err.contains("initialize failed"), "{err}");
}

#[tokio::test]
async fn a_missing_agent_binary_fails_fast() {
    let dir = workdir("missing-binary");
    let _ = &dir;
    let mgr = AcpManager::default();
    let (sink, _rx) = recorder();

    let err = connect_err(
        &mgr,
        sink,
        opts(1, "C:/work", "ugds-no-such-agent-binary-xyz".into()),
    )
    .await;
    assert!(!err.is_empty());
}

#[tokio::test]
async fn an_unknown_agent_id_without_an_override_is_rejected() {
    if std::env::var("UGDS_AGENT_CMD").is_ok() {
        return; // an override is in force for this process
    }
    let mgr = AcpManager::default();
    let (sink, _rx) = recorder();
    let mut o = opts(1, "C:/work", String::new());
    o.command_override = None;
    o.agent_id = "nope".into();

    let err = connect_err(&mgr, sink, o).await;
    assert!(err.contains("unknown agent"), "{err}");
}

// ---- prompting --------------------------------------------------------------

#[tokio::test]
async fn director_answers_are_complete_and_bound_to_one_connection_and_prompt() {
    struct Director;
    impl EventSink for Director {
        fn director(&self) -> bool { true }
        // Deliberately discard all streamed events to exercise late WebView delivery.
        fn emit(&self, _: &str, _: Value) {}
    }
    let dir = workdir("director-ordered-reply");
    let first = "Opening the workspace.\n<<<STUDIO>>>{\"tool\":\"open\",\"page\":\"teams\"}";
    let cfg = write_config(&dir, json!({
        "sessionId":"fixed", "replyChunk":3, "replyDelayMs":0, "turnReplies":[first,"Second answer"]
    }));
    let mgr = AcpManager::default();
    let db = store(&dir);
    let project = db.create_project("demo","C:/work").unwrap();
    let options = opts(project.id, "C:/work", agent_command(&cfg));
    let before = connect_ok(&mgr, Arc::new(Director), options.clone()).await;
    assert_ne!(before.session_id, "fixed");
    for expected in [first,"Second answer"] {
        let outcome = prompt_ok(&mgr, "message", &db, &pricing()).await;
        assert_eq!(outcome.director_reply.as_deref(), Some(expected));
    }
    mgr.disconnect().await.unwrap();
    let after = connect_ok(&mgr, Arc::new(Director), options).await;
    assert_ne!(after.session_id, before.session_id);
    assert!(mgr.prompt_checked("stale", &db, &pricing(), Some((project.id,&before.session_id))).await.is_err());
    assert_eq!(db.ledger(project.id).unwrap().total_turns, 2);
    mgr.disconnect().await.unwrap();
}

#[tokio::test]
async fn a_prompt_streams_and_is_recorded_in_the_ledger() {
    let dir = workdir("prompt");
    let log_path = dir.join("agent.log");
    let cfg = write_config(
        &dir,
        json!({ "log": log_path.to_string_lossy(), "reply": "hello from the fake agent" }),
    );
    let mgr = AcpManager::default();
    let (sink, _rx) = recorder();
    let events = sink.events.clone();

    let s = store(&dir);
    let project = s.create_project("demo", "C:/work").unwrap();
    let info = connect_ok(&mgr, sink, opts(project.id, "C:/work", agent_command(&cfg))).await;
    assert_eq!(info.session_id, "fake-session-1");

    let outcome = prompt_ok(&mgr, "build me a level", &s, &pricing()).await;
    assert!(outcome.director_reply.is_none());

    assert_eq!(outcome.stop_reason, "end_turn");
    assert_eq!(outcome.model, "claude-opus-5-5");
    assert_eq!(outcome.input_tokens, 1840);
    assert_eq!(outcome.output_tokens, 512);
    assert_eq!(outcome.cache_read_tokens, 42100);
    assert_eq!(outcome.cache_write_tokens, 1200);
    assert!(outcome.priced);

    let expected = pricing()
        .estimate("claude-opus-5-5", 1840, 512, 42100, 1200, 0)
        .unwrap();
    assert!((outcome.cost_usd.unwrap() - expected).abs() < 1e-12);

    let captured = events.lock().unwrap().clone();
    let mut streamed = String::new();
    for (name, payload) in &captured {
        if name != "acp://update" {
            continue;
        }
        let kind = payload.get("kind").and_then(|k| k.as_str()).unwrap_or("");
        assert_ne!(kind, "available_commands_update", "noise leaked to the UI");
        if kind == "agent_message_chunk" {
            streamed.push_str(
                payload
                    .pointer("/update/content/text")
                    .and_then(|t| t.as_str())
                    .unwrap_or(""),
            );
        }
    }
    assert_eq!(streamed, "hello from the fake agent");
    assert!(captured.iter().any(|(n, p)| {
        n == "acp://update" && p.get("kind").and_then(|k| k.as_str()) == Some("usage_update")
    }));

    let ledger = s.ledger(project.id).unwrap();
    assert_eq!(ledger.total_turns, 1);
    assert_eq!(ledger.total_input, 1840);
    assert_eq!(ledger.total_output, 512);
    assert_eq!(ledger.total_cache_read, 42100);
    assert_eq!(ledger.total_cache_write, 1200);
    assert_eq!(ledger.unpriced_turns, 0);
    assert!((ledger.total_cost_usd - expected).abs() < 1e-12);
}

#[tokio::test]
async fn usage_field_spellings_are_normalized() {
    for (variant, input, output, cache_read, cache_write) in [
        ("codex", 20516i64, 4100i64, 13056i64, 2000i64),
        ("claude", 1840, 512, 17421, 49942),
    ] {
        let dir = workdir(&format!("usage-{variant}"));
        let cfg = write_config(&dir, json!({ "usageVariant": variant }));
        let mgr = AcpManager::default();
        let (sink, _rx) = recorder();
        let s = store(&dir);
        let project = s.create_project("demo", "C:/work").unwrap();
        connect_ok(&mgr, sink, opts(project.id, "C:/work", agent_command(&cfg))).await;

        let outcome = prompt_ok(&mgr, "hi", &s, &pricing()).await;
        assert_eq!(outcome.input_tokens, input, "{variant} input");
        assert_eq!(outcome.output_tokens, output, "{variant} output");
        assert_eq!(outcome.cache_read_tokens, cache_read, "{variant} cache read");
        assert_eq!(outcome.cache_write_tokens, cache_write, "{variant} cache write");

        let ledger = s.ledger(project.id).unwrap();
        assert_eq!(ledger.total_cache_write, cache_write, "{variant} ledger");
    }
}

#[tokio::test]
async fn an_unpriced_model_is_recorded_without_a_cost() {
    let dir = workdir("unpriced");
    let cfg = write_config(&dir, json!({ "turnModel": "minimax-m4" }));
    let mgr = AcpManager::default();
    let (sink, _rx) = recorder();
    let s = store(&dir);
    let project = s.create_project("demo", "C:/work").unwrap();
    connect_ok(&mgr, sink, opts(project.id, "C:/work", agent_command(&cfg))).await;

    let outcome = prompt_ok(&mgr, "hi", &s, &pricing()).await;
    assert_eq!(outcome.model, "minimax-m4");
    assert!(!outcome.priced);
    assert!(outcome.cost_usd.is_none());

    let ledger = s.ledger(project.id).unwrap();
    assert_eq!(ledger.total_turns, 1);
    assert_eq!(ledger.unpriced_turns, 1);
    assert_eq!(ledger.total_cost_usd, 0.0);
    assert!(!ledger.rows[0].priced);
}

#[tokio::test]
async fn several_turns_accumulate_in_the_ledger() {
    let dir = workdir("multi-turn");
    let cfg = write_config(&dir, json!({ "reply": "ok" }));
    let mgr = AcpManager::default();
    let (sink, _rx) = recorder();
    let s = store(&dir);
    let project = s.create_project("demo", "C:/work").unwrap();
    connect_ok(&mgr, sink, opts(project.id, "C:/work", agent_command(&cfg))).await;

    prompt_ok(&mgr, "one", &s, &pricing()).await;
    prompt_ok(&mgr, "two", &s, &pricing()).await;

    let ledger = s.ledger(project.id).unwrap();
    assert_eq!(ledger.total_turns, 2);
    assert_eq!(ledger.total_input, 3680);
    assert_eq!(ledger.rows.len(), 1);
}

#[tokio::test]
async fn stdout_noise_and_stray_responses_are_ignored() {
    let dir = workdir("noise");
    let cfg = write_config(&dir, json!({ "noise": true, "reply": "still fine" }));
    let mgr = AcpManager::default();
    let (sink, _rx) = recorder();
    let s = store(&dir);
    let project = s.create_project("demo", "C:/work").unwrap();
    connect_ok(&mgr, sink, opts(project.id, "C:/work", agent_command(&cfg))).await;

    let outcome = prompt_ok(&mgr, "hi", &s, &pricing()).await;
    assert_eq!(outcome.stop_reason, "end_turn");
    assert_eq!(outcome.input_tokens, 1840);
}

#[tokio::test]
async fn an_agent_that_dies_mid_turn_fails_instead_of_hanging() {
    let dir = workdir("crash");
    let cfg = write_config(&dir, json!({ "crashOnPrompt": true }));
    let mgr = AcpManager::default();
    let (sink, _rx) = recorder();
    let s = store(&dir);
    let project = s.create_project("demo", "C:/work").unwrap();
    connect_ok(&mgr, sink, opts(project.id, "C:/work", agent_command(&cfg))).await;

    let result = tokio::time::timeout(TIMEOUT, mgr.prompt("hi", &s, &pricing()))
        .await
        .expect("the prompt hung after the agent died");
    assert!(result.is_err(), "a dead agent must produce an error");
}

// ---- permissions ------------------------------------------------------------

#[tokio::test]
async fn auto_allow_picks_an_allow_option() {
    let dir = workdir("perm-allow");
    let log_path = dir.join("agent.log");
    let cfg = write_config(
        &dir,
        json!({ "log": log_path.to_string_lossy(), "permission": true }),
    );
    let mgr = AcpManager::default();
    assert_eq!(mgr.set_policy("allow").await, "allow");
    let (sink, _rx) = recorder();
    let s = store(&dir);
    let project = s.create_project("demo", "C:/work").unwrap();
    connect_ok(&mgr, sink, opts(project.id, "C:/work", agent_command(&cfg))).await;

    prompt_ok(&mgr, "hi", &s, &pricing()).await;

    let log = read_log(&log_path);
    let resp = host_response(&log);
    assert_eq!(
        resp.pointer("/body/result/outcome/outcome").and_then(|v| v.as_str()),
        Some("selected")
    );
    assert_eq!(
        resp.pointer("/body/result/outcome/optionId").and_then(|v| v.as_str()),
        Some("allow_once")
    );
}

#[tokio::test]
async fn auto_deny_picks_a_reject_option() {
    let dir = workdir("perm-deny");
    let log_path = dir.join("agent.log");
    let cfg = write_config(
        &dir,
        json!({ "log": log_path.to_string_lossy(), "permission": true }),
    );
    let mgr = AcpManager::default();
    assert_eq!(mgr.set_policy("deny").await, "deny");
    let (sink, _rx) = recorder();
    let s = store(&dir);
    let project = s.create_project("demo", "C:/work").unwrap();
    connect_ok(&mgr, sink, opts(project.id, "C:/work", agent_command(&cfg))).await;

    prompt_ok(&mgr, "hi", &s, &pricing()).await;

    let log = read_log(&log_path);
    let resp = host_response(&log);
    assert_eq!(
        resp.pointer("/body/result/outcome/optionId").and_then(|v| v.as_str()),
        Some("reject_once")
    );
}

#[tokio::test]
async fn ask_policy_surfaces_the_request_and_waits_for_the_host() {
    let dir = workdir("perm-ask");
    let log_path = dir.join("agent.log");
    let cfg = write_config(
        &dir,
        json!({ "log": log_path.to_string_lossy(), "permission": true }),
    );
    let mgr = Arc::new(AcpManager::default());
    assert_eq!(mgr.set_policy("ask").await, "ask");
    let (sink, mut rx) = recorder();
    let s = Arc::new(store(&dir));
    let project = s.create_project("demo", "C:/work").unwrap();
    connect_ok(&mgr, sink, opts(project.id, "C:/work", agent_command(&cfg))).await;

    let mgr2 = mgr.clone();
    let s2 = s.clone();
    let turn = tokio::spawn(async move {
        let p = pricing();
        mgr2.prompt("hi", &s2, &p).await
    });

    let event = wait_event(&mut rx, "acp://permission").await;
    let request_id = event
        .get("requestId")
        .and_then(|v| v.as_u64())
        .expect("permission event carries a requestId");
    assert_eq!(
        event.pointer("/params/toolCall/title").and_then(|v| v.as_str()),
        Some("Write src/game/SpawnController.luau")
    );
    assert_eq!(
        event.pointer("/params/options").and_then(|v| v.as_array()).map(|a| a.len()),
        Some(3)
    );

    mgr.respond_permission(request_id, "allow_always".to_string())
        .await
        .expect("the host answer must be accepted");

    let outcome = tokio::time::timeout(TIMEOUT, turn)
        .await
        .expect("the turn never finished")
        .expect("prompt task panicked")
        .expect("prompt failed");
    assert_eq!(outcome.stop_reason, "end_turn");

    let log = read_log(&log_path);
    let resp = host_response(&log);
    assert_eq!(
        resp.pointer("/body/result/outcome/optionId").and_then(|v| v.as_str()),
        Some("allow_always")
    );
}

#[tokio::test]
async fn string_request_ids_survive_round_trip_and_stale_approval_cannot_replay() {
    let dir = workdir("string-permission-ids");
    let log_path = dir.join("agent.log");
    let cfg = write_config(&dir, json!({
        "log": log_path, "permission":true, "unknownRequest":true, "stringHostIds":true,
    }));
    let mgr = AcpManager::default();
    let s = store(&dir);
    let project = s.create_project("demo", "C:/work").unwrap();
    let mut previous = None;
    for _ in 0..2 {
        let (sink, mut rx) = recorder();
        connect_ok(&mgr, sink, opts(project.id, "C:/work", agent_command(&cfg))).await;
        let decide = async {
            let event = wait_event(&mut rx, "acp://permission").await;
            let id = event["requestId"].as_u64().unwrap();
            if let Some(old) = previous {
                assert_ne!(old, id);
                assert!(mgr.respond_permission(old, "allow_once".into()).await.is_err());
            }
            mgr.respond_permission(id, "reject_once".into()).await.unwrap();
            previous = Some(id);
        };
        let prices = pricing();
        tokio::join!(prompt_ok(&mgr, "hi", &s, &prices), decide);
        mgr.disconnect().await.unwrap();
    }
    let log = read_log(&log_path);
    let responses: Vec<_> = log.iter().filter(|e| e["kind"] == "host-response").collect();
    assert_eq!(responses.len(), 4);
    for turns in responses.chunks(2) {
        assert_eq!(turns[0]["body"]["id"], "request-10000");
        assert_eq!(turns[0]["body"]["error"]["code"], -32601);
        assert_eq!(turns[1]["body"]["id"], "request-10001");
        assert_eq!(turns[1]["body"]["result"]["outcome"]["optionId"], "reject_once");
    }
}

#[tokio::test]
async fn malformed_permission_is_cancelled_without_a_stuck_card() {
    let dir = workdir("malformed-permission");
    let log_path = dir.join("agent.log");
    let cfg = write_config(&dir, json!({
        "log": log_path, "permission":true, "permissionOptions":[
            {"kind":"allow_once","optionId":"same"}, {"kind":"reject_once","optionId":"same"}
        ]
    }));
    let mgr = AcpManager::default();
    let (sink, _rx) = recorder();
    let s = store(&dir);
    let project = s.create_project("demo", "C:/work").unwrap();
    connect_ok(&mgr, sink.clone(), opts(project.id, "C:/work", agent_command(&cfg))).await;
    prompt_ok(&mgr, "hi", &s, &pricing()).await;
    assert!(!sink.events.lock().unwrap().iter().any(|(k,_)| k=="acp://permission"));
    let response = host_response(&read_log(&log_path));
    assert_eq!(response["body"]["result"]["outcome"]["outcome"], "cancelled");
}

#[tokio::test]
async fn an_unsupported_host_method_is_refused_loudly() {
    let dir = workdir("unknown-method");
    let log_path = dir.join("agent.log");
    let cfg = write_config(
        &dir,
        json!({ "log": log_path.to_string_lossy(), "unknownRequest": true }),
    );
    let mgr = AcpManager::default();
    let (sink, _rx) = recorder();
    let s = store(&dir);
    let project = s.create_project("demo", "C:/work").unwrap();
    connect_ok(&mgr, sink, opts(project.id, "C:/work", agent_command(&cfg))).await;

    // The turn must still complete: an unanswered request would hang it.
    let outcome = prompt_ok(&mgr, "hi", &s, &pricing()).await;
    assert_eq!(outcome.stop_reason, "end_turn");

    let log = read_log(&log_path);
    let resp = host_response(&log);
    assert_eq!(
        resp.pointer("/body/error/code").and_then(|v| v.as_i64()),
        Some(-32601)
    );
    assert!(resp
        .pointer("/body/error/message")
        .and_then(|v| v.as_str())
        .unwrap()
        .contains("fs/read_text_file"));
}

// ---- session lifecycle ------------------------------------------------------

#[tokio::test]
async fn set_config_reports_the_new_current_values() {
    let dir = workdir("set-config");
    let log_path = dir.join("agent.log");
    let cfg = write_config(&dir, json!({ "log": log_path.to_string_lossy() }));
    let mgr = AcpManager::default();
    let (sink, _rx) = recorder();
    connect_ok(&mgr, sink, opts(1, "C:/work", agent_command(&cfg))).await;

    let out = tokio::time::timeout(TIMEOUT, mgr.set_config("thinkingEffort", "low"))
        .await
        .expect("set_config timed out")
        .expect("set_config failed");
    assert!(out.contains(&"thinkingEffort=low".to_string()), "{out:?}");
    assert!(out.contains(&"model=claude-opus-5-5".to_string()), "{out:?}");

    let log = read_log(&log_path);
    let last = requests(&log, "session/set_config_option").pop().unwrap();
    assert_eq!(
        last.pointer("/params/configId").and_then(|v| v.as_str()),
        Some("thinkingEffort")
    );
    assert_eq!(
        last.pointer("/params/value").and_then(|v| v.as_str()),
        Some("low")
    );
}

#[tokio::test]
async fn silent_prompt_has_no_deadline_and_can_still_be_stopped() {
    let dir = workdir("silent-prompt");
    let log = dir.join("agent.log");
    let cfg = write_config(&dir, json!({"hangOnPrompt":true, "log":log}));
    let mgr = Arc::new(AcpManager::default());
    let (sink, _rx) = recorder();
    let s = store(&dir);
    let project = s.create_project("demo", "C:/work").unwrap();
    connect_ok(&mgr, sink, opts(project.id, "C:/work", agent_command(&cfg))).await;
    let agent = mgr.clone();
    let turn = tokio::spawn(async move { agent.prompt("check poses", &s, &pricing()).await });

    // Wait for a real prompt before advancing the host clock without any
    // heartbeats, tool updates or permission requests from the agent.
    tokio::time::timeout(TIMEOUT, async {
        while !std::fs::read_to_string(&log).unwrap_or_default().contains("hanging on prompt") {
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    }).await.expect("fake agent never received the prompt");
    tokio::time::pause();
    tokio::time::advance(Duration::from_secs(7 * 24 * 60 * 60)).await;
    tokio::task::yield_now().await;
    tokio::time::resume();
    assert!(!turn.is_finished(), "silence must not end a turn");
    tokio::time::timeout(TIMEOUT, mgr.disconnect()).await.unwrap().unwrap();
    assert!(tokio::time::timeout(TIMEOUT, turn).await.unwrap().unwrap().is_err());
    assert_eq!(requests(&read_log(&log), "session/prompt").len(), 1);
}

#[tokio::test]
async fn disconnect_ends_the_session_and_allows_reconnecting() {
    let dir = workdir("disconnect");
    let cfg = write_config(&dir, json!({}));
    let mgr = AcpManager::default();
    let (sink, _rx) = recorder();
    let s = store(&dir);
    let project = s.create_project("demo", "C:/work").unwrap();
    connect_ok(&mgr, sink, opts(project.id, "C:/work", agent_command(&cfg))).await;

    tokio::time::timeout(TIMEOUT, mgr.disconnect())
        .await
        .expect("disconnect timed out")
        .expect("disconnect failed");

    let after = tokio::time::timeout(TIMEOUT, mgr.prompt("hi", &s, &pricing()))
        .await
        .expect("prompt after disconnect timed out");
    assert!(after.is_err(), "prompting a closed session must fail");

    let (sink2, _rx2) = recorder();
    let info = connect_ok(&mgr, sink2, opts(project.id, "C:/work", agent_command(&cfg))).await;
    assert_eq!(info.session_id, "fake-session-1");
}

#[tokio::test]
async fn an_agent_that_dies_while_a_permission_card_is_open_fails_the_turn() {
    let dir = workdir("perm-crash");
    let cfg = write_config(
        &dir,
        json!({ "permission": true, "crashAfterPermission": true }),
    );
    let mgr = Arc::new(AcpManager::default());
    mgr.set_policy("ask").await;
    let (sink, mut rx) = recorder();
    let s = Arc::new(store(&dir));
    let project = s.create_project("demo", "C:/work").unwrap();
    connect_ok(&mgr, sink, opts(project.id, "C:/work", agent_command(&cfg))).await;

    let mgr2 = mgr.clone();
    let s2 = s.clone();
    let turn = tokio::spawn(async move {
        let p = pricing();
        mgr2.prompt("hi", &s2, &p).await
    });

    let event = wait_event(&mut rx, "acp://permission").await;
    let request_id = event
        .get("requestId")
        .and_then(|v| v.as_u64())
        .expect("permission event carries a requestId");
    mgr.respond_permission(request_id, "allow_once".to_string())
        .await
        .expect("the host answer must be accepted");

    let result = tokio::time::timeout(TIMEOUT, turn)
        .await
        .expect("the turn hung after the agent died")
        .expect("prompt task panicked");
    assert!(result.is_err(), "a dead agent must fail the turn");

    // The connection stays dead: later calls must fail immediately, not hang.
    let again = tokio::time::timeout(TIMEOUT, mgr.prompt("again", &s, &pricing()))
        .await
        .expect("a prompt on a dead connection hung");
    assert!(again.is_err());
}

#[tokio::test]
async fn prompting_without_a_session_is_an_error() {
    let dir = workdir("no-session");
    let s = store(&dir);
    let result = tokio::time::timeout(TIMEOUT, mgr_prompt_unconnected(&s))
        .await
        .expect("prompt timed out");
    assert!(result.is_err());
}

async fn mgr_prompt_unconnected(s: &Store) -> Result<PromptOutcome, String> {
    let mgr = AcpManager::default();
    mgr.prompt("hi", s, &pricing()).await
}
