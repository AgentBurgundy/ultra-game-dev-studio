//! Narrow, opt-in handling of worker file requests. ACP metadata describes a
//! provider's intent, not an OS sandbox. Never infer access from display text.
use super::{advisory, Spec};
use crate::{checkpoint, sources};
use serde_json::Value;
use std::path::Path;

fn checked_file(root: &Path, spec: &Spec, edit: bool, path: &str) -> bool {
    if path.len() > 4096 {
        return false;
    }
    let Some(base) = root.to_str() else { return false };
    // Canonical Windows roots contain a verbatim prefix that providers
    // normally omit. Only remove it from the trusted root.
    #[cfg(windows)]
    let (base, path) = (base.replace('\\', "/"), path.replace('\\', "/"));
    #[cfg(windows)]
    let (base, path) = (base.strip_prefix("//?/").unwrap_or(&base), path.strip_prefix("//?/").unwrap_or(&path));
    if path.contains(['*', '?', '<', '>', '|', '"']) { return false }
    let rel = path.strip_prefix(base).and_then(|s| s.strip_prefix('/'))
        .unwrap_or_else(|| path.strip_prefix("./").unwrap_or(path));
    // Reuse the checkpoint file allowlist and its per-component link checks.
    // Keep native module dependencies and project manifests manual.
    let name = rel.to_ascii_lowercase();
    if name.ends_with(".build.cs") || name.ends_with(".target.cs") || name.ends_with(".uproject")
        || name.split(['/', '.', '-', '_']).any(|s| matches!(s,"auth"|"private"|"key"|"keys"|"passwd"))
        || rel.split('/').count() > 32 {
        return false;
    }
    if edit && !spec.scope.split(',').map(str::trim).filter(|s| !s.is_empty()).any(|scope| {
        let scope = scope.replace('\\', "/");
        let scope = scope.trim_end_matches('/');
        // Match complete components and preserve case, including on
        // case-sensitive volumes on Windows.
        scope == rel || rel.strip_prefix(scope).is_some_and(|s| s.starts_with('/'))
    }) {
        return false;
    }
    let Ok(file) = checkpoint::checked(root, rel) else { return false };
    match file.symlink_metadata() {
        Ok(meta) => sources::regular(&meta) && meta.is_file(),
        Err(e) => edit && e.kind() == std::io::ErrorKind::NotFound,
    }
}

pub(super) fn eligible(root: &Path, spec: &Spec, request: &Value) -> bool {
    let tool = &request["params"]["toolCall"];
    let edit = match tool["kind"].as_str() {
        Some("read") => false,
        Some("edit") if !advisory(&spec.role) => true,
        _ => return false,
    };
    if !root.is_absolute() || !root.symlink_metadata().is_ok_and(|m| m.is_dir() && sources::regular(&m)) {
        return false;
    }
    // Validate every structured target. A command, unrecognized input shape,
    // mixed operation, or absent path leaves the decision with the creator.
    let mut targets = Vec::new();
    if let Some(input) = tool.get("rawInput").filter(|v| !v.is_null()) {
        let Some(fields) = input.as_object() else { return false };
        for (key, value) in fields {
            match key.as_str() {
                "file_path" | "filePath" | "path" => targets.push(value),
                "limit" | "offset" if !edit && value.is_u64() => (),
                "content" | "old_string" | "new_string" | "oldString" | "newString"
                    if edit && value.is_string() => (),
                "replace_all" | "replaceAll" if edit && value.is_boolean() => (),
                _ => return false,
            }
        }
        if !fields.is_empty() && targets.len() != 1 { return false }
    }
    if let Some(locations) = tool.get("locations") {
        let Some(items) = locations.as_array().filter(|items| items.len() <= 16) else { return false };
        targets.extend(items.iter().map(|location| &location["path"]));
    }
    if let Some(content) = tool.get("content") {
        let Some(items) = content.as_array().filter(|items| items.len() <= 16) else { return false };
        for item in items {
            if !edit || item["type"] != "diff" || !item["newText"].is_string() { return false }
            targets.push(&item["path"]);
        }
    }
    !targets.is_empty() && targets.into_iter().all(|p| p.as_str().is_some_and(|path| checked_file(root, spec, edit, path)))
}
