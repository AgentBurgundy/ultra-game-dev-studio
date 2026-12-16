//! Control the server's persistent worker. The SSH command is constant, with
//! a single JSON message on stdin. Never include stderr or payloads in errors.
use serde_json::Value;
use std::{env, io::ErrorKind, net::IpAddr, path::PathBuf, process::Stdio, time::Duration};
use tokio::{
    io::{AsyncRead, AsyncReadExt, AsyncWriteExt},
    process::Command,
    time::timeout,
};

const CONTROL: &str = "docker exec -i ultra-autopilot node /app/ctl.mjs";
const REQUEST_LIMIT: usize = 4 * 1024;
const REPLY_LIMIT: u64 = 96 * 1024;
const INVALID_TARGET: &str = "Enter an SSH target in the form user@hostname or user@IP.";
const SSH_ERROR: &str = "SSH connection failed. Check the host, trusted host key and SSH key access.";
const NO_REPLY: &str = "No valid Autopilot reply. Check that the ultra-autopilot container is running and the SSH user can access Docker.";

fn valid_target(target: &str) -> bool {
    let Some((user, host)) = target.split_once('@') else {
        return false;
    };
    if user.is_empty()
        || user.len() > 64
        || user.starts_with(['-', '.'])
        || !user
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"-._".contains(&c))
        || host.is_empty()
        || host.len() > 253
    {
        return false;
    }
    if host.contains(':') || host.bytes().all(|c| c.is_ascii_digit() || c == b'.') {
        return host.parse::<IpAddr>().is_ok();
    }
    host.split('.').all(|label| {
        !label.is_empty()
            && label.len() <= 63
            && !label.starts_with('-')
            && !label.ends_with('-')
            && label.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-')
    })
}

fn parse_target(line: &str) -> Result<String, String> {
    let target = line.trim_start_matches('\u{feff}').trim();
    if line.len() > 512 || !valid_target(target) {
        return Err(INVALID_TARGET.into());
    }
    Ok(target.to_owned())
}

pub(super) async fn configured_target() -> Result<String, String> {
    let home = if cfg!(windows) { "USERPROFILE" } else { "HOME" };
    let Some(home) = env::var_os(home)
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
    else {
        return Ok(String::new());
    };
    let path = home.join(".config/ultra-game-dev-studio/autopilot-target");
    let file = match tokio::fs::File::open(path).await {
        Ok(file) => file,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(String::new()),
        Err(_) => return Err("Could not read the saved Autopilot target.".into()),
    };
    let mut line = String::new();
    file.take(513)
        .read_to_string(&mut line)
        .await
        .map_err(|_| INVALID_TARGET)?;
    parse_target(&line)
}

fn encode(request: &Value) -> Result<Vec<u8>, String> {
    if !matches!(
        request.get("action").and_then(Value::as_str),
        Some(
            "status" | "start" | "pause" | "rollback" | "step" | "design" | "adopt"
                | "create_status" | "create" | "revise" | "cancel_creation" | "undo_creation"
                | "load_creation" | "iterate_creation"
        )
    ) {
        return Err("Unknown Autopilot action.".into());
    }
    let mut bytes = serde_json::to_vec(request).map_err(|_| "Invalid Autopilot request.")?;
    bytes.push(b'\n');
    if bytes.len() > REQUEST_LIMIT {
        return Err("Autopilot requests must fit within 4 KiB.".into());
    }
    Ok(bytes)
}

fn ssh(target: &str) -> Result<Command, String> {
    if !valid_target(target) {
        return Err(INVALID_TARGET.into());
    }
    #[cfg(windows)]
    let executable = PathBuf::from(env::var_os("SystemRoot").ok_or("Missing Windows folder.")?)
        .join("System32/OpenSSH/ssh.exe");
    #[cfg(not(windows))]
    let executable = PathBuf::from("/usr/bin/ssh");
    if !executable.is_absolute() {
        return Err("Missing system SSH client.".into());
    }
    let mut cmd = Command::new(executable);
    // Ignore per-host hooks, command substitutions and tunnel settings.
    crate::spawn::hide_window_async(&mut cmd)
        .args(["-F", "none", "-T", "-a", "-x"])
        .args(["-o", "BatchMode=yes", "-o", "ConnectTimeout=5"])
        .args(["-o", "StrictHostKeyChecking=yes", "-o", "UpdateHostKeys=no"])
        .args(["-o", "ClearAllForwardings=yes", "--", target, CONTROL])
        .kill_on_drop(true)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    Ok(cmd)
}

async fn read_body(stdout: impl AsyncRead + Unpin) -> Result<Vec<u8>, String> {
    let mut bytes = Vec::new();
    stdout
        .take(REPLY_LIMIT + 1)
        .read_to_end(&mut bytes)
        .await
        .map_err(|_| NO_REPLY)?;
    if bytes.len() as u64 > REPLY_LIMIT {
        return Err("Autopilot reply exceeds 96 KiB.".into());
    }
    Ok(bytes)
}

fn parse_reply(bytes: &[u8]) -> Result<Value, String> {
    serde_json::from_slice::<Value>(bytes)
        .ok()
        .filter(Value::is_object)
        .ok_or_else(|| NO_REPLY.into())
}

pub(super) async fn send(target: &str, request: &Value) -> Result<Value, String> {
    let bytes = encode(request)?;
    let mut cmd = ssh(target)?;
    timeout(Duration::from_secs(18), async {
        let mut child = cmd
            .spawn()
            .map_err(|_| "Could not start the system OpenSSH client.")?;
        let mut stdin = child.stdin.take().ok_or(SSH_ERROR)?;
        stdin.write_all(&bytes).await.map_err(|_| SSH_ERROR)?;
        drop(stdin);
        let body = read_body(child.stdout.take().ok_or(NO_REPLY)?).await?;
        let status = child.wait().await.map_err(|_| SSH_ERROR)?;
        if status.code() == Some(255) {
            return Err(SSH_ERROR.into());
        }
        // The controller can return a structured error with a nonzero exit.
        parse_reply(&body)
    })
    .await
    .map_err(|_| "Autopilot timed out after 18 seconds. Check server status before retrying.")?
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_plain_ssh_destinations() {
        for target in ["study@dev-box.local", "u_2@192.0.2.1", "u@::1"] {
            assert!(valid_target(target), "{target}");
        }
        for target in [
            "", "host", "@host", "a@", "a@a@b", "-oRun@h", "a@-h", "a@h:22",
            "a@x..y", "a@999.0.0.1", "a@foo bar", "a@x\ny", "a@x;id", "a@$(id)", "a:p@x",
        ] {
            assert!(!valid_target(target), "{target}");
        }
    }

    #[test]
    fn saved_target_accepts_windows_line_endings_and_rejects_extra_data() {
        assert_eq!(parse_target("\u{feff}u@host\r\n").unwrap(), "u@host");
        assert!(parse_target("u@host\nx@other").is_err());
        assert!(parse_target(&format!("u@host{}", " ".repeat(512))).is_err());
    }

    #[test]
    fn remote_command_is_fixed_and_noninteractive() {
        let cmd = ssh("u@host").unwrap();
        let args: Vec<_> = cmd.as_std().get_args().map(|s| s.to_str().unwrap()).collect();
        assert!(args.ends_with(&["--", "u@host", CONTROL]));
        for flag in ["-T", "-a", "-x", "BatchMode=yes", "ConnectTimeout=5",
            "StrictHostKeyChecking=yes", "ClearAllForwardings=yes"] {
            assert!(args.contains(&flag));
        }
    }

    #[test]
    fn actions_only_in_a_single_bounded_json_line() {
        for action in [
            "status", "start", "pause", "rollback", "step", "design", "adopt",
            "create_status", "create", "revise", "cancel_creation", "undo_creation", "load_creation", "iterate_creation",
        ] {
            assert!(encode(&json!({"action":action})).is_ok());
        }
        for bad in [json!(null), json!({}), json!({"action":42}), json!({"action":"status; id"})] {
            assert!(encode(&bad).is_err());
        }
        let msg = json!({"action":"start","goal":"\n\"$(test)\""});
        let encoded = encode(&msg).unwrap();
        assert_eq!(encoded.iter().filter(|&&c| c == b'\n').count(), 1);
        assert_eq!(encoded.last(), Some(&b'\n'));
        assert_eq!(serde_json::from_slice::<Value>(&encoded).unwrap(), msg);
        assert!(encode(&json!({"action":"start","goal":"x".repeat(REQUEST_LIMIT)})).is_err());
        assert!(encode(&json!({"action":"create","brief":"x".repeat(REQUEST_LIMIT)})).is_err());
    }

    #[test]
    fn only_pass_through_json_objects() {
        let err = json!({"error":"paused"});
        assert_eq!(parse_reply(b"{\"error\":\"paused\"}\n").unwrap(), err);
        for invalid in ["", "remote diagnostic", "[]", "{}\n{}"] {
            assert_eq!(parse_reply(invalid.as_bytes()).unwrap_err(), NO_REPLY);
        }
    }

    #[tokio::test]
    async fn limit_even_valid_bodies() {
        let exact = format!("{{}}{}", " ".repeat(REPLY_LIMIT as usize - 2));
        assert!(read_body(exact.as_bytes()).await.is_ok());
        assert!(read_body(format!("{exact} ").as_bytes()).await.is_err());
    }
}
