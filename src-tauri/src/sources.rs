//! Read-only source browser. Never follow junctions or scan generated dependencies.
use std::{fs, io::Read, path::Path};
use crate::files::MAX_FILE_BYTES;

pub(crate) fn eligible(name: &str) -> bool {
    !name.starts_with('.') && !name.ends_with([' ', '.']) && !name.contains([':', '/', '\\'])
        && !matches!(name.to_ascii_lowercase().as_str(), "node_modules"|"target"|"library"|"temp"|"obj"|"bin"|"dist"|"build"|"builds"|"vendor"|"logs"|"packagescache"|"intermediate"|"deriveddatacache"|"binaries")
}

pub(crate) fn source(path: &Path) -> bool {
    matches!(path.extension().and_then(|s|s.to_str()).unwrap_or("").to_ascii_lowercase().as_str(),
        "lua"|"luau"|"gd"|"cs"|"js"|"jsx"|"ts"|"tsx"|"mjs"|"glsl"|"vert"|"frag"|"shader"|"hlsl"|"wgsl"|"rs"|"h"|"cpp"|"ush"|"usf")
}

// Only the two project-relative handoffs produced by the scene team are
// readable as JSON. Never allow arbitrary project configuration or credentials.
pub(crate) fn cinematic_document(path: &Path) -> bool {
    let Some(name) = path.to_str() else { return false };
    let clean = name.replace('\\', "/");
    let mut parts = clean.split('/');
    matches!(parts.next(), Some("Cinematics"))
        && parts.next().and_then(|p| p.strip_prefix("plan-"))
            .is_some_and(|id| !id.is_empty() && id.bytes().all(|b| b.is_ascii_digit()))
        && matches!((parts.next(), parts.next(), parts.next()),
            (Some("Script"), Some("script.json"), None) |
            (Some("Direction"), Some("shots.json"), None))
}

// The web entry point and stylesheets are displayable as plain text.
// Keep the patch application allowlist (source) separate.
pub(crate) fn preview_text(path: &Path) -> bool {
    source(path) || cinematic_document(path) || matches!(path.extension().and_then(|s|s.to_str()).unwrap_or("").to_ascii_lowercase().as_str(),
        "html" | "css")
}

pub(crate) fn regular(meta: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if meta.file_attributes() & 0x400 != 0 { return false; }
    }
    !meta.is_symlink()
}

pub fn list(root: &Path) -> Result<Vec<String>,String> {
    Ok(scan(root)?.0.into_iter().filter(|(p,n,_)|preview_text(Path::new(p)) && *n<=MAX_FILE_BYTES as u64)
        .map(|(p,_,_)|p).take(1000).collect())
}
pub fn scan(root:&Path) -> Result<(Vec<(String,u64,Option<u64>)>,bool),String> {
    scan_with(root,crate::workspace::kind)
}
pub(crate) fn scan_with(root:&Path,classify:fn(&Path)->Option<&'static str>) -> Result<(Vec<(String,u64,Option<u64>)>,bool),String> {
    let mut dirs = std::collections::VecDeque::from([(root.to_owned(),0)]);
    let mut files = Vec::new();
    let mut budget = 30000;
    let mut truncated = false;
    'scan: while let Some((dir,depth)) = dirs.pop_front() {
        let entries = match dir.read_dir() {
            Ok(e)=>e,
            Err(_) if depth==0=>return Err("Project folder unavailable.".into()),
            Err(_)=>{truncated=true;continue},
        };
        for entry in entries.flatten() {
            if budget==0 || files.len()>=6000 {truncated=true;break 'scan;}
            budget-=1;
            let name=entry.file_name();
            if !name.to_str().is_some_and(eligible) {continue;}
            let path=entry.path();
            let Ok(meta)=path.symlink_metadata() else {continue};
            if !regular(&meta) {continue;}
            if depth==0 && name.eq_ignore_ascii_case("StudioInputs") {continue;}
            if meta.is_dir() && depth>=14 {truncated=true;continue;}
            if meta.is_dir() {
                dirs.push_back((path,depth+1));
            } else if meta.is_file() {
                if let Ok(rel)=path.strip_prefix(root) {
                    if classify(rel).is_none() {continue;}
                    let modified=meta.modified().ok().and_then(|t|t.duration_since(std::time::UNIX_EPOCH).ok()).map(|t|t.as_secs());
                    files.push((rel.to_string_lossy().replace('\\',"/"),meta.len(),modified));
                }
            }
        }
    }
    files.sort();
    Ok((files,truncated))
}

pub fn resolve(root:&Path, rel:&str) -> Result<std::path::PathBuf,String> {
    let denied="Choose a source file inside this project.";
    let root=root.canonicalize().map_err(|_|denied)?;
    let mut path=root.clone();
    if rel.len()>4096 {return Err(denied.into());}
    for part in rel.split('/') {
        if part.is_empty() || !eligible(part) {return Err(denied.into());}
        path.push(part);
        if !regular(&path.symlink_metadata().map_err(|_|denied)?) {return Err(denied.into());}
    }
    let path=path.canonicalize().map_err(|_|denied)?;
    if !path.starts_with(root) || !path.is_file() {return Err(denied.into());}
    Ok(path)
}
pub fn read(root:&Path, rel:&str) -> Result<String,String> {
    let denied="Choose a source file inside this project.";
    if !preview_text(Path::new(rel)) {return Err(denied.into());}
    let path=resolve(root,rel)?;
    let mut text=String::new();
    fs::File::open(path).map_err(|_|denied)?.take(MAX_FILE_BYTES as u64+1)
        .read_to_string(&mut text).map_err(|_|"Cannot read file as UTF-8.")?;
    if text.len()>MAX_FILE_BYTES || text.contains('\0') {return Err("Choose a text file up to 256 KB.".into());}
    Ok(text)
}

#[test]
fn cinematic_handoffs_are_read_only_and_scoped() {
    let root=std::env::temp_dir().join(format!("studio-boards-{}",std::process::id()));
    let dir=root.join("Cinematics/plan-7/Direction");
    fs::create_dir_all(&dir).unwrap();
    fs::write(dir.join("shots.json"),"[]").unwrap();
    fs::write(dir.join("other.json"),"{}").unwrap();
    let rel="Cinematics/plan-7/Direction/shots.json";
    assert_eq!(list(&root).unwrap(),vec![rel]);
    assert_eq!(read(&root,rel).unwrap(),"[]");
    assert!(!source(Path::new(rel)));
    assert!(preview_text(Path::new("Cinematics/plan-2/Script/script.json")));
    for p in ["Cinematics/plan-7/Direction/other.json","settings.json","Cinematics/plan-x/Direction/shots.json","Cinematics/plan-7/../shots.json"] {
        assert!(!preview_text(Path::new(p)));
        assert!(read(&root,p).is_err());
    }
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn web_preview_does_not_expand_patch_types() {
    let root=std::env::temp_dir().join(format!("studio-web-text-{}",std::process::id()));
    fs::create_dir_all(&root).unwrap();
    for file in ["index.html","style.css"] {
        assert!(!source(Path::new(file)));
        fs::write(root.join(file),"<script>never executed</script>").unwrap();
        assert_eq!(read(&root,file).unwrap(),"<script>never executed</script>");
    }
    assert_eq!(list(&root).unwrap(),["index.html","style.css"]);
    assert!(read(&root,"../index.html").is_err());
}

#[test]
fn project_sources_only() {
    let root=std::env::temp_dir().join(format!("studio-code-{}",std::process::id()));
    for dir in ["src","node_modules",".git"] {
        fs::create_dir_all(root.join(dir)).unwrap();
        fs::write(root.join(dir).join("demo.luau"),"--!strict").unwrap();
    }
    fs::write(root.join("large.cs"),vec![65;MAX_FILE_BYTES+1]).unwrap();
    assert_eq!(list(&root).unwrap(),["src/demo.luau"]);
    assert_eq!(read(&root,"src/demo.luau").unwrap(),"--!strict");
    for file in ["large.cs",".git/demo.luau","node_modules/demo.luau","../demo.cs","src/../src/demo.luau","sample.json","C:/test.js","src/demo.luau:file.cs"] {
        assert!(read(&root,file).is_err());
    }
}
