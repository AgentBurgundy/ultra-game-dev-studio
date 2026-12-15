//! Explicit, local control check for a verified packaged Unreal player.
//! The package reports observations. This never upgrades an editor capture
//! to gameplay evidence and does not grant a general executable launcher.
use super::background::{self, Mode};
use crate::{jobs::Hub, play, process_tree, sources, spawn, store::Store, verify::Running};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    fs, io::Read, path::{Path, PathBuf}, process::Stdio, time::Duration,
};
use tokio::process::Command;

const MAX_BYTES: u64 = 8 * 1024;
const NO_REPORT: &str = "Map unverified. The package returned no control report. Ask integration to add StudioSmoke to a Development package and rebuild.";
const INVALID: &str = "Control report unverified. The package returned an invalid or unrelated receipt.";
const MAP: &str = "Map unverified. Start on the intended gameplay map.";
const CONTROL: &str = "Control unverified. Record the locally possessed pawn and its starting position.";
const INPUT: &str = "Input unverified. A mapped movement action must move the controlled pawn by at least 1 cm.";
const RESET: &str = "Restart unverified. Repossess the same pawn class within 10 cm of its initial spawn.";

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Receipt {
    nonce: String,
    events: Vec<Value>,
}

#[derive(Debug, Serialize)]
pub(crate) struct Report {
    build_id: String,
    map: String,
    pawn: String,
    action: String,
    moved_cm: f64,
    reset_cm: f64,
}

fn label<'a>(event: &'a Value, key: &str) -> Option<&'a str> {
    let text = event.get(key)?.as_str()?.trim();
    if text.is_empty() || text.len() > 180 || text.chars().any(char::is_control)
        || matches!(text.to_ascii_lowercase().as_str(), "none" | "null" | "unknown" | "unpossessed")
    {
        return None;
    }
    Some(text)
}

fn position(event: &Value) -> Option<[f64; 3]> {
    let xyz = event.get("position")?.as_array()?;
    if xyz.len() != 3 { return None; }
    let point = [xyz[0].as_f64()?, xyz[1].as_f64()?, xyz[2].as_f64()?];
    point.iter().all(|v| v.is_finite() && v.abs() < 1e13).then_some(point)
}

fn distance(a: [f64; 3], b: [f64; 3]) -> f64 {
    (a[0] - b[0]).hypot(a[1] - b[1]).hypot(a[2] - b[2])
}

fn assess(data: &[u8], nonce: &str, build_id: String) -> Result<Report, &'static str> {
    if data.len() > MAX_BYTES as usize { return Err(INVALID); }
    let receipt: Receipt = serde_json::from_slice(data).map_err(|_| INVALID)?;
    if receipt.nonce != nonce || receipt.events.len() > 4 { return Err(INVALID); }
    let event = |i: usize, step: &str| receipt.events.get(i).filter(|e| e["step"] == step);
    let map = label(event(0, "map").ok_or(MAP)?, "map").ok_or(MAP)?;
    if !map.starts_with('/') || map.ends_with('/') || map.starts_with("/Temp/") || map.starts_with("/Engine/") {
        return Err(MAP);
    }
    let control = event(1, "control").ok_or(CONTROL)?;
    let pawn = label(control, "pawn").ok_or(CONTROL)?;
    if pawn.to_ascii_lowercase().contains("spectatorpawn") { return Err(CONTROL); }
    let start = position(control).ok_or(CONTROL)?;
    let input = event(2, "input").ok_or(INPUT)?;
    let action = label(input, "action").ok_or(INPUT)?;
    let moved_cm = distance(start, position(input).ok_or(INPUT)?);
    if moved_cm < 1.0 { return Err(INPUT); }
    let restart = event(3, "restart").ok_or(RESET)?;
    let reset_cm = distance(start, position(restart).ok_or(RESET)?);
    if label(restart, "pawn") != Some(pawn) || reset_cm > 10.0 || reset_cm >= moved_cm {
        return Err(RESET);
    }
    Ok(Report { build_id, map: map.into(), pawn: pawn.into(), action: action.into(), moved_cm, reset_cm })
}

// One new filename per launch, chosen by Studio. The renderer cannot
// provide a report, a path to read, a program or extra arguments.
struct Output {
    nonce: String,
    dir: PathBuf,
    path: PathBuf,
}
impl Output {
    fn create() -> Result<Self, &'static str> {
        let failure = "Cannot prepare a temporary control receipt.";
        let nonce = format!("{:016x}{:016x}", getrandom::u64().map_err(|_| failure)?, getrandom::u64().map_err(|_| failure)?);
        let dir = std::env::temp_dir().join(format!("studio-smoke-{nonce}"));
        if !dir.is_absolute() { return Err(failure); }
        fs::create_dir(&dir).map_err(|_| failure)?;
        let path = dir.join(format!("{nonce}.json"));
        Ok(Self { nonce, dir, path })
    }

    fn ordinary(&self) -> bool {
        self.dir.symlink_metadata().is_ok_and(|m| m.is_dir() && sources::regular(&m))
    }

    fn read(&self, build: String) -> Result<Report, &'static str> {
        if !self.ordinary() { return Err(INVALID); }
        let meta = self.path.symlink_metadata().map_err(|_| NO_REPORT)?;
        if !meta.is_file() || !sources::regular(&meta) || meta.len() > MAX_BYTES { return Err(INVALID); }
        let mut bytes = Vec::new();
        fs::File::open(&self.path).map_err(|_| NO_REPORT)?.take(MAX_BYTES + 1)
            .read_to_end(&mut bytes).map_err(|_| INVALID)?;
        assess(&bytes, &self.nonce, build)
    }
}
impl Drop for Output {
    fn drop(&mut self) {
        if self.ordinary() {
            let _ = fs::remove_file(&self.path);
            let _ = fs::remove_dir(&self.dir);
        }
    }
}

fn command(exe: &Path, output: &Output, mode: Mode) -> Result<Command, &'static str> {
    let mut cmd = Command::new(exe);
    cmd.current_dir(exe.parent().ok_or("Missing package folder.")?)
        .arg(format!("-StudioSmoke={}", output.nonce))
        .args(["-unattended", "-nosound", "-nosplash"])
        .arg(if mode == Mode::Headless { "-nullrhi" } else { "-RenderOffScreen" })
        .env("STUDIO_SMOKE_RECEIPT", &output.path)
        .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    spawn::hide_window_async(&mut cmd);
    Ok(cmd)
}

// Manual control permits only this direct user action, never a background
// run. Headless control additionally forbids graphics. No editor is started.
#[tauri::command]
pub(crate) async fn smoke_unreal(
    store: tauri::State<'_, Store>, checks: tauri::State<'_, Running>, hub: tauri::State<'_, Hub>,
    project_id: i64, archive: String,
) -> Result<Report, String> {
    if crate::probing_disabled() { return Err("Package checks are unavailable in a test session.".into()); }
    let guard = checks.reserve(Path::new(&store.project(project_id)?.path))?;
    let root = guard.path().to_owned();
    let target = tokio::task::spawn_blocking(move || {
        let target = play::verified_unreal_build(&root, Some(&archive), None)?;
        if target.archive.as_deref() != Some(archive.as_str()) {
            return Err("The selected archive changed. Refresh the build and try again.".to_owned());
        }
        Ok(target)
    }).await.map_err(|_| "Could not verify the selected Unreal package.")??;
    let build = target.build_id.ok_or("Package identity unavailable.")?;
    let runtime = target.runtime.ok_or("Packaged Unreal player missing.")?;
    // Use the validated Windows bootstrap where available, and the native
    // executable inside the bundle on macOS. Never execute a shell script.
    let exe = if cfg!(windows) { guard.path().join(target.path) } else { runtime };
    let _offline = background::offline(guard.path()).await?;
    let output = Output::create()?;
    let mut cmd = command(&exe, &output, Mode::load(&store, project_id))?;
    let (child, tree) = hub.with_idle_project(guard.path(), || process_tree::spawn(&mut cmd))?;
    finish(child, tree, output, build).await
}

async fn finish(mut child: tokio::process::Child, tree: process_tree::ProcessTree, output:Output, build:String) -> Result<Report,String> {
    let status = tokio::time::timeout(Duration::from_secs(90), child.wait()).await;
    drop(tree);
    let report = output.read(build);
    match status {
        Ok(Ok(exit)) if exit.success() => report.map_err(String::from),
        Ok(_) => Err(format!("Player exited abnormally. {}", report.err().unwrap_or("Control remains unverified."))),
        Err(_) => Err(format!("Stopped after 90 seconds. {}", report.err().unwrap_or("The player did not exit cleanly."))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[tokio::test]
    #[ignore="Executes a locally built test fixture with StudioSmoke, never an existing user project automatically."]
    async fn local_control_route(){
        let root=std::path::PathBuf::from(std::env::var_os("UGDS_CONTROL_FIXTURE").expect("Set UGDS_CONTROL_FIXTURE"));
        assert!(root.canonicalize().unwrap().starts_with(std::env::temp_dir().canonicalize().unwrap()));
        let target=play::verified_unreal_build(&root,Some("Builds"),None).unwrap();
        let exe=if cfg!(windows){root.join(target.path)}else{target.runtime.unwrap()};
        let output=Output::create().unwrap();
        let mut cmd=command(&exe,&output,Mode::Headless).unwrap();
        let (child,tree)=process_tree::spawn(&mut cmd).unwrap();
        let report=finish(child,tree,output,target.build_id.unwrap()).await.unwrap();
        println!("Loaded {}. {} moved {} cm after {}. Reset error {} cm.",report.map,report.pawn,report.moved_cm,report.action,report.reset_cm);
    }
    fn sample() -> Value {
        json!({"nonce":"this-run", "events":[
            {"step":"map","map":"/Game/Maps/Run"},
            {"step":"control","pawn":"Runner","position":[0,0,90]},
            {"step":"input","action":"MoveForward","position":[80,0,90]},
            {"step":"restart","pawn":"Runner","position":[0,1,90]}
        ]})
    }
    fn check(value: &Value) -> Result<Report, &'static str> {
        assess(&serde_json::to_vec(value).unwrap(), "this-run", "package".into())
    }

    #[test]
    fn packaged_empty_map_and_missing_steps_stay_unverified() {
        for (count, error) in [MAP, CONTROL, INPUT, RESET].into_iter().enumerate() {
            let mut v = sample();
            v["events"].as_array_mut().unwrap().truncate(count);
            assert_eq!(check(&v).unwrap_err(), error);
        }
        let report = check(&sample()).unwrap();
        assert_eq!((report.moved_cm, report.reset_cm), (80., 1.));
    }
    #[test]
    fn reject_wrong_run_uncontrolled_pawn_and_failed_motion_or_reset() {
        for (step, field, value, error) in [
            (0, "map", json!("/Temp/Untitled_1"), MAP),
            (1, "pawn", json!("SpectatorPawn"), CONTROL),
            (2, "position", json!([0,0,90]), INPUT),
            (2, "position", json!([1,2]), INPUT),
            (3, "position", json!([80,0,90]), RESET),
            (3, "pawn", json!("Other"), RESET),
            (3, "step", json!("control"), RESET),
        ] {
            let mut v = sample();
            v["events"][step][field] = value;
            assert_eq!(check(&v).unwrap_err(), error);
        }
        let mut v = sample();
        v["nonce"] = json!("prior");
        assert_eq!(check(&v).unwrap_err(), INVALID);
        assert_eq!(assess(&vec![0; MAX_BYTES as usize + 1], "prior", String::new()).unwrap_err(), INVALID);
    }
    #[test]
    fn commands_are_fixed_and_headless_uses_no_renderer() {
        let output = Output::create().unwrap();
        for mode in [Mode::Headless, Mode::Manual, Mode::Auto] {
            let cmd = command(Path::new("archive/runner"), &output, mode).unwrap();
            let args = cmd.as_std().get_args().collect::<Vec<_>>();
            assert_eq!(args.len(), 5);
            assert_eq!(args[4], if mode == Mode::Headless { "-nullrhi" } else { "-RenderOffScreen" });
            assert!(args[0].to_str().unwrap().starts_with("-StudioSmoke="));
        }
        assert_eq!(output.read(String::new()).unwrap_err(), NO_REPORT);
    }
}
