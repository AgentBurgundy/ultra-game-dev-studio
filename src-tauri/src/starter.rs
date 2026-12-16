//! Offline prototype assets. The webview supplies only IDs, never bytes or paths.
use crate::{sources, store::Store};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    io::{ErrorKind, Read, Write},
    path::{Path, PathBuf},
    sync::Mutex,
};

const FOLDER: &str = "Art/Prototype";
const CATALOG: &str = include_str!("../../ui/src/starterPacks.json");
const WORLD_KIT_LICENSE: &[u8] = include_bytes!("../../ui/public/world-kit/LICENSE-ASSETS");
const ROBOT: &str = "studio-robot/robot.glb";

#[derive(Deserialize, Serialize)]
struct Catalog {
    source: String,
    license: String,
    packs: Vec<Pack>,
}

#[derive(Deserialize, Serialize)]
struct Pack {
    id: String,
    name: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    source: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    license: String,
    description: String,
    tags: Vec<String>,
    files: Vec<String>,
    skeleton: String,
    joints: Vec<String>,
    clips: Vec<String>,
}

#[derive(Serialize)]
pub(crate) struct Installed {
    paths: Vec<String>,
    manifest: String,
}

pub(crate) fn pack_ids() -> Vec<String> {
    let catalog: Catalog = serde_json::from_str(CATALOG).expect("invalid bundled prototype catalog");
    catalog.packs.into_iter().map(|p| p.id).collect()
}

// Use the very same GLBs as the preview, even when running offline or packaged.
macro_rules! bundled {
    ($($file:literal),+ $(,)?) => {
        fn asset(file: &str) -> Result<&'static [u8], String> {
            match file {
                ROBOT => Ok(include_bytes!("../../ui/public/studio-robot/robot.glb")),
                $($file => Ok(include_bytes!(concat!("../../ui/public/world-kit/", $file))),)+
                _ => Err("Missing prototype model in the bundled catalog.".into()),
            }
        }
    };
}

bundled!(
    "figures/figure_vanguard_light.glb",
    "figures/figure_anims_humanoid.glb",
    "creatures/slime_bog_a.glb",
    "props/stall_frame_a.glb",
    "props/stall_cloth_red_a.glb",
    "props/stall_goods_produce_a.glb",
    "props/cart_a.glb",
    "props/crate_a.glb",
    "props/barrel_a.glb",
    "props/fountain_a.glb",
    "props/bench_free_a.glb",
    "props/lamppost_a.glb",
    "ground/cobble_tile_a.glb",
    "props/well_base_a.glb",
    "props/well_frame_a.glb",
    "props/well_bucket_a.glb",
    "props/well_cover_a.glb",
    "vegetation/tree_birch_a.glb",
    "vegetation/tree_birch_a_spring.glb",
    "vegetation/tree_birch_a_autumn.glb",
    "vegetation/tree_birch_a_winter.glb",
    "vegetation/bush_round_a.glb",
    "vegetation/rock_a.glb",
    "ground/path_tile_a.glb",
    "lines/fence_post_a.glb",
    "lines/fence_span_a.glb",
);

fn folder(root: &Path) -> Result<PathBuf, String> {
    let denied = "Use a regular Art/Prototype folder inside an existing project.";
    if !root.is_absolute() || root.parent().is_none()
        || !root.symlink_metadata().is_ok_and(|m| m.is_dir() && sources::regular(&m))
    {
        return Err(denied.into());
    }
    let root = root.canonicalize().map_err(|_| denied)?;
    let mut dir = root.clone();
    for part in FOLDER.split('/') {
        dir.push(part);
        if let Err(e) = fs::create_dir(&dir) {
            if e.kind() != ErrorKind::AlreadyExists {
                return Err(denied.into());
            }
        }
        let meta = dir.symlink_metadata().map_err(|_| denied)?;
        if !meta.is_dir() || !sources::regular(&meta)
            || !dir.canonicalize().is_ok_and(|path| path.starts_with(&root))
        {
            return Err(denied.into());
        }
    }
    Ok(dir)
}

// Preflight the entire selection, including license and manifest. Existing
// identical files can be shared by overlapping selections or retried builds.
fn save(dir: &Path, files: Vec<(String, &[u8])>) -> Result<(), String> {
    let mut missing = Vec::new();
    for (name, data) in files {
        let path = dir.join(&name);
        let meta = match path.symlink_metadata() {
            Err(e) if e.kind() == ErrorKind::NotFound => {
                missing.push((path, data));
                continue;
            }
            result => result.map_err(|_| format!("Cannot check {FOLDER}/{name}."))?,
        };
        let mut bytes = Vec::new();
        if !meta.is_file() || !sources::regular(&meta) || meta.len() != data.len() as u64
            || fs::File::open(&path)
                .and_then(|f| f.take(meta.len() + 1).read_to_end(&mut bytes))
                .is_err()
            || bytes != data
        {
            return Err(format!("Move the conflicting {FOLDER}/{name} aside first. Your files are unchanged."));
        }
    }

    let mut created = Vec::new();
    for (path, data) in missing {
        let write = fs::File::create_new(&path).and_then(|mut f| {
            created.push(path);
            f.write_all(data)?;
            f.sync_all()
        });
        if write.is_err() {
            let mut message = format!("Could not save all prototype assets in {FOLDER}.");
            for path in created {
                if fs::remove_file(&path).is_err() {
                    message.push_str(&format!(" Check {}.", path.display()));
                }
            }
            return Err(message);
        }
    }
    Ok(())
}

fn install(root: &Path, ids: &[String]) -> Result<Installed, String> {
    let mut catalog: Catalog = serde_json::from_str(CATALOG).map_err(|e| e.to_string())?;
    catalog.packs.retain(|p| ids.contains(&p.id));
    if ids.is_empty() || ids.len() != catalog.packs.len() {
        return Err("Choose one or more distinct packs from the bundled prototype library.".into());
    }
    let mut names: Vec<_> = catalog.packs.iter().map(|p| p.id.as_str()).collect();
    names.sort_unstable();
    let manifest = format!("{}.json", names.join("-"));
    let mut paths = Vec::new();
    let mut files = Vec::new();
    let world_kit = catalog.packs.iter().any(|p| p.license == "CC0-1.0");
    let world_only = catalog.packs.iter().all(|p| p.license == "CC0-1.0");
    if world_kit {
        files.push(("LICENSE-ASSETS.txt".to_string(), WORLD_KIT_LICENSE));
    }
    // With mixed sources the header points to the individual packs. Never
    // assign the World Kit dedication to Studio's own sample character.
    let first = &catalog.packs[0];
    if catalog.packs.iter().all(|p| p.source == first.source && p.license == first.license) {
        catalog.source = first.source.clone();
        catalog.license = first.license.clone();
    }
    for pack in &mut catalog.packs {
        // Keep existing World Kit-only manifests byte-identical on reinstall.
        if world_only {
            pack.source.clear();
            pack.license.clear();
        }
        for file in &mut pack.files {
            let data = asset(file)?;
            let basename = file.rsplit('/').next().unwrap().to_owned();
            *file = format!("{FOLDER}/{basename}");
            paths.push(file.clone());
            files.push((basename, data));
        }
    }
    let metadata = serde_json::to_vec_pretty(&catalog).map_err(|e| e.to_string())?;
    files.push((manifest.clone(), &metadata));

    // Serialize overlapping installs so rollback never removes a file another
    // install has already adopted. Publish the manifest last.
    static INSTALL: Mutex<()> = Mutex::new(());
    let _guard = INSTALL.lock().map_err(|_| "Prototype installer unavailable.")?;
    save(&folder(root)?, files)?;
    Ok(Installed { paths, manifest: format!("{FOLDER}/{manifest}") })
}

#[tauri::command]
pub(crate) async fn install_starters(
    store: tauri::State<'_, Store>,
    project_id: i64,
    pack_ids: Vec<String>,
) -> Result<Installed, String> {
    let root = store.project(project_id)?.path;
    tauri::async_runtime::spawn_blocking(move || install(Path::new(&root), &pack_ids))
        .await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;
    use std::collections::HashSet;

    fn project() -> PathBuf {
        let root = std::env::temp_dir().join(format!("ugds-starters-{:x}", getrandom::u64().unwrap()));
        fs::create_dir(&root).unwrap();
        root
    }

    #[test]
    fn catalog_matches_the_licensed_models_and_clips() {
        let kit: Value = serde_json::from_str(include_str!("../../ui/public/world-kit/kit.json")).unwrap();
        let catalog: Catalog = serde_json::from_str(CATALOG).unwrap();
        assert_eq!(kit["license"], "CC0-1.0");
        let mut ids = HashSet::new();
        let mut files = HashSet::new();
        for p in catalog.packs {
            assert!(p.id.bytes().all(|c| c.is_ascii_lowercase()) && ids.insert(p.id));
            let mut clips = Vec::new();
            for file in p.files {
                let stem = Path::new(&file).file_stem().unwrap().to_str().unwrap();
                assert!(files.insert(stem.to_ascii_lowercase()));
                if file == ROBOT {
                    assert_eq!(p.source, "Ultra Studio · sample character");
                    assert_eq!(p.license, "Studio sample");
                } else {
                    assert_eq!(kit["source"], p.source);
                    assert_eq!(kit["license"], p.license);
                    let piece = &kit["pieces"][stem];
                    assert_eq!(piece["file"], file);
                    assert_eq!(piece["skeleton"].as_str().unwrap_or(""), p.skeleton);
                }
                let glb = crate::world::check_glb(asset(&file).unwrap()).unwrap();
                if !p.skeleton.is_empty() {
                    let joints: Vec<_> = glb["skins"][0]["joints"].as_array().unwrap().iter()
                        .map(|j| glb["nodes"][j.as_u64().unwrap() as usize]["name"].as_str().unwrap())
                        .collect();
                    assert_eq!(joints, p.joints);
                }
                if let Some(animations) = glb["animations"].as_array() {
                    for clip in animations {
                        let channels = clip["channels"].as_array().unwrap();
                        assert!(!channels.is_empty());
                        for channel in channels {
                            let target = channel["target"]["node"].as_u64().unwrap() as usize;
                            let node = glb["nodes"][target]["name"].as_str().unwrap();
                            assert!(p.joints.iter().any(|joint| joint == node));
                        }
                        clips.push(clip["name"].as_str().unwrap().to_owned());
                    }
                }
            }
            assert_eq!(clips, p.clips);
        }
    }

    #[test]
    fn installs_only_the_selection_and_reuses_it_without_overwriting() {
        let root = project();
        for ids in [vec![], vec!["adventurer".into(), "../nature".into()], vec!["creature".into(); 2]] {
            assert!(install(&root, &ids).is_err());
        }
        assert!(!root.join("Art").exists());
        let result = install(&root, &["creature".into(), "adventurer".into()]).unwrap();
        assert_eq!(result.manifest, "Art/Prototype/adventurer-creature.json");
        assert_eq!(result.paths.len(), 3);
        let manifest = root.join(&result.manifest);
        let catalog: Catalog = serde_json::from_slice(&fs::read(&manifest).unwrap()).unwrap();
        assert_eq!(catalog.packs.len(), 2);
        let files: Vec<_> = catalog.packs.into_iter().flat_map(|p| p.files).collect();
        assert_eq!(files, result.paths);
        let hero = crate::workspace::asset(&root, &result.paths[0]).unwrap();
        assert_eq!(hero, asset("figures/figure_vanguard_light.glb").unwrap());
        assert_eq!(catalog.license, "CC0-1.0");
        assert_eq!(fs::read(root.join(FOLDER).join("LICENSE-ASSETS.txt")).unwrap(), WORLD_KIT_LICENSE);
        let again = install(&root, &["adventurer".into(), "creature".into()]).unwrap();
        assert_eq!(again.paths, result.paths);
        assert_eq!(again.manifest, result.manifest);
        assert_eq!(root.join(FOLDER).read_dir().unwrap().count(), 5);
        fs::write(&manifest, b"edited").unwrap();
        fs::remove_file(root.join(&result.paths[0])).unwrap();
        assert!(install(&root, &["adventurer".into(), "creature".into()]).is_err());
        assert!(!root.join(&result.paths[0]).exists());
        assert_eq!(fs::read(&manifest).unwrap(), b"edited");
        fs::remove_dir_all(&root).unwrap();
        assert!(install(&root, &["market".into()]).is_err());
        assert!(!root.exists());
    }

    #[test]
    fn robot_and_world_kit_keep_their_own_attribution() {
        let root = project();
        let license = root.join(FOLDER).join("LICENSE-ASSETS.txt");
        let robot = install(&root, &["robot".into()]).unwrap();
        assert_eq!(robot.paths, ["Art/Prototype/robot.glb"]);
        assert_eq!(crate::workspace::asset(&root, &robot.paths[0]).unwrap(), asset(ROBOT).unwrap());
        assert!(!license.exists());
        let sample = fs::read_to_string(root.join(&robot.manifest)).unwrap();
        assert!(!sample.contains("CC0") && !sample.contains("world-kit"));
        let catalog: Catalog = serde_json::from_str(&sample).unwrap();
        assert_eq!(catalog.source, "Ultra Studio · sample character");
        assert_eq!(catalog.license, "Studio sample");

        let mixed = install(&root, &["robot".into(), "adventurer".into()]).unwrap();
        assert_eq!(fs::read(license).unwrap(), WORLD_KIT_LICENSE);
        assert_eq!(fs::read_to_string(root.join(robot.manifest)).unwrap(), sample);
        let manifest = fs::read(root.join(mixed.manifest)).unwrap();
        let catalog: Catalog = serde_json::from_slice(&manifest).unwrap();
        assert_ne!(catalog.license, "CC0-1.0");
        assert_eq!(catalog.packs.len(), 2);
        for pack in catalog.packs {
            if pack.id == "robot" {
                assert_eq!(pack.source, "Ultra Studio · sample character");
                assert_eq!(pack.license, "Studio sample");
            } else {
                assert_eq!(pack.source, "https://github.com/iamnbutler/world-kit");
                assert_eq!(pack.license, "CC0-1.0");
            }
        }
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn rolls_back_new_files_on_a_late_creation_failure() {
        let root = project();
        // A destination appearing between preflight and create_new must fail.
        let files = vec![("same".to_owned(), &b"a"[..]), ("same".to_owned(), &b"b"[..])];
        assert!(save(&root, files).is_err());
        assert!(!root.join("same").exists());
        fs::remove_dir_all(root).unwrap();
    }

    #[cfg(any(unix, windows))]
    #[test]
    fn rejects_linked_output() {
        #[cfg(unix)]
        use std::os::unix::fs::symlink as link;
        #[cfg(windows)]
        use std::os::windows::fs::symlink_dir as link;
        let root = project();
        let outside = project();
        match link(&outside, root.join("Art")) {
            Ok(()) => {
                assert!(install(&root, &["nature".into()]).is_err());
                assert!(!outside.join("Prototype").exists());
            }
            #[cfg(windows)]
            Err(e) if e.raw_os_error()==Some(1314) => {}, // No symlink privilege
            Err(e) => panic!("{e}"),
        }
        fs::remove_dir_all(root).unwrap();
        fs::remove_dir_all(outside).unwrap();
    }
}
