//! Comparison data is private to Studio. Neither the renderer nor the
//! comparison manifest supplies a path for inspection or removal.
use super::{checked_dir, valid_id, Storage};
use crate::{sources, store::{Project, Store}};
use serde::Serialize;
use std::{fs, path::{Path, PathBuf}};

#[derive(Serialize, Default)]
pub(crate) struct Usage {
    project: i64,
    trials: u64,
    files: u64,
    bytes: u64,
    #[serde(skip)]
    copies: Vec<PathBuf>,
}

fn ordinary_folder(path: &Path) -> Result<bool, String> {
    match path.symlink_metadata() {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(false),
        _ => checked_dir(path).map(|_| true),
    }
}

fn count(dir: &Path, stats: &mut Usage) -> Result<(), String> {
    let mut pending = vec![dir.to_owned()];
    while let Some(folder) = pending.pop() {
        checked_dir(&folder)?;
        for entry in fs::read_dir(folder).map_err(|e| e.to_string())? {
            let path = entry.map_err(|e| e.to_string())?.path();
            let meta = path.symlink_metadata().map_err(|e| e.to_string())?;
            if !sources::regular(&meta) || (!meta.is_file() && !meta.is_dir()) {
                return Err("A comparison contains a link or special file. Check Studio’s Trials folder and retry.".into());
            }
            if meta.is_dir() {
                pending.push(path);
            } else {
                stats.files += 1;
                stats.bytes = stats.bytes.saturating_add(meta.len());
            }
        }
    }
    Ok(())
}

fn scan(storage: &Storage, projects: &[Project], ids: &[i64]) -> Result<Vec<Usage>, String> {
    checked_dir(&storage.0)?;
    let root = storage.0.join("Trials");
    let exists = ordinary_folder(&root)?;
    let mut rows = Vec::new();
    for &project in ids {
        if project <= 0 || !projects.iter().any(|p| p.id == project) {
            return Err("The project list changed. Refresh and try again.".into());
        }
        let mut usage = Usage {project, ..Default::default()};
        let dir = root.join(project.to_string());
        if exists && ordinary_folder(&dir)? {
            let path = dir.canonicalize().map_err(|e| e.to_string())?;
            if !storage.0.is_absolute() || projects.iter().any(|p| {
                Path::new(&p.path).canonicalize().is_ok_and(|game| game.starts_with(&path) || path.starts_with(game))
            }) {
                return Err("The Trials folder overlaps a game folder. Studio cannot clean it up.".into());
            }
            for entry in fs::read_dir(dir).map_err(|e| e.to_string())? {
                let entry = entry.map_err(|e| e.to_string())?;
                // Leave any unrelated files alone, even inside app data.
                if !entry.file_name().to_str().is_some_and(valid_id) {continue}
                count(&entry.path(), &mut usage)?;
                usage.copies.push(entry.path());
                usage.trials += 1;
            }
        }
        rows.push(usage);
    }
    Ok(rows)
}

#[tauri::command]
pub(crate) async fn trial_storage(
    storage: tauri::State<'_, Storage>, store: tauri::State<'_, Store>, ids: Vec<i64>,
) -> Result<Vec<Usage>, String> {
    let projects = store.list_projects()?;
    let data = Storage(storage.inner().0.clone());
    tauri::async_runtime::spawn_blocking(move || scan(&data, &projects, &ids))
        .await.map_err(|e| e.to_string())?
}

pub(crate) fn clean(storage: &Storage, projects: &[Project], ids: &[i64]) -> Result<(), String> {
    // Revalidate all selected roots before removing the first comparison.
    for usage in scan(storage, projects, ids)? {
        let root = storage.0.join("Trials");
        let dir = root.join(usage.project.to_string());
        for folder in usage.copies {
            for path in [&storage.0, &root, &dir, &folder] {checked_dir(path)?}
            fs::remove_dir_all(folder).map_err(|e| format!(
                "Could not finish comparison cleanup. Close open trial files and retry. The project is still listed. {e}"
            ))?;
        }
        // An empty ID folder is harmless. Never recursively remove its siblings.
        if usage.trials > 0 {let _ = fs::remove_dir(dir);}
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::jobs::Hub;
    #[test]
    fn cleaning_a_preserves_imports_and_b_and_retries_after_an_unsafe_entry() {
        let tmp = std::env::temp_dir().join(format!("studio-retention-{:x}", getrandom::u64().unwrap()));
        let data = Storage(tmp.join("Studio"));
        let store = Store::open(Path::new(":memory:")).unwrap();
        let hub = Hub::default();
        let new = |name| {
            let game = tmp.join(name);
            fs::create_dir_all(game.join("Art/Trials")).unwrap();
            let id = store.create_project(name,game.to_str().unwrap()).unwrap().id;
            let dir = data.0.join("Trials").join(id.to_string()).join("01234567-1234-4321-abcd-123456789abc");
            fs::create_dir_all(dir.join("A")).unwrap();
            fs::write(dir.join("A/result.glb"),b"copy").unwrap();
            (id,dir)
        };
        let (a,first) = new("one");
        let (b,other) = new("two");
        let import = tmp.join("one/Art/Trials/result.glb");
        fs::write(&import,b"imported").unwrap();
        let rows = scan(&data,&store.list_projects().unwrap(),&[a]).unwrap();
        assert_eq!((rows[0].trials,rows[0].files,rows[0].bytes),(1,1,4));
        let bad = first.with_file_name("01234567-1234-4321-abcd-123456789def");
        fs::write(&bad,b"foreign").unwrap();
        assert!(hub.remove_projects_with(&store,&[a],Some(&data)).is_err());
        assert!(store.project(a).is_ok() && first.exists());
        fs::remove_file(bad).unwrap();
        hub.remove_projects_with(&store,&[a],Some(&data)).unwrap();
        assert!(!first.exists() && store.project(a).is_err());
        assert_eq!(fs::read(&import).unwrap(),b"imported");
        assert!(store.project(b).is_ok());
        hub.remove_projects(&store,&[b]).unwrap();
        assert_eq!(fs::read(other.join("A/result.glb")).unwrap(),b"copy");
        fs::remove_dir_all(tmp).unwrap();
    }
}
