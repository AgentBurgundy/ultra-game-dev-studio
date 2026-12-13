use serde::Serialize;
use std::env;
use std::path::{Path, PathBuf};
use std::process::Command;

#[derive(Serialize, Clone, Debug)]
pub struct AgentStatus {
    pub id: String,
    pub name: String,
    pub installed: bool,
    pub path: Option<String>,
    pub version: Option<String>,
    pub acp: String,
    pub auth: String,
    pub drivable: bool,
    pub notes: Vec<String>,
}

#[derive(Serialize, Clone, Debug)]
pub struct ProbeResult {
    pub id: String,
    pub ok: bool,
    pub detail: String,
}

#[derive(Serialize, Clone, Debug)]
pub struct EnvironmentStatus {
    pub id: String,
    pub name: String,
    pub present: bool,
    pub path: Option<String>,
}

fn home() -> PathBuf {
    env::var("USERPROFILE")
        .or_else(|_| env::var("HOME"))
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("."))
}

fn pathext() -> Vec<String> {
    env::var("PATHEXT")
        .unwrap_or_else(|_| ".COM;.EXE;.BAT;.CMD".to_string())
        .split(';')
        .filter(|s| !s.is_empty())
        .map(|s| s.to_lowercase())
        .collect()
}

fn find_on_path(name: &str) -> Option<PathBuf> {
    let path = env::var("PATH").ok()?;
    let exts = pathext();
    for dir in env::split_paths(&path) {
        for ext in &exts {
            let cand = dir.join(format!("{}{}", name, ext));
            if cand.is_file() {
                return Some(cand);
            }
        }
        let plain = dir.join(name);
        if plain.is_file() {
            return Some(plain);
        }
    }
    None
}

/// Run `<path> --version` through cmd.exe so .cmd/.bat shims work.
fn run_version(p: &Path) -> Option<String> {
    let line = format!("\"{}\" --version", p.display());
    let out = Command::new("cmd").arg("/c").arg(line).output().ok()?;
    let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
    let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
    let combined = if stdout.is_empty() { stderr } else { stdout };
    combined.lines().next().map(|s| s.trim().to_string())
}

fn exists(p: PathBuf) -> bool {
    p.exists()
}

fn agent(
    id: &str,
    name: &str,
    exe: &str,
    acp: &str,
    auth_paths: &[&str],
    notes: Vec<String>,
) -> AgentStatus {
    let path = find_on_path(exe);
    let installed = path.is_some();
    let version = path.as_ref().and_then(|p| run_version(p));
    let auth = if auth_paths.is_empty() {
        "unknown".to_string()
    } else if auth_paths.iter().any(|a| exists(home().join(a))) {
        "configured".to_string()
    } else {
        "missing".to_string()
    };
    AgentStatus {
        id: id.to_string(),
        name: name.to_string(),
        installed,
        path: path.map(|p| p.display().to_string()),
        version,
        acp: acp.to_string(),
        auth,
        drivable: installed,
        notes,
    }
}

pub fn detect_all() -> Vec<AgentStatus> {
    vec![
        agent(
            "mcode",
            "MiniMax Code",
            "mcode",
            "native: mcode acp",
            &[".minimax/config.yaml"],
            vec![
                "Native ACP, no adapter needed.".into(),
                "session/new exposes models, efforts and context windows.".into(),
                "ACP sessions default to permissionMode=bypassPermissions.".into(),
            ],
        ),
        agent(
            "codex",
            "Codex CLI",
            "codex",
            "adapter: npx -y @agentclientprotocol/codex-acp",
            &[".codex/auth.json"],
            vec![
                "codex exec reads stdin even with a positional prompt.".into(),
                "exec rejects approval requests; set an explicit approval policy.".into(),
                "May ship as an MSIX app with no CLI on PATH.".into(),
            ],
        ),
        agent(
            "claude",
            "Claude Code",
            "claude",
            "adapter: npx -y @agentclientprotocol/claude-agent-acp",
            &[".claude/.credentials.json"],
            vec![
                "Credentials file presence does not prove a live session.".into(),
                "Use the live probe to confirm drivability.".into(),
            ],
        ),
    ]
}

pub fn environment() -> Vec<EnvironmentStatus> {
    let local = env::var("LOCALAPPDATA").unwrap_or_default();
    let roblox = PathBuf::from(&local).join("Roblox").join("mcp.bat");
    let unity_hub = PathBuf::from("C:\\Program Files\\Unity Hub");
    let unity = PathBuf::from("C:\\Program Files\\Unity");
    vec![
        EnvironmentStatus {
            id: "roblox-studio-mcp".into(),
            name: "Roblox Studio MCP".into(),
            present: roblox.is_file(),
            path: Some(roblox.display().to_string()),
        },
        EnvironmentStatus {
            id: "unity".into(),
            name: "Unity".into(),
            present: unity.exists() || unity_hub.exists(),
            path: Some(unity.display().to_string()),
        },
    ]
}

/// Cheap live probe: one trivial headless turn. This is the only reliable
/// way to distinguish "installed" from "drivable".
pub async fn probe(id: &str) -> Result<ProbeResult, String> {
    let (exe, args): (&str, Vec<&str>) = match id {
        "mcode" => ("mcode", vec!["exec", "--output-format", "json", "--max-steps", "2", "Reply with exactly OK."]),
        "codex" => ("codex", vec!["exec", "--json", "--skip-git-repo-check", "--sandbox", "read-only", "Reply with exactly OK."]),
        "claude" => ("claude", vec!["-p", "--output-format", "json", "Reply with exactly OK."]),
        other => return Err(format!("unknown agent: {other}")),
    };
    let path = find_on_path(exe).ok_or_else(|| format!("{exe} not found on PATH"))?;
    let line = format!("\"{}\" {}", path.display(), args.join(" "));
    let out = tokio::process::Command::new("cmd")
        .arg("/c")
        .arg(line)
        .output()
        .await
        .map_err(|e| e.to_string())?;
    let stdout = String::from_utf8_lossy(&out.stdout).to_string();
    let ok = out.status.success();
    let detail = if ok {
        stdout.chars().take(400).collect::<String>()
    } else {
        let stderr = String::from_utf8_lossy(&out.stderr).to_string();
        let combined = format!("{stdout}\n{stderr}");
        combined.chars().rev().take(600).collect::<String>().chars().rev().collect()
    };
    Ok(ProbeResult { id: id.to_string(), ok, detail })
}
