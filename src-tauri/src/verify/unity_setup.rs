//! Bootstrap a Unity root from a real, isolated editor-created project. Never
//! ask the editor to open a checkout that may contain untrusted editor scripts.
use super::{detect, process_tree, sources, spawn, unity_version, Mode, Running, Store};
use crate::jobs::Hub;
use std::{
    collections::HashMap, fs, io::{ErrorKind, Write}, path::{Path, PathBuf},
    process::Stdio, sync::Mutex, time::Duration,
};
use tokio::{process::Command, sync::watch};

const VERSION: &str = "ProjectSettings/ProjectVersion.txt";
const MANIFEST: &str = "Packages/manifest.json";
const CANCELLED: &str = "Unity setup cancelled.";
const INVALID: &str = "Choose a Unity project root or an empty game folder. Studio will not initialize Unity inside an unrelated folder.";
const LOCKED: &str = "Unity has this project locked. Save and close it before continuing setup.";
const MANUAL: &str = "Unity setup is manual. Choose Automatic or Headless only in Engine control, or restore the Unity project files and continue.";

#[derive(Default)]
pub(super) struct Tickets(Mutex<HashMap<i64, (String, watch::Sender<bool>)>>);
impl Tickets {
    // A Stop can arrive before the start command has been polled. Keep one
    // cancellation per project and never apply a late Stop to another ticket.
    fn cancel(&self, id: i64, ticket: String) -> Result<(), String> {
        let mut map = self.0.lock().map_err(|e| e.to_string())?;
        if let Some((active, stop)) = map.get(&id) {
            if *active == ticket {
                stop.send_replace(true);
                return Ok(());
            }
            if stop.receiver_count() > 0 { return Ok(()); }
        }
        map.insert(id, (ticket, watch::channel(true).0));
        Ok(())
    }
    fn start(&self, id: i64, ticket: String) -> Result<watch::Receiver<bool>, String> {
        let mut map = self.0.lock().map_err(|e| e.to_string())?;
        if map.get(&id).is_some_and(|(key, stop)| *key == ticket && *stop.borrow()) {
            return Err(CANCELLED.into());
        }
        let (stop, rx) = watch::channel(false);
        map.insert(id, (ticket, stop));
        Ok(rx)
    }
}

// Numeric ordering matters for Hub installs such as 6000.0.9f1 vs 6000.0.84f1.
// A project without a pin should never silently opt into an alpha or beta.
fn release(version: &str) -> Option<[u32; 4]> {
    let (base, build) = version.split_once('f')?;
    let mut parts = base.split('.');
    let numbers = [parts.next()?.parse().ok()?, parts.next()?.parse().ok()?,
        parts.next()?.parse().ok()?, build.parse().ok()?];
    parts.next().is_none().then_some(numbers)
}

fn editor_at(root: &Path, editors: &Path, binary: &str) -> Result<(String, PathBuf), String> {
    if root.join(VERSION).try_exists().map_err(|_| INVALID)? {
        let version = unity_version(root)?;
        let exe = editors.join(&version).join(binary);
        if !exe.is_file() {
            return Err(format!("Install the project's Unity {version} editor with Unity Hub, then continue the build."));
        }
        return Ok((version, exe));
    }
    latest_editor(editors, binary)
}

fn latest_editor(editors: &Path, binary: &str) -> Result<(String, PathBuf), String> {
    editors.read_dir().into_iter().flatten().flatten().filter_map(|entry| {
        let name = entry.file_name().into_string().ok()?;
        let rank = release(&name)?;
        let exe = entry.path().join(binary);
        exe.is_file().then_some((rank, name, exe))
    }).max_by_key(|(rank, _, _)| *rank).map(|(_, name, exe)| (name, exe))
        .ok_or_else(|| "Install a release editor through Unity Hub and activate Unity, then continue the build.".into())
}

pub(crate) fn default_unity_editor() -> Result<(String, PathBuf), String> {
    let (_,binary)=detect::unity_install();
    detect::unity_roots().into_iter().filter_map(|dir|latest_editor(&dir,binary).ok())
        .max_by_key(|(version,_)|release(version))
        .ok_or_else(||"Install and activate a release editor in Unity Hub. For custom installs, set ULTRA_UNITY_EDITORS to the folder containing editor versions and restart Studio.".into())
}

pub(crate) fn unity_setup_editor(root: &Path) -> Result<(String, PathBuf), String> {
    if !root.join(VERSION).try_exists().map_err(|_|INVALID)? {return default_unity_editor()}
    let (standard,binary)=detect::unity_install();
    for dir in detect::unity_roots().into_iter().skip(1) {
        if let Ok(found)=editor_at(root,&dir,binary){return Ok(found)}
    }
    editor_at(root,&standard,binary)
}

fn present(path: &Path, directory: bool) -> Result<bool, String> {
    match path.symlink_metadata() {
        Ok(meta) if sources::regular(&meta) &&
            (if directory { meta.is_dir() } else { meta.is_file() && meta.len() > 0 }) => Ok(true),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(false),
        _ => Err(format!("Check {}. Unity setup preserves existing files and skips links or empty files.", path.display())),
    }
}

#[derive(PartialEq, Debug)]
struct Layout { assets: bool, version: bool, manifest: bool }
impl Layout {
    fn inspect(root: &Path) -> Result<Self, String> {
        if root.parent().is_none() || !present(root, true)? { return Err(INVALID.into()); }
        if present(&root.join("Temp"), true)? && root.join("Temp/UnityLockfile").try_exists().unwrap_or(true) {
            return Err(LOCKED.into());
        }
        let assets = present(&root.join("Assets"), true)?;
        let version = present(&root.join("ProjectSettings"), true)? && present(&root.join(VERSION), false)?;
        let manifest = present(&root.join("Packages"), true)? && present(&root.join(MANIFEST), false)?;
        if version { unity_version(root)?; }
        Ok(Self { assets, version, manifest })
    }
    fn ready(&self) -> bool { self.assets && self.version && self.manifest }
    fn check_root(&self, root: &Path) -> Result<(), String> {
        if root.ancestors().skip(1).any(|p|p.join(VERSION).is_file()) {
            return Err("This folder is inside another Unity project. Open its root folder in Studio.".into());
        }
        if !matches!(crate::jobs::inspect(root).engine.as_str(), "Unity" | "Auto") {
            return Err(INVALID.into());
        }
        // Recognize common Studio handoffs before a new project exists. A
        // directory full of unrelated work is not an empty workspace.
        let mut other = false;
        for entry in root.read_dir().map_err(|_| INVALID)? {
            let entry = entry.map_err(|_| INVALID)?;
            let path = entry.path();
            let name = entry.file_name().to_string_lossy().to_lowercase();
            if !name.starts_with('.') && !name.ends_with(".md") && !matches!(name.as_str(),
                "art" | "assets" | "packages" | "projectsettings" | "branding" | "builds" |
                "studioinputs" | "playtests" | "cinematics" | "models" | "tools" | "audio" | "docs") {
                other = true;
            }
            let meta = path.symlink_metadata().map_err(|_| INVALID)?;
            if meta.is_dir() && sources::regular(&meta) && (path.join(VERSION).is_file() ||
                path.join("Assets").is_dir() && path.join(MANIFEST).is_file()) {
                return Err(format!("A Unity project already exists in {}. Open that folder in Studio instead.", path.display()));
            }
        }
        if other && !(self.assets || self.version || self.manifest) { return Err(INVALID.into()); }
        Ok(())
    }
}

// Offer recovery only for roots that the build would actually accept.
pub(crate) fn unity_setup_missing(root: &Path) -> Result<Vec<&'static str>, String> {
    let layout = Layout::inspect(root)?;
    if !layout.ready() { layout.check_root(root)?; }
    Ok([(layout.assets, "Assets"), (layout.version, VERSION), (layout.manifest, MANIFEST)]
        .into_iter().filter_map(|(present, name)| (!present).then_some(name)).collect())
}

// Create missing directories one component at a time. Never replace an
// existing file, even if it appeared while the scratch editor was running.
fn directory(root: &Path, name: &str) -> Result<(), String> {
    let path = root.join(name);
    if !present(&path, true)? { fs::create_dir(path).map_err(|e| e.to_string())?; }
    Ok(())
}

fn copy_new(from: &Path, root: &Path, relative: &str) -> Result<(), String> {
    let source = sources::resolve(from, relative)?;
    let bytes = fs::read(source).map_err(|e| e.to_string())?;
    let mut file = fs::OpenOptions::new().write(true).create_new(true).open(root.join(relative))
        .map_err(|e| format!("Could not create {relative}. {e}"))?;
    file.write_all(&bytes).map_err(|e| format!("Could not write {relative}. {e}"))
}

fn install(root: &Path, template: &Path, version: &str, before: &Layout) -> Result<(), String> {
    if !Layout::inspect(template)?.ready() || unity_version(template)? != version ||
        !present(&template.join("ProjectSettings/ProjectSettings.asset"), false)? {
        return Err("Unity did not produce a complete project. Check the installed editor and Unity license, then continue.".into());
    }
    if &Layout::inspect(root)? != before || (before.version && unity_version(root)? != version) {
        return Err("The Unity project changed during setup. Check the project folder and continue.".into());
    }
    before.check_root(root)?;
    directory(root, "Assets")?;
    directory(root, "Packages")?;
    directory(root, "ProjectSettings")?;
    if !before.version {
        for file in template.join("ProjectSettings").read_dir().map_err(|e| e.to_string())? {
            let name = file.map_err(|e| e.to_string())?.file_name();
            let Some(name) = name.to_str() else { continue };
            if !name.ends_with(".asset") || !sources::eligible(name) { continue; }
            let relative = format!("ProjectSettings/{name}");
            if !present(&root.join(&relative), false)? { copy_new(template, root, &relative)?; }
        }
        copy_new(template, root, VERSION)?;
    }
    if !before.manifest { copy_new(template, root, MANIFEST)?; }
    Ok(())
}

struct TemporaryProject(PathBuf);
impl TemporaryProject {
    fn create() -> Result<Self, String> {
        let dir = std::env::temp_dir().join(format!("ugds-unity-{:016x}", getrandom::u64().map_err(|e| e.to_string())?));
        fs::create_dir(&dir).map_err(|e| e.to_string())?;
        Ok(Self(dir))
    }
}
impl Drop for TemporaryProject {
    fn drop(&mut self) {
        if self.0.parent() == Some(std::env::temp_dir().as_path()) && present(&self.0, true) == Ok(true) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
}

async fn generate(exe: &Path, destination: &Path, stop: &mut watch::Receiver<bool>) -> Result<(), String> {
    if *stop.borrow() { return Err(CANCELLED.into()); }
    let mut cmd = Command::new(exe);
    cmd.args(["-batchmode","-nographics","-quit","-createProject"]).arg(destination)
        .args(["-logFile","-"]).current_dir(destination.parent().unwrap())
        .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    spawn::hide_window_async(&mut cmd);
    let (mut child, tree) = process_tree::spawn(&mut cmd)?;
    let outcome = tokio::select! {
        _ = stop.changed() => Err(CANCELLED.to_owned()),
        result = tokio::time::timeout(Duration::from_secs(300),child.wait()) => match result {
            Ok(Ok(status)) if status.success() => Ok(()),
            Ok(Ok(_)) => Err("Unity could not create the project. Check activation and package access in Unity Hub, then continue.".into()),
            Ok(Err(e)) => Err(e.to_string()),
            Err(_) => Err("Unity setup timed out. Check activation and package access in Unity Hub, then continue.".into()),
        }
    };
    drop(tree);
    if outcome.is_err() { let _ = child.kill().await; }
    outcome
}

pub(super) async fn prepare(store: &Store, checks: &Running, hub: &Hub, id: i64, ticket: String, cancel: bool) -> Result<(), String> {
    if ticket.is_empty() || ticket.len() > 80 { return Err("Invalid Unity setup request.".into()); }
    let project = store.project(id)?;
    if cancel { return checks.1.cancel(id, ticket); }
    if crate::probing_disabled(){return Err("Unity setup is disabled in this test session.".into());}
    let path = Path::new(&project.path);
    if !present(path, true)? { return Err(INVALID.into()); }
    let guard = checks.reserve(path)?;
    let root = guard.path();
    let stop = checks.1.start(id, ticket)?;
    let before = Layout::inspect(root)?;
    if before.ready() { return Ok(()); }
    let permit = || {
        if *stop.borrow() { return Err(CANCELLED.to_owned()); }
        if Mode::load(store,id) == Mode::Manual { return Err(MANUAL.to_owned()); }
        if path.canonicalize().ok().as_deref() != Some(root) { return Err(INVALID.to_owned()); }
        Ok(())
    };
    permit()?;
    before.check_root(root)?;
    if before.version && before.manifest {
        return hub.with_idle_project(root, || directory(root, "Assets"));
    }
    let (version, exe) = unity_setup_editor(root)?;
    let scratch = TemporaryProject::create()?;
    let template = scratch.0.join(root.file_name().ok_or(INVALID)?);
    let mut signal = stop.clone();
    generate(&exe, &template, &mut signal).await?;
    permit()?;
    hub.with_idle_project(root, || install(root, &template, &version, &before))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn put(root:&Path,file:&str,text:&str){
        let dest=root.join(file);
        fs::create_dir_all(dest.parent().unwrap()).unwrap();
        fs::write(dest,text).unwrap();
    }
    #[test]
    fn setup_protects_existing_settings_and_rejects_lock_or_nested_game(){
        let temp=TemporaryProject::create().unwrap();
        let root=temp.0.join("root");
        let template=temp.0.join("template");
        for path in [&root,&template] {fs::create_dir_all(path.join("Assets")).unwrap();}
        put(&template,VERSION,"m_EditorVersion: 6000.0.84f1");
        put(&template,MANIFEST,"{\"dependencies\":{}}");
        put(&template,"ProjectSettings/ProjectSettings.asset","editor");
        put(&root,"ProjectSettings/ProjectSettings.asset","mine");
        put(&root,"Assets/Player.cs","keep");
        let before=Layout::inspect(&root).unwrap();
        install(&root,&template,"6000.0.84f1",&before).unwrap();
        assert!(Layout::inspect(&root).unwrap().ready());
        assert_eq!(fs::read_to_string(root.join("ProjectSettings/ProjectSettings.asset")).unwrap(),"mine");
        assert_eq!(fs::read_to_string(root.join("Assets/Player.cs")).unwrap(),"keep");
        assert!(install(&root,&template,"6000.0.84f1",&before).is_err());
        assert!(Layout::inspect(&temp.0).unwrap().check_root(&temp.0).is_err());
        put(&root,"Temp/UnityLockfile","locked");
        assert_eq!(Layout::inspect(&root).unwrap_err(),LOCKED);
    }
    #[test]
    fn choose_latest_release_unless_the_game_pins_an_editor(){
        let temp=TemporaryProject::create().unwrap();
        let editors=temp.0.join("editors");
        for name in ["6000.0.84f1","6000.0.9f1","6000.1.0b1"]{
            put(&editors,&format!("{name}/Editor/Unity"),"fixture");
        }
        assert_eq!(editor_at(&temp.0,&editors,"Editor/Unity").unwrap().0,"6000.0.84f1");
        put(&temp.0,VERSION,"m_EditorVersion: 6000.0.9f1");
        assert_eq!(editor_at(&temp.0,&editors,"Editor/Unity").unwrap().0,"6000.0.9f1");
        put(&temp.0,VERSION,"m_EditorVersion: 6000.0.8f1");
        assert!(editor_at(&temp.0,&editors,"Editor/Unity").is_err());
    }
    #[tokio::test]
    #[ignore = "Creates an isolated project with the installed Hub editor."]
    async fn live_disposable_setup_from_assets_only(){
        let temp=TemporaryProject::create().unwrap();
        let root=temp.0.join("Game");
        put(&root,"Assets/Player.cs","// Existing character");
        let store=Store::open(Path::new(":memory:")).unwrap();
        let id=store.create_project("Test",root.to_str().unwrap()).unwrap().id;
        let checks=Running::default();
        let hub=Hub::default();
        prepare(&store,&checks,&hub,id,"setup".into(),false).await.unwrap();
        let before=Layout::inspect(&root).unwrap();
        assert!(before.ready()&&root.join("ProjectSettings/ProjectSettings.asset").is_file());
        assert_eq!(fs::read_to_string(root.join("Assets/Player.cs")).unwrap(),"// Existing character");
        prepare(&store,&checks,&hub,id,"second".into(),false).await.unwrap();
        assert!(!checks.busy());
    }
}
