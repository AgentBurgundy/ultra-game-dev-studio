//! Capture facts at task completion so later screenshots cannot upgrade an old verdict.
//! These checks establish usable images, never that the game was fun or the action succeeded.
use crate::sources;
use sha2::{Digest, Sha256};
use std::{collections::HashSet, fs, io::BufReader, path::Path, time::UNIX_EPOCH};

pub(crate) fn fingerprint(path: &Path, started: u64) -> Option<[u8; 32]> {
    let file = fs::File::open(path).ok()?;
    let meta = file.metadata().ok()?;
    let at = meta.modified().ok()?.duration_since(UNIX_EPOCH).ok()?.as_secs();
    if meta.len() > 12_000_000 || at < started || at > std::time::SystemTime::now().duration_since(UNIX_EPOCH).ok()?.as_secs() {
        return None;
    }
    let mut decoder = png::Decoder::new(BufReader::new(file));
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
    varies.then(|| hash.finalize().into())
}

pub(crate) fn frames(root: &Path, id: i64, started: u64) -> Vec<String> {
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
        let digest = fingerprint(&path, started)?;
        seen.insert(digest).then_some(rel)
    }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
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
        assert!(frames(&root, 16, 0).is_empty());
        assert!(frames(&root, 17, u64::MAX).is_empty());
        fs::remove_dir_all(root).unwrap();
    }
}
