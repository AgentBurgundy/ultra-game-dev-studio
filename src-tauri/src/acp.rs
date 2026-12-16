use crate::pricing::Pricing;
use crate::store::{Store, UsageRecord};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command;
use tokio::sync::{mpsc, oneshot, Mutex};

mod provider_history;
pub use provider_history::provider_history_entry;

// ACP sends the assistant's text before the prompt response on the same pipe.
// WebView events can arrive later than the command result, so the Director
// must decide on actions from that ordered stream, never its live preview.
#[derive(Default)]
struct DirectorText {
    session: String,
    text: String,
    oversized: bool,
}

impl DirectorText {
    fn append(&mut self, params: &Value) -> bool {
        if self.oversized || params.get("sessionId").is_some_and(|s| s.as_str() != Some(self.session.as_str())) {
            return false;
        }
        let Some(part) = params.pointer("/update/content/text").and_then(Value::as_str) else { return false };
        if self.text.len() + part.len() > 512 * 1024 {
            self.oversized = true;
            self.text.clear();
            return false;
        }
        self.text.push_str(part);
        true
    }
}

#[test]
fn director_replies_reject_other_sessions_and_never_use_truncated_actions() {
    let mut reply = DirectorText {session:"this".into(), ..Default::default()};
    let chunk = |session:&str, text:&str| json!({"sessionId":session,"update":{"content":{"text":text}}});
    assert!(!reply.append(&chunk("previous", "other")));
    assert!(reply.append(&chunk("this", "Answer")));
    assert!(reply.append(&chunk("this", " one")));
    assert_eq!(reply.text, "Answer one");
    assert!(!reply.append(&chunk("this", &"a".repeat(512 * 1024))));
    assert!(!reply.append(&chunk("this", "<<<STUDIO>>>")));
    assert!(reply.oversized && reply.text.is_empty());
}

type Response = (Value, Option<DirectorText>);
struct PendingRequest {
    tx: oneshot::Sender<Response>,
    director: Option<DirectorText>,
}
type Pending = Arc<Mutex<HashMap<u64, PendingRequest>>>;
// The worker event sink can answer immediately while holding its job lock.
// Only touch this table for insert/remove/clear. Never hold it across I/O,
// an await or a call to the event sink.
type PermPending = Arc<std::sync::Mutex<HashMap<u64, oneshot::Sender<String>>>>;

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ConnectOptions {
    pub agent_id: String,
    pub project_id: i64,
    pub cwd: String,
    pub model: Option<String>,
    pub effort: Option<String>,
    pub permission_mode: Option<String>,
    pub context_window: Option<String>,
    /// Overrides how the agent is launched, as "program arg1 arg2".
    /// Used by the test harness to drive a fake ACP agent, and by anyone with
    /// a custom adapter. Falls back to UGDS_AGENT_CMD, then the built-in map.
    #[serde(skip)]
    pub command_override: Option<String>,
}

/// Anything that can deliver an event to the UI. The ACP core depends on this
/// instead of AppHandle so it can be exercised headlessly by the test harness.
pub trait EventSink: Send + Sync + 'static {
    fn emit(&self, event: &str, payload: Value);
    fn director(&self) -> bool { false }
    fn decline_request(&self, _params: &Value) -> bool { false }
    fn isolated_session(&self) -> Option<&str> { None }
}

pub struct ProviderSink(pub AppHandle,pub String,pub i64);
impl EventSink for ProviderSink {
    fn director(&self) -> bool { self.1 == "director" }
    fn emit(&self,event:&str,mut payload:Value){
        payload["agentId"]=json!(self.1);
        payload["projectId"]=json!(self.2);
        let _=Emitter::emit(&self.0,event,payload);
    }
}

// Some providers reuse a constant session ID after restart. Bind each piece
// connection and its streamed updates to a fresh UI key, keeping the original
// ACP ID private to the adapter. Old replies cannot enter a new piece.
pub(crate) struct PieceSink(pub ProviderSink, pub String);
impl EventSink for PieceSink {
    fn isolated_session(&self) -> Option<&str> { Some(&self.1) }
    fn decline_request(&self, _: &Value) -> bool { true }
    fn emit(&self, event: &str, mut payload: Value) {
        if event == "acp://update" && payload["kind"] == "agent_message_chunk" {
            payload["sessionId"] = json!(self.1);
            self.0.emit(event, payload);
        }
    }
}

pub struct Providers {
    // A Director conversation must never inherit a direct chat's tools or history.
    director: AcpManager,
    piece: AcpManager,
    pub(crate) piece_stop: tokio::sync::watch::Sender<()>,
    imported:AcpManager,
    builtins:HashMap<&'static str,AcpManager>,
}
impl Default for Providers {
    fn default()->Self {
        Self{director:AcpManager::default(),piece:AcpManager::default(),
            piece_stop:tokio::sync::watch::channel(()).0,imported:AcpManager::default(),
            builtins:crate::detect::BUILTINS.into_iter().map(|id|(id,AcpManager::default())).collect()}
    }
}
impl Providers {
    pub fn busy(&self) -> bool {
        self.piece_stop.receiver_count() > 0 ||
        self.builtins.values().chain([&self.director,&self.piece,&self.imported])
            .any(|manager| manager.conn.try_lock().map_or(true, |slot|
                slot.as_ref().is_some_and(|conn| conn.in_turn.load(Ordering::SeqCst))))
    }
    pub fn chat(&self, id: &str) -> Result<&AcpManager, String> {
        match id {
            "director" => Ok(&self.director),
            "piece" => Ok(&self.piece),
            _ => self.get(id),
        }
    }

    pub fn get(&self,id:&str)->Result<&AcpManager,String>{
        if id=="imported"{return Ok(&self.imported)}
        self.builtins.get(id).ok_or_else(||"Unknown agent.".into())
    }
}

impl EventSink for AppHandle {
    fn emit(&self, event: &str, payload: Value) {
        let _ = Emitter::emit(self, event, payload);
    }
}

/// Splits "program arg1 "quoted arg"" on whitespace, honouring double quotes.
fn split_command_line(s: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = String::new();
    let mut in_quotes = false;
    for ch in s.chars() {
        match ch {
            '"' => in_quotes = !in_quotes,
            ' ' | '\t' if !in_quotes => {
                if !cur.is_empty() {
                    out.push(std::mem::take(&mut cur));
                }
            }
            _ => cur.push(ch),
        }
    }
    if !cur.is_empty() {
        out.push(cur);
    }
    out
}

// npm's .cmd wrappers keep cmd.exe alive until their Node child exits.
// Resolve only known package entries beside the selected shim.
#[cfg(windows)]
fn node_entry(shim:&std::path::Path, program:&str) -> Option<std::path::PathBuf> {
    let (package,entry)=match program {
        "mcode"=>("@minimax-ai/code","cli.js"),
        "npx"=>("npm","bin/npx-cli.js"),
        _=>return None,
    };
    if !shim.extension()?.eq_ignore_ascii_case("cmd") {return None;}
    let dir=shim.parent()?.join("node_modules").join(package);
    let manifest:Value=serde_json::from_slice(&std::fs::read(dir.join("package.json")).ok()?).ok()?;
    let path=dir.join(entry);
    (manifest["name"]==package && manifest["bin"][program].as_str()?.trim_start_matches("./")==entry && path.is_file()).then_some(path)
}

fn adapter(name: &str) -> (String, Vec<String>) {
    let package = format!("@agentclientprotocol/{name}");
    let mut roots = Vec::new();
    if let Some(node)=crate::detect::find_on_path("node") {
        if let Some(parent)=node.parent(){
            roots.push(parent.join("node_modules"));
            #[cfg(unix)]
            if let Some(prefix)=parent.parent(){roots.push(prefix.join("lib/node_modules"));}
        }
    }
    if let Some(prefix) = std::env::var_os("APPDATA") {
        roots.push(std::path::PathBuf::from(prefix).join("npm/node_modules"));
    }
    let cache = std::env::var_os("npm_config_cache").map(std::path::PathBuf::from)
        .or_else(|| std::env::var_os("USERPROFILE").map(|p| std::path::PathBuf::from(p).join("AppData/Local/npm-cache")));
    #[cfg(unix)]
    let cache = cache.or_else(|| std::env::var_os("HOME").map(|p| std::path::PathBuf::from(p).join(".npm")));
    if let Some(cache) = cache {
        if let Ok(entries) = std::fs::read_dir(cache.join("_npx")) {
            let mut dirs: Vec<_> = entries.flatten().map(|e| e.path().join("node_modules")).collect();
            dirs.sort_by_cached_key(|p| std::cmp::Reverse(p.metadata().and_then(|m| m.modified()).ok()));
            roots.extend(dirs);
        }
    }
    for root in roots {
        let dir = root.join(&package);
        let manifest = std::fs::read(dir.join("package.json")).ok()
            .and_then(|b| serde_json::from_slice::<Value>(&b).ok());
        let entry = dir.join("dist/index.js");
        if manifest.is_some_and(|m| m["name"] == package && m["bin"][name] == "dist/index.js") && entry.is_file() {
            return ("node".into(), vec![entry.display().to_string()]);
        }
    }
    ("npx".into(), vec!["-y".into(), package])
}

pub(crate) fn local_adapter(id:&str)->bool{
    match id{
        "codex"=>adapter("codex-acp").0=="node",
        "claude"=>adapter("claude-agent-acp").0=="node",
        _=>true
    }
}

fn resolve_command(opts: &ConnectOptions) -> Result<(String, Vec<String>), String> {
    let raw = opts
        .command_override
        .clone()
        .or_else(|| std::env::var("UGDS_AGENT_CMD").ok())
        .filter(|s| !s.trim().is_empty());
    if let Some(raw) = raw {
        let parts = split_command_line(&raw);
        let (program, args) = parts
            .split_first()
            .ok_or_else(|| "agent command override is empty".to_string())?;
        return Ok((program.clone(), args.to_vec()));
    }
    match opts.agent_id.as_str() {
        "mcode" => Ok(("mcode".into(), vec!["acp".into(), "--no-ptc".into()])),
        "codex" => Ok(adapter("codex-acp")),
        "claude" => Ok(adapter("claude-agent-acp")),
        "grok" => Ok(("grok".into(),vec!["agent".into(),"stdio".into()])),
        "gemini" if crate::detect::executable_name("gemini")==Some("agy") => Ok(("agy".into(),vec!["acp".into()])),
        "gemini" => Ok(("gemini".into(),vec!["--acp".into()])),
        "deepseek"|"ollama"|"magnitude" => Ok(("opencode".into(),vec!["acp".into()])),
        other => Err(format!("unknown agent: {other}")),
    }
}

/// Launch Node directly to preserve literal paths. Use cmd for Windows shims.
#[cfg(unix)]
fn agent_command(program: &str, args: &[String]) -> Command {
    let mut command = Command::new(program);
    command.args(args);
    command
}

#[cfg(windows)]
fn agent_command(program: &str, args: &[String]) -> Command {
    #[cfg(windows)]
    if matches!(program,"mcode"|"npx"|"grok"|"agy"|"gemini"|"opencode") {
        if let Some(path)=crate::detect::find_on_path(program) {
            if let Some(entry)=node_entry(&path,program) {
                let mut node=Command::new(crate::detect::find_on_path("node").unwrap_or_else(||"node".into()));
                node.arg(entry).args(args);
                crate::spawn::hide_window_async(&mut node);
                return node;
            }
            if path.extension().is_some_and(|ext|ext.eq_ignore_ascii_case("exe")){
                let mut direct=Command::new(path);
                direct.args(args);
                crate::spawn::hide_window_async(&mut direct);
                return direct;
            }
            if matches!(program,"grok"|"agy"|"gemini"|"opencode") {
                let mut command=Command::new(path);
                command.args(args);
                crate::spawn::hide_window_async(&mut command);
                return command;
            }
        }
    }
    if program == "node" || program.to_ascii_lowercase().ends_with(".exe") {
        let mut command = Command::new(program);
        command.args(args);
        crate::spawn::hide_window_async(&mut command);
        return command;
    }
    let mut command = Command::new("cmd");
    command.args(["/d","/c"]).arg(program);
    for a in args {
        command.arg(a);
    }
    crate::spawn::hide_window_async(&mut command);
    command
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    #[test]
    fn known_minimax_shim_uses_node_without_a_command_prompt(){
        let root=std::env::temp_dir().join(format!("Studio npm {}",std::process::id()));
        let dir=root.join("node_modules/@minimax-ai/code");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("cli.js"),"").unwrap();
        let shim=root.join("mcode.cmd");
        let manifest=dir.join("package.json");
        std::fs::write(&manifest,r#"{"name":"@minimax-ai/code","bin":{"mcode":"./cli.js"}}"#).unwrap();
        assert_eq!(node_entry(&shim,"mcode"),Some(dir.join("cli.js")));
        std::fs::write(manifest,r#"{"name":"other","bin":{"mcode":"./cli.js"}}"#).unwrap();
        assert!(node_entry(&shim,"mcode").is_none());
    }

    #[test]
    fn the_agent_process_gets_no_console_window() {
        use crate::spawn::test_support as support;
        let exe = support::current_exe().display().to_string();
        let args: Vec<String> = support::probe_args().iter().map(|s| s.to_string()).collect();
        let mut command = agent_command(&exe, &args);
        let report = support::console_report_async(&mut command);
        assert!(support::says_no_console(&report), "agent child: {report}");
    }
}

#[derive(Serialize, Clone, Debug)]
pub struct ConnectInfo {
    pub studio_tools: bool,
    pub image_input: Option<bool>,
    pub image_generation: Option<bool>,
    pub agent: String,
    pub session_id: String,
    pub agent_info: Value,
    pub models: Vec<String>,
    pub model_hints: std::collections::BTreeMap<String,String>,
    pub applied: Vec<String>,
    pub warnings: Vec<String>,
    pub settings: Value,
    pub current_model: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct PromptOutcome {
    // Returned to the Director only. The usage ledger never stores a copy.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub director_reply: Option<String>,
    pub stop_reason: String,
    pub model: String,
    pub input_tokens: i64,
    pub output_tokens: i64,
    pub cache_read_tokens: i64,
    pub cache_write_tokens: i64,
    pub cost_usd: Option<f64>,
    pub priced: bool,
    #[serde(default)]
    pub missing_usage: bool,
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum PermissionPolicy {
    AutoAllow,
    AutoDeny,
    Ask,
}

impl PermissionPolicy {
    pub fn parse(s: &str) -> Self {
        match s {
            "deny" => PermissionPolicy::AutoDeny,
            "ask" => PermissionPolicy::Ask,
            "allow" => PermissionPolicy::AutoAllow,
            _ => PermissionPolicy::AutoDeny,
        }
    }
    pub fn as_str(&self) -> &'static str {
        match self {
            PermissionPolicy::AutoAllow => "allow",
            PermissionPolicy::AutoDeny => "deny",
            PermissionPolicy::Ask => "ask",
        }
    }
}

struct Conn {
    director: bool,
    provider_endpoint: Option<String>,
    studio: Option<crate::director_mcp::Bridge>,
    pinned_models: Option<Vec<String>>,
    child: tokio::process::Child,
    _tree: crate::process_tree::ProcessTree,
    // On cancellation, drop the adapter and its subprocesses before handing
    // the editor to another writer.
    editor:Option<crate::unreal::background::Lease>,
    outbound: mpsc::UnboundedSender<String>,
    pending: Pending,
    /// Cleared by the reader task when the agent's stdout closes.
    alive: Arc<AtomicBool>,
    next_id: u64,
    in_turn: Arc<AtomicBool>,
    model_config: Option<String>,
    config_models: Vec<String>,
    native_models: Vec<String>,
    prompt_caps: Value,
    session_id: String,
    client_session_id: String,
    agent_info: Value,
    agent_id: String,
    project_id: i64,
    model: Option<String>,
}

#[derive(Default)]
pub struct AcpManager {
    conn: Mutex<Option<Conn>>,
    /// Shared with the reader task so a policy change applies to the live
    /// session, not just to the next one.
    policy: Arc<Mutex<PermissionPolicy>>,
    perm_pending: PermPending,
    // The UI uses integers. Provider JSON-RPC IDs may be strings, may exceed
    // JS precision and may be reused after a reconnect.
    next_permission: Arc<AtomicU64>,
}

impl Default for PermissionPolicy {
    fn default() -> Self {
        PermissionPolicy::Ask
    }
}

fn reported_tokens(v: &Value, keys: &[&str]) -> Option<i64> {
    keys.iter().find_map(|key| {
        let count = v.get(*key)?.as_f64()?;
        (count >= 0.0 && count < i64::MAX as f64 && count.fract() == 0.0).then_some(count as i64)
    })
}

fn num(v: &Value, keys: &[&str]) -> i64 {
    reported_tokens(v,keys).unwrap_or(0)
}

#[test]
fn reported_token_zero_is_distinct_from_absent_or_invalid_usage() {
    let keys=&["inputTokens","input_tokens"];
    assert_eq!(reported_tokens(&json!(null),keys),None);
    assert_eq!(reported_tokens(&json!({"inputTokens":-1}),keys),None);
    assert_eq!(reported_tokens(&json!({"inputTokens":"unavailable"}),keys),None);
    assert_eq!(reported_tokens(&json!({"input_tokens":0}),keys),Some(0));
}

fn permission_reply(id: &Value, chosen: Option<String>) -> Value {
    match chosen {
        Some(option_id) => json!({
            "jsonrpc": "2.0", "id": id,
            "result": { "outcome": { "outcome": "selected", "optionId": option_id } }
        }),
        None => json!({
            "jsonrpc": "2.0", "id": id,
            "result": { "outcome": { "outcome": "cancelled" } }
        }),
    }
}

fn pick_option(options: &Value, want_allow: bool) -> Option<String> {
    let arr = options.as_array()?;
    let expected = if want_allow { ["allow_once", "allow_always"] } else { ["reject_once", "reject_always"] };
    for kind in expected {
        if let Some(option) = arr.iter().find(|o| o["kind"] == kind) {
            return option["optionId"].as_str().map(str::to_owned);
        }
    }
    None
}

fn usable_options(options: &Value) -> bool {
    let Some(items) = options.as_array() else { return false };
    let mut ids = std::collections::HashSet::new();
    !items.is_empty() && items.iter().all(|o| {
        o["optionId"].as_str().is_some_and(|id| !id.trim().is_empty() && ids.insert(id))
    })
}

fn collect_values(options:&Value,models:&mut Vec<String>){
    if let Some(list)=options.as_array(){
        for item in list {
            if item.get("options").is_some(){collect_values(&item["options"],models);}
            else if let Some(id)=item["value"].as_str().or_else(||item["id"].as_str()){
                if !models.iter().any(|m|m==id){models.push(id.to_string());}
            }
        }
    }
}

fn setting<'a>(settings:&'a Value,key:&str)->Option<&'a Value>{
    settings.as_array()?.iter().find(|o|o["id"]==key)
}

fn choices(settings:&Value,key:&str)->Vec<String>{
    let mut result=Vec::new();
    if let Some(option)=setting(settings,key){collect_values(&option["options"],&mut result)}
    result
}

fn model_setting(settings: &Value) -> Option<&Value> {
    setting(settings, "model").or_else(|| settings.as_array()?.iter()
        .find(|o| o["category"] == "model" && o["id"].is_string() && o["type"] == "select"))
}

// OpenCode can return every provider in the user's account. Never let its
// default, a stale override or an interactive model switch cross providers.
fn pin_models(models:&mut Vec<String>,server:Option<&crate::ollama::Server>,requested:Option<&str>,current:Option<&str>)->Result<String,String>{
    models.retain(|m|match server{
        Some(s)=>m.strip_prefix(s.kind.prefix()).is_some_and(|name|s.models.iter().any(|n|n==name)),
        None=>m.starts_with("deepseek/")&&m.len()>"deepseek/".len()
    });
    let first=models.first().ok_or(if server.is_some(){
        "OpenCode did not offer any models from the saved model server. Check the server and update OpenCode."
    }else{"No DeepSeek models in OpenCode. Run opencode auth login deepseek and reconnect."})?;
    if let Some(id)=requested{
        if !models.iter().any(|m|m==id){return Err("This model is unavailable for the chosen provider. Refresh AI providers and choose another model.".into())}
    }
    Ok(requested.or_else(||current.filter(|id|models.iter().any(|m|m==id))).unwrap_or(first).to_string())
}

fn check_selected(settings:&Value,model:&str)->Result<(),String>{
    if let Some(actual)=model_setting(settings).and_then(|s|s["currentValue"].as_str()) {
        if actual!=model{return Err("OpenCode selected a different model. Reconnect and check your provider settings.".into())}
    }
    Ok(())
}

impl AcpManager {
    // Native model IDs (sometimes including effort) and select values are
    // different namespaces. Never guess an alias or switch providers on error.
    async fn select_model(conn: &mut Conn, value: &str) -> Result<Value, String> {
        if conn.model.as_deref() == Some(value) {
            return Ok(Value::Null);
        }
        let native = conn.native_models.iter().any(|m| m == value);
        let config = conn.model_config.clone().filter(|_| conn.config_models.iter().any(|m| m == value));
        let agent = &conn.agent_id;
        if !native && config.is_none() {
            return Err(format!("{agent} did not offer “{value}” for this session. Refresh AI providers and choose an available model or Provider default."));
        }
        let session = conn.session_id.clone();
        let invalid = |err: &str| err.contains("\"code\":-32602") || err.contains("\"code\":-32601");
        let result = if let Some(id) = config {
            let mut params = json!({"sessionId":session,"configId":id,"value":value});
            let mut response = Self::call(conn, "session/set_config_option", params.clone()).await;
            // Some adapters require an explicit selector type, older ones reject it.
            if response.as_ref().is_err_and(|e| e.contains("\"code\":-32602")) {
                params["type"] = json!("select");
                response = Self::call(conn, "session/set_config_option", params).await;
            }
            if native && response.as_ref().is_err_and(|e| invalid(e)) {
                Self::call(conn, "session/set_model", json!({"sessionId":session,"modelId":value})).await
            } else {
                response
            }
        } else {
            Self::call(conn, "session/set_model", json!({"sessionId":session,"modelId":value})).await
        };
        let reply = result.map_err(|e| if invalid(&e) {
            format!("{} rejected “{value}”. Refresh AI providers and choose another model or Provider default.", conn.agent_id)
        } else { e })?;
        let selected = model_setting(&reply["configOptions"]).and_then(|o| o["currentValue"].as_str())
            .or_else(|| reply["currentModelId"].as_str());
        if selected.is_some_and(|actual| actual != value) {
            conn.alive.store(false, Ordering::SeqCst);
            let _ = conn.child.kill().await;
            return Err(format!("{} selected a different model than “{value}”. Reconnect and check the provider selection.",conn.agent_id));
        }
        conn.model = Some(value.to_owned());
        Ok(reply)
    }

    pub async fn connected_to(&self,project:i64)->bool {
        self.conn.lock().await.as_ref().is_some_and(|c|c.project_id==project && c.alive.load(Ordering::SeqCst))
    }

    pub(crate) async fn tool_reply(&self, project:i64, session:&str, request:&str, result:String, error:bool)->Result<(),String>{
        let guard=self.conn.lock().await;
        let bridge=guard.as_ref().filter(|c| c.project_id==project && c.client_session_id==session && c.alive.load(Ordering::SeqCst))
            .and_then(|c|c.studio.as_ref()).ok_or("The Director session changed.")?;
        bridge.reply(request,result,error)
    }

    async fn begin(conn: &mut Conn, method: &str, params: Value) -> Result<oneshot::Receiver<Response>, String> {
        // Register under the same lock used when a pipe closes. A lost
        // connection must never leave a request parked after the final drain.
        let mut pending = conn.pending.lock().await;
        if !conn.alive.load(Ordering::SeqCst) {
            return Err("the agent connection is closed".to_string());
        }
        let id = conn.next_id;
        conn.next_id += 1;
        let (tx, rx) = oneshot::channel();
        let director = (conn.director && method == "session/prompt").then(|| DirectorText {
            session: conn.session_id.clone(), ..Default::default()
        });
        pending.insert(id, PendingRequest {tx, director});
        let msg = json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params });
        if conn.outbound.send(format!("{msg}\n")).is_err() {
            pending.remove(&id);
            return Err("agent closed the connection".into());
        }
        Ok(rx)
    }

    // Only the handshake and configuration use this bounded wait. Agent
    // work is sent separately in prompt_files and has no deadline.
    async fn call(conn: &mut Conn, method: &str, params: Value) -> Result<Value, String> {
        let rx = Self::begin(conn, method, params).await?;
        let (resp, _) = tokio::time::timeout(std::time::Duration::from_secs(90), rx)
            .await.map_err(|_| format!("{method} timed out"))?
            .map_err(|_| "agent closed the connection".to_string())?;
        Self::decode(method,resp)
    }

    fn decode(method: &str, resp: Value) -> Result<Value, String> {
        if let Some(err) = resp.get("error") {
            let detail = err.to_string().to_lowercase();
            let hint = if detail.contains("migration.lock") {
                "MiniMax cannot open its migration.lock. Check write access to the signed-in user profile and retry."
            } else if detail.contains("hard link") {
                "MiniMax needs a writable profile that supports hard links."
            } else if detail.contains("sqlite") || detail.contains("database") {
                "The CLI cannot access its state database. Check profile write access and retry."
            } else if detail.contains("access is denied") || detail.contains("eperm") {
                "The CLI was denied access to local state. Check your profile permissions."
            } else if detail.contains("authentication") || detail.contains("login") {
                "Sign in through the provider CLI and reconnect."
            } else if detail.contains("network") || detail.contains("econn") || detail.contains("enotfound") {
                "Provider network unavailable. Check connectivity and retry."
            } else {
                return Err(format!("{method} failed: {err}"));
            };
            return Err(format!("{method} failed: {hint}"));
        }
        Ok(resp.get("result").cloned().unwrap_or(Value::Null))
    }

    pub async fn connect(
        &self,
        sink: Arc<dyn EventSink>,
        opts: ConnectOptions,
    ) -> Result<ConnectInfo, String> {
        self.connect_inner(sink,opts,None,None).await
    }

    pub async fn connect_for(&self,store:&Store,sink:Arc<dyn EventSink>,opts:ConnectOptions)->Result<ConnectInfo,String>{
        self.connect_specialist(store,sink,opts,None).await
    }

    pub async fn connect_specialist(&self,store:&Store,sink:Arc<dyn EventSink>,opts:ConnectOptions,unreal:Option<crate::unreal::background::Request>)->Result<ConnectInfo,String>{
        let mut server=if let Some(kind)=crate::ollama::Kind::from_agent(&opts.agent_id) {
            Some(store.model_server(kind)?.ok_or_else(||format!("Add your {} server in AI providers first.",kind.name()))?)
        }else{None};
        crate::provider_policy::check(store,opts.project_id,&opts.agent_id,server.as_ref().map(|s|s.url.as_str()))?;
        // OpenCode reflects the configured Ollama model list. Refresh it
        // from the approved endpoint before any real project session.
        if let Some(saved)=&server {
            if opts.project_id>0 && opts.command_override.is_none() && std::env::var_os("UGDS_AGENT_CMD").is_none_or(|s|s.is_empty()) {
                server=Some(saved.refresh().await?);
                crate::provider_policy::check(store,opts.project_id,&opts.agent_id,server.as_ref().map(|s|s.url.as_str()))?;
            }
        }
        self.connect_inner(sink,opts,server,unreal).await
    }

    async fn connect_inner(&self,sink:Arc<dyn EventSink>,mut opts:ConnectOptions,server:Option<crate::ollama::Server>,unreal:Option<crate::unreal::background::Request>)->Result<ConnectInfo,String>{
        let (cmd, args) = resolve_command(&opts)?;

        let mut command = if opts.agent_id=="imported" {
            if !crate::workspace::valid_adapter(&cmd) {
                return Err("Select an ACP executable first.".into());
            }
            let mut direct=Command::new(&cmd);
            direct.args(&args);
            crate::spawn::hide_window_async(&mut direct);
            direct
        } else { agent_command(&cmd, &args) };
        let builtin_adapter=opts.command_override.is_none()&&std::env::var_os("UGDS_AGENT_CMD").is_none_or(|s|s.is_empty());
        if builtin_adapter&&opts.agent_id=="codex" {
            provider_history::configure_codex(&mut command,&args);
        }
        let opencode=matches!(opts.agent_id.as_str(),"deepseek"|"ollama"|"magnitude");
        if sink.isolated_session().is_some() ||
            (opts.command_override.is_none() && (opencode||matches!(opts.agent_id.as_str(),"grok"|"gemini")) && std::path::Path::new(&opts.cwd).is_dir()) {
            command.current_dir(&opts.cwd);
        }
        if opencode {
            let config=match &server {
                Some(server)=>server.config(),
                None if opts.agent_id=="deepseek"=>json!({"enabled_providers":["deepseek"]}),
                None=>return Err("Add your model server in AI providers first.".into())
            };
            command.env("OPENCODE_CONFIG_CONTENT",config.to_string());
        }
        command
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        let (mut child, tree) = crate::process_tree::spawn(&mut command)?;
        // Adapters can log enough to fill a pipe. Drain without storing diagnostics.
        if let Some(mut stderr) = child.stderr.take() {
            tokio::spawn(async move { let _ = tokio::io::copy(&mut stderr, &mut tokio::io::sink()).await; });
        }
        let stdin = child.stdin.take().expect("stdin");
        let stdout = child.stdout.take().expect("stdout");

        let pending: Pending = Arc::new(Mutex::new(HashMap::new()));
        // Adapters can reuse an ACP ID after restarting. Keep a distinct
        // Studio key for each connection, including its native tool calls.
        let director_key = if sink.director() {
            Some(format!("director-{:016x}", getrandom::u64().map_err(|_| "Could not create a Director session ID.")?))
        } else { None };
        let stream_key = director_key.clone();
        let alive = Arc::new(AtomicBool::new(true));
        let pending_writer = pending.clone();
        let alive_writer = alive.clone();
        let (outbound, mut rx) = mpsc::unbounded_channel::<String>();
        tokio::spawn(async move {
            let mut stdin = stdin;
            while let Some(line) = rx.recv().await {
                if stdin.write_all(line.as_bytes()).await.is_err() || stdin.flush().await.is_err() {
                    alive_writer.store(false, Ordering::SeqCst);
                    pending_writer.lock().await.clear();
                    break;
                }
            }
        });

        let perm_pending = self.perm_pending.clone();
        let next_permission = self.next_permission.clone();
        let policy_holder = self.policy.clone();
        let pending_reader = pending.clone();
        let outbound_reader = outbound.clone();
        let sink_reader = sink.clone();
        let alive_reader = alive.clone();

        tokio::spawn(async move {
            let mut lines = BufReader::new(stdout).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                let trimmed = line.trim();
                if !trimmed.starts_with('{') {
                    continue;
                }
                let Ok(msg) = serde_json::from_str::<Value>(trimmed) else { continue };
                let has_method = msg.get("method").and_then(|v| v.as_str()).is_some();
                let id = msg.get("id");

                match (id, has_method) {
                    // Response to one of our requests.
                    (Some(id), false) => {
                        let Some(id) = id.as_u64() else { continue };
                        if let Some(request) = pending_reader.lock().await.remove(&id) {
                            let _ = request.tx.send((msg, request.director));
                        }
                    }
                    // A request FROM the agent. We must answer or it will hang.
                    (Some(id), true) => {
                        let method = msg.get("method").and_then(|v| v.as_str()).unwrap_or("");
                        if method == "session/request_permission" {
                            let options = &msg["params"]["options"];
                            // A card without unambiguous buttons can never be
                            // answered. Cancel it without granting anything.
                            if !usable_options(options) {
                                let reply = permission_reply(id, None);
                                let _ = outbound_reader.send(format!("{reply}\n"));
                                continue;
                            }
                            let policy = if sink_reader.decline_request(&msg["params"]) {
                                PermissionPolicy::AutoDeny
                            } else if sink_reader.director() && crate::director_mcp::own_tool_request(&msg["params"]) {
                                // Studio validates and runs its own tools. Denying the
                                // card would cancel the Director's whole reply.
                                PermissionPolicy::AutoAllow
                            } else { *policy_holder.lock().await };
                            let chosen = match policy {
                                PermissionPolicy::AutoAllow => pick_option(options, true),
                                PermissionPolicy::AutoDeny => pick_option(options, false),
                                PermissionPolicy::Ask => {
                                    // The host answers from another task so this
                                    // reader keeps draining stdout and can still
                                    // notice the agent dying while a card is open.
                                    let (tx, rx) = oneshot::channel::<String>();
                                    let request_id = next_permission.fetch_add(1, Ordering::Relaxed) + 1;
                                    perm_pending.lock().unwrap().insert(request_id, tx);
                                    sink_reader.emit(
                                        "acp://permission",
                                        json!({ "requestId": request_id, "params": msg.get("params") }),
                                    );
                                    let wire_id = id.clone();
                                    let outbound_reply = outbound_reader.clone();
                                    tokio::spawn(async move {
                                        let reply = permission_reply(&wire_id, rx.await.ok());
                                        let _ = outbound_reply.send(format!("{reply}\n"));
                                    });
                                    continue;
                                }
                            };
                            let reply = permission_reply(id, chosen);
                            let _ = outbound_reader.send(format!("{reply}\n"));
                        } else {
                            // We advertise no fs/terminal capabilities, so anything
                            // else is genuinely unsupported. Fail loudly, not silently.
                            let reply = json!({
                                "jsonrpc": "2.0", "id": id,
                                "error": { "code": -32601, "message": format!("method not supported by host: {method}") }
                            });
                            let _ = outbound_reader.send(format!("{reply}\n"));
                        }
                    }
                    // Notification.
                    (None, true) => {
                        if msg.get("method").and_then(|v| v.as_str()) == Some("session/update") {
                            let update = msg.pointer("/params/update").cloned().unwrap_or(Value::Null);
                            let kind = update
                                .get("sessionUpdate")
                                .and_then(|v| v.as_str())
                                .unwrap_or("")
                                .to_string();
                            if kind == "available_commands_update" {
                                continue;
                            }
                            let mut event = json!({ "kind": kind, "update": update });
                            if let Some(key) = &stream_key {
                                if kind == "agent_message_chunk" {
                                    // A connection accepts one prompt at a time. The response
                                    // removes its buffer before any later update can append.
                                    let mut requests = pending_reader.lock().await;
                                    let Some(reply) = requests.values_mut().find_map(|r| r.director.as_mut()) else { continue };
                                    if !reply.append(&msg["params"]) { continue; }
                                }
                                event["sessionId"] = json!(key);
                            }
                            sink_reader.emit("acp://update", event);
                        }
                    }
                    _ => {}
                }
            }

            // stdout closed: the agent exited or was killed. Nothing will ever
            // answer the requests still in flight, so fail them instead of
            // leaving the caller waiting forever.
            alive_reader.store(false, Ordering::SeqCst);
            pending_reader.lock().await.clear();
        });

        let mut conn = Conn {
            director: director_key.is_some(),
            provider_endpoint:server.as_ref().map(|s|s.url.clone()),
            editor:None,
            pinned_models:None,
            studio:None,
            child,
            _tree: tree,
            in_turn: Arc::new(AtomicBool::new(false)),
            model_config: None,
            native_models: Vec::new(),
            config_models: Vec::new(),
            prompt_caps: Value::Null,
            outbound,
            pending,
            alive,
            next_id: 1,
            session_id: String::new(),
            client_session_id: String::new(),
            agent_info: Value::Null,
            agent_id: opts.agent_id.clone(),
            project_id: opts.project_id,
            model: opts.model.clone(),
        };

        // Everything after the spawn can fail; if it does, the child must not be
        // left running with nobody talking to it.
        let result: Result<ConnectInfo, String> = async {
        // Advertise no fs/terminal capabilities: we do not implement those yet,
        // and claiming them would make the agent wait on calls we never answer.
        let init = Self::call(
            &mut conn,
            "initialize",
            json!({ "protocolVersion": 1, "clientCapabilities": {} }),
        )
        .await?;
        conn.prompt_caps=init.pointer("/agentCapabilities/promptCapabilities").cloned().unwrap_or(Value::Null);
        conn.agent_info = init.get("agentInfo").cloned().unwrap_or(Value::Null);

        let mut params=json!({ "cwd": opts.cwd, "mcpServers": [] });
        if builtin_adapter&&opts.agent_id=="claude"{
            // Claude ACP v1 passes these options to the long-lived Agent SDK query.
            provider_history::keep_claude_in_memory(&mut params);
        }
        let mut editor_warning=None;
        // Only a Director conversation receives Studio tools. Ordinary ACP
        // clients use stdio. Custom adapters opt in via their MCP capabilities.
        if sink.director() && (builtin_adapter || init.pointer("/agentCapabilities/mcpCapabilities").is_some_and(Value::is_object)) {
            match crate::director_mcp::Bridge::start(sink.clone(),opts.project_id,conn.in_turn.clone()).await {
                Ok(bridge)=>{
                    params["mcpServers"]=json!([bridge.server()]);
                    if builtin_adapter && opts.agent_id=="claude" {
                        params["_meta"]["claudeCode"]["options"]["allowedTools"]=json!(crate::director_mcp::claude_tools());
                    }
                    conn.studio=Some(bridge);
                }
                Err(e)=>editor_warning=Some(e)
            }
        }
        if let Some(request)=unreal{
            if init.pointer("/agentCapabilities/mcpCapabilities/http")==Some(&Value::Bool(true)){
                match crate::unreal::background::acquire(request).await{
                    Ok(lease)=>{
                        params["mcpServers"]=json!([crate::unreal::mcp::server(lease.port)]);
                        conn.editor=Some(lease);
                    }
                    Err(e)=>editor_warning=Some(format!("This task started with project files only. At startup, Studio reported “{e}”")),
                }
            }else{
                editor_warning=Some("This adapter did not advertise HTTP MCP. Using the Unreal project files.".into())
            }
        }
        if opts.agent_id=="grok"{
            params["_meta"]=json!({"yoloMode":false,"autoMode":false});
        }
        let sess = match Self::call(&mut conn, "session/new", params.clone()).await {
            // A strict adapter may reject stdio server declarations. Only retry
            // an explicit parameter rejection, never a timeout or a prompt.
            Err(e) if conn.studio.is_some() && e.contains("\"code\":-32602")=>{
                conn.studio=None;
                params["mcpServers"]=json!([]);
                if let Some(o)=params.pointer_mut("/_meta/claudeCode/options").and_then(Value::as_object_mut) {o.remove("allowedTools");}
                editor_warning=Some("This provider declined Studio MCP. Using the text tool protocol.".into());
                Self::call(&mut conn,"session/new",params).await?
            }
            Err(_) if conn.studio.is_some()=>return Err("The provider could not start a Director session with Studio tools. Check the adapter and sign-in.".into()),
            response=>response?,
        };
        conn.session_id = sess
            .get("sessionId")
            .and_then(|v| v.as_str())
            .ok_or("session/new returned no sessionId")?
            .to_string();
        conn.client_session_id = director_key.unwrap_or_else(|| sink.isolated_session().unwrap_or(&conn.session_id).to_owned());
        if let Some(bridge)=&conn.studio {bridge.set_session(&conn.client_session_id);}

        let mut settings = sess.get("configOptions").cloned().unwrap_or(json!([]));
        let mut models = Vec::new();
        let mut model_hints=std::collections::BTreeMap::new();
        if let Some(list) = sess.pointer("/models/availableModels").and_then(|v| v.as_array()) {
            for m in list {
                if let Some(id) = m.get("modelId").and_then(|v| v.as_str()) {
                    models.push(id.to_string());
                    let hint=format!("{} {}",m["name"].as_str().unwrap_or_default(),m["description"].as_str().unwrap_or_default());
                    if !hint.trim().is_empty(){model_hints.insert(id.to_string(),hint.chars().take(300).collect());}
                }
            }
        }

        conn.model = sess.pointer("/models/currentModelId").and_then(Value::as_str).map(String::from);
        conn.native_models = models.clone();
        if let Some(option) = model_setting(&settings) {
            conn.model_config = option["id"].as_str().map(String::from);
            collect_values(&option["options"], &mut conn.config_models);
            collect_values(&option["options"], &mut models);
            if let Some(m) = option["currentValue"].as_str() { conn.model=Some(m.into()); }
        }
        if opencode{
            opts.model=Some(pin_models(&mut models,server.as_ref(),opts.model.as_deref(),conn.model.as_deref())?);
            model_hints.retain(|id,_|models.contains(id));
            conn.pinned_models=Some(models.clone());
        }else if models.is_empty() && sess.pointer("/models/availableModels").is_none()
            && model_setting(&settings).is_none_or(|s|s.get("options").is_none()){
            // A provider may expose only its fixed model. A retired selection
            // must never be added back into a real advertised catalog.
            if let Some(m)=&conn.model {models.push(m.clone());}
        }
        if let Some(selected)=opts.model.as_ref().or(conn.model.as_ref()){
            if !models.contains(selected){
                return Err(format!("{} did not offer “{selected}” for this session. Refresh AI providers and choose a replacement in Team models.",opts.agent_id));
            }
        }
        let supports = |id: &str| settings.as_array().is_some_and(|a| a.iter().any(|x| x["id"] == id));
        let mode_key = if supports("permissionMode") { "permissionMode" } else if supports("mode") { "mode" } else { "permissionMode" };
        let effort_key = ["thinkingEffort", "effort", "reasoning_effort", "thought_level"]
            .into_iter().find(|id| supports(id)).unwrap_or("thinkingEffort");
        let mode_config = supports(mode_key) || opts.agent_id == "mcode";
        let effort_config = supports(effort_key) || opts.agent_id == "mcode";
        // Order matters: changing the model resets effort and context window to
        // that model's defaults, so model must be applied first.
        let mut applied = Vec::new();
        let mut warnings = Vec::new();
        if conn.editor.is_some(){applied.push("unreal-mcp".into())}
        if let Some(warning)=editor_warning{warnings.push(warning)}
        // Codex reports grouped permission profiles. "default" is a host
        // preference, not necessarily an ID accepted by the adapter.
        let mut permission = opts.permission_mode.clone();
        if opencode {
            // In OpenCode "mode" selects an agent, not a permission level.
            let mut available=choices(&settings,mode_key);
            if !mode_config {collect_values(&sess["modes"]["availableModes"],&mut available)}
            let want=if permission.as_deref()==Some("plan"){"plan"}else{"build"};
            permission=available.iter().find(|v|v.as_str()==want).cloned();
            if permission.is_none() && !available.is_empty(){
                return Err(format!("OpenCode has no {want} agent. Check your OpenCode configuration."));
            }
        }
        if opts.agent_id == "codex" && matches!(permission.as_deref(), Some("default" | "workspace-write")) {
            let mut modes = Vec::new();
            if let Some(mode) = settings.as_array().and_then(|a| a.iter().find(|o|o["id"] == mode_key)) {
                collect_values(&mode["options"], &mut modes);
            } else if let Some(available) = sess.pointer("/modes/availableModes") {
                collect_values(available, &mut modes);
            }
            // Only writer jobs request the adapter's sandboxed workspace profile.
            // Never substitute a full-access profile or replay a shell approval.
            let writer = permission.as_deref() == Some("workspace-write");
            let workspace = ["workspace-write", "agent"].into_iter()
                .find(|id| modes.iter().any(|m| m == id));
            if let Some(id) = workspace.filter(|_| writer) {
                permission = Some(id.into());
            } else if modes.iter().any(|id| id == "read-only") {
                permission = Some("read-only".into());
            } else if !modes.is_empty() && !modes.iter().any(|id| id == "default") {
                return Err("Codex has no advertised read-only or default permission mode.".into());
            } else {
                permission = Some("default".into());
            }
            if writer && workspace.is_none() {
                warnings.push("Codex did not offer project write access. Edits may need approval.".into());
            }
        }
        let requested: Vec<(&str, Option<String>)> = vec![
            ("model", opts.model.clone()),
            (effort_key, opts.effort.clone()),
            ("contextWindow", opts.context_window.clone()),
            (mode_key, permission),
        ];
        for (config_id, value) in requested {
            let Some(mut value) = value else { continue };
            if config_id==effort_key && (opencode||opts.agent_id=="gemini"||opts.agent_id=="grok"){
                let options=choices(&settings,effort_key);
                if let Some(id)=options.iter().find(|id|id.eq_ignore_ascii_case(&value)){
                    value=id.clone();
                }else if !options.is_empty(){
                    if let Some(default)=options.iter().find(|id|id.as_str()=="default"){
                        value=default.clone();
                    }else{
                        warnings.push("Requested effort unavailable. Using the model's configured effort.".into());
                        continue
                    }
                }
            }
            let sid = conn.session_id.clone();
            // Ask Claude's own reviewer after model selection. Never grant
            // requests in the host or substitute an unrestricted profile.
            let auto_review = opts.agent_id == "claude" && config_id == mode_key && value == "auto";
            if auto_review {
                let mut modes = Vec::new();
                if let Some(mode) = settings.as_array().and_then(|list|list.iter().find(|o|o["id"] == mode_key)) {
                    collect_values(&mode["options"], &mut modes);
                } else if let Some(available) = sess.pointer("/modes/availableModes") {
                    collect_values(available, &mut modes);
                }
                if !modes.iter().any(|m|m=="auto") {
                    value="default".into();
                    warnings.push("Claude did not offer Auto review. Studio requested Manual permissions.".into());
                }
            }
            let mut updated = if config_id == mode_key && !mode_config {
                if sess.pointer("/modes/availableModes").and_then(Value::as_array)
                    .is_some_and(|a| a.iter().any(|x| x["id"] == value)) {
                    Self::call(&mut conn, "session/set_mode", json!({"sessionId":sid,"modeId":value})).await
                } else {
                    let current = sess.pointer("/modes/currentModeId").and_then(Value::as_str).unwrap_or("");
                    if matches!(current, "bypassPermissions" | "agent-full-access" | "full-access" | "danger-full-access" | "auto") {
                        return Err("Agent has no safe default permission mode.".into());
                    }
                    warnings.push("Agent controls its own permission mode. Host approval applies to ACP requests only.".into());
                    continue;
                }
            } else if config_id == effort_key && !effort_config && setting(&settings,effort_key).is_none() {
                warnings.push("Effort control unavailable. Using the agent's configured effort.".into());
                continue;
            } else if config_id == "model" {
                Self::select_model(&mut conn, &value).await
            } else {
                Self::call(&mut conn, "session/set_config_option",
                    json!({ "sessionId": sid, "configId": config_id, "value": value })).await
            };
            if auto_review && value=="auto" {
                let refused=match &updated {
                    Err(_)=>true,
                    Ok(reply)=>reply["configOptions"].as_array()
                        .and_then(|list|list.iter().find(|o|o["id"]==mode_key))
                        .and_then(|o|o["currentValue"].as_str())
                        .or_else(||reply.get("currentModeId").and_then(Value::as_str))
                        .is_some_and(|mode|mode!="auto")
                };
                if refused {
                    value="default".into();
                    warnings.push("Claude could not enable Auto review for this session. Studio requested Manual permissions.".into());
                    updated=if mode_config {
                        Self::call(&mut conn,"session/set_config_option",json!({"sessionId":sid,"configId":config_id,"value":value})).await
                    } else {
                        Self::call(&mut conn,"session/set_mode",json!({"sessionId":sid,"modeId":value})).await
                    };
                }
            }
            match updated {
                Ok(reply) => {
                    if let Some(options) = reply.get("configOptions") { settings = options.clone(); }
                    applied.push(format!("{config_id}={value}"));
                }
                Err(e) if config_id == mode_key || config_id == "model" => return Err(format!("{config_id} rejected: {e}")),
                Err(e) => warnings.push(format!("{config_id} not applied: {e}")),
            }
        }

        if let Some(pinned)=&conn.pinned_models{
            check_selected(&settings,conn.model.as_deref().unwrap_or_default())?;
            if let Some(option)=settings.as_array_mut().and_then(|opts|opts.iter_mut().find(|o|o["id"]=="model"||o["category"]=="model")){
                option["options"]=Value::Array(pinned.iter().map(|m|json!({"value":m,"name":m})).collect());
            }
        }
        Ok(ConnectInfo {
            studio_tools:conn.studio.is_some(),
            image_input:conn.prompt_caps["image"].as_bool(),
            // Reading a user image says nothing about output tools. Only
            // report a generation capability when advertised separately.
            image_generation:init.pointer("/agentCapabilities/imageGeneration").and_then(Value::as_bool),
            agent: opts.agent_id.clone(),
            session_id: conn.client_session_id.clone(),
            agent_info: conn.agent_info.clone(),
            models,
            model_hints,
            applied,
            warnings,
            settings,
            current_model:conn.model.clone(),
        })
        }
        .await;

        match result {
            Ok(info) => {
                let mut slot = self.conn.lock().await;
                if slot.as_ref().is_some_and(|c| c.alive.load(Ordering::SeqCst)) {
                    return Err("Disconnect the current session first.".into());
                }
                *slot = Some(conn);
                Ok(info)
            }
            Err(e) => {
                let _ = conn.child.kill().await;
                Err(e)
            }
        }
    }

    pub async fn set_policy(&self, policy: &str) -> String {
        let p = PermissionPolicy::parse(policy);
        *self.policy.lock().await = p;
        p.as_str().to_string()
    }

    pub async fn respond_permission(&self, request_id: u64, option_id: String) -> Result<(), String> {
        self.respond_permission_now(request_id, option_id)
    }

    pub(crate) fn respond_permission_now(&self, request_id: u64, option_id: String) -> Result<(), String> {
        let tx = self
            .perm_pending
            .lock()
            .unwrap()
            .remove(&request_id)
            .ok_or("no such pending permission request")?;
        tx.send(option_id).map_err(|_| "permission waiter gone".to_string())
    }

    #[cfg(test)]
    pub(crate) fn test_permission(&self, id:u64) -> oneshot::Receiver<String> {
        let (tx,rx)=oneshot::channel();
        assert!(self.perm_pending.lock().unwrap().insert(id,tx).is_none());
        rx
    }

    pub async fn set_config(&self, config_id: &str, value: &str) -> Result<Vec<String>, String> {
        let mut guard = self.conn.lock().await;
        let conn = guard.as_mut().ok_or("not connected")?;
        if conn.in_turn.load(Ordering::SeqCst) { return Err("Wait for this turn to finish.".into()); }
        if let Some(models)=&conn.pinned_models {
            if !matches!(config_id,"model"|"mode"|"effort"|"thinkingEffort"|"reasoning_effort"|"thought_level") ||
                (config_id=="model" && !models.iter().any(|m|m==value)) ||
                (config_id=="mode" && !matches!(value,"build"|"plan")){
                return Err("This choice is unavailable for the selected provider.".into())
            }
        }
        let sid = conn.session_id.clone();
        let res = if config_id=="model" {
            Self::select_model(conn, value).await?
        } else { Self::call(
            conn,
            "session/set_config_option",
            json!({ "sessionId": sid, "configId": config_id, "value": value }),
        )
        .await? };
        if conn.pinned_models.is_some() {
            let expected=if config_id=="model"{value}else{conn.model.as_deref().unwrap_or_default()};
            if let Err(error)=check_selected(&res["configOptions"],expected){
                conn.alive.store(false,Ordering::SeqCst);
                let _=conn.child.kill().await;
                return Err(error)
            }
        }
        let mut out = Vec::new();
        if let Some(opts) = res.get("configOptions").and_then(|v| v.as_array()) {
            for o in opts {
                if let (Some(id), Some(cur)) = (
                    o.get("id").and_then(|v| v.as_str()),
                    o.get("currentValue").and_then(|v| v.as_str()),
                ) {
                    out.push(format!("{id}={cur}"));
                }
            }
        }
        if !out.iter().any(|s|s.starts_with(&format!("{config_id}="))) { out.push(format!("{config_id}={value}")); }
        Ok(out)
    }

    pub async fn prompt(&self, text: &str, store: &Store, pricing: &Pricing) -> Result<PromptOutcome, String> {
        self.prompt_checked(text,store,pricing,None).await
    }

    pub async fn prompt_checked(&self,text:&str,store:&Store,pricing:&Pricing,expected:Option<(i64,&str)>) -> Result<PromptOutcome,String> {
        self.prompt_files(text,store,pricing,expected,Vec::new(),false).await
    }

    pub async fn prompt_files(&self,text:&str,store:&Store,pricing:&Pricing,expected:Option<(i64,&str)>,
        files:Vec<crate::media::File>,project_files:bool) -> Result<PromptOutcome,String> {
        self.prompt_files_attributed(text,store,pricing,expected,files,project_files,None).await
    }

    pub(crate) async fn prompt_files_attributed(&self,text:&str,store:&Store,pricing:&Pricing,expected:Option<(i64,&str)>,
        files:Vec<crate::media::File>,project_files:bool, job_id:Option<i64>) -> Result<PromptOutcome,String> {
        let mut guard = self.conn.lock().await;
        let conn = guard.as_mut().ok_or("not connected")?;
        if expected.is_some_and(|(id,sid)|id!=conn.project_id || sid!=conn.client_session_id){
            return Err("Project or session changed. Reconnect before sending.".into());
        }
        if conn.in_turn.swap(true, Ordering::SeqCst) { return Err("A turn is in progress.".into()); }
        struct Turn(Arc<AtomicBool>);
        impl Drop for Turn { fn drop(&mut self) { self.0.store(false, Ordering::SeqCst); } }
        let _turn = Turn(conn.in_turn.clone());
        let session_id = conn.session_id.clone();
        let (project_id, agent, selected) = (conn.project_id, conn.agent_id.clone(), conn.model.clone());
        let prompt=crate::media::blocks(text,files,&conn.prompt_caps,project_files)?;
        crate::provider_policy::check(store,project_id,&agent,conn.provider_endpoint.as_deref())?;
        let rx = Self::begin(conn, "session/prompt",
            json!({ "sessionId": session_id, "prompt": prompt })).await?;
        drop(guard);
        // An export or validation run may stay silent indefinitely. Stop
        // remains available because the connection lock was released above.
        let (reply, director) = rx.await.map_err(|_| "agent closed the connection".to_string())?;
        let res = Self::decode("session/prompt", reply)?;

        let usage = res.get("usage").cloned().unwrap_or(Value::Null);
        let input = reported_tokens(&usage, &["inputTokens", "input_tokens"]);
        let output = reported_tokens(&usage, &["outputTokens", "output_tokens"]);
        let missing_usage = input.is_none() || output.is_none()
            || res.pointer("/_meta/minimax-code~1turn/usageIncomplete").and_then(Value::as_bool)==Some(true);
        let (input,output) = (input.unwrap_or(0),output.unwrap_or(0));
        let cache_read = num(
            &usage,
            &["cachedReadTokens", "cacheReadTokens", "cache_read_input_tokens", "cached_input_tokens"],
        );
        let cw_total = num(
            &usage,
            &["cacheCreationInputTokens", "cache_creation_input_tokens", "cache_write_input_tokens"],
        );
        let cw_1h = usage
            .pointer("/cache_creation/ephemeral_1h_input_tokens")
            .and_then(|x| x.as_i64())
            .unwrap_or(0);
        let cw_5m = usage
            .pointer("/cache_creation/ephemeral_5m_input_tokens")
            .and_then(|x| x.as_i64())
            .unwrap_or(0);
        let (w5, w1h) = if cw_5m + cw_1h > 0 { (cw_5m, cw_1h) } else { (cw_total, 0) };

        let model = res
            .get("_meta")
            .and_then(|m| m.get("minimax-code/turn"))
            .and_then(|t| t.pointer("/model/modelId"))
            .and_then(|v| v.as_str())
            .map(|s| s.to_string())
            .or(selected)
            .unwrap_or_else(|| "unknown".to_string());

        let cost = if missing_usage { None } else { pricing.estimate(&model, input, output, cache_read, w5, w1h) };

        let record = UsageRecord {
            project_id,
            agent,
            model: model.clone(),
            input_tokens: input,
            output_tokens: output,
            cache_read_tokens: cache_read,
            cache_write_5m_tokens: w5,
            cache_write_1h_tokens: w1h,
            cost_usd: cost,
            raw: usage.to_string(),
        };
        store.record_turn(&record, job_id, missing_usage)?;

        if director.as_ref().is_some_and(|d| d.oversized) {
            return Err("The Director reply was too long. No action ran. Ask for a shorter answer.".into());
        }
        Ok(PromptOutcome {
            director_reply: director.map(|d| d.text),
            stop_reason: res
                .get("stopReason")
                .and_then(|v| v.as_str())
                .unwrap_or("unknown")
                .to_string(),
            model,
            input_tokens: input,
            output_tokens: output,
            cache_read_tokens: cache_read,
            cache_write_tokens: w5 + w1h,
            cost_usd: cost,
            priced: cost.is_some(),
            missing_usage,
        })
    }

    pub async fn editor_snapshot(&self)->Option<(bool,Value)>{
        self.conn.lock().await.as_ref()?.editor.as_ref().map(|lease|(lease.owned,lease.report.clone()))
    }
    pub async fn disconnect(&self) -> Result<(), String> {
        let mut guard = self.conn.lock().await;
        self.perm_pending.lock().unwrap().clear();
        if let Some(mut conn) = guard.take() {
            if conn.in_turn.load(Ordering::SeqCst) {
                let stop = json!({"jsonrpc":"2.0","method":"session/cancel","params":{"sessionId":conn.session_id}});
                let _ = conn.outbound.send(format!("{stop}\n"));
                tokio::time::sleep(std::time::Duration::from_millis(100)).await;
            }
            conn.pending.lock().await.clear();
            let _ = conn.child.kill().await;
        }
        Ok(())
    }
}
