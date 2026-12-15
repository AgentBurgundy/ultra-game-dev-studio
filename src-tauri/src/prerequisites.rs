//! Read-only setup checks shared by the Director and the engine selector.
//! Never launch an editor or reuse another provider's account configuration.
use crate::{detect, play, store::Store, unreal, verify};
use std::path::{Path, PathBuf};

#[derive(serde::Serialize,Debug)]
pub(crate) struct Check {
    label: &'static str,
    state: &'static str,
    detail: String,
}

fn row(label:&'static str, state:&'static str, detail:impl Into<String>)->Check {
    Check{label,state,detail:detail.into()}
}

fn unity(root:Option<&Path>, web:bool, manual:bool)->Vec<Check> {
    let mut checks=Vec::new();
    let editor=root.map_or_else(verify::default_unity_editor,verify::unity_setup_editor);
    match editor {
        Ok((version,exe))=>{
            checks.push(row("Unity Editor","ok",format!("Found {version}. Activate the editor in Unity Hub before building.")));
            if web {
                let support=if cfg!(target_os="macos") {"../PlaybackEngines/WebGLSupport"} else {"Data/PlaybackEngines/WebGLSupport"};
                let found=exe.parent().is_some_and(|p|p.join(support).is_dir());
                checks.push(if found {row("Web Build Support","ok","The WebGL module is installed.")}
                    else {row("Web Build Support","missing",format!("In Unity Hub, add Web Build Support to {version}."))});
            }
        }
        Err(e)=>checks.push(row("Unity Editor","missing",e)),
    }
    if let Some(root)=root {
        match verify::unity_setup_missing(root) {
            Err(e)=>checks.push(row("Project files","missing",e)),
            Ok(missing) if missing.is_empty()=>checks.push(row("Project files","ok","Assets, the editor version and the package manifest are present.")),
            Ok(missing)=>{
                let next=if manual {"Restore these files or choose Automatic in Engine control."}
                    else {"Start or continue the build to prepare missing files in this folder. For an existing game, check you opened its root."};
                checks.push(row("Project files","warning",format!("Missing {}. {next}",missing.join(", "))));
            }
        }
    }else{
        checks.push(row("Project folder","info","Choose an empty game folder or import the folder that contains Assets, Packages and ProjectSettings."));
    }
    checks.push(row("Unity MCP","info","Optional for live edits. Verify it in the selected AI provider. A Claude connection does not verify Codex access. Studio uses the editor directly for batch setup and tests."));
    checks
}

fn unreal_checks(root:Option<&Path>)->Vec<Check> {
    let installed=unreal::installed();
    let project=root.map(unreal::descriptor).transpose();
    let mut checks=Vec::new();
    let choice=match project {
        Ok(Some(path))=>{
            checks.push(row("Project descriptor","ok","Found one .uproject in the game root."));
            match unreal::editor(&path,false){
                Ok(exe)=>installed.iter().find(|i|i.editor==exe),
                Err(e)=>{checks.push(row("Unreal Editor","missing",e));return checks}
            }
        }
        _=>{
            if root.is_some(){
                checks.push(row("Project descriptor","warning","New games need a .uproject during setup. To import an existing game, open the folder containing exactly one .uproject."));
            }
            installed.first()
        }
    };
    if let Some(editor)=choice {
        checks.push(row("Unreal Editor","ok",format!("Found Unreal Editor {}.",editor.version)));
        checks.push(if editor.uat.is_some(){row("Packaging","ok","Found RunUAT. Native C++ builds also need the platform compiler and SDK.")}
            else {row("Packaging","missing","Verify this engine installation in Epic Games Launcher to restore RunUAT.")});
    }else{
        checks.push(row("Unreal Editor","missing","Install Unreal Engine or set ULTRA_UNREAL_EDITOR to the editor path and restart Studio."));
    }
    checks.push(row("Live editing","info","Engine control verifies the selected project before connecting to Unreal MCP. Headless tasks can use files and commandlets."));
    checks
}

fn checklist(engine:&str,root:Option<&Path>,manual:bool)->Result<Vec<Check>,String>{
    if root.is_some_and(|p|!p.is_dir()){return Err("Project folder unavailable. Reopen the game root.".into())}
    Ok(match engine {
        "Unity"|"Unity Web"=>unity(root,engine=="Unity Web",manual),
        "Unreal"=>unreal_checks(root),
        "Roblox"=>{
            let mut rows=vec![if verify::roblox::studio().is_some(){row("Roblox Studio","ok","Found the desktop editor for place checks.")}
                else {row("Roblox Studio","warning","Install Roblox Studio for local place checks. Rojo can build without an editor.")}];
            if root.is_none_or(|p|p.join("default.project.json").is_file()||verify::roblox::place(p).is_none()){
                rows.push(if detect::find_on_path("rojo").is_some(){row("Rojo","ok","Rojo is available on PATH.")}
                    else{row("Rojo","warning","For source builds install Rojo on PATH, then reopen Studio. A single .rbxl or .rbxlx can be checked directly.")});
            }
            rows
        }
        "three.js"=>[("Node.js","node"),("npm","npm")].into_iter().map(|(name,cmd)|{
            if detect::find_on_path(cmd).is_some(){row(name,"ok","Found on PATH.")}
            else{row(name,"warning","Install Node.js with npm for package builds and automated checks, then restart Studio.")}
        }).collect(),
        _=>return Err("Choose Unity, Unreal, Roblox or three.js to check prerequisites.".into())
    })
}

#[tauri::command]
pub(crate) async fn engine_prerequisites(store:tauri::State<'_,Store>,project_id:Option<i64>,engine:String)->Result<Vec<Check>,String>{
    if crate::probing_disabled(){return Ok(vec![row("Local checks","info","Automatic checks are disabled for this test session.")])}
    let root=project_id.map(|id|store.project(id).map(|p|PathBuf::from(p.path))).transpose()?;
    let manual=project_id.is_some_and(|id|unreal::background::Mode::load(&store,id)==unreal::background::Mode::Manual);
    tokio::task::spawn_blocking(move||checklist(&engine,root.as_deref(),manual)).await.map_err(|_|"Could not inspect the engine installation.")?
}

#[tauri::command]
pub(crate) fn engine_guide(engine:String)->Result<(),String>{
    if crate::probing_disabled(){return Err("Setup guides are disabled in this test session.".into())}
    let url=match engine.as_str(){
        "Unity"|"Unity Web"=>"https://unity.com/download",
        "Unreal"=>"https://dev.epicgames.com/documentation/en-us/unreal-engine/install-unreal-engine",
        "Roblox"=>"https://create.roblox.com/docs/studio/setup",
        "three.js"=>"https://nodejs.org/en/download",
        "Blender"=>"https://www.blender.org/download/",
        _=>return Err("Unsupported setup guide.".into())
    };
    play::open(url.as_ref())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn readiness_reports_specific_missing_project_files_and_distinguishes_mcp(){
        let root=std::env::temp_dir().join(format!("studio-check-{:x}",getrandom::u64().unwrap()));
        std::fs::create_dir(&root).unwrap();
        std::fs::create_dir(root.join("Assets")).unwrap();
        let rows=checklist("Unity",Some(&root),false).unwrap();
        let files=rows.iter().find(|r|r.label=="Project files").unwrap();
        assert_eq!(files.state,"warning");
        assert!(files.detail.contains("ProjectSettings/ProjectVersion.txt")&&files.detail.contains("Packages/manifest.json"));
        assert!(rows.iter().any(|r|r.label=="Unity MCP"&&r.state=="info"));
        let manual=checklist("Unity",Some(&root),true).unwrap();
        assert!(manual.iter().any(|r|r.label=="Project files"&&r.detail.contains("choose Automatic")));
        let nested=root.join("Game/ProjectSettings");
        std::fs::create_dir_all(&nested).unwrap();
        let version=nested.join("ProjectVersion.txt");
        std::fs::write(&version,"m_EditorVersion: 6000.0.1f1").unwrap();
        let wrong=checklist("Unity",Some(&root),false).unwrap();
        assert!(wrong.iter().any(|r|r.label=="Project files"&&r.state=="missing"&&r.detail.contains("Game")&&r.detail.contains("Open that folder")));
        std::fs::remove_file(version).unwrap();
        std::fs::remove_dir(nested).unwrap();
        std::fs::remove_dir(root.join("Game")).unwrap();
        assert!(checklist("unknown",None,false).is_err());
        std::fs::remove_dir(root.join("Assets")).unwrap();
        std::fs::remove_dir(root).unwrap();
    }
}
