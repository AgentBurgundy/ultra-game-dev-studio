//! Three independent ACP channels. The paid test is explicitly opt-in.
use std::{path::Path, sync::{Arc, Mutex}, time::{Duration, Instant}};
use tokio::time::timeout;
use ugds_lib::{acp::{ConnectOptions, EventSink, Providers}, pricing::Pricing, store::Store};

#[derive(Default)]
struct Reply(Mutex<String>);
impl EventSink for Reply {
    fn emit(&self, event: &str, p: serde_json::Value) {
        if event == "acp://update" && p["kind"] == "agent_message_chunk" {
            if let Some(s) = p.pointer("/update/content/text").and_then(|v| v.as_str()) {
                self.0.lock().unwrap().push_str(s);
            }
        }
    }
}

fn reason(error: &str) -> &'static str {
    let e = error.to_lowercase();
    if e.contains("migration.lock") { "profile migration lock denied" }
    else if e.contains("hard link") { "profile requires hard links" }
    else if e.contains("sqlite") || e.contains("database") { "database unavailable" }
    else if e.contains("auth") || e.contains("login") { "sign-in required" }
    else if e.contains("denied") || e.contains("eperm") { "access denied" }
    else if e.contains("permissionmode") || e.contains("mode rejected") { "permission mode rejected" }
    else if e.contains("network") || e.contains("connect") || e.contains("unavailable") { "connection failed" }
    else { "adapter or model error" }
}

async fn exercise(live: bool) {
    let root = std::env::temp_dir().join(format!("ugds-parallel-{}-{live}",std::process::id()));
    let dir = root.join("empty");
    std::fs::create_dir_all(&dir).unwrap();
    let store = Store::open(&root.join("runs.db")).unwrap();
    let project = store.create_project("Parallel check",dir.to_str().unwrap()).unwrap();
    let pricing = Pricing::from_json(include_str!("../pricing.json")).unwrap();
    let pool = Providers::default();
    let connect = |id: &'static str| {
        let mgr = pool.get(id).unwrap();
        let command_override = if live {
            assert!(std::env::var_os("UGDS_AGENT_CMD").is_none(), "Remove the test override before live verification");
            None
        } else {
            let cfg = root.join(format!("{id}.json"));
            let script = Path::new(env!("CARGO_MANIFEST_DIR")).join("../harness/fake-agent.mjs");
            let data = serde_json::json!({"sessionId":id,"reply":format!("READY-{id}"),
                "replyDelayMs":35,"replyChunk":2,"shortKeys":id=="claude"});
            std::fs::write(&cfg,data.to_string()).unwrap();
            Some(format!(r#"node "{}" --config "{}""#,script.display(),cfg.display()))
        };
        let opts = ConnectOptions{agent_id:id.into(),project_id:project.id,cwd:project.path.clone(),
            model:None,effort:Some("medium".into()),permission_mode:Some("default".into()),
            context_window:None,command_override};
        async move {
            mgr.set_policy("deny").await;
            let reply = Arc::new(Reply::default());
            match timeout(Duration::from_secs(70),mgr.connect(reply.clone(),opts)).await {
                Ok(Ok(info)) => { println!("{id} connected"); Some((info.session_id,reply)) }
                Ok(Err(e)) => { println!("{id} handshake failed ({})",reason(&e)); None }
                Err(_) => { println!("{id} handshake timed out"); None }
            }
        }
    };
    let (a,b,c) = tokio::join!(connect("claude"),connect("codex"),connect("mcode"));
    let run = |id: &'static str, session: Option<(String,Arc<Reply>)>| {
        let (mgr,db,prices) = (pool.get(id).unwrap(),&store,&pricing);
        async move {
            let (sid,reply) = session?;
            let marker = format!("READY-{id}");
            let text = format!("Do not call any tools or access files. Reply with only {marker}");
            let start = Instant::now();
            let result = timeout(Duration::from_secs(60),mgr.prompt_checked(&text,db,prices,Some((project.id,&sid)))).await;
            let end = Instant::now();
            match result {
                Ok(Ok(out)) if out.stop_reason=="end_turn" && reply.0.lock().unwrap().trim()==marker => {
                    println!("{id} verified in {} ms",(end-start).as_millis());
                    Some((start,end))
                }
                Ok(Ok(_)) => { println!("{id} missing or mismatched reply"); None }
                Ok(Err(e)) => { println!("{id} turn failed ({})",reason(&e)); None }
                Err(_) => { println!("{id} turn timed out"); None }
            }
        }
    };
    let (x,y,z) = tokio::join!(run("claude",a),run("codex",b),run("mcode",c));
    for id in ["claude","codex","mcode"] { pool.get(id).unwrap().disconnect().await.unwrap(); }
    let times: Vec<_> = [x,y,z].into_iter().flatten().collect();
    assert_eq!(times.len(),3,"All three replies must match their own channel");
    assert!(times.iter().map(|t|t.0).max() < times.iter().map(|t|t.1).min(),"No three-way overlap");
    assert_eq!(store.ledger(project.id).unwrap().rows.len(),3);
}

#[tokio::test]
async fn parallel_sessions() { exercise(false).await; }

#[tokio::test]
#[ignore = "Sends one minimal prompt to each installed provider. May consume credits."]
async fn live_parallel_turns() { exercise(true).await; }
