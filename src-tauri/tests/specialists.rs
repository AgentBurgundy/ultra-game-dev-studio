use std::{fs, time::Duration};
use ugds_lib::{jobs::{Hub, Spec}, pricing::Pricing, store::Store};

// This integration binary owns its environment. No real CLI is invoked.
#[tokio::test]
async fn concurrent_specialists_keep_approvals_and_project_history_separate() {
    let root = std::env::temp_dir().join(format!("ugds-jobs-{}",std::process::id()));
    let other = root.join("other");
    fs::create_dir_all(&other).unwrap();
    let db = root.join("history.db");
    let store = Store::open(&db).unwrap();
    let project = store.create_project("First",root.to_str().unwrap()).unwrap().id;
    let second = store.create_project("Second",other.to_str().unwrap()).unwrap().id;
    let cfg = root.join("fake.json");
    let log = root.join("wire.jsonl");
    fs::write(&cfg,serde_json::json!({"permission":true,"log":log}).to_string()).unwrap();
    let script = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../harness/fake-agent.mjs");
    std::env::set_var("UGDS_AGENT_CMD", format!(r#"node "{}" --config "{}""#,script.display(),cfg.display()));
    let pricing = Pricing::from_json(include_str!("../pricing.json")).unwrap();
    let hub = Hub::default();
    let task = |agent:&str,scope:&str| Spec{
        inputs:vec![],agent:agent.into(),project_id:project,role:"code".into(),model:None,
        effort:"medium".into(),goal:"Check jump".into(),prompt:"Check jump".into(),
        scope:scope.into(),engine:"Roblox".into()
    };
    let a = hub.start(&store,task("claude","src/player")).unwrap();
    assert!(hub.start(&store,task("codex","SRC/player/jump")).is_err());
    let b = hub.start(&store,task("codex","ui")).unwrap();
    let c = hub.start(&store,task("mcode","assets")).unwrap();
    assert!(hub.get(a.snapshot().id,second).is_err());
    let decisions = async {
        while [&a,&b,&c].iter().any(|j|j.snapshot().approvals.is_empty()) {
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
        let id = a.snapshot().approvals[0]["requestId"].as_u64().unwrap();
        assert!(a.answer(id,"bogus".into()).await.is_err());
        a.answer(id,"reject_once".into()).await.unwrap();
        b.stop();
        assert_eq!(c.snapshot().approvals.len(),1);
        c.answer(id,"allow_once".into()).await.unwrap();
    };
    tokio::time::timeout(Duration::from_secs(15),async {
        // Even in Auto, a request escalated by Claude still waits for the user.
        tokio::join!(a.execute_in(&store,&pricing,false,true), b.execute(&store,&pricing), c.execute(&store,&pricing), decisions);
    }).await.unwrap();
    for j in [&a,&b,&c] {
        assert!(j.snapshot().approvals.is_empty());
        hub.finish(&store,j).unwrap();
    }
    assert!(a.snapshot().auto_review);
    assert!(!c.snapshot().auto_review);
    assert_eq!(b.snapshot().status,"cancelled");
    assert_eq!(c.snapshot().status,"review");
    let responses:Vec<_>=fs::read_to_string(log).unwrap().lines()
        .filter_map(|l|serde_json::from_str::<serde_json::Value>(l).ok())
        .filter(|v|v["kind"]=="host-response").collect();
    for choice in ["allow_once","reject_once"] {
        assert!(responses.iter().any(|r|r.to_string().contains(choice)), "{responses:?}");
    }
    drop(store);
    let reopened = Store::open(&db).unwrap();
    assert_eq!(hub.list(&reopened,project).unwrap().len(),3);
    assert!(hub.list(&reopened,second).unwrap().is_empty());
}
