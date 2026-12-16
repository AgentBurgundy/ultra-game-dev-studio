//! Guards the seam between the React UI and the Rust command layer.
//!
//! The UI calls commands by string and listens for events by string, so a
//! rename on either side fails silently at runtime. These tests read both
//! sides and fail loudly instead.

use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};

fn manifest_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
}

fn read(p: &Path) -> String {
    fs::read_to_string(p).unwrap_or_else(|e| panic!("cannot read {}: {e}", p.display()))
}

fn collect_tsx(dir: &Path, out: &mut Vec<PathBuf>) {
    let entries =
        fs::read_dir(dir).unwrap_or_else(|e| panic!("cannot read {}: {e}", dir.display()));
    for entry in entries {
        let path = entry.unwrap().path();
        if path.is_dir() {
            collect_tsx(&path, out);
        } else if path.extension().and_then(|e| e.to_str()) == Some("tsx") {
            out.push(path);
        }
    }
}

fn ui_sources() -> Vec<PathBuf> {
    let dir = manifest_dir().join("..").join("ui").join("src");
    let mut out = Vec::new();
    collect_tsx(&dir, &mut out);
    assert!(!out.is_empty(), "no UI sources found under {}", dir.display());
    out
}

/// Collects the string literal that is the first argument of every call
/// matching the marker, allowing whitespace between the paren and the quote.
fn extract_after(src: &str, marker: &str, quote: char) -> Vec<String> {
    let mut out = Vec::new();
    let mut rest = src;
    while let Some(i) = rest.find(marker) {
        let after = &rest[i + marker.len()..];
        let arg = after.trim_start();
        if !arg.starts_with(quote) {
            rest = after;
            continue;
        }
        let body = &arg[quote.len_utf8()..];
        match body.find(quote) {
            Some(end) => {
                out.push(body[..end].to_string());
                rest = &body[end..];
            }
            None => break,
        }
    }
    out
}

fn registered_commands(lib: &str) -> BTreeSet<String> {
    let marker = "generate_handler![";
    let start = lib.find(marker).expect("invoke_handler list not found");
    let block = &lib[start + marker.len()..];
    let end = block.find(']').expect("unterminated generate_handler list");
    block[..end]
        .split(',')
        .map(|s| s.trim().lines().next().unwrap_or("").trim().to_string())
        .filter(|s| !s.is_empty() && !s.starts_with("//"))
        .collect()
}

fn defined_commands(lib: &str) -> BTreeSet<String> {
    let lines: Vec<&str> = lib.lines().collect();
    let mut out = BTreeSet::new();
    for (i, line) in lines.iter().enumerate() {
        if line.trim() != "#[tauri::command]" {
            continue;
        }
        for cand in lines.iter().skip(i + 1).take(4) {
            if let Some(rest) = cand.split("fn ").nth(1) {
                let name = rest.split('(').next().unwrap_or("").trim().to_string();
                if !name.is_empty() {
                    out.insert(name);
                    break;
                }
            }
        }
    }
    out
}

#[test]
fn every_defined_command_is_registered() {
    let lib = read(&manifest_dir().join("src").join("lib.rs"));
    let defined = defined_commands(&lib);
    let registered = registered_commands(&lib);

    assert!(!defined.is_empty(), "no tauri command functions found");
    for cmd in &defined {
        assert!(
            registered.contains(cmd),
            "command {cmd} is defined but missing from generate_handler!"
        );
    }
}

#[test]
fn every_command_the_ui_invokes_exists() {
    let lib = read(&manifest_dir().join("src").join("lib.rs"));
    let registered = registered_commands(&lib);

    let mut invoked = BTreeSet::new();
    for f in ui_sources() {
        let src = read(&f);
        invoked.extend(extract_after(&src, "invoke(", '\''));
        invoked.extend(extract_after(&src, "invoke(", '"'));
    }
    assert!(!invoked.is_empty(), "found no invoke() calls in the UI");

    for cmd in &invoked {
        assert!(
            registered.contains(cmd),
            "the UI invokes {cmd} but no such command is registered. Registered: {registered:?}"
        );
    }
}

#[test]
fn every_event_the_ui_listens_for_is_emitted() {
    let mut emitted = BTreeSet::new();
    for file in ["acp.rs", "dictation.rs", "director_mcp.rs", "team_invite.rs"] {
        let src = read(&manifest_dir().join("src").join(file));
        emitted.extend(extract_after(&src, "emit(", '"'));
        emitted.extend(extract_after(&src, "emit_to(\"main\",", '"'));
    }
    assert!(!emitted.is_empty(), "no native emit() calls found");

    let mut listened = BTreeSet::new();
    for f in ui_sources() {
        let src = read(&f);
        listened.extend(extract_after(&src, "listen(", '\''));
        listened.extend(extract_after(&src, "listen(", '"'));
    }
    assert!(!listened.is_empty(), "the UI listens for no events");

    for ev in &listened {
        assert!(
            emitted.contains(ev),
            "the UI listens for {ev} but nothing emits it. Emitted: {emitted:?}"
        );
    }
}

#[test]
fn the_fake_agent_is_present_and_parses() {
    let script = manifest_dir().join("..").join("harness").join("fake-agent.mjs");
    assert!(script.is_file(), "missing {}", script.display());

    let out = std::process::Command::new("node")
        .arg("--check")
        .arg(&script)
        .output()
        .expect("node must be on PATH for the harness");
    assert!(
        out.status.success(),
        "fake-agent.mjs does not parse: {}",
        String::from_utf8_lossy(&out.stderr)
    );
}
