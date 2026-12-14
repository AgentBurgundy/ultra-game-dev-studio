//! The webview chooses a catalog ID. Only Studio selects URLs, filenames and hashes.
use crate::{motion_fetch, sources};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{ErrorKind, Read, Write},
    path::{Path, PathBuf},
    sync::{Mutex, OnceLock},
};

const FOLDER: &str = "Art/MotionSources";
const LIMIT: usize = 16 * 1024 * 1024;
const CATALOG: &str = include_str!("../../ui/src/motion-packs.json");

#[derive(Deserialize, Serialize)]
struct Pack {
    id: String,
    url: String,
    bytes: usize,
    sha256: String,
    #[serde(flatten)]
    credits: serde_json::Map<String, serde_json::Value>,
    #[serde(skip)]
    preview: Mutex<Option<Vec<u8>>>,
}

#[derive(Serialize, Debug)]
pub(crate) struct Installed {
    path: String,
    manifest: String,
    reused: bool,
}

fn catalog() -> &'static [Pack] {
    static PACKS: OnceLock<Vec<Pack>> = OnceLock::new();
    PACKS.get_or_init(|| serde_json::from_str(CATALOG).expect("invalid built-in motion catalog"))
}

fn find(id: &str) -> Result<&'static Pack, String> {
    catalog().iter().find(|p| p.id == id)
        .ok_or_else(|| "Choose a motion pack from the Studio library.".into())
}

fn checksum(bytes: &[u8]) -> String {
    Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect()
}

impl Pack {
    fn stem(&self) -> String { format!("{}-{}", self.id, &self.sha256[..12]) }

    fn verify(&self, bytes: &[u8]) -> Result<(), String> {
        if bytes.len() != self.bytes || !bytes.starts_with(b"glTF\x02\0\0\0") ||
            checksum(bytes) != self.sha256 {
            return Err(format!("The file for {} does not match the verified library copy. No files were replaced.", self.id));
        }
        Ok(())
    }

    // Keep at most one verified copy per catalog entry for preview -> install.
    // A failed fetch leaves the slot empty so the user can retry.
    fn fetch(&self) -> Result<Vec<u8>, String> {
        if self.bytes > LIMIT {return Err("Animation pack exceeds the download limit.".into())}
        let mut slot = self.preview.lock().map_err(|_| "Animation cache unavailable.")?;
        if let Some(bytes) = &*slot {return Ok(bytes.clone())}
        let bytes = motion_fetch::download(&self.url, self.bytes)?;
        self.verify(&bytes)?;
        *slot = Some(bytes.clone());
        Ok(bytes)
    }
}

// Check each parent before looking at its children. Preview never creates folders.
fn folder(root: &Path, create: bool) -> Result<Option<PathBuf>, String> {
    let root = root.canonicalize().map_err(|_| "Project folder unavailable.")?;
    let mut dir = root.clone();
    let denied = "Use an ordinary Art/MotionSources directory inside your project.";
    for part in FOLDER.split('/') {
        dir.push(part);
        if create {
            if let Err(e) = fs::create_dir(&dir) {
                if e.kind() != ErrorKind::AlreadyExists {return Err(denied.into())}
            }
        }
        let meta = match dir.symlink_metadata() {
            Err(e) if !create && e.kind() == ErrorKind::NotFound => return Ok(None),
            value => value.map_err(|_| denied)?,
        };
        if !meta.is_dir() || !sources::regular(&meta) ||
            !dir.canonicalize().is_ok_and(|path| path.starts_with(&root)) {
            return Err(denied.into());
        }
    }
    Ok(Some(dir))
}

fn local(path: &Path, limit: usize) -> Result<Option<Vec<u8>>, String> {
    let meta = match path.symlink_metadata() {
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
        value => value.map_err(|_| "Could not check the local animation pack.")?,
    };
    if !meta.is_file() || !sources::regular(&meta) || meta.len() > limit as u64 {
        return Err("Unexpected file in Art/MotionSources. Move it aside before adding the pack.".into());
    }
    let mut bytes = Vec::new();
    fs::File::open(path).and_then(|f| f.take(limit as u64 + 1).read_to_end(&mut bytes))
        .map_err(|_| "Could not read the saved animation pack.")?;
    Ok(Some(bytes))
}

fn obtain(pack: &Pack, root: Option<&Path>) -> Result<(Vec<u8>, bool), String> {
    if let Some(root) = root {
        if let Some(dir) = folder(root, false)? {
            if let Some(bytes) = local(&dir.join(pack.stem()+".glb"), pack.bytes)? {
                pack.verify(&bytes)?;
                return Ok((bytes, true));
            }
        }
    }
    Ok((pack.fetch()?, false))
}

pub(crate) fn preview(root: Option<&Path>, id: &str) -> Result<Vec<u8>, String> {
    obtain(find(id)?, root).map(|(data, _)| data)
}

// Never replace project content, even when two callers add the same pack.
fn write_new(path: &Path, data: &[u8]) -> Result<(), String> {
    let mut file = match fs::OpenOptions::new().write(true).create_new(true).open(path) {
        Ok(file) => file,
        Err(e) if e.kind() == ErrorKind::AlreadyExists => {
            return if local(path, data.len())?.as_deref() == Some(data) {Ok(())}
            else {Err("A different file already exists in Art/MotionSources. Move it aside to continue.".into())};
        }
        Err(_) => return Err("Could not create the animation files in Art/MotionSources.".into()),
    };
    if file.write_all(data).and_then(|_| file.sync_all()).is_err() {
        drop(file);
        let _ = fs::remove_file(path);
        return Err("Could not finish writing the animation files.".into());
    }
    Ok(())
}

pub(crate) fn install(root: &Path, id: &str) -> Result<Installed, String> {
    save(root, find(id)?)
}

fn save(root: &Path, pack: &Pack) -> Result<Installed, String> {
    let (data, reused) = obtain(pack, Some(root))?;
    let dir = folder(root, true)?.ok_or("Cannot create the animation folder.")?;
    let path = pack.stem()+".glb";
    let manifest = pack.stem()+".json";
    let credits = serde_json::to_vec_pretty(pack).map_err(|_| "Cannot save animation credits.")?;
    write_new(&dir.join(&manifest), &credits)?;
    if !reused {write_new(&dir.join(&path), &data)?}
    Ok(Installed{path: format!("{FOLDER}/{path}"),manifest: format!("{FOLDER}/{manifest}"),reused})
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temporary() -> PathBuf {
        let root = std::env::temp_dir().join(format!("ugds-motion-{:x}",getrandom::u64().unwrap()));
        fs::create_dir(&root).unwrap();
        root
    }

    #[test]
    fn catalog_only_accepts_named_pinned_sources() {
        assert!(find("../outside").is_err());
        assert!(find("https://raw.githubusercontent.com/example").is_err());
        for p in catalog() {
            assert!(p.id.bytes().all(|c|c.is_ascii_lowercase()||c.is_ascii_digit()||c==b'-'));
            assert!(p.url.split('/').any(|part|part.len()==40&&part.bytes().all(|c|c.is_ascii_hexdigit())));
            assert!(p.sha256.len()==64 && p.bytes<=LIMIT);
            assert_eq!(p.credits["license"],"CC0 1.0");
            assert!(!p.credits["clips"].as_array().unwrap().is_empty());
            assert!(p.verify(b"invalid").is_err());
        }
    }

    #[test]
    fn reuses_only_identical_copies_and_preserves_edits() {
        let root = temporary();
        let mut p: Pack = serde_json::from_str::<Vec<Pack>>(CATALOG).unwrap().remove(0);
        let bytes = b"glTF\x02\0\0\0test".to_vec();
        p.sha256 = checksum(&bytes);
        p.bytes = bytes.len();
        assert!(p.verify(b"glTF\x02\0\0\0bad!").is_err());
        p.preview = Mutex::new(Some(bytes));
        let first = save(&root, &p).unwrap();
        assert!(!first.reused);
        let manifest = root.join(&first.manifest);
        assert!(fs::read_to_string(&manifest).unwrap().contains(&p.sha256));
        p.preview = Mutex::new(None);
        assert!(save(&root, &p).unwrap().reused);
        fs::write(&manifest,b"custom credits").unwrap();
        assert!(save(&root, &p).is_err());
        assert_eq!(fs::read(&manifest).unwrap(),b"custom credits");
        fs::write(root.join(&first.path),b"edited").unwrap();
        assert!(save(&root, &p).is_err());
        assert_eq!(fs::read(root.join(first.path)).unwrap(),b"edited");
        fs::remove_dir_all(root).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn refuses_linked_destinations() {
        let root = temporary();
        std::os::unix::fs::symlink(std::env::temp_dir(),root.join("Art")).unwrap();
        assert!(folder(&root,true).is_err());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    #[ignore = "Downloads the public animation packs into temporary projects"]
    fn live_motion_sources() {
        for p in catalog() {
            let root=temporary();
            let data=preview(Some(&root),&p.id).unwrap();
            assert!(!root.join("Art").exists());
            let info=install(&root,&p.id).unwrap();
            assert_eq!(crate::workspace::asset(&root,&info.path).unwrap(),data);
            assert!(install(&root,&p.id).unwrap().reused);
            let n=u32::from_le_bytes(data[12..16].try_into().unwrap()) as usize;
            let json:serde_json::Value=serde_json::from_slice(&data[20..20+n]).unwrap();
            assert!(json["skins"][0]["joints"].as_array().unwrap().len()>20);
            for field in ["images","buffers"] {
                if let Some(list)=json[field].as_array() {
                    assert!(list.iter().all(|item|item.get("uri").is_none()));
                }
            }
            for clip in p.credits["clips"].as_array().unwrap() {
                assert!(json["animations"].as_array().unwrap().iter().any(|a|a["name"]==clip["name"]));
            }
            fs::remove_dir_all(root).unwrap();
        }
    }
}
