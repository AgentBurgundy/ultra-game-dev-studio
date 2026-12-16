//! Only the setup panel invokes WinGet. Discovery and worker assignments stay offline.
use super::BlenderStatus;
use std::{path::PathBuf, process::Stdio, time::Duration};
use tokio::{io::AsyncReadExt, sync::Mutex, time::timeout};

static SETUP: Mutex<()> = Mutex::const_new(());
const RETRY: &str = "Blender setup changed. Refresh Blender and try again.";
const UNAVAILABLE: &str = "WinGet is unavailable. Check Windows App Installer or use the manual setup link.";

#[derive(Clone, Copy, PartialEq, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Action { Check, Install, InstallDesktop, Upgrade, Store }

#[derive(serde::Serialize, Debug)]
pub(crate) struct Setup {
    state: &'static str,
    version: Option<String>,
    message: String,
}

fn reply(state: &'static str, message: impl Into<String>) -> Setup {
    Setup { state, version: None, message: message.into() }
}

// Use the package-specific Windows App Installer alias, never PATH, a project
// directory or a webview-supplied path. App execution aliases are zero-byte files.
#[cfg(windows)]
fn winget() -> Option<PathBuf> {
    use std::os::windows::fs::MetadataExt;
    let alias = super::env_path("LOCALAPPDATA")?
        .join("Microsoft/WindowsApps/Microsoft.DesktopAppInstaller_8wekyb3d8bbwe/winget.exe");
    let meta = alias.symlink_metadata().ok()?;
    const REPARSE_POINT: u32 = 0x400;
    (meta.file_attributes() & REPARSE_POINT != 0 && meta.len() == 0 && !meta.is_symlink()).then_some(alias)
}

#[cfg(not(windows))]
fn winget() -> Option<PathBuf> { None }

pub(super) fn winget_available() -> bool { winget().is_some() }

#[derive(Clone, Copy, PartialEq, Debug)]
struct Package { id: &'static str, source: &'static str }

const DESKTOP: Package = Package { id: "BlenderFoundation.Blender", source: "winget" };
const STORE: Package = Package { id: "9PP3C07GTVRH", source: "msstore" };

// An executable found on PATH may be portable. A same-version MSI installed
// elsewhere is not proof that this is the copy the user wants to update.
fn desktop_path(info: &BlenderStatus) -> bool {
    let Some(path) = info.path.as_deref().map(std::path::Path::new) else { return false };
    let Some([major, minor, ..]) = info.version.as_deref().and_then(number) else { return false };
    ["ProgramW6432", "ProgramFiles", "ProgramFiles(x86)"].into_iter()
        .filter_map(super::env_path).any(|root| {
            let expected = root.join("Blender Foundation")
                .join(format!("Blender {major}.{minor}")).join("blender.exe");
            path == expected || path.as_os_str().eq_ignore_ascii_case(expected.as_os_str())
        })
}

fn target(info: &BlenderStatus, action: Action) -> Result<Package, String> {
    if info.probing_disabled || info.detection_failed || info.custom {
        return Err("Check the detected installation or update your selected Blender manually.".into());
    }
    match (action, info.installed, info.source) {
        (Action::Install, false, None) => Ok(DESKTOP),
        // Explicit consent to a second copy is distinct from a fresh install.
        (Action::InstallDesktop, true, Some("store")) if !info.verified => Ok(DESKTOP),
        (Action::Check | Action::Upgrade, true, Some("store")) => Ok(STORE),
        (Action::Check | Action::Upgrade, true, Some("system")) => {
            if info.verified && desktop_path(info) { Ok(DESKTOP) }
            else { Err("Cannot verify a standard desktop installation. Use the original Blender installer.".into()) }
        }
        (_, _, Some("steam")) => Err("Update this Blender installation through Steam.".into()),
        _ => Err(RETRY.into()),
    }
}

enum Operation<'a> { List, Install, Upgrade(&'a str) }

fn arguments(package: Package, op: Operation<'_>) -> Vec<&str> {
    let mut args = match op {
        Operation::List => vec!["list"],
        Operation::Install => vec!["install", "--no-upgrade"],
        Operation::Upgrade(version) => vec!["upgrade", "--version", version],
    };
    args.extend(["--id", package.id, "--source", package.source, "--exact", "--disable-interactivity"]);
    args
}

// None means WinGet explicitly found no matching package. A timeout, bad
// source or declined agreement must never count as an absent installation.
async fn run(package: Package, op: Operation<'_>) -> Result<Option<String>, String> {
    let listing = matches!(op, Operation::List);
    let exe = winget().ok_or(UNAVAILABLE)?;
    let mut command = tokio::process::Command::new(&exe);
    crate::spawn::hide_window_async(&mut command)
        .current_dir(exe.parent().ok_or(UNAVAILABLE)?)
        .args(arguments(package, op))
        .stdin(Stdio::null()).stderr(Stdio::null())
        .stdout(if listing { Stdio::piped() } else { Stdio::null() });
    let seconds = if listing { 45 } else { 900 };
    timeout(Duration::from_secs(seconds), async {
        let (mut child, _tree) = crate::process_tree::spawn(&mut command).map_err(|_| UNAVAILABLE)?;
        let mut output = Vec::new();
        if let Some(stdout) = child.stdout.take() {
            const LIMIT: u64 = 128 * 1024;
            stdout.take(LIMIT + 1).read_to_end(&mut output).await.map_err(|_| UNAVAILABLE)?;
            if output.len() as u64 > LIMIT { return Err("WinGet returned too much data. Try again.".into()); }
        }
        let status = child.wait().await.map_err(|_| UNAVAILABLE)?;
        match status.code().map(|code| code as u32) {
            Some(0) => Ok(Some(String::from_utf8_lossy(&output).into_owned())),
            Some(0x8A150014) if listing => Ok(None),
            Some(0x8A150041 | 0x8A150042 | 0x8A150046) => Err(
                "WinGet needs you to review agreements. Use the manual setup link or Microsoft Store.".into()),
            Some(code) => Err(format!("WinGet could not complete Blender setup (0x{code:08X}). Retry or use the manual option.")),
            None => Err("WinGet stopped. Refresh Blender before retrying.".into()),
        }
    }).await.map_err(|_| "WinGet timed out. Check Windows for any installer prompts, then refresh Blender before retrying.")?
}

// Compare numeric versions including the Store's fourth component. Never
// forward free-form WinGet output, localized diagnostics or paths to the UI.
fn number(s: &str) -> Option<[u32; 4]> {
    let mut parts = [0; 4];
    if !s.contains('.') || s.len() > 32 { return None; }
    for (i, n) in s.split('.').enumerate() {
        if !n.bytes().all(|c| c.is_ascii_digit()) { return None; }
        *parts.get_mut(i)? = n.parse().ok()?;
    }
    Some(parts)
}

// WinGet list omits the available and source columns when empty. Require
// exactly one matching row, with the same version as the local discovery.
fn listing(package: Package, detected: &str, output: &str) -> Option<Setup> {
    let mut rows = output.lines().filter_map(|line| {
        let mut cols = line.split_whitespace();
        cols.find(|word| word.eq_ignore_ascii_case(package.id))?;
        Some(cols)
    });
    let mut row = rows.next()?;
    let installed = number(row.next()?)?;
    if rows.next().is_some() || installed != number(detected)? { return None; }
    let available = row.next().filter(|word| *word != package.source);
    if row.next().is_some_and(|word| word != package.source) || row.next().is_some() { return None; }
    let Some(version) = available else {
        return Some(reply("current", "WinGet lists no available update for this Blender installation."));
    };
    if number(version)? <= installed { return None; }
    Some(Setup { state: "available", version: Some(version.to_owned()),
        message: format!("Blender {version} is available through WinGet.") })
}

#[tauri::command]
pub(crate) async fn blender_setup(
    action: Action, confirmed: bool, source: Option<String>, version: Option<String>,
) -> Result<Setup, String> {
    if crate::probing_disabled() || !cfg!(windows) {
        return Err("Automatic Blender setup is disabled or unsupported on this system.".into());
    }
    if action == Action::Store {
        crate::play::open("ms-windows-store://downloadsandupdates".as_ref())
            .map_err(|_| "Open Updates and downloads in Microsoft Store to update Blender.")?;
        return Ok(reply("manual", "Check for Blender updates in Microsoft Store, then refresh Blender."));
    }
    if action != Action::Check && !confirmed {
        return Err("Confirm the Blender change before continuing.".into());
    }
    let _guard = SETUP.try_lock().map_err(|_| "Blender setup is already running.")?;
    let info = super::blender_status().await;
    let package = target(&info, action)?;
    let output = run(package, Operation::List).await?;
    if matches!(action, Action::Install | Action::InstallDesktop) {
        if output.is_some() {
            return Err("WinGet already sees desktop Blender. Refresh or select its executable.".into());
        }
        run(DESKTOP, Operation::Install).await?;
        return Ok(reply("finished", "WinGet finished installing desktop Blender."));
    }
    let Some(check) = info.version.as_deref()
        .and_then(|detected| listing(package, detected, output.as_deref()?)) else {
        let message = if package == STORE {
            "Check for updates in Microsoft Store. WinGet could not verify this Store package."
        } else {
            "WinGet could not match this copy of Blender. Update it through its original installer."
        };
        return Ok(reply("manual", message));
    };
    if action == Action::Check || check.version.is_none() { return Ok(check); }
    // Re-list after confirmation and pin only the newly checked version,
    // never a source, package ID or argument supplied by the webview.
    if source.as_deref() != info.source || version != check.version { return Err(RETRY.into()); }
    run(package, Operation::Upgrade(check.version.as_deref().ok_or(RETRY)?)).await?;
    Ok(reply("finished", "WinGet finished updating Blender."))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn second_copy_requires_its_own_action_and_a_current_store_detection() {
        let mut info = BlenderStatus::default();
        assert_eq!(target(&info, Action::Install), Ok(DESKTOP));
        assert!(target(&info, Action::InstallDesktop).is_err());
        info.detection_failed = true;
        assert!(target(&info, Action::Install).is_err());
        info.detection_failed = false;
        info.installed = true;
        info.source = Some("store");
        assert!(target(&info, Action::Install).is_err());
        assert_eq!(target(&info, Action::InstallDesktop), Ok(DESKTOP));
        assert_eq!(target(&info, Action::Upgrade), Ok(STORE));
        info.verified = true;
        assert!(target(&info, Action::InstallDesktop).is_err());
        for source in ["steam", "selected", "system"] {
            info.source = Some(source);
            info.path = Some("portable/blender.exe".into());
            for action in [Action::Install, Action::InstallDesktop, Action::Upgrade] {
                assert!(target(&info, action).is_err());
            }
        }
        info.custom = true;
        info.installed = false;
        info.source = None;
        assert!(target(&info, Action::Install).is_err());
    }

    #[tokio::test]
    async fn no_mutation_without_explicit_confirmation() {
        for action in [Action::Install, Action::InstallDesktop, Action::Upgrade] {
            assert!(blender_setup(action, false, None, None).await.is_err());
        }
        assert!(serde_json::from_str::<Action>(r#""uninstall""#).is_err());
    }

    #[test]
    fn exact_package_and_source_without_agreement_or_security_overrides() {
        assert_eq!(arguments(DESKTOP, Operation::Install), [
            "install", "--no-upgrade", "--id", "BlenderFoundation.Blender",
            "--source", "winget", "--exact", "--disable-interactivity",
        ]);
        assert_eq!(arguments(STORE, Operation::Upgrade("5.3.2.0")), [
            "upgrade", "--version", "5.3.2.0", "--id", "9PP3C07GTVRH",
            "--source", "msstore", "--exact", "--disable-interactivity",
        ]);
        assert_eq!(arguments(STORE, Operation::List)[0], "list");
    }

    #[test]
    fn list_requires_one_exact_matching_install_and_a_numeric_newer_update() {
        let current = "Name    Id           Version\r\n----------------------------\r\nBlender 9PP3C07GTVRH 5.3.1.0\r\n";
        assert_eq!(listing(STORE, "5.3.1", current).unwrap().state, "current");
        let desktop = "Blender 4.9  BlenderFoundation.Blender  4.9.1  4.10.0  winget";
        let available = listing(DESKTOP, "4.9.1", desktop).unwrap();
        assert_eq!(available.state, "available");
        assert_eq!(available.version.as_deref(), Some("4.10.0"));
        assert!(listing(DESKTOP, "4.9.1", &format!("{desktop}\n{desktop}")).is_none());
        assert!(listing(DESKTOP, "4.9.0", desktop).is_none());
        for bad in ["", "Blender 9PP3C07GTVRH_old 5.3.1.0", "Blender 9PP3C07GTVRH Unknown",
            "Blender 9PP3C07GTVRH 5.3.1.0 --force", "Blender 9PP3C07GTVRH 5.3.1.0 5.3.0",
            "Blender 9PP3C07GTVRH 5.3.1.0 5.4.1+1", "Blender 9PP3C07GTVRH 5.3.1.0 5.4.2 other"] {
            assert!(listing(STORE, "5.3.1", bad).is_none());
        }
    }

    #[cfg(windows)]
    #[tokio::test]
    #[ignore = "Queries WinGet for the detected local Blender package. No install or update."]
    async fn live_read_only() {
        assert!(winget_available(), "Windows App Installer alias unavailable");
        let result = blender_setup(Action::Check, false, None, None).await.unwrap();
        println!("{result:?}");
        assert!(matches!(result.state, "current" | "available"));
    }
}
