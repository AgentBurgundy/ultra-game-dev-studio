//! The portable executable has no installer. Only an explicit action in
//! Teams may add a per-user handler. Never take over a URL scheme.
use super::SWITCH;
use std::io::{self, ErrorKind};
use std::path::{Component, Path, Prefix};
use winreg::{enums::*, RegKey, HKCR, HKCU};

const SCHEME: &str = "ultrastudio";
const CHOICE: &str = r"Software\Microsoft\Windows\Shell\Associations\UrlAssociations\ultrastudio\UserChoice";
const OPEN: &str = r"shell\open\command";
const BUSY: &str = "Another app or location handles these links. Paste the invitation in Studio instead.";
const FAILED: &str = "Windows could not enable team links. Paste the invitation in Studio instead.";

pub(super) fn available() -> bool {
    !cfg!(any(test, debug_assertions)) && !crate::probing_disabled()
        && ["UGDS_DATA_DIR", "UGDS_WEBVIEW_DATA_DIR", "UGDS_TEST_PREVIEW", "UGDS_OFFLINE"]
            .iter().all(|name| std::env::var_os(name).is_none())
}

fn command(path: &Path) -> Option<String> {
    // % placeholders are interpreted by the Windows shell. Use a quoted
    // absolute local executable and a fixed switch, with no shell wrapper.
    if !path.is_absolute()
        || !matches!(path.components().next(), Some(Component::Prefix(p)) if matches!(p.kind(), Prefix::Disk(_)))
        || !path.extension()?.eq_ignore_ascii_case("exe") {
        return None;
    }
    let exe = path.to_str()?;
    if exe.contains(['"', '%']) || exe.chars().any(char::is_control) { return None; }
    Some(format!(r#""{exe}" {SWITCH} "%1""#))
}

fn unclaimed(root: &RegKey, path: &str) -> bool {
    matches!(root.open_subkey(path), Err(e) if e.kind() == ErrorKind::NotFound)
}

fn registered(expected: &str) -> bool {
    if !unclaimed(&HKCU, CHOICE) {
        let choice = HKCU.open_subkey(CHOICE).and_then(|key| key.get_value::<String,_>("ProgId"));
        if !choice.is_ok_and(|s| s.eq_ignore_ascii_case(SCHEME)) { return false; }
    }
    let Ok(key) = HKCR.open_subkey(SCHEME) else { return false };
    key.get_value::<String,_>("URL Protocol").is_ok()
        && key.open_subkey(OPEN).and_then(|open| open.get_value::<String,_>(""))
            .is_ok_and(|actual| actual.eq_ignore_ascii_case(expected))
}

pub(super) fn enabled() -> bool {
    std::env::current_exe().ok().and_then(|exe| command(&exe)).is_some_and(|cmd| registered(&cmd))
}

pub(super) fn enable() -> Result<(), &'static str> {
    if !available() { return Err(FAILED); }
    let cmd = std::env::current_exe().ok().and_then(|exe| command(&exe)).ok_or(FAILED)?;
    if registered(&cmd) { return Ok(()); }
    if !unclaimed(&HKCR, SCHEME) || !unclaimed(&HKCU, CHOICE) { return Err(BUSY); }

    // Stage the full entry under an unguessable temporary name. RegRenameKey
    // atomically rejects an existing destination, even if another instance
    // registers while we are writing. In-place app updates retain this path.
    let classes = HKCU.open_subkey_with_flags(r"Software\Classes", KEY_READ | KEY_WRITE).map_err(|_| FAILED)?;
    let name = format!("ugds-{:016x}", getrandom::u64().map_err(|_| FAILED)?);
    let (key, disposition) = classes.create_subkey(&name).map_err(|_| FAILED)?;
    if disposition != REG_CREATED_NEW_KEY { return Err(FAILED); }
    let result = (|| -> io::Result<()> {
        key.set_value("", &"URL:Ultra Studio team invitation")?;
        key.create_subkey(OPEN)?.0.set_value("", &cmd)?;
        key.set_value("URL Protocol", &"")?;
        drop(key);
        classes.rename_subkey(&name, SCHEME)
    })();
    if result.is_err() {
        let _ = classes.delete_subkey_all(&name);
    }
    if registered(&cmd) { Ok(()) } else { Err(FAILED) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_profiles_cannot_register_handlers() {
        assert!(!available());
        assert!(enable().is_err());
    }

    #[test]
    fn handler_uses_an_absolute_quoted_executable_and_one_url() {
        for name in ["ultra-game-dev-studio.exe", "Ultra-Studio-Latest.exe",
            "Ultra-Studio-local-1234567.exe", "My Studio.EXE"] {
            let path = format!(r"C:\Ultra Studio\{name}");
            assert_eq!(command(Path::new(&path)).unwrap(),
                format!(r#""{path}" --studio-team-invite "%1""#));
        }
        for unsafe_path in [
            r"ultra-game-dev-studio.exe", r"C:\other.cmd",
            r"\\host\share\ultra-game-dev-studio.exe", r"C:\%1\ultra-game-dev-studio.exe",
            r#"C:\bad"dir\ultra-game-dev-studio.exe"#,
        ] {
            assert!(command(Path::new(unsafe_path)).is_none());
        }
    }
}
