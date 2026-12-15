//! A shader has three destinations. Reserve a private staging directory for
//! this stem before moving any previous versions out of the way.
use crate::{files, sources, Store};
use std::{fs, io::{self, Write}, path::Path};

#[tauri::command]
pub async fn export_shader(
    store: tauri::State<'_, Store>, project_id: i64, stem: String, settings: String, overwrite: bool,
) -> Result<Vec<String>, String> {
    let root = store.project(project_id)?.path;
    tauri::async_runtime::spawn_blocking(move ||
        save(Path::new(&root), &stem, &settings, overwrite, |src, dst| fs::hard_link(src, dst))
    ).await.map_err(|e| e.to_string())?
}

fn save(root: &Path, stem: &str, settings: &str, overwrite: bool,
        install: impl Fn(&Path, &Path) -> io::Result<()>) -> Result<Vec<String>, String> {
    if stem.is_empty() || !stem.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_'|b'-')) {
        return Err("Choose a simple shader file name.".into());
    }
    if settings.len() > 640 * 1024 {
        return Err("The shader package exceeds 640 KiB.".into());
    }
    let data: serde_json::Value = serde_json::from_str(settings).map_err(|e| e.to_string())?;
    if data["kind"] != "shader" || data["version"] != 1 {
        return Err("Unsupported shader settings.".into());
    }
    let stages = [data["vertex"].as_str().unwrap_or_default(), data["fragment"].as_str().unwrap_or_default()];
    if stages.iter().any(|s| s.trim().is_empty() || s.contains('\0') || s.len() > files::MAX_FILE_BYTES) {
        return Err("Both shader stages must be nonempty text up to 256 KiB each.".into());
    }
    let names = ["vert.glsl","frag.glsl","shader.json"].map(|ext| format!("shaders/{stem}.{ext}"));
    let root = root.canonicalize().map_err(|_| "Reopen the project folder.")?;
    let paths = names.iter().map(|name| files::safe_relative_path(name).map(|p|root.join(p)))
        .collect::<Result<Vec<_>,_>>()?;
    let folder = root.join("shaders");
    if let Err(e) = fs::create_dir(&folder) {
        if e.kind() != io::ErrorKind::AlreadyExists { return Err(e.to_string()); }
    }
    let meta = fs::symlink_metadata(&folder).map_err(|e|e.to_string())?;
    if !meta.is_dir() || !sources::regular(&meta) || !folder.canonicalize().is_ok_and(|p|p.starts_with(&root)) {
        return Err("Use a regular shaders directory inside the project.".into());
    }

    let pending = folder.join(format!(".{stem}.pending"));
    fs::create_dir(&pending).map_err(|e|format!("Cannot stage this export. Check {} for a previous export. {e}",pending.display()))?;
    let temp = [0,1,2].map(|i| pending.join(format!("{i}.new")));
    let backups = [0,1,2].map(|i| pending.join(format!("{i}.original")));
    let mut exists = [false;3];
    let mut moved = [false;3];
    let mut installed = 0;
    let commit = (|| -> io::Result<()> {
        for (i,path) in paths.iter().enumerate() {
            match fs::symlink_metadata(path) {
                Ok(m) if !m.is_file() || !sources::regular(&m) || m.permissions().readonly() =>
                    return Err(io::Error::other(format!("{} is not a writable regular file.",names[i]))),
                Ok(_) if !overwrite => return Err(io::Error::other(format!("{} already exists.",names[i]))),
                Ok(_) => exists[i]=true,
                Err(e) if e.kind()==io::ErrorKind::NotFound => (),
                Err(e) => return Err(e),
            }
        }
        for (path, text) in temp.iter().zip([stages[0], stages[1], settings]) {
            let mut f = fs::File::create_new(path)?;
            f.write_all(text.as_bytes())?;
            f.sync_all()?;
        }
        for (i,path) in paths.iter().enumerate() {
            if exists[i] {
                fs::rename(path, &backups[i])?;
                moved[i] = true;
            }
            // Atomic no-clobber publish in the same directory tree. The
            // staged link remains available until all three have succeeded.
            install(&temp[i],path)?;
            installed += 1;
        }
        Ok(())
    })();

    let mut recovered = true;
    if commit.is_err() {
        for (i,path) in paths.iter().enumerate().rev() {
            if i < installed { recovered &= fs::remove_file(path).is_ok(); }
            if moved[i] {
                // Never overwrite another writer during rollback.
                recovered &= path.try_exists().is_ok_and(|present|!present)
                    && fs::rename(&backups[i],path).is_ok();
            }
        }
    }
    if !recovered {
        return Err(format!("Export interrupted. Recover previous files from {}.",pending.display()));
    }
    for path in temp.iter().chain(backups.iter()) { let _ = fs::remove_file(path); }
    if let Err(e) = fs::remove_dir(&pending) {
        return Err(format!("{} Check {}. {e}",if commit.is_ok() {"Shader saved."} else {"Export rolled back."},pending.display()));
    }
    commit.map_err(|e|e.to_string())?;
    Ok(names.to_vec())
}

#[cfg(test)]
mod tests {
    use super::*;
    const SETTINGS:&str = r##"{"kind":"shader","version":1,"vertex":"v","fragment":"f","bindings":{"ink":"#ffee00"}}"##;
    #[test]
    fn second_write_failure_restores_all_or_none() {
        let root=std::env::temp_dir().join(format!("studio-shader-{}",getrandom::u64().unwrap()));
        fs::create_dir(&root).unwrap();
        let fail = |src:&Path,dst:&Path| if dst.ends_with("a.frag.glsl") {Err(io::Error::other("simulated"))} else {fs::hard_link(src,dst)};
        assert!(save(&root,"../a",SETTINGS,true,fail).is_err());
        assert!(save(&root,"a",SETTINGS,false,fail).unwrap_err().contains("simulated"));
        let dir=root.join("shaders");
        assert_eq!(fs::read_dir(&dir).unwrap().count(),0);
        let ok=|src:&Path,dst:&Path| fs::hard_link(src,dst);
        let names=save(&root,"a",SETTINGS,false,ok).unwrap();
        assert_eq!(fs::read_to_string(root.join(&names[2])).unwrap(),SETTINGS);
        for name in &names {fs::write(root.join(name),name).unwrap();}
        assert!(save(&root,"a",SETTINGS,false,ok).unwrap_err().contains("already exists"));
        assert!(save(&root,"a",SETTINGS,true,fail).unwrap_err().contains("simulated"));
        for name in &names {assert_eq!(&fs::read_to_string(root.join(name)).unwrap(),name);}
        save(&root,"a",SETTINGS,true,ok).unwrap();
        assert_eq!(fs::read_dir(&dir).unwrap().count(),3);
        for (name,text) in names.iter().zip(["v","f",SETTINGS]) {
            assert_eq!(fs::read_to_string(root.join(name)).unwrap(),text);
            fs::remove_file(root.join(name)).unwrap();
        }
        fs::remove_dir(dir).unwrap();
        fs::remove_dir(root).unwrap();
    }
}
