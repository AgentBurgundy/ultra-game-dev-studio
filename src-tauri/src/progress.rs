//! Keep a short, display-safe activity history. Never retain tool arguments,
//! raw titles, output, private thoughts or permission payloads here.
use crate::{sources, workspace};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{collections::VecDeque, path::Path, time::{SystemTime, UNIX_EPOCH}};

#[derive(Clone, Default, Serialize, Deserialize)]
pub struct Progress {
    pub updated: u64,
    pub note: String,
    pub note_at: u64,
    pub events: Vec<Event>,
    pub files: Vec<Output>,
    pub partial: bool,
    #[serde(skip)] writing: bool,
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Event {
    pub at: u64,
    pub action: String,
    pub state: String,
    pub path: Option<String>,
    #[serde(skip)] key: Option<String>,
}

#[derive(Clone, PartialEq, Serialize, Deserialize)]
pub struct Output {
    pub path: String,
    pub kind: String,
    pub bytes: u64,
    pub modified: u64,
}

fn file_kind(path: &Path) -> Option<&'static str> {
    workspace::kind(path).or_else(|| match path.extension()?.to_str()?.to_ascii_lowercase().as_str() {
        "py" | "json" | "md" | "txt" | "csv" => Some("File"),
        _ => None,
    })
}

fn visible(s: &str) -> bool {
    !s.is_empty() && sources::eligible(s) && !s.chars().any(char::is_control)
        && !matches!(s.to_ascii_lowercase().as_str(), "studioinputs" | "__pycache__" | "credentials.json" | "auth.json" | "secrets.json")
}

// Only show a provider's structured file location if it is inside this project.
// No I/O in the ACP reader. These labels are never used to open files.
fn location(root: &Path, update: &Value) -> Option<String> {
    let raw = update.pointer("/locations/0/path")?.as_str()?;
    if raw.len() > 1024 { return None; }
    let path = raw.replace('\\', "/");
    let root = root.to_str()?.replace('\\', "/");
    let rel = path.trim_start_matches("//?/").strip_prefix(root.trim_start_matches("//?/"))
        .and_then(|s| s.strip_prefix('/')).unwrap_or(&path);
    if rel.len() > 240 || !rel.split('/').all(visible) || file_kind(Path::new(rel)).is_none() { return None; }
    Some(rel.into())
}

fn action(kind: &str) -> &'static str {
    match kind {
        "read" => "Read file",
        "edit" => "Edit file",
        "delete" => "Delete file",
        "move" => "Move file",
        "search" => "Search",
        "execute" => "Run command",
        "fetch" => "Fetch resource",
        "switch_mode" => "Change mode",
        _ => "Use tool",
    }
}

impl Progress {
    pub fn message(&mut self, at: u64, text: &str, planning: bool) {
        if text.is_empty() { return; }
        self.updated = at;
        // Planning output can be a large, streaming JSON assignment list.
        if planning { return; }
        if !self.writing { self.note.clear(); }
        self.writing = true;
        self.note_at = at;
        self.note.push_str(text);
        if self.note.len() > 1200 {
            let pos = self.note.ceil_char_boundary(self.note.len() - 1100);
            self.note.drain(..pos);
            self.note.insert(0, '…');
        }
    }

    fn push(&mut self, event: Event) {
        self.writing = false;
        self.updated = event.at;
        if self.events.len() >= 24 { self.events.remove(0); }
        self.events.push(event);
    }

    pub fn mark(&mut self, at: u64, action: &str) {
        self.push(Event { at, action: action.into(), state: "info".into(), path: None, key: None });
    }

    pub fn tool(&mut self, at: u64, update: &Value, root: &Path) {
        let key = update["toolCallId"].as_str().filter(|s| !s.is_empty() && s.len() <= 256).map(str::to_owned);
        let prev = key.as_ref().and_then(|id| self.events.iter().position(|e| e.key.as_ref() == Some(id)))
            .map(|i| self.events.remove(i));
        let state = match update["status"].as_str() {
            Some("completed") => "completed",
            Some("failed") => "failed",
            Some("pending") => "pending",
            Some("in_progress") => "in_progress",
            _ => prev.as_ref().map(|e| e.state.as_str()).unwrap_or("in_progress"),
        }.to_owned();
        let action = update["kind"].as_str().map(|k| action(k).to_owned())
            .or_else(|| prev.as_ref().map(|e| e.action.clone())).unwrap_or_else(|| "Use tool".into());
        let path = location(root, update).or_else(|| prev.and_then(|e| e.path));
        self.push(Event { at, action, state, path, key });
    }

    pub fn plan(&mut self, at: u64, update: &Value) {
        if let Some(items) = update["entries"].as_array().filter(|items| !items.is_empty()) {
            let done = items.iter().filter(|e| e["status"] == "completed").count();
            self.mark(at, &format!("Plan updated · {done} of {} steps done", items.len()));
        }
    }
}

// Scope names have already passed jobs::paths. Walk each component again to
// avoid following symlinks or junctions, including at a scope boundary.
// Read modification times and sizes only. A changed file is evidence of work
// in the folder, not proof that a particular process wrote it.
pub fn recent(root: &Path, scope: &str, start: SystemTime) -> (Vec<Output>, bool) {
    let mut queue = VecDeque::new();
    let mut files = Vec::new();
    let mut partial = false;
    let mut budget = 2500;
    let now = SystemTime::now();
    for item in scope.split(',').map(str::trim).filter(|s| !s.is_empty()) {
        let rel = item.replace('\\', "/");
        let parts: Vec<_> = rel.trim_end_matches('/').split('/').collect();
        if parts.len() > 32 || !parts.iter().all(|s| visible(s)) { partial = true; continue; }
        if !root.symlink_metadata().is_ok_and(|m| sources::regular(&m) && m.is_dir()) {
            return (vec![],true);
        }
        let mut path = root.to_owned();
        let mut valid = true;
        for part in &parts[..parts.len()-1] {
            path.push(part);
            if !path.symlink_metadata().is_ok_and(|m| sources::regular(&m) && m.is_dir()) {
                valid = false; break;
            }
        }
        if valid { queue.push_back((path.join(parts.last().unwrap()), 0)); }
    }
    while let Some((path, depth)) = queue.pop_front() {
        let Ok(meta) = path.symlink_metadata() else { continue };
        if !sources::regular(&meta) { continue; }
        if meta.is_dir() {
            if depth >= 12 || budget == 0 { partial = true; continue; }
            let Ok(entries) = path.read_dir() else { partial = true; continue };
            for entry in entries.flatten() {
                if budget == 0 { partial = true; break; }
                budget -= 1;
                if entry.file_name().to_str().is_some_and(visible) {
                    queue.push_back((entry.path(), depth+1));
                }
            }
        } else if meta.is_file() {
            let Some(kind) = file_kind(&path) else { continue };
            let Ok(time) = meta.modified() else { continue };
            if time < start || time > now { continue; }
            let Ok(rel) = path.strip_prefix(root) else { continue };
            let rel = rel.to_string_lossy().replace('\\', "/");
            if rel.len() > 512 { partial = true; continue; }
            files.push(Output { path: rel, kind: kind.into(), bytes: meta.len(),
                modified: time.duration_since(UNIX_EPOCH).unwrap_or_default().as_secs() });
        }
    }
    files.sort_by(|a,b| b.modified.cmp(&a.modified).then_with(|| a.path.cmp(&b.path)));
    files.dedup_by(|a,b| a.path == b.path);
    partial |= files.len() > 12;
    files.truncate(12);
    (files, partial)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn merges_tool_states_without_logging_arguments_or_external_paths() {
        let mut p = Progress::default();
        let root = Path::new("/demo");
        p.message(10, "Checking ", false);
        p.message(11, "poses", false);
        p.tool(12, &json!({"toolCallId":"private-id","kind":"edit","title":"private-title",
            "locations":[{"path":"/demo/Art/demo.glb"}], "rawInput":{"text":"private-content"}}), root);
        p.tool(13, &json!({"toolCallId":"private-id","status":"completed","rawOutput":"private-result"}), root);
        assert_eq!(p.note,"Checking poses");
        assert_eq!(p.events.len(),1);
        assert_eq!(p.events[0].state,"completed");
        assert_eq!(p.events[0].path.as_deref(),Some("Art/demo.glb"));
        for file in ["../private.py","/demo/.env","/demo/private/../hidden.cs","/demo-other/private.cs","C:\\private.cs"] {
            p.tool(14, &json!({"kind":"read","locations":[{"path":file}]}),root);
            assert!(p.events.last().unwrap().path.is_none());
        }
        p.plan(15, &json!({"entries":[{"status":"completed","content":"private-step"},{"status":"pending"}]}));
        assert!(p.events.last().unwrap().action.contains("1 of 2"));
        assert!(!serde_json::to_string(&p).unwrap().contains("private"));
        p.message(16,"New message",false);
        assert_eq!(p.note,"New message");
        p.message(17,&"💡".repeat(1000),false);
        assert!(p.note.len()<=1200);
        for i in 18..54 {p.mark(i,"Updated");}
        assert_eq!(p.events.len(),24);
        assert_eq!(p.updated,53);
    }

    #[test]
    fn watches_only_recent_files_inside_the_assignment() {
        use std::fs;
        let root=std::env::temp_dir().join(format!("studio-activity-{}",std::process::id()));
        fs::create_dir_all(root.join("Art/.hidden")).unwrap();
        fs::create_dir_all(root.join("Other")).unwrap();
        for name in ["Art/.hidden/model.glb","Art/run.py","Other/outside.png","Art/pose.png","Art/auth.json","index.html"] {
            fs::write(root.join(name),"1234").unwrap();
        }
        #[cfg(unix)]
        std::os::unix::fs::symlink(root.join("Other"),root.join("Art/link")).unwrap();
        let scope="Art,index.html,Art/run.py";
        let (files,partial)=recent(&root,scope,UNIX_EPOCH);
        assert!(!partial);
        assert_eq!(files.len(),3);
        assert!(files.iter().any(|f|f.kind=="Image" && f.path=="Art/pose.png" && f.bytes==4));
        assert!(recent(&root,scope,SystemTime::now()+std::time::Duration::from_secs(1)).0.is_empty());
        assert!(recent(&root,"../Other",UNIX_EPOCH).0.is_empty());
        assert!(recent(&root,"",UNIX_EPOCH).0.is_empty());
        fs::remove_dir_all(&root).unwrap();
    }
}
