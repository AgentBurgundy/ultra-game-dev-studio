//! Windows-specific discovery. Ask Windows about the current user's Blender
//! package, even when the files under WindowsApps cannot be opened directly.
use super::{local_path, steam, StorePackage};
use std::{os::windows::fs::MetadataExt, path::{Path, PathBuf}, process::Stdio, ptr::null_mut};
use windows_sys::Win32::{Foundation::ERROR_SUCCESS, Storage::Packaging::Appx::*, System::Registry::*};

const FAMILY: &str = "BlenderFoundation.Blender_ppwjx1n5r4v9t";

pub(super) struct Launcher {
    pub path: PathBuf,
    package_name: Vec<u16>,
}

pub(super) fn launcher_path(local: &Path) -> Option<PathBuf> {
    // Use only the package-scoped AppExecutionAlias from Blender's manifest.
    // Do not trust a bare launcher on PATH or an ordinary file with this name.
    let path = local.join("Microsoft").join("WindowsApps").join(FAMILY).join("blender-launcher.exe");
    let meta = path.symlink_metadata().ok()?;
    const REPARSE_POINT: u32 = 0x400;
    (meta.file_attributes() & REPARSE_POINT != 0 && meta.len() == 0 && !meta.is_symlink())
        .then_some(path)
}

impl Launcher {
    // Blender's Windows launcher starts a hidden console, so --version writes
    // nothing to our pipe. With --background it waits for Blender and forwards
    // the child's exit code. Require Windows to identify this exact package.
    pub async fn verify(&self) -> Option<()> {
        let mut command = tokio::process::Command::new(&self.path);
        crate::spawn::hide_window_async(&mut command)
            .args(["--background", "--factory-startup", "--disable-autoexec", "--version"])
            .current_dir(self.path.parent()?)
            .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
        let (mut child, _tree) = crate::process_tree::spawn(&mut command).ok()?;
        let mut package = [0u16; PACKAGE_FULL_NAME_MAX_LENGTH as usize + 1];
        let mut size = package.len() as u32;
        // SAFETY: the child owns this handle during the call. The output
        // buffer is size UTF-16 units, including the terminating NUL.
        let result = unsafe { GetPackageFullName(child.raw_handle()?, &mut size, package.as_mut_ptr()) };
        if result != ERROR_SUCCESS || package.get(..size as usize)? != self.package_name { return None; }
        child.wait().await.ok()?.success().then_some(())
    }
}

pub(super) fn store() -> Result<Option<StorePackage>, ()> {
    // Limit the query to the official Store publisher and main packages.
    // Read the names from the output buffer rather than dereferencing pointers.
    let mut names = [null_mut(); 16];
    let mut buffer = [0u16; 16 * (PACKAGE_FULL_NAME_MAX_LENGTH as usize + 1)];
    let mut count = names.len() as u32;
    let mut size = buffer.len() as u32;
    // SAFETY: both sizes are in elements, both output arrays remain live
    // throughout the call, and the optional package properties are unused.
    let result = unsafe {
        FindPackagesByPackageFamily(
            wide(FAMILY).as_ptr(), PACKAGE_FILTER_HEAD,
            &mut count, names.as_mut_ptr(), &mut size, buffer.as_mut_ptr(), null_mut(),
        )
    };
    if result != ERROR_SUCCESS { return Err(()); }
    if count == 0 { return Ok(None); }
    let versions = buffer[..size as usize].split(|c| *c == 0).filter_map(|name| {
        let name = String::from_utf16(name).ok()?;
        let version = name.split('_').nth(1)?.split('.')
            .map(str::parse::<u16>).collect::<Result<Vec<_>, _>>().ok()?;
        (version.len() == 4).then_some((version, name))
    });
    let (version, name) = versions.max().ok_or(())?;
    let name = wide(&name);
    let mut dir = vec![0u16; 32768];
    let mut size = dir.len() as u32;
    // SAFETY: name is NUL terminated, and dir has space for size UTF-16 units.
    let result = unsafe { GetPackagePathByFullName(name.as_ptr(), &mut size, dir.as_mut_ptr()) };
    let root = if result == ERROR_SUCCESS && size > 1 {
        String::from_utf16(&dir[..size as usize - 1]).ok()
            .map(PathBuf::from).filter(|dir| local_path(dir))
    } else { None };
    Ok(Some(StorePackage {
        root,
        version: version.iter().map(u16::to_string).collect::<Vec<_>>().join("."),
        launcher: super::env_path("LOCALAPPDATA").as_deref().and_then(launcher_path)
            .map(|path| Launcher { path, package_name: name }),
    }))
}

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain([0]).collect()
}

fn value(hive: HKEY, subkey: &str, key: &str) -> Option<String> {
    let mut data = [0u16; 4096];
    let mut bytes = std::mem::size_of_val(&data) as u32;
    // SAFETY: text inputs are terminated, the type is limited to strings
    // and the output size supplied to RegGetValueW is measured in bytes.
    let result = unsafe {
        RegGetValueW(hive, wide(subkey).as_ptr(), wide(key).as_ptr(), RRF_RT_REG_SZ,
            null_mut(), data.as_mut_ptr().cast(), &mut bytes)
    };
    if result != ERROR_SUCCESS || bytes < 4 { return None; }
    let text = String::from_utf16(&data[..bytes as usize / 2 - 1]).ok()?;
    Some(text.trim_matches('"').to_owned())
}

pub(super) fn registered(out: &mut Vec<PathBuf>) {
    for (hive, base) in [
        (HKEY_CURRENT_USER, r"Software"),
        (HKEY_LOCAL_MACHINE, r"Software"),
        (HKEY_LOCAL_MACHINE, r"Software\WOW6432Node"),
    ] {
        let app = format!(r"{base}\Microsoft\Windows\CurrentVersion\App Paths\blender.exe");
        if let Some(path) = value(hive, &app, "").map(PathBuf::from) {
            if super::blender_path(&path) { out.push(path); }
        }
        let valve = format!(r"{base}\Valve\Steam");
        let key = if hive == HKEY_CURRENT_USER { "SteamPath" } else { "InstallPath" };
        if let Some(path) = value(hive, &valve, key).map(PathBuf::from).filter(|p| local_path(p)) {
            steam(&path, out);
        }
    }
}
