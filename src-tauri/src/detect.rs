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
    /// A version probe alone cannot verify a model turn.
    pub drivable: Option<bool>,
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

#[cfg(unix)]
pub(crate) fn executable(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    path.is_absolute() && path.metadata().is_ok_and(|m| m.is_file() && m.permissions().mode() & 0o111 != 0)
}

#[cfg(unix)]
pub(crate) fn find_on_path(name: &str) -> Option<PathBuf> {
    env::split_paths(&env::var_os("PATH")?).map(|dir| dir.join(name)).find(|p| executable(p))
}

// Desktop launchers do not normally inherit a terminal's shell setup. Augment
// PATH once, before Tauri starts threads, including for Node's env shebangs.
#[cfg(unix)]
pub(crate) fn desktop_path() -> Option<std::ffi::OsString> {
    let mut dirs: Vec<_> = env::split_paths(&env::var_os("PATH").unwrap_or_default())
        .filter(|dir| dir.is_absolute()).collect();
    let mut add = |p: PathBuf| {
        if p.is_absolute() && p.is_dir() && !dirs.contains(&p) { dirs.push(p); }
    };
    let home = home();
    for path in [".local/bin",".grok/bin",".opencode/bin",".volta/bin",".npm-global/bin",".bun/bin",".cargo/bin","bin",".local/share/pnpm","Library/pnpm"] {
        add(home.join(path));
    }
    for path in ["/opt/homebrew/bin","/usr/local/bin","/usr/bin","/bin","/snap/bin"] {
        add(PathBuf::from(path));
    }
    let nvm = env::var_os("NVM_DIR").map(PathBuf::from).unwrap_or_else(|| home.join(".nvm"));
    if let Ok(versions) = nvm.join("versions/node").read_dir() {
        let mut installed: Vec<_> = versions.flatten().filter_map(|dir| {
            let v = dir.file_name();
            let parts = v.to_str()?.strip_prefix('v')?.split('.')
                .map(str::parse::<u32>).collect::<Result<Vec<_>,_>>().ok()?;
            Some((parts,dir.path().join("bin")))
        }).collect();
        installed.sort_unstable();
        for (_,dir) in installed.into_iter().rev() { add(dir); }
    }
    env::join_paths(dirs).ok()
}

#[cfg(windows)]
fn pathext() -> Vec<String> {
    env::var("PATHEXT")
        .unwrap_or_else(|_| ".COM;.EXE;.BAT;.CMD".to_string())
        .split(';')
        .filter(|s| !s.is_empty())
        .map(|s| s.to_lowercase())
        .collect()
}

#[cfg(windows)]
pub(crate) fn find_on_path(name: &str) -> Option<PathBuf> {
    let path = env::var("PATH").ok()?;
    let exts = pathext();
    let home=home();
    let extra=[home.join(".grok/bin"),home.join(".local/bin"),home.join(".opencode/bin"),home.join("AppData/Roaming/npm")];
    for dir in env::split_paths(&path).chain(extra).filter(|p|p.is_absolute()) {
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

/// `.cmd` and `.bat` shims cannot be started directly: CreateProcess only
/// understands real executables, so those have to go through `cmd /c`.
fn needs_shell(p: &Path) -> bool {
    let ext = p
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    cfg!(windows) && matches!(ext.as_str(), "cmd" | "bat")
}

/// One argument as it should appear on a `cmd /c` line.
fn quote_arg(arg: &str) -> String {
    let plain = !arg.is_empty()
        && !arg
            .chars()
            .any(|c| matches!(c, ' ' | '\t' | '"' | '&' | '<' | '>' | '|' | '^'));
    if plain {
        arg.to_string()
    } else {
        format!("\"{}\"", arg.replace('"', "\\\""))
    }
}

/// The command line for `path` with `args`, without the outer `cmd /c` quotes.
fn command_line(path: &Path, args: &[&str]) -> String {
    let mut line = format!("\"{}\"", path.display());
    for arg in args {
        line.push(' ');
        line.push_str(&quote_arg(arg));
    }
    line
}

/// `cmd /c <line>`.
///
/// The line is wrapped in one more pair of quotes and handed over verbatim.
/// Two rules make this necessary: `cmd` strips the first and the last quote of
/// its command line whenever the line holds more than two quote characters,
/// so the outer pair absorbs that and leaves the quoted path intact; and
/// `Command::arg` would escape the inner quotes, after which `cmd` looks for a
/// program whose name literally ends in a quote.
#[cfg(windows)]
fn shell_command(line: &str) -> Command {
    use std::os::windows::process::CommandExt;
    let mut cmd = Command::new("cmd");
    cmd.args(["/d","/c"]).raw_arg(format!("\"{}\"", line));
    crate::spawn::hide_window(&mut cmd);
    cmd
}

#[cfg(not(windows))]
fn shell_command(line: &str) -> Command {
    let mut cmd = Command::new("sh");
    cmd.arg("-c").arg(line);
    cmd
}

#[cfg(windows)]
fn shell_command_async(line: &str) -> tokio::process::Command {
    let mut cmd = tokio::process::Command::new("cmd");
    cmd.args(["/d","/c"]).raw_arg(format!("\"{}\"", line));
    crate::spawn::hide_window_async(&mut cmd);
    cmd
}

/// A real executable needs no shell, but it still must not open a window.
fn direct_command(p: &Path, args: &[&str]) -> Command {
    let mut cmd = Command::new(p);
    cmd.args(args);
    crate::spawn::hide_window(&mut cmd);
    cmd
}

fn direct_command_async(p: &Path, args: &[&str]) -> tokio::process::Command {
    let mut cmd = tokio::process::Command::new(p);
    cmd.args(args);
    crate::spawn::hide_window_async(&mut cmd);
    cmd
}

#[cfg(not(windows))]
fn shell_command_async(line: &str) -> tokio::process::Command {
    let mut cmd = tokio::process::Command::new("sh");
    cmd.arg("-c").arg(line);
    cmd
}

/// First output line of `<path> --version`, or `None` when it cannot be run.
/// A failed or silent command is not a version: reporting the shell error text
/// as if it were one is exactly the bug this guards against.
fn run_version(p: &Path) -> Option<String> {
    let out = if needs_shell(p) {
        shell_command(&command_line(p, &["--version"])).output().ok()?
    } else {
        direct_command(p, &["--version"]).output().ok()?
    };
    if !out.status.success() {
        return None;
    }
    let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
    let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
    let combined = if stdout.is_empty() { stderr } else { stdout };
    let first = combined.lines().next().unwrap_or("").trim();
    if first.is_empty() {
        None
    } else {
        Some(first.chars().take(80).collect())
    }
}

fn exists(p: PathBuf) -> bool {
    p.exists()
}

pub const BUILTINS: [&str; 8] = ["codex", "claude", "mcode", "grok", "gemini", "deepseek", "ollama", "magnitude"];

pub fn executable_name(id: &str) -> Option<&'static str> {
    match id {
        "gemini" if find_on_path("agy").is_some() => Some("agy"),
        "gemini" => Some("gemini"),
        "deepseek" | "ollama" | "magnitude" => Some("opencode"),
        _ => BUILTINS.into_iter().find(|name| *name == id),
    }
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
        drivable: if installed { None } else { Some(false) },
        notes,
    }
}

pub fn detect_all() -> Vec<AgentStatus> {
    let google=executable_name("gemini").unwrap();
    let mut agents=vec![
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
            "local adapter or npx @agentclientprotocol/codex-acp",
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
            "local adapter or npx @agentclientprotocol/claude-agent-acp",
            &[".claude/.credentials.json"],
            vec![
                "Credentials file presence does not prove a live session.".into(),
                "Use the live probe to confirm drivability.".into(),
            ],
        ),
        agent("grok","Grok","grok","grok agent stdio",&[".grok/auth.json"],vec![]),
        agent("gemini","Gemini",google,if google=="agy"{"agy acp"}else{"gemini --acp"},
            &[".gemini/oauth_creds.json"],vec![]),
        agent("deepseek","DeepSeek","opencode","opencode acp",&[],vec![]),
    ];
    // Self-hosted servers run through OpenCode, each as its own provider.
    let opencode=agents.last().unwrap().clone();
    for (id,name) in [("ollama","Ollama"),("magnitude","Magnitude")]{
        let mut server=opencode.clone();
        server.id=id.into();
        server.name=name.into();
        agents.push(server);
    }
    agents
}

// Use status endpoints only. Never pass raw account data to the UI or ledger.
fn auth_label(id:&str,success:bool,stdout:&[u8],stderr:&[u8])->Option<bool>{
    match id{
        "codex"=>{
            for buf in [stdout,stderr] {
                for line in String::from_utf8_lossy(buf).lines() {
                    let line=line.trim().to_lowercase();
                    if success && line.starts_with("logged in") {return Some(true)}
                    if line.starts_with("not logged in") {return Some(false)}
                }
            }
            None
        }
        "claude"=>serde_json::from_slice::<serde_json::Value>(stdout).ok()?["loggedIn"].as_bool(),
        "mcode"=>{
            let msg:serde_json::Value=serde_json::from_slice(stdout).ok()?;
            if msg["id"]!=2{return None}
            let account=&msg["result"];
            let status=account["state"].as_str().or_else(||account["authState"].as_str()).or_else(||account["status"].as_str())
                .or_else(||account.pointer("/account/status").and_then(|v|v.as_str()));
            match status{
                Some("authenticated")=>Some(true),
                Some("anonymous"|"login_required"|"reauthentication_required"|"expired"|"logged_out")=>Some(false),
                _=>None
            }
        }
        _=>None
    }
}
async fn account_check(id:&str)->Option<bool>{
    use tokio::io::{AsyncBufReadExt,AsyncWriteExt,BufReader};
    let args:&[&str]=match id {
        "claude"=>&["auth","status","--json"],
        "codex"=>&["login","status"],
        "mcode"=>&["app-server","--stdio"],
        "gemini" if executable_name(id)==Some("agy")=>&["login","--status"],
        "deepseek"=>&["auth","list","--format","json"],
        _=>return None
    };
    let path=find_on_path(executable_name(id)?)?;
    let mut cmd=if needs_shell(&path){shell_command_async(&command_line(&path,args))}else{direct_command_async(&path,args)};
    use std::process::Stdio;
    cmd.kill_on_drop(true).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    if id=="mcode"{cmd.stdin(Stdio::piped()).stderr(Stdio::null());}
    let (mut child,_tree)=crate::process_tree::spawn(&mut cmd).ok()?;
    if id=="mcode"{
        let mut input=child.stdin.take()?;
        let mut lines=BufReader::new(child.stdout.take()?).lines();
        let init=serde_json::json!({"jsonrpc":"2.0","method":"initialize","id":1,"params":{
            "protocolVersion":1,"clientInfo":{"name":"Ultra Studio","version":env!("CARGO_PKG_VERSION")},
            "capabilities":{"desktopService":{"transportProtocolVersion":2}}}});
        input.write_all(format!("{init}\n").as_bytes()).await.ok()?;
        while let Some(line)=lines.next_line().await.ok()?{
            let Ok(msg)=serde_json::from_str::<serde_json::Value>(&line) else{continue};
            if msg["id"]==1 {
                if msg.get("error").is_some(){return None}
                input.write_all(b"{\"jsonrpc\":\"2.0\",\"id\":2,\"method\":\"account/read\",\"params\":{}}\n").await.ok()?;
            } else if msg["id"]==2{return auth_label(id,true,line.as_bytes(),&[])}
        }
        return None;
    }
    let result=child.wait_with_output().await.ok()?;
    if id=="gemini" {
        return match result.status.code(){Some(0)=>Some(true),Some(1) if result.stderr.is_empty()=>Some(false),_=>None};
    }
    if id=="deepseek" && result.status.success(){
        let providers:serde_json::Value=serde_json::from_slice(&result.stdout).ok()?;
        if has_deepseek(&providers){return Some(true)}
        if providers.is_array()||providers.get("providers").is_some(){return Some(false)}
    }
    auth_label(id,result.status.success(),&result.stdout,&result.stderr)
}

fn has_deepseek(data:&serde_json::Value)->bool{
    match data{
        serde_json::Value::Array(list)=>list.iter().any(has_deepseek),
        serde_json::Value::Object(map)=>map.contains_key("deepseek")||
            ["id","provider","providerID","providerId","name","providers","credentials"].iter()
                .any(|k|map.get(*k).is_some_and(has_deepseek)),
        serde_json::Value::String(s)=>s.eq_ignore_ascii_case("deepseek"),
        _=>false
    }
}

#[test]
fn checks_only_provider_names_for_deepseek(){
    assert!(has_deepseek(&serde_json::json!([{"providerID":"deepseek"}])));
    assert!(has_deepseek(&serde_json::json!({"providers":[{"id":"deepseek"}]})));
    assert!(!has_deepseek(&serde_json::json!([{"name":"other","description":"deepseek"}])));
}

pub async fn account_status(id:&str)->&'static str{
    // Only inspect variable names and credential file presence. Neither
    // proves the provider will accept a model request.
    let key=match id {"deepseek"=>"DEEPSEEK_API_KEY","grok"=>"XAI_API_KEY","gemini"=>"GEMINI_API_KEY",_=>""};
    if !key.is_empty() && env::var_os(key).is_some(){return "configured"}
    if id=="grok" && home().join(".grok/auth.json").is_file(){return "configured"}
    if id=="gemini" && executable_name(id)==Some("gemini") && home().join(".gemini/oauth_creds.json").is_file(){return "configured"}
    match tokio::time::timeout(std::time::Duration::from_secs(8),account_check(id)).await {
        Ok(Some(true))=>"signed in",Ok(Some(false))=>"signed out",_=>"unknown"
    }
}

pub fn unity_install() -> (PathBuf, &'static str) {
    #[cfg(windows)]
    return (PathBuf::from(r"C:\Program Files\Unity\Hub\Editor"), "Editor/Unity.exe");
    #[cfg(target_os="macos")]
    return (PathBuf::from("/Applications/Unity/Hub/Editor"), "Unity.app/Contents/MacOS/Unity");
    #[cfg(target_os="linux")]
    return (home().join("Unity/Hub/Editor"), "Editor/Unity");
}

/// Additional Hub install folders come from the local user, never a game.
pub(crate) fn unity_roots() -> Vec<PathBuf> {
    #[cfg(windows)]
    let config=env::var_os("APPDATA").map(PathBuf::from);
    #[cfg(target_os="macos")]
    let config=Some(home().join("Library/Application Support"));
    #[cfg(target_os="linux")]
    let config=Some(env::var_os("XDG_CONFIG_HOME").map(PathBuf::from).unwrap_or_else(||home().join(".config")));
    let mut roots=vec![unity_install().0];
    let secondary=config.filter(|p|p.is_absolute()).and_then(|dir|{
        let file=dir.join("UnityHub/secondaryInstallPath.json");
        let meta=file.symlink_metadata().ok()?;
        if !meta.is_file() || !crate::sources::regular(&meta) || meta.len()>8192 {return None}
        serde_json::from_slice::<String>(&std::fs::read(file).ok()?).ok().map(PathBuf::from)
    });
    for root in [secondary,env::var_os("ULTRA_UNITY_EDITORS").map(PathBuf::from)].into_iter().flatten(){
        if root.is_absolute() && !root.to_string_lossy().starts_with(r"\\") && !roots.contains(&root){
            roots.push(root);
        }
    }
    roots
}

pub fn environment() -> Vec<EnvironmentStatus> {
    let unity = crate::verify::default_unity_editor().ok();
    #[cfg(windows)]
    let roblox = env::var_os("LOCALAPPDATA").map(|p|PathBuf::from(p).join("Roblox/mcp.bat"));
    #[cfg(unix)]
    let roblox: Option<PathBuf> = None;
    vec![
        EnvironmentStatus {
            id: "roblox-studio-mcp".into(),
            name: "Roblox Studio MCP".into(),
            present: roblox.as_ref().is_some_and(|p|p.is_file()),
            path: roblox.map(|p|p.display().to_string()),
        },
        EnvironmentStatus {
            id: "unity".into(),
            name: "Unity".into(),
            present: unity.is_some(),
            path: unity.map(|(_,path)|path.display().to_string()),
        },
    ]
}

fn probe_command(path:&Path,args:&[&str])->tokio::process::Command {
    let mut command=if needs_shell(path){
        shell_command_async(&command_line(path,args))
    }else{
        direct_command_async(path,args)
    };
    command.kill_on_drop(true).stdin(std::process::Stdio::null());
    command
}

fn advertises_option(help:&[u8],option:&str)->bool {
    String::from_utf8_lossy(help).lines().any(|line|line.split_whitespace().next()==Some(option))
}

/// Cheap live probe: one trivial headless turn. This is the only reliable
/// way to distinguish "installed" from "drivable".
pub async fn probe(id: &str) -> Result<ProbeResult, String> {
    let (exe, mut args): (&str, Vec<&str>) = match id {
        "mcode" => ("mcode", vec!["exec", "--output-format", "json", "--max-steps", "2", "Reply with exactly OK."]),
        "codex" => ("codex", vec!["exec", "--json", "--skip-git-repo-check", "--sandbox", "read-only", "Reply with exactly OK."]),
        "claude" => ("claude", vec!["-p", "--output-format", "json", "Reply with exactly OK."]),
        "grok"|"gemini"|"deepseek"|"ollama"|"magnitude"=>return Err("Use AI providers to check the connection without sending a prompt.".into()),
        other => return Err(format!("unknown agent: {other}")),
    };
    let path = find_on_path(exe).ok_or_else(|| format!("{exe} not found on PATH"))?;
    // Probes bypass ACP. Avoid creating a test conversation on older CLIs
    // that do not offer a way to keep a one-shot check out of history.
    if matches!(id,"codex"|"claude"){
        let (query,flag):(&[&str],&str)=if id=="codex"{
            (&["exec","--help"],"--ephemeral")
        }else{(&["--help"],"--no-session-persistence")};
        let help=probe_command(&path,query).output().await.map_err(|e|e.to_string())?;
        if !help.status.success()||!(advertises_option(&help.stdout,flag)||advertises_option(&help.stderr,flag)){
            return Err(format!("This {exe} CLI did not advertise {flag}. Use AI providers to check the connection without sending a prompt."));
        }
        args.insert(1,flag);
    }
    let out=probe_command(&path,&args).output().await.map_err(|e|e.to_string())?;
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
#[test]
fn private_probe_options_must_be_advertised(){
    assert!(advertises_option(b"  --ephemeral   No history","--ephemeral"));
    assert!(advertises_option(b"  --no-session-persistence  Skip history","--no-session-persistence"));
    assert!(!advertises_option(b"History even with --ephemeral","--ephemeral"));
    assert!(!advertises_option(b"--ephemeral-mode","--ephemeral"));
}
#[cfg(all(test, windows))]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn accounts_use_explicit_provider_results() {
        assert_eq!(auth_label("mcode",true,br#"{"id":2,"result":{"state":"authenticated"}}"#,&[]),Some(true));
        assert_eq!(auth_label("mcode",true,br#"{"id":2,"result":{"state":"temporarily_unavailable"}}"#,&[]),None);
        assert_eq!(auth_label("claude",true,br#"{"loggedIn":false}"#,&[]),Some(false));
        assert_eq!(auth_label("codex",true,&[],b"Logged in using ChatGPT"),Some(true));
        assert_eq!(auth_label("codex",false,&[],b"Not logged in"),Some(false));
        assert_eq!(auth_label("codex",false,&[],b"Access denied"),None);
    }

    fn scratch(name: &str) -> PathBuf {
        let dir = env::temp_dir().join(format!("ugds-detect-{}-{}", std::process::id(), name));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("scratch dir");
        dir
    }

    #[test]
    fn a_shim_on_a_path_with_spaces_reports_its_version() {
        let dir = scratch("space dir");
        let shim = dir.join("fake agent.cmd");
        fs::write(&shim, "@echo off\r\necho fake-agent 9.9.9\r\n").expect("write shim");
        let version = run_version(&shim);
        let _ = fs::remove_dir_all(&dir);
        assert_eq!(version.as_deref(), Some("fake-agent 9.9.9"));
    }

    #[test]
    fn a_failing_command_is_not_reported_as_a_version() {
        let dir = scratch("failing");
        let shim = dir.join("broken.cmd");
        fs::write(&shim, "@echo off\r\necho boom 1>&2\r\nexit /b 3\r\n").expect("write shim");
        let version = run_version(&shim);
        let _ = fs::remove_dir_all(&dir);
        assert_eq!(version, None);
    }

    #[test]
    fn arguments_that_need_it_are_quoted() {
        let line = command_line(
            Path::new(r"C:\tools\fake.cmd"),
            &["--version", "Reply with exactly OK."],
        );
        assert_eq!(
            line,
            "\"C:\\tools\\fake.cmd\" --version \"Reply with exactly OK.\""
        );
    }

    /// The complaint this guards: every child the app starts has to come up
    /// without a console window, whether it goes through `cmd /c` or not.
    #[test]
    fn no_child_process_gets_a_console_window() {
        use crate::spawn::test_support as support;
        let exe = support::current_exe();
        let args = support::probe_args();
        let line = command_line(&exe, &args);

        let shell = support::console_report(&mut shell_command(&line));
        assert!(support::says_no_console(&shell), "shell child: {shell}");

        let direct = support::console_report(&mut direct_command(&exe, &args));
        assert!(support::says_no_console(&direct), "direct child: {direct}");

        let shell_async = support::console_report_async(&mut shell_command_async(&line));
        assert!(support::says_no_console(&shell_async), "async shell child: {shell_async}");

        let direct_async = support::console_report_async(&mut direct_command_async(&exe, &args));
        assert!(support::says_no_console(&direct_async), "async direct child: {direct_async}");
    }

    #[test]
    fn plain_arguments_stay_unquoted() {
        let line = command_line(Path::new(r"C:\tools\fake.cmd"), &["--version"]);
        assert_eq!(line, "\"C:\\tools\\fake.cmd\" --version");
    }
}
