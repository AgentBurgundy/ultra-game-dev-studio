//! Read-only setup checks shared by the Director and the engine selector.
//! Never launch an editor or reuse another provider's account configuration.
use crate::{detect, play, store::Store, unreal, verify};
use std::path::{Path, PathBuf};

#[derive(serde::Serialize,Debug)]
pub(crate) struct Check {
    label: &'static str,
    state: &'static str,
    detail: String,
    #[serde(skip_serializing_if="Option::is_none")]
    confirmation:Option<String>,
    #[serde(skip_serializing_if="Option::is_none")]
    override_path:Option<PathBuf>,
}

fn row(label:&'static str, state:&'static str, detail:impl Into<String>)->Check {
    Check{label,state,detail:detail.into(),confirmation:None,override_path:None}
}

// Check the host desktop target only. Finding tool files cannot prove
// compatibility, platform licensing or a successful cook.
#[derive(Default)]
struct Tools{
    uat:bool,
    ubt:bool,
    compiler:Option<bool>,
    sdk:Option<bool>,
}
fn binary(path:&Path)->bool{
    path.metadata().is_ok_and(|m|m.is_file()&&m.len()>0)
}
#[cfg(any(windows,target_os="linux"))]
fn under_version(parent:&Path,check:impl Fn(&Path)->bool)->bool{
    parent.read_dir().into_iter().flatten().take(96).flatten().any(|e|check(&e.path()))
}
#[cfg(windows)]
fn host_tools(_:Option<&Path>)->(Option<bool>,Option<bool>){
    let roots=["ProgramFiles","ProgramFiles(x86)"].into_iter().filter_map(std::env::var_os)
        .map(PathBuf::from).filter(|p|p.is_absolute()).collect::<Vec<_>>();
    let compiler=detect::find_on_path("cl").is_some_and(|exe|binary(&exe)&&binary(&exe.with_file_name("link.exe")))||
        roots.iter().any(|base|under_version(&base.join("Microsoft Visual Studio"),|year|
            under_version(year,|edition|under_version(&edition.join("VC/Tools/MSVC"),|version|{
                let bin=version.join("bin/Hostx64/x64");
                binary(&bin.join("cl.exe"))&&binary(&bin.join("link.exe"))&&binary(&version.join("include/vector"))
            }))));
    let kits=std::env::var_os("WindowsSdkDir").map(PathBuf::from).filter(|p|p.is_absolute());
    let sdk=kits.into_iter().chain(roots.iter().map(|p|p.join("Windows Kits/10"))).any(|kit|
        under_version(&kit.join("Include"),|headers|{
            let Some(ver)=headers.file_name() else{return false};
            let lib=kit.join("Lib").join(ver);
            binary(&headers.join("um/Windows.h"))&&binary(&headers.join("ucrt/stdio.h"))&&
                binary(&lib.join("um/x64/kernel32.lib"))&&binary(&lib.join("ucrt/x64/ucrt.lib"))&&
                binary(&kit.join("bin").join(ver).join("x64/rc.exe"))
        }));
    ((!roots.is_empty()||compiler).then_some(compiler),(!roots.is_empty()||sdk).then_some(sdk))
}
#[cfg(target_os="macos")]
fn host_tools(_:Option<&Path>)->(Option<bool>,Option<bool>){
    let dev=std::env::var_os("DEVELOPER_DIR").map(PathBuf::from).filter(|p|p.is_absolute())
        .unwrap_or_else(||PathBuf::from("/Applications/Xcode.app/Contents/Developer"));
    let sdk=dev.join("Platforms/MacOSX.platform/Developer/SDKs/MacOSX.sdk");
    (dev.is_dir().then(||binary(&dev.join("Toolchains/XcodeDefault.xctoolchain/usr/bin/clang++"))),
        dev.is_dir().then(||binary(&sdk.join("SDKSettings.json"))&&binary(&sdk.join("usr/lib/libSystem.tbd"))))
}
#[cfg(target_os="linux")]
fn host_tools(engine:Option<&Path>)->(Option<bool>,Option<bool>){
    let sdk=engine.map(|p|p.join("Extras/ThirdPartyNotUE/SDKs/HostLinux/Linux_x64"));
    let target=format!("{}-unknown-linux-gnu",std::env::consts::ARCH);
    let probe=|relative:&str|sdk.as_ref().is_some_and(|p|under_version(p,|ver|binary(&ver.join(&target).join(relative))));
    let compiler=probe("bin/clang++")||detect::find_on_path("clang++").is_some();
    let headers=probe("usr/include/stdio.h");
    (compiler.then_some(true),headers.then_some(true))
}
#[cfg(not(any(windows,target_os="macos",target_os="linux")))]
fn host_tools(_:Option<&Path>)->(Option<bool>,Option<bool>){(None,None)}

fn packaging_checks(tools:Tools)->Vec<Check>{
    let (target,compiler,sdk)=if cfg!(windows){
        ("Windows x64","MSVC C++ tools and linker","Windows SDK headers, libraries and resource compiler")
    }else if cfg!(target_os="macos"){
        ("macOS","Xcode Clang","macOS SDK in Xcode")
    }else{
        ("Linux","Clang C++","Unreal Linux SDK sysroot")
    };
    let mut rows=Vec::new();
    for (label,found,what) in [
        ("Automation tool",Some(tools.uat),"RunUAT"),
        ("Build tool",Some(tools.ubt),"UnrealBuildTool"),
        ("C++ compiler",tools.compiler,compiler),
        ("Platform SDK",tools.sdk,sdk),
    ]{
        rows.push(match found{
            Some(true)=>row(label,"ok",format!("Found {what} for {target}.")),
            Some(false)=>row(label,"missing",format!("Could not find {what} for {target}. Install or repair it and recheck.")),
            None=>row(label,"warning",format!("Unknown for {target}. Verify {what} and its install location.")),
        });
    }
    let found=rows.iter().all(|r|r.state=="ok");
    rows.push(if found{row("Packaging","info",format!("{target} tools found. Compatibility still needs a successful build and cook."))}
        else{row("Packaging","warning",format!("{target} packaging is unconfirmed. Review the tool checks before starting production."))});
    rows
}
fn packaging(editor:&unreal::UnrealInstallation)->Vec<Check>{
    let path=editor.editor.canonicalize().unwrap_or_else(|_|editor.editor.clone());
    let root=unreal::engine_root(&path);
    let (compiler,sdk)=host_tools(root);
    let ubt=root.is_some_and(|root|["Binaries/DotNET/UnrealBuildTool/UnrealBuildTool.dll",
        "Binaries/DotNET/UnrealBuildTool/UnrealBuildTool.exe","Binaries/DotNET/UnrealBuildTool.exe"]
        .iter().any(|rel|binary(&root.join(rel))));
    packaging_checks(Tools{uat:editor.uat.as_deref().is_some_and(binary),ubt,compiler,sdk})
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
            Ok(plan) if plan.issues.is_empty()=>checks.push(row("Project files","ok","Found Assets, editor version, project settings and a valid dependency manifest.")),
            Ok(plan)=>{
                let next=if let Some(help)=plan.manual{help}
                    else if manual {"Restore these files or choose Automatic in Engine control."}
                    else if plan.confirmation.is_some(){"Review this repair. Missing files use Unity defaults. Existing settings and valid dependencies stay in place."}
                    else {"Start or continue the build to prepare missing files in this folder. For an existing game, check you opened its root."};
                let mut item=row("Project files",if plan.manual.is_some(){"missing"}else{"warning"},
                    format!("Missing or invalid — {}. {next}",plan.issues.join(", ")));
                if !manual {item.confirmation=plan.confirmation;}
                checks.push(item);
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
            let selection=unreal::select(&path,&installed);
            if let Some(notice)=selection.notice{
                let state=if selection.selected.is_some_and(|i|i.explicit){"info"}else{"warning"};
                let mut check=row("Editor override",state,notice);
                if selection.approval.is_some(){
                    check.confirmation=selection.approval;
                    check.override_path=installed.iter().find(|e|e.explicit).map(|e|e.editor.clone());
                }
                checks.push(check);
            }
            if selection.selected.is_none(){
                checks.push(row("Unreal Editor","missing",selection.missing));return checks
            }
            selection.selected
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
        checks.extend(packaging(editor));
    }else{
        checks.push(row("Unreal Editor","missing","Install Unreal Engine or set ULTRA_UNREAL_EDITOR to the editor path and restart Studio."));
    }
    checks.push(row("Live editing","info","Engine control verifies the selected project before connecting to Unreal MCP. Headless tasks can use files and commandlets."));
    checks
}

fn checklist(engine:&str,root:Option<&Path>,manual:bool)->Result<Vec<Check>,String>{
    if root.is_some_and(|p|!p.is_dir()){return Err("Project folder unavailable. Reopen the game root.".into())}
    let mut results=match engine {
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
    };
    if root.is_some_and(|r|unreal::descriptor(r).is_ok()&&crate::sources::resolve(r,"ProjectSettings/ProjectVersion.txt").is_ok()){
        results.push(row("Mixed project","info",format!("Found a root .uproject and ProjectSettings/ProjectVersion.txt. Showing {engine} checks. Keep the other engine's files as migration references.")));
    }
    Ok(results)
}

#[tauri::command]
pub(crate) async fn engine_prerequisites(store:tauri::State<'_,Store>,project_id:Option<i64>,engine:String,interactive:Option<bool>)->Result<Vec<Check>,String>{
    if crate::probing_disabled(){return Ok(vec![row("Local checks","info","Automatic checks are disabled for this test session.")])}
    let root=project_id.map(|id|store.project(id).map(|p|PathBuf::from(p.path))).transpose()?;
    let manual=project_id.is_some_and(|id|unreal::background::Mode::load(&store,id)==unreal::background::Mode::Manual);
    let mut rows=tokio::task::spawn_blocking(move||checklist(&engine,root.as_deref(),manual)).await.map_err(|_|"Could not inspect the engine installation.")??;
    // The Director's inspection result can be forwarded to a provider.
    if interactive!=Some(true){for check in &mut rows{check.confirmation=None;check.override_path=None}}
    Ok(rows)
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
    fn runuat_alone_does_not_confirm_packaging(){
        let rows=packaging_checks(Tools{uat:true,ubt:true,compiler:Some(false),sdk:None});
        assert!(rows.iter().any(|r|r.label=="C++ compiler"&&r.state=="missing"));
        assert!(rows.iter().any(|r|r.label=="Platform SDK"&&r.state=="warning"));
        assert!(rows.iter().any(|r|r.label=="Packaging"&&r.detail.contains("unconfirmed")&&r.state!="ok"));
    }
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
