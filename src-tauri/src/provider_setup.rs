use crate::{acp::{AcpManager,ConnectInfo,ConnectOptions,EventSink},detect,ollama::{Kind,Server},store::Store};
use std::sync::Arc;
use tauri::Manager;

struct Quiet;
impl EventSink for Quiet {
    fn emit(&self,_:&str,_:serde_json::Value){}
}

// Discovery never starts a prompt, runs a shell probe in a game, or keeps
// an agent process running. Actual chats get independent project sessions.
#[tauri::command]
pub async fn provider_catalog(app:tauri::AppHandle,store:tauri::State<'_,Store>,id:String,automatic:bool)->Result<ConnectInfo,String>{
    if !detect::BUILTINS.contains(&id.as_str()) {return Err("Unknown provider.".into())}
    if crate::probing_disabled(){return Err("Automatic provider checks are disabled.".into())}
    if automatic && !crate::acp::local_adapter(&id){
        return Err("Click Connect to let npm fetch the missing adapter.".into())
    }
    let dir=app.path().app_local_data_dir().map_err(|e|e.to_string())?.join("discovery").join(&id);
    std::fs::create_dir_all(&dir).map_err(|e|e.to_string())?;
    let opts=ConnectOptions{agent_id:id,project_id:0,cwd:dir.display().to_string(),effort:Some("medium".into()),
        model:None,permission_mode:Some("default".into()),context_window:None,command_override:None};
    let mgr=AcpManager::default();
    mgr.set_policy("deny").await;
    let result=tokio::time::timeout(std::time::Duration::from_secs(30),mgr.connect_for(&store,Arc::new(Quiet),opts)).await;
    let _=mgr.disconnect().await;
    let mut info=result.map_err(|_|"Connection check took too long. Check sign-in and retry.")??;
    info.session_id.clear();
    Ok(info)
}

fn kind(provider:&str)->Result<Kind,String>{Kind::from_agent(provider).ok_or_else(||"Unknown model server provider.".into())}

#[tauri::command]
pub fn saved_model_server(store:tauri::State<'_,Store>,provider:String)->Result<Option<Server>,String>{store.model_server(kind(&provider)?)}

/// `key` replaces the saved API key. Without one, a saved key is reused
/// for the same address, so refreshing the list never asks for it again.
#[tauri::command]
pub async fn configure_model_server(store:tauri::State<'_,Store>,hub:tauri::State<'_,crate::jobs::Hub>,provider:String,url:Option<String>,key:Option<String>)->Result<Option<Server>,String>{
    let kind=kind(&provider)?;
    let saved=store.model_server(kind).ok().flatten();
    let server=match url{
        Some(input)=>{
            let key=key.filter(|k|!k.trim().is_empty()).or_else(||saved.as_ref()
                .filter(|s|crate::ollama::same_address(kind,&s.url,&input)).and_then(|s|s.key().map(str::to_owned)));
            Some(Server::discover(kind,&input,key.as_deref()).await?)
        }
        None=>None
    };
    if hub.using_provider(kind.agent()) && server.as_ref().map(|s|&s.url)!=saved.as_ref().map(|s|&s.url){
        return Err(format!("Wait for {} tasks in all projects to finish before changing servers.",kind.name()))
    }
    store.set_model_server(kind,server.as_ref())?;
    Ok(server)
}

#[tauri::command]
pub fn provider_guide(id:String)->Result<(),String>{
    let url=match id.as_str(){
        "codex"=>"https://developers.openai.com/codex/cli/",
        "claude"=>"https://code.claude.com/docs/en/quickstart",
        "mcode"=>"https://github.com/MiniMax-AI/minimax-code/blob/main/docs/installation.md",
        "grok"=>"https://github.com/xai-org/grok-build",
        "gemini"=>"https://antigravity.google/docs/install/",
        "deepseek"=>"https://api-docs.deepseek.com/quick_start/agent_integrations/opencode/",
        "ollama"=>"https://docs.ollama.com/integrations/opencode",
        "magnitude"=>"https://opencode.ai/docs/providers/",
        _=>return Err("Unknown provider.".into())
    };
    crate::play::open(std::ffi::OsStr::new(url))
}
