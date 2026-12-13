//! Opt-in, no prompts. Uses installed adapters and an empty temporary project.
use std::sync::Arc;
use ugds_lib::acp::{ConnectOptions,EventSink,Providers};

struct Quiet;
impl EventSink for Quiet {
    fn emit(&self,_:&str,_:serde_json::Value){}
}

#[tokio::test]
#[ignore = "Requires real CLI installations. Opens three sessions, no agent turns."]
async fn provider_handshakes() {
    let dir=std::env::temp_dir().join(format!("ugds-empty-{}",std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let pool=Providers::default();
    async fn smoke(pool:&Providers,id:&str,dir:&std::path::Path)->bool {
        let manager=pool.get(id).unwrap();
        manager.set_policy("deny").await;
        let opts=ConnectOptions{agent_id:id.into(),project_id:1,cwd:dir.display().to_string(),model:None,effort:Some("medium".into()),permission_mode:Some("default".into()),context_window:None,command_override:None};
        let result=tokio::time::timeout(std::time::Duration::from_secs(65),manager.connect(Arc::new(Quiet),opts)).await;
        match result {
            Ok(Ok(info))=>{
                let keys=info.settings.as_array().map(|v|v.iter().filter_map(|a|a.get("id")?.as_str()).collect::<Vec<_>>()).unwrap_or_default();
                println!("{id}: connected; {} model IDs, fields {:?}, {} warnings",info.models.len(),keys,info.warnings.len());
                true
            }
            Ok(Err(e))=>{let lower=e.to_lowercase();
                let hints: Vec<_> = ["auth","login","sqlite","database","permission denied","read-only","network","timed out","internal error","not found","not logged in","configuration","connection refused","-32000","-32001","-32603"].into_iter().filter(|h|lower.contains(h)).collect();
                println!("{id}: {} {hints:?}",e.split(':').next().unwrap_or("failed"));false}
            Err(_)=>{println!("{id}: timeout");false}
        }
    }
    let (a,b,c)=tokio::join!(smoke(&pool,"mcode",&dir),smoke(&pool,"codex",&dir),smoke(&pool,"claude",&dir));
    for id in ["mcode","codex","claude"] {pool.get(id).unwrap().disconnect().await.unwrap();}
    let _=std::fs::remove_dir(&dir);
    assert!(a&&b&&c);
}
