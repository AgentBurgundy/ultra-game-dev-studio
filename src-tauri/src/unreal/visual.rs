//! Capture one game viewport on demand. The caller holds the project's offline
//! guard. This process never connects to, or takes screenshots of, another app.
use super::{descriptor, editor, engine_path, NO_AUTO_MCP};
use crate::{evidence, process_tree, sources, spawn};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    process::Stdio,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tokio::process::Command;

// Keep project paths out of the console command, which has its own parser.
// Only copy a fresh, decoded frame into the project's evidence folder.
struct Scratch(PathBuf);

impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = fs::remove_file(self.0.join("frame.png"));
        let _ = fs::remove_dir(&self.0);
    }
}

fn command(exe: &Path, project: &Path, output: &Path) -> Result<Command, String> {
    let filename = engine_path(output);
    let path = filename.to_str().ok_or("Invalid screenshot path.")?;
    if !filename.is_absolute()
        || path.contains(['\'', '"', ',', ';', '|'])
        || path.chars().any(char::is_control)
    {
        return Err("The temporary folder path cannot be quoted safely in Unreal.".into());
    }
    #[cfg(windows)]
    let path = path.replace('\\', "/");
    let mut cmd = Command::new(exe);
    // UE processes each DEFER on the next tick. Give the game 30 frames to
    // settle, then let the engine exit normally via its own tick time limit.
    let delay = "defer ".repeat(30);
    cmd.arg(engine_path(project))
        .args([
            "-game", "-Unattended", "-NoSplash", "-NoSound", "-NoLiveCoding",
            "-NoStartupMovies", "-NoP4", "-RenderOffScreen", "-windowed",
            "-ResX=1280", "-ResY=720", "-seconds=8", NO_AUTO_MCP,
        ])
        .arg(format!("-ExecCmds={delay}shot filename='{path}' -nosuffix"))
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    spawn::hide_window_async(&mut cmd);
    Ok(cmd)
}

fn save(root: &Path, id: i64, frame: &Path, started: u64) -> Result<String, String> {
    if !frame.symlink_metadata().is_ok_and(|m| m.is_file() && sources::regular(&m))
        || evidence::fingerprint(frame, started).is_none()
    {
        return Err("Unreal produced no fresh, readable, nonblank PNG. Check the default game map and graphics support.".into());
    }
    let data = fs::read(frame).map_err(|_| "Could not read the Unreal screenshot.")?;
    let rel = format!("Playtests/Captures/task-{id}");
    let mut dir = root.to_owned();
    for part in rel.split('/') {
        dir.push(part);
        if !dir.exists() {
            fs::create_dir(&dir).map_err(|_| "Could not create the screenshot folder.")?;
        }
        if !dir.symlink_metadata().is_ok_and(|m| m.is_dir() && sources::regular(&m)) {
            return Err("Unsafe screenshot folder.".into());
        }
    }
    let mut file = fs::File::create_new(dir.join("unreal-start.png"))
        .map_err(|_| "Could not create a new Unreal screenshot. Existing files were preserved.")?;
    file.write_all(&data).map_err(|_| "Could not save the Unreal screenshot.")?;
    Ok(format!("{rel}/unreal-start.png"))
}

pub(crate) async fn capture(root: &Path, id: i64) -> Result<String, String> {
    let project = descriptor(root)?;
    let exe = editor(&project, true)?;
    let nonce = getrandom::u64().map_err(|_| "Could not allocate a unique screenshot path.")?;
    let dir = std::env::temp_dir().join(format!("ugds-visual-{nonce:016x}"));
    fs::create_dir(&dir).map_err(|_| "Could not create a temporary screenshot folder.")?;
    let scratch = Scratch(dir);
    let frame = scratch.0.join("frame.png");
    let mut cmd = command(&exe, &project, &frame)?;
    let started = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs();
    let (mut child, tree) = process_tree::spawn(cmd.current_dir(root))?;
    let exit = tokio::time::timeout(Duration::from_secs(300), child.wait())
        .await
        .map_err(|_| "Unreal visual check timed out during startup or rendering.")?
        .map_err(|e| format!("Unreal visual check failed: {e}"))?;
    if !exit.success() {
        return Err(format!("Unreal visual check failed ({exit}). Check Saved/Logs."));
    }
    drop(tree);
    let root = root.to_owned();
    tokio::task::spawn_blocking(move || {
        let _scratch = scratch;
        save(&root, id, &frame, started)
    })
        .await
        .map_err(|_| "Could not verify the Unreal screenshot.")?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp() -> PathBuf {
        let dir = std::env::temp_dir().join(format!("ugds visual {:x}", getrandom::u64().unwrap()));
        fs::create_dir(&dir).unwrap();
        dir
    }

    #[test]
    fn render_only_and_no_project_data_in_console() {
        let project = Path::new("Example,quit.uproject");
        let exe = Path::new("UnrealEditor");
        let dir = std::env::temp_dir();
        let cmd = command(exe, project, &dir.join("game frame.png")).unwrap();
        let args: Vec<_> = cmd.as_std().get_args().map(|a| a.to_str().unwrap()).collect();
        assert!(args.contains(&"-game") && args.contains(&"-RenderOffScreen"));
        assert!(args.contains(&NO_AUTO_MCP) && !args.contains(&"-NullRHI"));
        assert!(args.last().unwrap().ends_with("game frame.png' -nosuffix"));
        assert!(!args.last().unwrap().contains("Example"));
        assert!(command(exe, project, &dir.join("bad',quit.png")).is_err());
    }

    #[test]
    fn only_new_verified_frames_reach_this_task() {
        let root = temp();
        let frame = root.join("frame.png");
        fs::write(&frame, "not PNG").unwrap();
        assert!(save(&root, 7, &frame, 0).is_err());
        assert!(!root.join("Playtests").exists());
        let mut data = vec![0; 128 * 72];
        data[60] = 255;
        png::Encoder::new(fs::File::create(&frame).unwrap(), 128, 72)
            .write_header().unwrap().write_image_data(&data).unwrap();
        assert!(save(&root, 7, &frame, u64::MAX).is_err());
        let name = save(&root, 7, &frame, 0).unwrap();
        assert_eq!(evidence::frames(&root, 7, 0), [name.clone()]);
        fs::write(root.join(&name), b"preserve").unwrap();
        assert!(save(&root, 7, &frame, 0).is_err());
        assert_eq!(fs::read(root.join(name)).unwrap(), b"preserve");
        fs::remove_dir_all(root).unwrap();
    }

    #[tokio::test]
    #[ignore = "Requires UE 5.9 with template maps and a graphics device"]
    async fn live_offscreen_frame() {
        let root = temp().canonicalize().unwrap();
        fs::create_dir(root.join("Content")).unwrap();
        fs::create_dir(root.join("Config")).unwrap();
        fs::write(
            root.join("Probe.uproject"),
            r#"{"FileVersion":3,"EngineAssociation":"5.9"}"#,
        ).unwrap();
        fs::write(
            root.join("Config/DefaultEngine.ini"),
            "[/Script/EngineSettings.GameMapsSettings]\nGameDefaultMap=/Engine/Maps/Templates/Template_Default\n",
        ).unwrap();
        let result = capture(&root, 8).await;
        let frames = evidence::frames(&root, 8, 0);
        fs::remove_dir_all(root).unwrap();
        assert_eq!(frames, [result.unwrap()]);
    }
}
