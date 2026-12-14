//! Saving generated text into a project folder.
//!
//! The UI may ask for any path, so every write goes through
//! [`safe_relative_path`] and a canonical-root check: nothing may land
//! outside the folder the project owns.

use std::path::{Path, PathBuf};

/// Largest file the tools are allowed to save, in bytes.
pub const MAX_FILE_BYTES: usize = 256 * 1024;

/// Extensions the tools may write, compared case-insensitively.
const ALLOWED_EXTENSIONS: [&str; 9] = [
    "md", "txt", "glsl", "vert", "frag", "hlsl", "shader", "lua", "json",
];

#[derive(serde::Serialize, Clone, Debug)]
pub struct WrittenFile {
    pub path: String,
    pub bytes: usize,
    pub replaced: bool,
}

fn is_reserved_name(component: &str) -> bool {
    // Windows ignores the extension here: "CON.md" is just as reserved as "CON".
    let stem = component
        .split('.')
        .next()
        .unwrap_or("")
        .trim_end_matches(' ');
    let upper = stem.to_ascii_uppercase();
    if matches!(upper.as_str(), "CON" | "PRN" | "AUX" | "NUL") {
        return true;
    }
    let bytes = upper.as_bytes();
    bytes.len() == 4
        && (upper.starts_with("COM") || upper.starts_with("LPT"))
        && bytes[3].is_ascii_digit()
        && bytes[3] != b'0'
}

/// Validates a project-relative path and returns it as a `PathBuf`.
///
/// This function does no I/O so it can be tested on its own. Both `/` and `\`
/// count as separators. A `.` component is rejected rather than dropped: what
/// the user typed is either used as written or refused, never silently
/// rewritten.
pub fn safe_relative_path(rel: &str) -> Result<PathBuf, String> {
    if rel.contains('\0') {
        return Err("That file name contains a character that cannot be used.".into());
    }

    let trimmed = rel.trim();
    if trimmed.is_empty() {
        return Err("Enter a name for the file first.".into());
    }

    let unified = trimmed.replace('\\', "/");
    if unified.starts_with('/') {
        return Err("Use a path inside the project folder, not a full path.".into());
    }
    let raw = unified.as_bytes();
    if raw.len() >= 2 && raw[0].is_ascii_alphabetic() && raw[1] == b':' {
        return Err("Use a path inside the project folder, not a drive path like C:.".into());
    }
    if unified.chars().count() > 200 {
        return Err("That path is too long (200 characters at most).".into());
    }

    let mut parts: Vec<&str> = Vec::new();
    for part in unified.split('/') {
        if part.is_empty() {
            return Err("The path has an empty folder name in it.".into());
        }
        if part == ".." {
            return Err("The path cannot step outside the project folder.".into());
        }
        if part == "." {
            return Err("The path cannot contain a \".\" folder.".into());
        }
        if part.chars().count() > 80 {
            return Err("One of the folder or file names is longer than 80 characters.".into());
        }
        if part.ends_with('.') || part.ends_with(' ') {
            return Err("A folder or file name cannot end with a dot or a space.".into());
        }
        if part
            .chars()
            .any(|c| c.is_control() || matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*'))
        {
            return Err("A folder or file name contains a character that cannot be used ( < > : \" | ? * ).".into());
        }
        if is_reserved_name(part) {
            return Err("That name is reserved by Windows. Pick another one.".into());
        }
        parts.push(part);
    }

    let file_name = parts.last().copied().unwrap_or("");
    let extension = file_name
        .rsplit_once('.')
        .map(|(_, ext)| ext.to_ascii_lowercase())
        .unwrap_or_default();
    if !ALLOWED_EXTENSIONS.contains(&extension.as_str()) {
        return Err(
            "Save the file as one of these types: md, txt, glsl, vert, frag, hlsl, shader, lua or json."
                .into(),
        );
    }

    let mut out = PathBuf::new();
    for part in parts {
        out.push(part);
    }
    Ok(out)
}

/// Writes `contents` to `rel` inside `root`, refusing anything that would
/// escape the folder. Parent folders are created when they are missing.
pub fn write_in_project(
    root: &Path,
    rel: &str,
    contents: &str,
    overwrite: bool,
) -> Result<WrittenFile, String> {
    if !root.exists() {
        return Err("The project folder is missing. Reopen the project and try again.".into());
    }
    if !root.is_dir() {
        return Err("The project folder is not a folder any more.".into());
    }
    if contents.len() > MAX_FILE_BYTES {
        return Err("That file is too large to save (256 KB at most).".into());
    }

    let rel_path = safe_relative_path(rel)?;
    let target = root.join(&rel_path);

    let real_root = root
        .canonicalize()
        .map_err(|_| "The project folder could not be read.".to_string())?;
    let parent = target
        .parent()
        .ok_or_else(|| "The project folder could not be read.".to_string())?;

    // A symlinked subfolder could point outside the project, so an existing
    // parent is checked before anything is created.
    if parent.exists() {
        let real_parent = parent
            .canonicalize()
            .map_err(|_| "The project folder could not be read.".to_string())?;
        if !real_parent.starts_with(&real_root) {
            return Err("That file is outside the project folder.".into());
        }
    }

    std::fs::create_dir_all(parent)
        .map_err(|_| "Could not create the folders for that file.".to_string())?;
    let real_parent = parent
        .canonicalize()
        .map_err(|_| "The project folder could not be read.".to_string())?;
    if !real_parent.starts_with(&real_root) {
        return Err("That file is outside the project folder.".into());
    }

    let name = rel_path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| rel_path.display().to_string());

    let mut replaced = false;
    // A large piece is exported before dispatch. Reusing the same version
    // (including a retry after a failed turn) must preserve any edits on disk.
    if !overwrite && rel_path.parent() == Some(Path::new("Art/StudioPieces")) && name.ends_with(".json") {
        use std::io::{Read, Write};
        let verified = match std::fs::File::create_new(&target) {
            Ok(mut file) => file.write_all(contents.as_bytes()).is_ok(),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                let mut bytes = Vec::new();
                target.symlink_metadata().is_ok_and(|m| m.is_file() && crate::sources::regular(&m)
                    && m.len() == contents.len() as u64) &&
                    std::fs::File::open(&target).and_then(|f| f.take(MAX_FILE_BYTES as u64 + 1).read_to_end(&mut bytes)).is_ok() &&
                    bytes == contents.as_bytes()
            }
            Err(_) => false,
        };
        if !verified {
            return Err(format!("Cannot save {name}. Check the folder or move a different copy aside. No existing files were replaced."));
        }
        return Ok(WrittenFile { path: target.display().to_string(), bytes: contents.len(), replaced: false });
    }
    if target.exists() {
        if target.is_dir() {
            return Err("That name is already used by a folder.".into());
        }
        if !overwrite {
            return Err(format!("{name} already exists. Replace it?"));
        }
        let real_target = target
            .canonicalize()
            .map_err(|_| "That file could not be read.".to_string())?;
        if !real_target.starts_with(&real_root) {
            return Err("That file is outside the project folder.".into());
        }
        replaced = true;
    }

    std::fs::write(&target, contents).map_err(|_| {
        "Could not write that file. Close it in other programs and try again.".to_string()
    })?;

    Ok(WrittenFile {
        path: target.display().to_string(),
        bytes: contents.len(),
        replaced,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    /// A throwaway folder under the system temp directory, removed on drop.
    struct TempDir(PathBuf);

    impl TempDir {
        fn new(name: &str) -> Self {
            let nanos = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0);
            let dir = std::env::temp_dir().join(format!("ugds-files-{name}-{nanos}"));
            std::fs::create_dir_all(&dir).expect("temp dir");
            TempDir(dir)
        }

        fn path(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn nested_path_is_accepted_both_ways() {
        assert_eq!(
            safe_relative_path("src/shaders/water.frag").unwrap(),
            PathBuf::from("src").join("shaders").join("water.frag")
        );
        assert_eq!(
            safe_relative_path("src\\shaders\\water.FRAG").unwrap(),
            PathBuf::from("src").join("shaders").join("water.FRAG")
        );
        assert_eq!(safe_relative_path("  notes.md  ").unwrap(), PathBuf::from("notes.md"));
    }

    #[test]
    fn traversal_is_rejected_in_every_position() {
        for bad in [
            "../notes.md",
            "a/../../notes.md",
            "a/..",
            "a/../b.md",
            "..\\notes.md",
            "src/../../notes.md",
            "..",
        ] {
            assert!(safe_relative_path(bad).is_err(), "accepted {bad}");
        }
    }

    #[test]
    fn absolute_drive_and_unc_paths_are_rejected() {
        for bad in [
            "/etc/notes.md",
            "C:notes.md",
            "C:\\Projects\\notes.md",
            "\\\\server\\share\\notes.md",
            "\\\\?\\C:\\notes.md",
            "\\notes.md",
        ] {
            assert!(safe_relative_path(bad).is_err(), "accepted {bad}");
        }
    }

    #[test]
    fn reserved_device_names_are_rejected() {
        for bad in [
            "CON.md", "con.txt", "Nul.json", "aux.glsl", "PRN.lua", "COM1.md", "com9.txt",
            "LPT1.shader", "lpt9.hlsl",
        ] {
            assert!(safe_relative_path(bad).is_err(), "accepted {bad}");
        }
        assert!(safe_relative_path("console.md").is_ok());
        assert!(safe_relative_path("com0.md").is_ok());
    }

    #[test]
    fn disallowed_extension_is_rejected() {
        let err = safe_relative_path("tool.exe").unwrap_err();
        assert!(err.contains("md"), "message should list allowed types: {err}");
        assert!(safe_relative_path("noextension").is_err());
    }

    #[test]
    fn over_long_component_is_rejected() {
        // The 80-character limit covers the extension as well.
        let long = format!("{}.md", "a".repeat(78));
        assert!(safe_relative_path(&long).is_err());
        let ok = format!("{}.md", "a".repeat(77));
        assert!(safe_relative_path(&ok).is_ok());
    }

    #[test]
    fn bad_characters_and_trailing_dots_are_rejected() {
        for bad in [
            "a<b.md",
            "a>b.md",
            "a:b.md",
            "a\"b.md",
            "a|b.md",
            "a?b.md",
            "a*b.md",
            "dir./notes.md",
            "dir /notes.md",
            "notes. ",
        ] {
            assert!(safe_relative_path(bad).is_err(), "accepted {bad}");
        }
        assert!(safe_relative_path("my notes.md").is_ok());
        assert!(safe_relative_path("dir//notes.md").is_err());
        assert!(safe_relative_path("").is_err());
        assert!(safe_relative_path("   ").is_err());
        assert!(safe_relative_path("./notes.md").is_err());
        assert!(safe_relative_path("notes.md\0").is_err());
    }

    #[test]
    fn write_into_missing_root_fails() {
        let tmp = TempDir::new("missing-root");
        let missing = tmp.path().join("does-not-exist");
        assert!(write_in_project(&missing, "notes.md", "hi", false).is_err());
    }

    #[test]
    fn parent_directories_are_created() {
        let tmp = TempDir::new("create-parents");
        let written = write_in_project(tmp.path(), "shaders/water.frag", "void main() {}", false)
            .expect("write should succeed");
        let expected = tmp.path().join("shaders").join("water.frag");
        assert_eq!(
            std::fs::read_to_string(&expected).unwrap(),
            "void main() {}"
        );
        assert_eq!(written.bytes, "void main() {}".len());
        assert!(!written.replaced);
        assert_eq!(written.path, expected.display().to_string());
    }

    #[test]
    fn piece_exports_reuse_identical_versions_and_protect_edits() {
        let tmp = TempDir::new("piece-versions");
        let rel = "Art/StudioPieces/halo-327a29ba-v2.json";
        let original = r#"{"name":"Halo"}"#;
        write_in_project(tmp.path(), rel, original, false).unwrap();
        assert!(!write_in_project(tmp.path(), rel, original, false).unwrap().replaced);
        assert!(write_in_project(tmp.path(), rel, r#"{"name":"Haze"}"#, false).is_err());
        assert_eq!(std::fs::read_to_string(tmp.path().join(rel)).unwrap(), original);
    }

    #[test]
    fn existing_file_is_not_replaced_without_overwrite() {
        let tmp = TempDir::new("no-overwrite");
        write_in_project(tmp.path(), "notes.md", "one", false).unwrap();
        let err = write_in_project(tmp.path(), "notes.md", "two", false).unwrap_err();
        assert!(err.contains("already exists"), "unexpected message: {err}");
        assert_eq!(
            std::fs::read_to_string(tmp.path().join("notes.md")).unwrap(),
            "one"
        );
    }

    #[test]
    fn overwrite_replaces_the_file() {
        let tmp = TempDir::new("overwrite");
        write_in_project(tmp.path(), "notes.md", "one", false).unwrap();
        let written = write_in_project(tmp.path(), "notes.md", "two!", true).unwrap();
        assert!(written.replaced);
        assert_eq!(written.bytes, 4);
        assert_eq!(
            std::fs::read_to_string(tmp.path().join("notes.md")).unwrap(),
            "two!"
        );
    }

    #[test]
    fn oversized_contents_are_rejected() {
        let tmp = TempDir::new("size-cap");
        let big = "a".repeat(MAX_FILE_BYTES + 1);
        let err = write_in_project(tmp.path(), "notes.md", &big, false).unwrap_err();
        assert!(err.contains("256"), "unexpected message: {err}");
        assert!(!tmp.path().join("notes.md").exists());

        let limit = "a".repeat(MAX_FILE_BYTES);
        assert!(write_in_project(tmp.path(), "notes.md", &limit, false).is_ok());
    }

    #[test]
    fn directory_target_is_refused() {
        let tmp = TempDir::new("dir-target");
        std::fs::create_dir_all(tmp.path().join("notes.md")).unwrap();
        assert!(write_in_project(tmp.path(), "notes.md", "x", true).is_err());
    }

    #[test]
    fn traversal_never_writes_outside_the_root() {
        let tmp = TempDir::new("escape");
        assert!(write_in_project(tmp.path(), "../escape.md", "x", true).is_err());
        assert!(!tmp.path().parent().unwrap().join("escape.md").exists());
    }
}
