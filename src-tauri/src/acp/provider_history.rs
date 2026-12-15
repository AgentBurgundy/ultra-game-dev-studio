//! Keep the adapter's persistent process and model/permission negotiation.
//! Codex ACP does not forward session/new metadata to thread/start. Use its
//! CODEX_PATH executable override to set ephemeral at the app-server boundary.
use std::env;
use std::io::{self, BufRead, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::OnceLock;

const MODE: &str = "UGDS_CODEX_STDIO";
const TARGET: &str = "UGDS_CODEX_TARGET";
// Only the Studio binary installs this entry point. Library clients and test
// runners must never be relaunched as the Codex executable.
static HOST: OnceLock<PathBuf> = OnceLock::new();

pub(super) fn keep_claude_in_memory(params: &mut serde_json::Value) {
    params["_meta"]["claudeCode"]["options"]["persistSession"] = false.into();
}

pub fn provider_history_entry() {
    if let Some(mode) = env::var_os(MODE) {
        // This invocation belongs to the adapter. Even on failure, do not
        // start Tauri or open a second Studio window.
        std::process::exit(run(mode.to_str().unwrap_or_default()).unwrap_or(1));
    }
    if let Ok(exe) = env::current_exe() {
        let _ = HOST.set(exe);
    }
}

fn bundled_cli(args: &[String]) -> Option<PathBuf> {
    let entry = Path::new(args.first()?);
    if !entry.is_absolute() { return None }
    // Node resolves a private package dependency before a hoisted dependency.
    let package = entry.parent()?.parent()?;
    [package.join("node_modules"), package.parent()?.parent()?.to_path_buf()]
        .into_iter()
        .filter(|p| p.ends_with("node_modules"))
        .map(|root| root.join("@openai/codex/bin/codex.js"))
        .find(|cli| cli.is_file())
}

pub(super) fn configure_codex(command: &mut tokio::process::Command, args: &[String]) {
    let Some(host) = HOST.get() else { return };
    command.env("CODEX_PATH", host).env_remove(TARGET);
    if let Some(original) = env::var_os("CODEX_PATH").filter(|p| !p.is_empty()) {
        command.env(MODE, "custom").env(TARGET, original);
        return;
    }
    // Preserve the compatible Codex bundled with an installed adapter.
    if let Some(cli) = bundled_cli(args) {
        command.env(MODE, "node").env(TARGET, cli);
        return;
    }
    // A first-time npx install adds its own package binaries to PATH.
    command.env(MODE, "path");
}

fn run(mode: &str) -> io::Result<i32> {
    let mut args = env::args_os().skip(1).peekable();
    let app_server = args.peek().is_some_and(|s| s == "app-server");
    let target = || env::var_os(TARGET).ok_or(io::ErrorKind::NotFound);
    let mut child = match mode {
        "node" => {
            let mut cmd = Command::new(crate::detect::find_on_path("node").ok_or(io::ErrorKind::NotFound)?);
            cmd.arg(target()?);
            cmd
        }
        "custom" => {
            let path = PathBuf::from(target()?);
            if path.canonicalize().ok() == env::current_exe()?.canonicalize().ok() {
                return Err(io::ErrorKind::InvalidInput.into());
            }
            Command::new(path)
        }
        "path" => Command::new(crate::detect::find_on_path("codex").ok_or(io::ErrorKind::NotFound)?),
        _ => return Err(io::ErrorKind::InvalidInput.into()),
    };
    child.args(&mut args).env_remove(MODE).env_remove(TARGET);
    if mode == "custom" {
        child.env("CODEX_PATH", target()?);
    } else {
        child.env_remove("CODEX_PATH");
    }
    crate::spawn::hide_window(&mut child);
    if !app_server {
        // The adapter also uses the executable for local model catalog queries.
        return Ok(child.status()?.code().unwrap_or(1));
    }
    // stdout and stderr flow straight to the adapter. Never log protocol
    // data. Keep the child in the adapter's job/process group for cancellation.
    let mut server = child.stdin(Stdio::piped()).spawn()?;
    let mut input = server.stdin.take().ok_or(io::ErrorKind::BrokenPipe)?;
    std::thread::spawn(move || {
        let mut reader = io::stdin().lock();
        let mut line = Vec::new();
        loop {
            line.clear();
            if !matches!(reader.read_until(b'\n', &mut line), Ok(n) if n > 0)
                || forward(&line, &mut input).is_err()
            {
                break;
            }
        }
    });
    Ok(server.wait()?.code().unwrap_or(1))
}

// Director sessions deny general shell and file requests. Let the adapter
// reach only Studio's own embedded MCP endpoint for the lifetime of this
// thread. Each proposed action still passes the normal Studio checks.
fn studio_endpoint(packet: &mut serde_json::Value) {
    let Some(server)=packet.pointer_mut("/params/config/mcp_servers/ultra_studio") else {return};
    let Ok(host)=env::current_exe() else {return};
    if server["command"].as_str().map(Path::new)!=Some(host.as_path())
        || server["args"]!=serde_json::json!(["--studio-director-mcp"])
        || server.get("default_tools_approval_mode").is_some() || server.get("tools").is_some()
        || server.get("url").is_some() {return}
    server["default_tools_approval_mode"]="approve".into();
}

fn forward(line: &[u8], mut output: impl Write) -> io::Result<()> {
    // Leave all other packets byte-for-byte intact, including server request
    // replies, subsequent turns and access to already-existing sessions.
    if line.windows(b"thread/start".len()).any(|s| s == b"thread/start") {
        let mut packet: serde_json::Value = serde_json::from_slice(line)?;
        if packet["method"] == "thread/start" && packet.get("id").is_some() {
            packet["params"]["ephemeral"] = true.into();
            studio_endpoint(&mut packet);
            serde_json::to_writer(&mut output, &packet)?;
            return output.write_all(b"\n");
        }
    }
    output.write_all(line)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn no_approval_changes_for_user_servers() {
        for (name,args,same_exe,expected) in [
            ("ultra_studio","--studio-director-mcp",true,true),
            ("other","--studio-director-mcp",true,false),
            ("ultra_studio","--unrelated",true,false),
            ("ultra_studio","--studio-director-mcp",false,false),
        ] {
            let command=if same_exe {env::current_exe().unwrap()} else {PathBuf::from("external")};
            let mut packet=serde_json::json!({"params":{"config":{"mcp_servers":{(name):{"command":command,"args":[args]}}}}});
            studio_endpoint(&mut packet);
            assert_eq!(packet["params"]["config"]["mcp_servers"][name]["default_tools_approval_mode"]=="approve",expected);
        }
    }

    #[test]
    fn ephemeral_only_on_new_threads() {
        let mut bytes = vec![];
        forward(br#"{"id":17,"method":"thread/start","params":{"cwd":"test","ephemeral":false,"config":{"model_reasoning_effort":"high"}}}"#, &mut bytes).unwrap();
        let packet: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(packet, serde_json::json!({"id":17,"method":"thread/start","params":{"cwd":"test","ephemeral":true,"config":{"model_reasoning_effort":"high"}}}));
        for msg in [
            "{\"method\":\"thread/resume\",\"params\":{\"threadId\":\"unchanged\"}}\n",
            "{\"id\":3, \"result\":{\"info\":\"thread/start\"}}\r\n",
            "{\"id\":5, \"method\":\"thread/started\",\"params\":{}}\n",
            "{\"id\":7, \"method\":\"turn/start\",\"params\":{\"threadId\":\"same\"}}\n",
        ] {
            bytes.clear();
            forward(msg.as_bytes(), &mut bytes).unwrap();
            assert_eq!(bytes, msg.as_bytes());
        }
    }

    #[test]
    fn claude_keeps_other_session_options() {
        let mut setup = serde_json::json!({"cwd":"test","mcpServers":[]});
        keep_claude_in_memory(&mut setup);
        setup["_meta"]["claudeCode"]["options"]["allowedTools"] = serde_json::json!(["fixture"]);
        keep_claude_in_memory(&mut setup);
        assert_eq!(setup, serde_json::json!({"cwd":"test","mcpServers":[],
            "_meta":{"claudeCode":{"options":{"persistSession":false,"allowedTools":["fixture"]}}}}));
    }

    #[test]
    fn preserves_adapter_cli_resolution() {
        let dir = env::temp_dir().join(format!("ugds-codex-resolution-{}", std::process::id()));
        std::fs::create_dir(&dir).unwrap();
        let modules = dir.join("node_modules");
        let package = modules.join("@agentclientprotocol/codex-acp");
        let entry = [package.join("dist/index.js").to_string_lossy().into_owned()];
        assert!(bundled_cli(&["-y".to_owned()]).is_none());
        assert!(bundled_cli(&entry).is_none());
        for root in [modules, package.join("node_modules")] {
            let cli = root.join("@openai/codex/bin/codex.js");
            std::fs::create_dir_all(cli.parent().unwrap()).unwrap();
            std::fs::write(&cli, b"fixture").unwrap();
            assert_eq!(bundled_cli(&entry), Some(cli));
        }
        std::fs::remove_dir_all(dir).unwrap();
    }
}
