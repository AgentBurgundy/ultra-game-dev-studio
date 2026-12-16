//! This test binary owns its fake-agent environment. No live provider is used.
use serde_json::{json, Value};
use std::{fs, path::Path, time::Duration};
use tokio::time::{sleep, timeout};
use ugds_lib::{jobs::{Hub, Live, Spec}, pricing::Pricing, store::Store};

async fn pending(worker: &Live) -> u64 {
    loop {
        let snapshot = worker.snapshot();
        if let Some(p) = snapshot.approvals.first() {
            return p["requestId"].as_u64().unwrap();
        }
        assert!(snapshot.ended.is_none(), "{}", snapshot.activity);
        sleep(Duration::from_millis(15)).await;
    }
}

#[tokio::test]
async fn worker_auto_approve_drains_the_selected_project_and_follows_live_toggles() {
    let root = std::env::temp_dir().join(format!("ugds-auto-{}", std::process::id()));
    fs::create_dir_all(&root).unwrap();
    let store = Store::open(Path::new(":memory:")).unwrap();
    let project = |name: &str| {
        let folder = root.join(name);
        fs::create_dir_all(&folder).unwrap();
        store.create_project(name, folder.to_str().unwrap()).unwrap().id
    };
    let (first, other) = (project("first"), project("other"));
    let cfg = root.join("fake.json");
    let log = root.join("events.jsonl");
    fs::write(&log, "").unwrap();
    let configure = |title: &str| fs::write(&cfg, json!({
        "log": log, "permission": true, "permissionTitle": title, "reply": "Done",
        "permissionOptions": [
            {"kind": "allow_always", "optionId": "persistent"},
            {"kind": "reject_once", "optionId": "refused"},
            {"kind": "allow_once", "optionId": "one"}
        ]
    }).to_string()).unwrap();
    configure("Read project file");
    let script = Path::new(env!("CARGO_MANIFEST_DIR")).join("../harness/fake-agent.mjs");
    std::env::set_var("UGDS_AGENT_CMD", format!(r#"node "{}" --config "{}""#, script.display(), cfg.display()));
    let pricing = Pricing::from_json(include_str!("../pricing.json")).unwrap();
    let hub = Hub::default();
    let task = |project_id, scope: &str| Spec {
        project_id, scope: scope.into(), role: "code".into(), engine: "Roblox".into(),
        agent: "codex".into(), model: None, effort: "medium".into(), inputs: vec![],
        goal: "Check files only".into(), prompt: "Check".into(), qa: None, unreal_batch: None,
    };

    timeout(Duration::from_secs(30), async {
        let a = hub.start(&store, task(first, "a")).unwrap();
        let b = hub.start(&store, task(first, "b")).unwrap();
        let c = hub.start(&store, task(other, "c")).unwrap();
        let enable = async {
            let id = pending(&a).await;
            assert_eq!(pending(&b).await, id);
            assert_eq!(pending(&c).await, id);
            assert!(hub.set_worker_auto_approve(&store, first, true).unwrap());
            assert!(a.snapshot().approvals.is_empty() && b.snapshot().approvals.is_empty());
            assert!(a.answer(id, "refused".into()).await.is_err());
            assert_eq!(hub.pending_elsewhere(first).len(), 1);
            c.answer(id, "refused".into()).await.unwrap();
        };
        tokio::join!(a.execute(&store, &pricing), b.execute(&store, &pricing), c.execute(&store, &pricing), enable);
        for worker in [&a, &b, &c] {
            assert_eq!(worker.snapshot().status, "review");
            hub.finish(&store, worker).unwrap();
        }

        // Later arrivals are handled without a foreground window polling.
        let later = hub.start(&store, task(first, "later")).unwrap();
        later.execute(&store, &pricing).await;
        assert_eq!(later.snapshot().status, "review");
        hub.finish(&store, &later).unwrap();

        // Enforced host denials never reach the auto-approval queue.
        configure("PTC: Inspect sibling folder");
        let check = hub.start(&store, Spec {
            role: "review".into(), agent: "mcode".into(), ..task(first, "")
        }).unwrap();
        check.execute(&store, &pricing).await;
        assert!(check.snapshot().warnings.iter().any(|s| s.contains("out-of-project")));
        hub.finish(&store, &check).unwrap();

        // Opt-out applies to an already-created worker as well.
        configure("Read project file");
        let manual = hub.start(&store, task(first, "manual")).unwrap();
        assert!(!hub.set_worker_auto_approve(&store, first, false).unwrap());
        let decide = async {
            let id = pending(&manual).await;
            manual.answer(id, "refused".into()).await.unwrap();
        };
        tokio::join!(manual.execute(&store, &pricing), decide);
        hub.finish(&store, &manual).unwrap();

        // Same provider, same title, different targets. Only the worker
        // assigned this file gets a one-time approval without intervention.
        let mut fixture: Value = serde_json::from_str(&fs::read_to_string(&cfg).unwrap()).unwrap();
        fixture["permissionTool"] = json!({"kind":"edit","rawInput":{"file_path":"scripts/move.luau","content":"-- movement"}});
        fs::write(&cfg,fixture.to_string()).unwrap();
        assert!(hub.set_worker_permission(&store, first, true, None, true).unwrap());
        let scoped = hub.start(&store,task(first,"scripts")).unwrap();
        let outside = hub.start(&store,task(first,"ui")).unwrap();
        let decide = async {
            let id = pending(&outside).await;
            outside.answer(id,"refused".into()).await.unwrap();
        };
        tokio::join!(scoped.execute(&store,&pricing),outside.execute(&store,&pricing),decide);
        for worker in [&scoped,&outside] {
            assert_eq!(worker.snapshot().status,"review");
            hub.finish(&store,worker).unwrap();
        }
        let history = store.worker_permission_history(first).unwrap();
        assert!(history.iter().any(|d|d.job_id==scoped.snapshot().id && d.source=="routine" && d.duration=="once"));
        assert!(history.iter().any(|d|d.job_id==outside.snapshot().id && d.source=="manual" && d.decision=="deny"));
    }).await.unwrap();
    let mut choices: Vec<_> = fs::read_to_string(log).unwrap().lines()
        .map(|s| serde_json::from_str::<Value>(s).unwrap())
        .filter(|v| v["kind"] == "host-response")
        .map(|v| v["body"]["result"]["outcome"]["optionId"].as_str().unwrap().to_string())
        .collect();
    choices.sort();
    assert_eq!(choices, ["one", "one", "one", "one", "refused", "refused", "refused", "refused"]);
}
