//! Per-game dispatch restrictions. The UI can preview routing, but every
//! session and prompt is checked against the persisted decision in Studio.
use crate::{detect::BUILTINS, ollama::Kind, store::Store};
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Clone, Default, Serialize, Deserialize)]
pub(crate) struct Policy {
    // No row means unrestricted. An empty allowlist explicitly blocks all.
    allowed: Option<Vec<String>>,
    /// The approved server address for each allowed self-hosted provider.
    #[serde(default)]
    endpoints: BTreeMap<String, String>,
    /// Saved before Magnitude was its own provider: Ollama's approved address.
    #[serde(default, skip_serializing)]
    endpoint: Option<String>,
    #[serde(skip_deserializing)]
    configured: BTreeMap<String, String>,
}

fn changed(kind: Kind) -> String {
    format!("{}’s address changed. Review and approve the server in Team models, then reconnect.", kind.name())
}

fn load(store: &Store, project: i64) -> Result<Policy, String> {
    let value: Option<String> = store.conn.lock().map_err(|e| e.to_string())?
        .query_row("SELECT rules FROM studio_provider_policy WHERE project_id=?1", [project], |r| r.get(0))
        .optional().map_err(|e| e.to_string())?;
    match value {
        None => Ok(Policy::default()),
        Some(raw) => {
            let mut policy: Policy = serde_json::from_str(&raw).map_err(|_| "Review this project’s provider access in Team models.")?;
            if policy.allowed.is_none() {return Err("Review this project’s provider access in Team models.".into())}
            if let Some(url) = policy.endpoint.take() {policy.endpoints.entry("ollama".into()).or_insert(url);}
            Ok(policy)
        }
    }
}

fn configured(store: &Store) -> Result<BTreeMap<String, String>, String> {
    let mut found = BTreeMap::new();
    for kind in Kind::ALL {
        if let Some(server) = store.model_server(kind)? {found.insert(kind.agent().to_string(), server.url);}
    }
    Ok(found)
}

pub(crate) fn check(store: &Store, project: i64, agent: &str, session_endpoint: Option<&str>) -> Result<(), String> {
    if project == 0 {return Ok(())} // discovery and the pre-project sketchbook
    let policy = load(store, project)?;
    if let Some(allowed) = &policy.allowed {
        if !allowed.iter().any(|id| id == agent) {
            return Err(format!("This game does not allow {agent}. Choose an approved provider in Team models."));
        }
    }
    if let Some(kind) = Kind::from_agent(agent) {
        let address = store.model_server(kind)?.ok_or_else(|| format!("Add your {} server in AI providers first.", kind.name()))?.url;
        if session_endpoint.is_some_and(|url| url != address)
            || (policy.allowed.is_some() && policy.endpoints.get(agent) != Some(&address)) {
            return Err(changed(kind));
        }
    }
    Ok(())
}

fn save(store: &Store, project: i64, allowed: Option<Vec<String>>, endpoints: BTreeMap<String, String>) -> Result<Policy,String> {
    store.project(project)?;
    let configured = configured(store)?;
    if let Some(agents) = &allowed {
        if agents.len()>BUILTINS.len() || agents.iter().any(|id|!BUILTINS.contains(&id.as_str())) {
            return Err("Choose installed Studio providers.".into());
        }
        for kind in Kind::ALL.into_iter().filter(|k| agents.iter().any(|id| id == k.agent())) {
            let approved = endpoints.get(kind.agent());
            if approved.is_none() || approved != configured.get(kind.agent()) {return Err(changed(kind))}
        }
    }
    let endpoints = endpoints.into_iter()
        .filter(|(id,_)| Kind::from_agent(id).is_some() && allowed.as_ref().is_some_and(|a| a.contains(id))).collect();
    let policy = Policy {allowed, endpoints, endpoint: None, configured};
    let db = store.conn.lock().map_err(|e|e.to_string())?;
    if let Some(agents) = &policy.allowed {
        let rules = serde_json::json!({"allowed":agents,"endpoints":policy.endpoints});
        db.execute("INSERT OR REPLACE INTO studio_provider_policy(project_id, rules) VALUES(?1,?2)",
            params![project,rules.to_string()]).map_err(|e|e.to_string())?;
    } else {
        db.execute("DELETE FROM studio_provider_policy WHERE project_id=?1", [project]).map_err(|e|e.to_string())?;
    }
    Ok(policy)
}

#[tauri::command]
pub(crate) fn project_provider_policy(store: tauri::State<'_,Store>,project_id:i64) -> Result<Policy,String> {
    store.project(project_id)?;
    let mut policy = load(&store, project_id)?;
    policy.configured = configured(&store)?;
    Ok(policy)
}

#[tauri::command]
pub(crate) fn set_project_provider_policy(store: tauri::State<'_,Store>,project_id:i64,allowed:Option<Vec<String>>,endpoints:Option<BTreeMap<String,String>>) -> Result<Policy,String> {
    save(&store,project_id,allowed,endpoints.unwrap_or_default())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ollama::Server;
    use std::path::Path;
    #[tokio::test]
    async fn no_project_prompt_after_catalog_loss_or_a_live_policy_change() {
        use crate::{acp::{AcpManager,ConnectOptions,EventSink},pricing::Pricing};
        use std::{fs,sync::Arc};
        struct Silent;
        impl EventSink for Silent {fn emit(&self,_:&str,_:serde_json::Value){}}
        let root=std::env::temp_dir().join(format!("studio-routing-{:x}",getrandom::u64().unwrap()));
        fs::create_dir(&root).unwrap();
        let log=root.join("test.log");
        let config=root.join("test.json");
        let script=Path::new(env!("CARGO_MANIFEST_DIR")).join("../harness/fake-agent.mjs");
        let fixture=serde_json::json!({"models":["new-choice"],"log":log});
        fs::write(&config,fixture.to_string()).unwrap();
        let store=Store::open(Path::new(":memory:")).unwrap();
        let project=store.create_project("Fixture",root.to_str().unwrap()).unwrap().id;
        let manager=AcpManager::default();
        let mut opts=ConnectOptions{
            agent_id:"codex".into(),project_id:project,cwd:root.display().to_string(),
            model:Some("retired".into()),effort:Some("medium".into()),permission_mode:Some("default".into()),
            context_window:None,command_override:Some(format!("node \"{}\" --config \"{}\"",script.display(),config.display())),
        };
        let denied=manager.connect_for(&store,Arc::new(Silent),opts.clone()).await.unwrap_err();
        assert!(denied.contains("did not offer"));
        opts.model=Some("new-choice".into());
        manager.connect_for(&store,Arc::new(Silent),opts.clone()).await.unwrap();
        save(&store,project,Some(vec![]),BTreeMap::new()).unwrap();
        let pricing=Pricing::from_json(include_str!("../pricing.json")).unwrap();
        let error=manager.prompt("must stay local",&store,&pricing).await.unwrap_err();
        assert!(error.contains("does not allow"));
        manager.disconnect().await.unwrap();
        let events=fs::read_to_string(&log).unwrap();
        assert!(!events.contains("session/prompt")&&!events.contains("must stay local"));
        assert!(manager.connect_specialist(&store,Arc::new(Silent),opts,None).await.unwrap_err().contains("does not allow"));
        assert_eq!(events,fs::read_to_string(&log).unwrap());
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn endpoint_changes_require_a_fresh_decision_even_for_open_sessions() {
        let store = Store::open(Path::new(":memory:")).unwrap();
        let a = store.create_project("A","game").unwrap().id;
        let b = store.create_project("B","game-b").unwrap().id;
        let approve = |url:&str|save(&store,a,Some(vec!["ollama".into()]),BTreeMap::from([("ollama".to_string(),url.to_string())]));
        let set_server = |url:&str|store.set_model_server(Kind::Ollama,Some(&Server{url:url.into(),models:vec!["toy".into()],..Server::default()})).unwrap();
        let first = "http://127.0.0.1:1234";
        let next = "http://127.0.0.1:5678";
        set_server(first);
        approve(first).unwrap();
        assert!(check(&store,a,"ollama",Some(first)).is_ok());
        assert!(check(&store,a,"codex",None).is_err());
        assert!(check(&store,a,"imported",None).is_err());
        assert!(check(&store,b,"codex",None).is_ok());
        set_server(next);
        assert!(approve(first).is_err());
        assert!(check(&store,a,"ollama",None).is_err());
        assert!(check(&store,a,"ollama",Some(next)).is_err());
        approve(next).unwrap();
        assert!(check(&store,a,"ollama",Some(first)).is_err());
        assert!(check(&store,a,"ollama",Some(next)).is_ok());
        save(&store,a,Some(vec![]),BTreeMap::new()).unwrap();
        assert!(check(&store,a,"ollama",Some(next)).is_err());
        save(&store,a,None,BTreeMap::new()).unwrap();
        assert!(check(&store,a,"codex",None).is_ok());
    }
}
