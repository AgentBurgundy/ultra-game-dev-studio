//! Lightweight polling for game previews. Never index the project, execute
//! scripts, or decode a full image just to find the newest available frame.
use super::{kind, Entry};
use crate::sources;
use std::{
    fs::OpenOptions,
    io::Read,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

const FOLDERS: [&str; 5] = [
    "Playtests/Captures",
    "Playtest/Captures",
    "Screenshots",
    "Screenshot",
    "Saved/Screenshots",
];
const MAX_BYTES: u64 = 25 * 1024 * 1024;

// Recheck each directory component before enumerating, including the parent
// of a nested engine folder. A junction can otherwise bypass a leaf check.
fn directory(root: &Path, rel: &str) -> Option<PathBuf> {
    let mut path = root.to_owned();
    for part in rel.split('/') {
        path.push(part);
        let meta = path.symlink_metadata().ok()?;
        if !meta.is_dir() || !sources::regular(&meta) { return None; }
    }
    Some(path)
}

type Candidate = (SystemTime, String);

fn collect(root: &Path, folder: &str, nested: bool, files: &mut Vec<Candidate>) {
    let Some(dir) = directory(root, folder) else { return };
    let Ok(entries) = dir.read_dir() else { return };
    let mut children = Vec::new();
    for item in entries.take(if nested { 96 } else { 256 }).flatten() {
        let Ok(name) = item.file_name().into_string() else { continue };
        if !sources::eligible(&name) || name.chars().any(char::is_control) { continue; }
        // DirEntry::metadata does not follow symbolic links. On Windows it
        // also reuses the metadata already returned by directory enumeration.
        let Ok(meta) = item.metadata() else { continue };
        if !sources::regular(&meta) { continue; }
        let Ok(at) = meta.modified() else { continue };
        if !nested && meta.is_dir() {
            children.push((at, format!("{folder}/{name}")));
        } else if meta.is_file() && (1..=MAX_BYTES).contains(&meta.len())
            && kind(Path::new(&name)) == Some("Image") {
            files.push((at, format!("{folder}/{name}")));
        }
    }
    // Studio puts frames under task-N and Unreal under a platform name.
    // Each folder gets its own budget so one large run cannot starve others.
    children.sort_unstable();
    for (_, child) in children.into_iter().rev().take(4) {
        collect(root, &child, true, files);
    }
}

fn readable(root: &Path, (at, rel): Candidate) -> Option<Entry> {
    let path = sources::resolve(root, &rel).ok()?;
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        options.custom_flags(0x0020_0000); // FILE_FLAG_OPEN_REPARSE_POINT
    }
    let mut file = options.open(&path).ok()?;
    let meta = file.metadata().ok()?;
    if !meta.is_file() || !sources::regular(&meta) || !(1..=MAX_BYTES).contains(&meta.len())
        || meta.modified().ok()? != at { return None; }

    // A file may still be opening or being replaced. Read just the signature
    // here. Only the selected frame will be fully read via workspace::asset.
    let mut header = [0u8; 12];
    file.read_exact(&mut header).ok()?;
    match path.extension()?.to_str()?.to_ascii_lowercase().as_str() {
        "png" if header.starts_with(b"\x89PNG\r\n\x1a\n") => (),
        "jpg" | "jpeg" if header.starts_with(b"\xff\xd8\xff") => (),
        "webp" if header.starts_with(b"RIFF") && &header[8..] == b"WEBP" => (),
        _ => return None,
    }
    Some(Entry {
        path: rel, bytes: meta.len(), modified: at.duration_since(UNIX_EPOCH).ok().map(|t| t.as_secs()),
        kind: "Image", links: vec![], test_declaration: None,
    })
}

pub fn latest_game_frame(root: &Path) -> Result<Option<Entry>, String> {
    if !root.is_absolute() || root.parent().is_none()
        || !root.symlink_metadata().is_ok_and(|m| m.is_dir() && sources::regular(&m)) {
        return Err("Choose an ordinary project folder to preview game frames.".into());
    }
    let root = root.canonicalize().map_err(|_| "Project folder unavailable.")?;
    let mut files = Vec::new();
    for folder in FOLDERS {
        collect(&root, folder, false, &mut files);
    }
    // Sort before truncating the timestamp to the normal Entry wire format.
    // Opening only a few candidates keeps bad files from turning a poll into
    // a full scan of every capture's contents.
    files.sort_unstable();
    Ok(files.into_iter().rev().take(12).find_map(|file| readable(&root, file)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs::{self, File}, time::Duration};

    struct Project(PathBuf);
    impl Project {
        fn new() -> Self {
            let root = std::env::temp_dir().join(format!("ugds-frame-{:x}", getrandom::u64().unwrap()));
            fs::create_dir(&root).unwrap();
            Self(root)
        }

        fn write(&self, rel: &str, content: &[u8], millis: u64) -> PathBuf {
            let path = self.0.join(rel);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(&path, content).unwrap();
            let file = File::options().write(true).open(&path).unwrap();
            file.set_modified(UNIX_EPOCH + Duration::from_millis(1_700_000_000_000 + millis)).unwrap();
            path
        }

        fn latest(&self) -> Option<Entry> {
            latest_game_frame(&self.0).unwrap()
        }
    }
    impl Drop for Project {
        fn drop(&mut self) { let _ = fs::remove_dir_all(&self.0); }
    }

    fn png() -> Vec<u8> {
        let mut bytes = vec![];
        png::Encoder::new(&mut bytes, 1, 1).write_header().unwrap()
            .write_image_data(&[42]).unwrap();
        bytes
    }

    #[test]
    fn newest_frame_across_engines_is_a_readable_project_asset() {
        let game = Project::new();
        assert!(game.latest().is_none());
        for (i, (rel, data)) in [
            ("Screenshots/old.jpg", &b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01"[..]),
            ("Screenshot/snapshot.WEBP", &b"RIFF\x08\0\0\0WEBPVP8 "[..]),
            ("Saved/Screenshots/WindowsEditor/shot.PNG", &png()[..]),
            ("Playtest/Captures/frame.jpeg", &b"\xff\xd8\xff\xe1\x00\x10Exif\x00\x00"[..]),
            ("Playtests/Captures/task-17/latest.png", &png()[..]),
        ].into_iter().enumerate() {
            game.write(rel, data, 100 * i as u64);
            let entry = game.latest().unwrap();
            assert_eq!(entry.path, rel);
            assert_eq!(entry.modified, Some(1_700_000_000));
            assert_eq!(entry.kind, "Image");
            assert_eq!(entry.bytes, data.len() as u64);
            assert_eq!(crate::workspace::asset(&game.0, &entry.path).unwrap(), data);
        }
    }

    #[test]
    fn ignores_unrelated_images_and_falls_back_during_a_write() {
        let game = Project::new();
        let bytes = png();
        for rel in ["image.png", "Art/Concept.png", "Saved/Captures/a.png",
            "Playtests/Captures/task-4/extra/deep.png", "Screenshot/.private.png",
            "Screenshots/node_modules/hidden.png", "Screenshots/ignored.gif",
            "Screenshots/mismatch.jpg", "Screenshots/tmp.png.part"] {
            game.write(rel, &bytes, 2000);
        }
        game.write("Screenshots/empty.png", &[], 2000);
        game.write("Screenshots/partial.png", &bytes[..7], 2000);
        game.write("Screenshots/broken.png", b"<svg>bad!</svg>", 2000);
        let big = game.write("Screenshots/oversize.png", &bytes, 2000);
        File::options().write(true).open(big).unwrap().set_len(MAX_BYTES + 1).unwrap();
        assert!(game.latest().is_none());
        game.write("Screenshots/previous.png", &bytes, 1000);
        assert_eq!(game.latest().unwrap().path, "Screenshots/previous.png");
        game.write("Screenshots/partial.png", &bytes, 3000);
        assert_eq!(game.latest().unwrap().path, "Screenshots/partial.png");
        assert!(latest_game_frame(Path::new(".")).is_err());
        assert!(latest_game_frame(&game.0.join("Screenshots/partial.png")).is_err());
    }

    #[test]
    fn no_links_in_root_capture_folders_or_files() {
        #[cfg(unix)]
        use std::os::unix::fs::{symlink as link_dir, symlink as link_file};
        #[cfg(windows)]
        use std::os::windows::fs::{symlink_dir as link_dir, symlink_file as link_file};
        let game = Project::new();
        let other = Project::new();
        let external = other.write("Captures/external.png", &png(), 0);
        let first = link_dir(&other.0, game.0.join("Playtests"));
        // Creating symlinks can require Developer Mode on Windows.
        #[cfg(windows)]
        if first.as_ref().is_err_and(|e| e.raw_os_error() == Some(1314)) { return; }
        first.unwrap();
        fs::create_dir(game.0.join("Screenshots")).unwrap();
        link_dir(other.0.join("Captures"), game.0.join("Screenshots/run")).unwrap();
        link_file(&external, game.0.join("Screenshots/alias.png")).unwrap();
        assert!(game.latest().is_none());
        assert!(latest_game_frame(&game.0.join("Playtests")).is_err());
    }
}
