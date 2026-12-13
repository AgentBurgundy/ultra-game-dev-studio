use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::process::Stdio;
use std::sync::Arc;
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{ChildStdin, Command};
use tokio::sync::{oneshot, Mutex};

type Pending = Arc<Mutex<HashMap<u64, oneshot::Sender<Value>>>>;

#[derive(Serialize, Clone, Debug)]
pub struct ConnectInfo {
    pub agent: String,
    pub session_id: String,
    pub agent_info: Value,
    pub models: Vec<String>,
    pub default_permission_mode: Option<String>,
    pub default_effort: Option<String>,
}

struct Conn {
    child: tokio::process::Child,
    stdin: ChildStdin,
    pending: Pending,
    next_id: u64,
    session_id: String,
    agent_info: Value,
}

#[derive(Default)]
pub struct AcpManager {
    conn: Mutex<Option<Conn>>,
}

fn spawn_line(cmd: &str, args: &[&str]) -> std::io::Result<(tokio::process::Child, ChildStdin, Pending)> {
    let mut command = Command::new("cmd");
    command.arg("/c").arg(cmd);
    for a in args {
        command.arg(a);
    }
    command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = command.spawn()?;
    let stdin = child.stdin.take().expect("stdin");
    Ok((child, stdin, Arc::new(Mutex::new(HashMap::new()))))
}

impl AcpManager {
    async fn call(conn: &mut Conn, method: &str, params: Value) -> Result<Value, String> {
        let id = conn.next_id;
        conn.next_id += 1;
        let (tx, rx) = oneshot::channel();
        conn.pending.lock().await.insert(id, tx);
        let msg = json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params });
        conn.stdin
            .write_all(format!("{msg}\n").as_bytes())
            .await
            .map_err(|e| e.to_string())?;
        conn.stdin.flush().await.map_err(|e| e.to_string())?;
        let resp = rx.await.map_err(|_| "agent closed the connection".to_string())?;
        if let Some(err) = resp.get("error") {
            return Err(format!("{method} failed: {err}"));
        }
        Ok(resp.get("result").cloned().unwrap_or(Value::Null))
    }

    pub async fn connect(&self, app: AppHandle, agent_id: &str, cwd: &str) -> Result<ConnectInfo, String> {
        let (cmd, args): (String, Vec<String>) = match agent_id {
            "mcode" => ("mcode".into(), vec!["acp".into()]),
            "codex" => ("npx".into(), vec!["-y".into(), "@agentclientprotocol/codex-acp".into()]),
            "claude" => ("npx".into(), vec!["-y".into(), "@agentclientprotocol/claude-agent-acp".into()]),
            other => return Err(format!("unknown agent: {other}")),
        };
        let arg_refs: Vec<&str> = args.iter().map(|s| s.as_str()).collect();
        let (mut child, stdin, pending) = spawn_line(&cmd, &arg_refs).map_err(|e| e.to_string())?;

        // Reader task: dispatch responses to pending callers, stream notifications to the UI.
        let stdout = child.stdout.take().expect("stdout");
        let pending_reader = pending.clone();
        let app_reader = app.clone();
        tokio::spawn(async move {
            let mut lines = BufReader::new(stdout).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                let trimmed = line.trim();
                if !trimmed.starts_with('{') {
                    continue;
                }
                let Ok(msg) = serde_json::from_str::<Value>(trimmed) else { continue };
                if let Some(id) = msg.get("id").and_then(|v| v.as_u64()) {
                    if let Some(tx) = pending_reader.lock().await.remove(&id) {
                        let _ = tx.send(msg);
                    }
                    continue;
                }
                if msg.get("method").and_then(|v| v.as_str()) == Some("session/update") {
                    let update = msg.pointer("/params/update").cloned().unwrap_or(Value::Null);
                    let kind = update
                        .get("sessionUpdate")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string();
                    // The skill catalog is large and recurring; never forward it.
                    if kind == "available_commands_update" {
                        continue;
                    }
                    let _ = app_reader.emit("acp://update", json!({ "kind": kind, "update": update }));
                }
            }
        });

        let mut conn = Conn {
            child,
            stdin,
            pending,
            next_id: 1,
            session_id: String::new(),
            agent_info: Value::Null,
        };

        let init = Self::call(
            &mut conn,
            "initialize",
            json!({
                "protocolVersion": 1,
                "clientCapabilities": { "fs": { "readTextFile": true, "writeTextFile": true }, "terminal": true }
            }),
        )
        .await?;
        conn.agent_info = init.get("agentInfo").cloned().unwrap_or(Value::Null);

        let sess = Self::call(&mut conn, "session/new", json!({ "cwd": cwd, "mcpServers": [] })).await?;
        conn.session_id = sess
            .get("sessionId")
            .and_then(|v| v.as_str())
            .ok_or("session/new returned no sessionId")?
            .to_string();

        let mut models = Vec::new();
        if let Some(list) = sess.pointer("/models/availableModels").and_then(|v| v.as_array()) {
            for m in list {
                if let Some(id) = m.get("modelId").and_then(|v| v.as_str()) {
                    models.push(id.to_string());
                }
            }
        }

        let default_permission_mode = sess
            .pointer("/configOptions")
            .and_then(|v| v.as_array())
            .and_then(|arr| {
                arr.iter()
                    .find(|o| o.get("id").and_then(|v| v.as_str()) == Some("permissionMode"))
            })
            .and_then(|o| o.get("currentValue"))
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());

        let default_effort = sess
            .pointer("/configOptions")
            .and_then(|v| v.as_array())
            .and_then(|arr| {
                arr.iter()
                    .find(|o| o.get("id").and_then(|v| v.as_str()) == Some("thinkingEffort"))
            })
            .and_then(|o| o.get("currentValue"))
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());

        let info = ConnectInfo {
            agent: agent_id.to_string(),
            session_id: conn.session_id.clone(),
            agent_info: conn.agent_info.clone(),
            models,
            default_permission_mode,
            default_effort,
        };
        *self.conn.lock().await = Some(conn);
        Ok(info)
    }

    pub async fn prompt(&self, text: &str) -> Result<Value, String> {
        let mut guard = self.conn.lock().await;
        let conn = guard.as_mut().ok_or("not connected")?;
        let session_id = conn.session_id.clone();
        Self::call(
            conn,
            "session/prompt",
            json!({ "sessionId": session_id, "prompt": [{ "type": "text", "text": text }] }),
        )
        .await
    }

    pub async fn disconnect(&self) -> Result<(), String> {
        let mut guard = self.conn.lock().await;
        if let Some(mut conn) = guard.take() {
            let _ = conn.child.kill().await;
        }
        Ok(())
    }
}
