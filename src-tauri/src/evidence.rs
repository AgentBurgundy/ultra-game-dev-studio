//! Capture facts at task completion so later screenshots cannot upgrade an old verdict.
//! These checks establish usable images, never that the game was fun or the action succeeded.
use crate::sources;
use sha2::{Digest, Sha256};
use std::{collections::HashSet, fs, io::{Cursor,Read}, path::Path, time::UNIX_EPOCH};

#[derive(Clone,serde::Serialize,serde::Deserialize)]
pub struct Capture {
    pub path:String, pub task:i64, pub sha256:String, pub width:u32, pub height:u32,
}

pub(crate) fn package_identity(name:&str,qa:&serde_json::Value,verified:Result<crate::play::Target,String>)->crate::verify::NativeCheck {
    use crate::verify::NativeCheck;
    match verified {
        Ok(target) if target.build_id.is_some() && target.build_id.as_deref()==qa["buildId"].as_str()
            && Some(target.path.as_str())==qa["target"].as_str() && target.archive.as_deref()==qa["archive"].as_str() =>
            NativeCheck::new(name,"Passed",format!("{} · Package and source unchanged after QA.",target.path)),
        Ok(_)=>NativeCheck::new(name,"Skipped","The selected package or its source changed during QA. Verify the current build and retest."),
        Err(reason)=>NativeCheck::new(name,"Skipped",format!("Could not verify the reviewed build. {reason}")),
    }
}

pub(crate) fn fingerprint(path: &Path, started: u64) -> Option<[u8; 32]> {
    inspect(path, started).map(|(visible,_,_,_)|visible)
}

fn inspect(path: &Path, started: u64) -> Option<([u8;32],String,u32,u32)> {
    let file = fs::File::open(path).ok()?;
    let meta = file.metadata().ok()?;
    let at = meta.modified().ok()?.duration_since(UNIX_EPOCH).ok()?.as_secs();
    if meta.len() > 12_000_000 || at < started || at > std::time::SystemTime::now().duration_since(UNIX_EPOCH).ok()?.as_secs() {
        return None;
    }
    // Decode the exact bytes we identify. A second file read could hash a
    // replacement written after the visible-pixel check.
    let mut bytes=Vec::new();
    file.take(12_000_001).read_to_end(&mut bytes).ok()?;
    if bytes.len()>12_000_000 {return None}
    let mut decoder = png::Decoder::new(Cursor::new(&bytes));
    decoder.set_transformations(png::Transformations::normalize_to_color8());
    let mut reader = decoder.read_info().ok()?;
    let info = reader.info();
    let size = reader.output_buffer_size()?;
    if info.width < 128 || info.height < 72 || size > 36_000_000 {
        return None;
    }
    let mut pixels = vec![0; size];
    let out = reader.next_frame(&mut pixels).ok()?;
    let width = out.color_type.samples();
    let mut hash = Sha256::new();
    let mut first = None;
    let mut varies = false;
    // Compare visible RGB, ignoring file metadata, compression and hidden pixels.
    let mut rgb = Vec::with_capacity(out.width as usize * 3);
    for row in pixels[..out.buffer_size()].chunks_exact_mut(out.line_size) {
        rgb.clear();
        for px in row.chunks_exact_mut(width) {
            let color = match px {
                [gray] => [*gray; 3],
                [gray, a] if *a > 0 => [*gray; 3],
                [r, g, b] => [*r, *g, *b],
                [r, g, b, a] if *a > 0 => [*r, *g, *b],
                _ => [0; 3],
            };
            varies |= *first.get_or_insert(color) != color;
            rgb.extend_from_slice(&color);
        }
        hash.update(&rgb);
    }
    varies.then(|| (hash.finalize().into(),
        Sha256::digest(&bytes).iter().map(|b|format!("{b:02x}")).collect(),out.width,out.height))
}

#[cfg(test)]
pub(crate) fn frames(root: &Path, id: i64, started: u64) -> Vec<String> {
    captures(root,id,started).into_iter().map(|f|f.path).collect()
}

pub(crate) fn captures(root: &Path, id: i64, started: u64) -> Vec<Capture> {
    let folder = format!("Playtests/Captures/task-{id}");
    let mut dir = root.to_owned();
    for part in folder.split('/') {
        dir.push(part);
        if !dir.symlink_metadata().is_ok_and(|m| m.is_dir() && sources::regular(&m)) {
            return Vec::new();
        }
    }
    let Ok(list) = dir.read_dir() else {return Vec::new()};
    let mut names: Vec<_> = list.take(128).flatten()
        .filter_map(|e| e.file_name().into_string().ok())
        .filter(|s| s.to_ascii_lowercase().ends_with(".png") && sources::eligible(s))
        .collect();
    names.sort();
    let mut seen = HashSet::new();
    names.into_iter().take(24).filter_map(|s| {
        let rel = format!("{folder}/{s}");
        let path = sources::resolve(root, &rel).ok()?;
        let (digest,sha256,width,height) = inspect(&path, started)?;
        seen.insert(digest).then_some(Capture{path:rel,task:id,sha256,width,height})
    }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn package_identity_rejects_replacement_even_at_the_same_path() {
        let package=crate::play::Target{path:"Builds/Game.exe".into(),build_id:Some("reviewed".into()),
            archive:Some("Builds".into()),..Default::default()};
        let qa=serde_json::json!({"target":"Builds/Game.exe","buildId":"reviewed","archive":"Builds"});
        let check=|verified|package_identity("Unreal package identity",&qa,verified);
        assert_eq!(check(Ok(package.clone())).status,"Passed");
        let mut replaced=package.clone();
        replaced.build_id=Some("replacement".into());
        assert_eq!(check(Ok(replaced)).status,"Skipped");
        let mut moved=package;
        moved.path="Builds/Elsewhere/Game.exe".into();
        assert_eq!(check(Ok(moved)).status,"Skipped");
        assert_eq!(check(Err("Missing".into())).status,"Skipped");
    }
    fn frame(path: &Path, n: u8) {
        let mut data = vec![0; 128 * 72];
        data[50] = n;
        let encoder = png::Encoder::new(fs::File::create(path).unwrap(), 128, 72);
        encoder.write_header().unwrap().write_image_data(&data).unwrap();
    }
    #[test]
    fn only_distinct_readable_current_task_frames() {
        let root = std::env::temp_dir().join(format!("ugds-evidence-{}-{}", std::process::id(),
            std::time::SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()));
        let dir = root.join("Playtests/Captures/task-17");
        fs::create_dir_all(&dir).unwrap();
        frame(&dir.join("a.png"), 0);
        frame(&dir.join("b.png"), 42);
        frame(&dir.join("c.png"), 42);
        frame(&dir.join("d.png"), 99);
        fs::write(dir.join("e.png"), b"invalid").unwrap();
        assert_eq!(frames(&root, 17, 0), ["Playtests/Captures/task-17/b.png", "Playtests/Captures/task-17/d.png"]);
        let reviewed=captures(&root,17,0);
        assert_eq!((reviewed[0].width,reviewed[0].height,reviewed[0].task),(128,72,17));
        assert_eq!(reviewed[0].sha256.len(),64);
        frame(&dir.join("d.png"), 91);
        let updated=captures(&root,17,0);
        assert_eq!(reviewed[0].sha256,updated[0].sha256);
        assert_ne!(reviewed[1].sha256,updated[1].sha256);
        assert!(frames(&root, 16, 0).is_empty());
        assert!(frames(&root, 17, u64::MAX).is_empty());
        fs::remove_dir_all(root).unwrap();
    }
}
