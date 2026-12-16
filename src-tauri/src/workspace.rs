//! Bounded, read-only project indexing. Import never evaluates a project script.
use crate::{jobs,sources,store::Store};
use std::{io::Read,path::Path,collections::{HashMap,BTreeSet}};
use rusqlite::OptionalExtension;
use serde::Serialize;

mod game_frames;
pub use game_frames::latest_game_frame;

pub fn kind(path:&Path)->Option<&'static str> {
    let ext=path.extension()?.to_str()?.to_ascii_lowercase();
    Some(match ext.as_str(){
        "glb"=>"GLB",
        "umap"|"uproject"=>"Scene",
        "uasset"=>"Unreal asset",
        "usf"|"ush"=>"Shader",
        "obj"|"blend"|"fbx"|"gltf"|"rbxm"|"rbxmx"=>"Model",
        "png"|"jpg"|"jpeg"|"webp"=>"Image",
        "unity"|"rbxl"|"rbxlx"|"tscn"|"prefab"=>"Scene",
        "wav"|"mp3"|"ogg"=>"Audio",
        "anim"|"controller"|"avatar"|"playable"=>"Animation",
        "json" if sources::cinematic_document(path)=>"Cinematic",
        "glsl"|"vert"|"frag"|"shader"|"wgsl"|"hlsl"=>"Shader",
        "html"=>"Web",
        "css"=>"Stylesheet",
        _ if sources::source(path)=>"Script",
        _=>return None
    })
}

// Batch importers are evidence of work on an Unreal assignment. Keep them out
// of source analysis and all file previews, even if the file is valid UTF-8.
fn index_kind(path:&Path)->Option<&'static str> {
    if path.extension().is_some_and(|ext|ext.eq_ignore_ascii_case("py"))
        && path.starts_with("Tools/Unreal")
        && path.components().all(|part|part.as_os_str().to_str().is_some_and(sources::eligible)) {
        return Some("Unreal tool");
    }
    kind(path)
}

#[derive(Serialize)]
pub struct Entry {
    path:String,bytes:u64,modified:Option<u64>,kind:&'static str,links:Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    test_declaration:Option<bool>,
}
#[derive(Serialize)]
pub struct Index {pub profile:jobs::Profile,entries:Vec<Entry>,truncated:bool,git:bool,analysed:usize}

// A best-effort map hint only. Reuse the bounded source read and return a
// flag, never source text. A declaration does not mean a check ran or passed.
fn declares_tests(source:&str)->bool{
    source.lines().take(4000).any(|line|{
        let line=line.trim_start();
        ["#[test]","#[tokio::test]","[Test]","[UnityTest]","[TestCase(","[Fact]","[Theory]",
         "IMPLEMENT_SIMPLE_AUTOMATION_TEST(","IMPLEMENT_COMPLEX_AUTOMATION_TEST("]
            .iter().any(|&marker|line.starts_with(marker))||
        ["test(","it(","describe(","Deno.test(","QUnit.test("].iter().any(|&marker|
            line.strip_prefix(marker).is_some_and(|args|args.trim_start().starts_with(['"', '\'', '`'])))
    })
}

#[test]
fn declaration_hint_ignores_save_code_and_comments(){
    for source in ["const latestSave = 1;","// test('save', fn)","const example = \"[Test]\";","test(player)"]{
        assert!(!declares_tests(source));
    }
    for source in ["  it('retries', fn)","test(\"save\", fn)","[UnityTest]","IMPLEMENT_SIMPLE_AUTOMATION_TEST(Replay, ...)", "#[test]"]{
        assert!(declares_tests(source));
    }
}

// Deliberately conservative. Only resolve a reference when a stem is unique.
fn references(source:&str, names:&HashMap<String,Option<usize>>, scenes:&HashMap<String,Option<usize>>, own:usize) -> BTreeSet<usize>{
    let mut links=BTreeSet::new();
    for l in source.lines().take(4000) {
        let l=l.trim();
        if l.starts_with("//")||l.starts_with("--"){continue;}
        // Only count a literal scene name on a load call. These are hints
        // for the map and import order, never proof of a working route.
        if !scenes.is_empty()&&["LoadScene(","LoadSceneAsync(","OpenLevel(","change_scene_to_file("].iter().any(|&call|l.contains(call)){
            if let Some(path)=l.split('"').nth(1){
                let name=path.rsplit('/').next().unwrap_or_default().split('.').next().unwrap_or_default();
                if let Some(Some(other))=scenes.get(name){links.insert(*other);}
            }
            if links.len()>=24 {break;}
        }
        if !(l.contains("require(")||l.contains("import ")||l.contains(" from ")||l.contains("GetComponent<")||l.contains("AddComponent<")){continue;}
        for word in l.split(|c:char|!c.is_alphanumeric()&&c!='_') {
            if let Some(Some(other))=names.get(word) {
                if *other!=own {links.insert(*other);}
            }
        }
        if links.len()>=24 {break;}
    }
    links
}

#[test]
fn unique_referenced_scenes_reach_import_ranking(){
    let scenes=HashMap::from([("Main".into(),Some(1)),("Intro".into(),None)]);
    let script=r#"SceneManager.LoadScene("Intro");
        UGameplayStatics::OpenLevel(GetWorld(), TEXT("/Game/Maps/Main"));"#;
    assert_eq!(references(script,&HashMap::new(),&scenes,0),BTreeSet::from([1]));
}

pub fn index(root:&Path)->Result<Index,String>{
    if !root.is_absolute() || !root.is_dir() || root.parent().is_none(){return Err("Choose the game folder, not a drive or file.".into());}
    let (list,truncated)=sources::scan_with(root,index_kind)?;
    let mut entries:Vec<_>=list.into_iter().filter_map(|(path,bytes,modified)|{
        let kind=index_kind(Path::new(&path))?;
        Some(Entry{path,bytes,modified,kind,links:vec![],test_declaration:None})
    }).collect();
    let mut profile=jobs::inspect(root);
    if profile.engine=="Auto" && entries.iter().any(|e|e.path.ends_with(".rbxl")||e.path.ends_with(".rbxlx")){profile.engine="Roblox".into();}
    let mut names=HashMap::new();
    let mut scenes=HashMap::new();
    for (i,e) in entries.iter().enumerate().filter(|(_,e)|matches!(e.kind,"Script"|"Scene")){
        if let Some(stem)=Path::new(&e.path).file_stem().and_then(|s|s.to_str()){
            if e.kind=="Script"{
                let name=stem.trim_end_matches(".client").trim_end_matches(".server");
                names.entry(name.to_owned()).and_modify(|id|*id=None).or_insert(Some(i));
            }else if matches!(e.path.rsplit('.').next(),Some("unity"|"umap"|"tscn")){
                scenes.entry(stem.to_owned()).and_modify(|id|*id=None).or_insert(Some(i));
            }
        }
    }
    let mut remaining=8_000_000;
    let mut analysed=0;
    for i in 0..entries.len(){
        let e=&entries[i];
        if analysed>=600 {break;}
        if e.kind!="Script" || e.bytes>remaining || e.bytes>262144 {continue;}
        if let Ok(source)=sources::read(root,&e.path){
            remaining-=e.bytes;
            analysed+=1;
            let test_declaration=declares_tests(&source).then_some(true);
            let links=references(&source,&names,&scenes,i).into_iter().map(|j|entries[j].path.clone()).collect();
            entries[i].links=links;
            entries[i].test_declaration=test_declaration;
        }
    }
    Ok(Index{profile,entries,truncated,git:root.join(".git").exists(),analysed})
}

pub fn asset(root:&Path,rel:&str)->Result<Vec<u8>,String>{
    let clip=rel.to_ascii_lowercase().ends_with(".anim");
    if !clip&&!matches!(kind(Path::new(rel)),Some("Image"|"GLB"|"Audio")){return Err("Select an image, audio file, Unity clip or embedded GLB.".into());}
    let path=sources::resolve(root,rel)?;
    let mut buf=vec![];
    let limit=32*1024*1024;
    std::fs::File::open(path).map_err(|e|e.to_string())?.take(limit+1).read_to_end(&mut buf).map_err(|e|e.to_string())?;
    if buf.len()>limit as usize{return Err("Preview supports assets up to 32 MB.".into());}
    Ok(buf)
}

// These paths are evidence from a specialist, not trusted project paths. Check
// individual segments before Path can silently collapse a dot or empty part.
fn content_path(raw: &str) -> Result<String, String> {
    if raw.len() > 1024 || raw.chars().any(|c| c.is_control() || "<>:\"|?*,".contains(c)) {
        return Err("Invalid Unreal Content path.".into());
    }
    let path = raw.replace('\\', "/");
    let mut parts = path.split('/');
    if parts.next() != Some("Content") ||
        !parts.all(|p| !p.is_empty() && p.len() <= 255 && sources::eligible(p)) {
        return Err("Use project-relative paths under Content without empty or hidden components.".into());
    }
    Ok(path)
}

fn check_loaded_files(root: &Path, scope: &str, paths: &[String],loaded_bytes:&[u64]) -> Result<(), String> {
    if paths.is_empty() || paths.len() > 128 || scope.len() > 1500 {
        return Err("Report 1–128 Unreal outputs within the assigned Content paths.".into());
    }
    let approved = scope.split(',').map(|p| content_path(p.trim_matches(' ')))
        .collect::<Result<Vec<_>, _>>()?;
    if !root.is_absolute() || root.parent().is_none() ||
        !root.symlink_metadata().is_ok_and(|m| m.is_dir() && sources::regular(&m)) {
        return Err("Use an ordinary project folder for Unreal asset verification.".into());
    }
    if loaded_bytes.len()!=paths.len()||loaded_bytes.contains(&0){
        return Err("A load result with file size is required for each staged output.".into());
    }
    let mut gaps=Vec::new();
    for (raw,bytes) in paths.iter().zip(loaded_bytes) {
        let rel = content_path(raw)?;
        if rel == "Content" || !approved.iter().any(|base| Path::new(&rel).starts_with(base)) {
            return Err(format!("The reported file is outside the assigned Content paths: {rel}"));
        }
        // resolve checks every component for links and Windows reparse points.
        // Runtime streams may use custom extensions. Never open their contents.
        let verified = sources::resolve(root, &rel).is_ok_and(|file|
            file.symlink_metadata().is_ok_and(|m| m.is_file() && sources::regular(&m) && m.len()==*bytes));
        if !verified {
            gaps.push(rel);
        }
    }
    if !gaps.is_empty(){
        return Err(format!("Missing or changed since the reported load — {}.",gaps.join(", ")));
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn verify_unreal_content(
    project_id: i64,
    scope: String,
    paths: Vec<String>,
    loaded_bytes: Vec<u64>,
    store: tauri::State<'_, Store>,
) -> Result<(), String> {
    let root = store.project(project_id)?.path;
    tauri::async_runtime::spawn_blocking(move || check_loaded_files(Path::new(&root), &scope, &paths,&loaded_bytes))
        .await.map_err(|e| e.to_string())?
}

#[derive(Serialize)]
pub struct Adapter {path:String,acp:bool}
pub fn adapter(store:&Store,project:i64)->Result<Option<Adapter>,String>{
    store.conn.lock().map_err(|e|e.to_string())?
        .query_row("SELECT path,acp FROM studio_adapters WHERE project_id=?1",[project],|r|Ok(Adapter{path:r.get(0)?,acp:r.get(1)?}))
        .optional().map_err(|e|e.to_string())
}
pub(crate) fn valid_adapter(path: &str) -> bool {
    if path.contains(['"', '\n', '\r']) { return false; }
    #[cfg(windows)]
    { Path::new(path).is_absolute() && Path::new(path).is_file() && path.to_ascii_lowercase().ends_with(".exe") }
    #[cfg(unix)]
    { crate::detect::executable(Path::new(path)) }
}

pub fn register(store:&Store,id:i64,path:Option<String>,acp:bool)->Result<(),String>{
    store.project(id)?;
    let db=store.conn.lock().map_err(|e|e.to_string())?;
    if let Some(path)=path {
        if !valid_adapter(&path){
            return Err("Choose an executable ACP program on this computer.".into());
        }
        db.execute("INSERT OR REPLACE INTO studio_adapters(project_id,path,acp) VALUES(?1,?2,?3)",rusqlite::params![id,path,acp]).map_err(|e|e.to_string())?;
    } else {
        db.execute("DELETE FROM studio_adapters WHERE project_id=?1",[id]).map_err(|e|e.to_string())?;
    }
    Ok(())
}
pub fn override_for(store:&Store,id:i64,agent:&str)->Result<Option<String>,String>{
    if agent!="imported"{return Ok(None);}
    let a=adapter(store,id)?.ok_or("Import a trusted ACP executable for this project first.")?;
    if !valid_adapter(&a.path){return Err("The imported agent has moved. Choose its executable again.".into());}
    Ok(Some(format!("\"{}\"{}",a.path,if a.acp {" acp"}else{""})))
}

#[test]
fn indexes_existing_projects_without_executing_code(){
    let root=std::env::temp_dir().join(format!("studio-index-{}",std::process::id()));
    let dir=root.join("src");
    std::fs::create_dir_all(&dir).unwrap();
    for (name,src) in [("game.ts","import { Jump } from './Jump'"),("Jump.ts","export const Jump=4;"),("demo.png","fixture")]{
        std::fs::write(dir.join(name),src).unwrap();
    }
    std::fs::write(root.join("package.json"),r#"{"dependencies":{"three":"*"},"scripts":{"test":"do not run"}} "#).unwrap();
    let map=index(&root).unwrap();
    assert_eq!(map.profile.engine,"three.js");
    assert_eq!(map.entries.iter().find(|e|e.path=="src/game.ts").unwrap().links,["src/Jump.ts"]);
    assert!(asset(&root,"../a.png").is_err());
    assert!(asset(&root,"src/game.ts").is_err());
    assert_eq!(asset(&root,"src/demo.png").unwrap(),b"fixture");
    std::fs::write(dir.join("music.ogg"),b"fixture").unwrap();
    assert_eq!(asset(&root,"src/music.ogg").unwrap(),b"fixture");
    assert!(asset(&root,"../music.ogg").is_err());
    let store=Store::open(&root.join("db")).unwrap();
    let id=store.create_project("test",root.to_str().unwrap()).unwrap().id;
    assert!(override_for(&store,id,"imported").is_err());
    let exe=root.join(if cfg!(windows) {"Test Agent.exe"} else {"Test Agent"});
    std::fs::write(&exe,"fake").unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert!(!valid_adapter(exe.to_str().unwrap()));
        std::fs::set_permissions(&exe,std::fs::Permissions::from_mode(0o700)).unwrap();
    }
    register(&store,id,Some(exe.display().to_string()),true).unwrap();
    assert_eq!(override_for(&store,id,"imported").unwrap().unwrap(),format!("\"{}\" acp",exe.display()));
    assert!(override_for(&store,id+1,"imported").is_err());
    register(&store,id,None,false).unwrap();
    assert!(adapter(&store,id).unwrap().is_none());
}

#[test]
fn unreal_python_tools_are_metadata_only() {
    let root=std::env::temp_dir().join(format!("studio-unreal-tools-{:x}",getrandom::u64().unwrap()));
    let tools=["Tools/Unreal/Import.py","Tools/Unreal/Sky/Batch.py"];
    let other=["other.py","Source/Unreal/Foo.py","Tools/Other/project.py","Tools/UnrealExtra/Outside.py",
        "Nested/Tools/Unreal/Elsewhere.py","Tools/Unreal/.private/config.py","Tools/Unreal/Intermediate/output.py"];
    let contents="import scene\n";
    for rel in tools.into_iter().chain(other) {
        let file=root.join(rel);
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(file,contents).unwrap();
    }
    #[cfg(unix)]
    std::os::unix::fs::symlink(root.join("other.py"),root.join("Tools/Unreal/link.py")).unwrap();
    let result=index(&root).unwrap();
    assert_eq!(result.entries.iter().map(|e|e.path.as_str()).collect::<Vec<_>>(),tools);
    assert_eq!(result.analysed,0);
    for e in result.entries {
        assert_eq!(e.kind,"Unreal tool");
        assert_eq!(e.bytes,contents.len() as u64);
        assert!(e.modified.is_some() && e.links.is_empty());
        assert!(kind(Path::new(&e.path)).is_none());
        assert!(!sources::source(Path::new(&e.path)));
        assert!(sources::read(&root,&e.path).is_err());
        assert!(asset(&root,&e.path).is_err());
        assert!(crate::files::write_in_project(&root,&e.path,"replacement",true).is_err());
    }
    assert!(sources::list(&root).unwrap().is_empty());
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn verify_unreal_content_obeys_file_and_folder_boundaries() {
    use std::fs;
    let root=std::env::temp_dir().join(format!("studio-content-{:x}",getrandom::u64().unwrap()));
    let asset="Content/Sky/Hero.uasset";
    let stream="Content/Data/Hero.motiondata";
    let scope="Content/Sky, Content/Data/Hero.motiondata";
    for path in [asset,stream,"Content/Skybox/Hero.uasset","Content/Data/Other.motiondata",
        "Content/Data/Hero.motiondata.bak","Other/file","Source/Sky/Code.cpp"] {
        fs::create_dir_all(root.join(path).parent().unwrap()).unwrap();
        fs::write(root.join(path),[0,255]).unwrap();
    }
    fs::write(root.join("Content/Sky/empty.uasset"),[]).unwrap();
    fs::create_dir(root.join("Content/Sky/folder.uasset")).unwrap();
    let check=|scope:&str,path:&str|check_loaded_files(&root,scope,&[path.into()],&[2]);
    check_loaded_files(&root,scope,&[asset.into(),stream.into()],&[2,2]).unwrap();
    let gaps=check_loaded_files(&root,scope,&[asset.into(),"Content/Sky/Other.uasset".into(),stream.into()],&[2,3,4]).unwrap_err();
    assert!(gaps.contains("Other.uasset")&&gaps.contains(stream)&&!gaps.contains(asset));
    check("Content",stream).unwrap();
    check(r"Content\Sky",r"Content\Sky\Hero.uasset").unwrap();
    for invalid in ["Content/Sky","Content/Sky/folder.uasset","Content/Sky/missing.uasset",
        "Content/Sky/empty.uasset","Content/Skybox/Hero.uasset","Content/Data/Other.motiondata",
        "Content/Data/Hero.motiondata.bak","Source/Sky/Code.cpp","Content/Sky/./Hero.uasset",
        "Content/Sky/../Sky/Hero.uasset",r"Content\Sky\..\..\Other\file","Content/Sky//Hero.uasset",
        "/Content/Sky/Hero.uasset","C:/Content/Sky/Hero.uasset","Content/Sky/Hero.uasset:stream",
        "Content/Sky/*.uasset","Content/Sky/Hero.uasset/"] {
        assert!(check(scope,invalid).is_err(),"{invalid}");
    }
    for invalid in ["","Content/Sky,","Content,Source","Content/Sky,Content/*","Content/.",
        "Content/Sky,Content/../Other","Content/Sky,Content//Sky","Content/Sky,C:/Content"] {
        assert!(check(invalid,asset).is_err(),"{invalid}");
    }
    assert!(check_loaded_files(&root,scope,&[],&[]).is_err());
    assert!(check_loaded_files(&root,scope,&[asset.into(),"Content/Sky/missing.bin".into()],&[2,2]).is_err());
    assert!(check_loaded_files(&root,scope,&vec![asset.to_owned();129],&[2;129]).is_err());
    assert!(content_path(&format!("Content/{}sample.bin","data/".repeat(205))).is_err());
    fs::remove_dir_all(root).unwrap();
}

#[cfg(any(unix,windows))]
#[test]
fn verify_unreal_content_rejects_linked_files_and_folders() {
    use std::fs;
    #[cfg(unix)]
    use std::os::unix::fs::{symlink as symlink_dir,symlink as symlink_file};
    #[cfg(windows)]
    use std::os::windows::fs::{symlink_dir,symlink_file};
    let root=std::env::temp_dir().join(format!("studio-content-links-{:x}",getrandom::u64().unwrap()));
    let content=root.join("Content");
    fs::create_dir_all(content.join("Other")).unwrap();
    fs::write(content.join("Other/file.bin"),b"stream").unwrap();
    let linked=symlink_dir(content.join("Other"),content.join("Sky"));
    #[cfg(windows)]
    if linked.as_ref().is_err_and(|e|e.raw_os_error()==Some(1314)) {
        // Windows without Developer Mode can require elevated symlink rights.
        fs::remove_dir_all(root).unwrap();
        return;
    }
    linked.unwrap();
    symlink_file(content.join("Other/file.bin"),content.join("alias.bin")).unwrap();
    assert!(check_loaded_files(&root,"Content/Sky",&["Content/Sky/file.bin".into()],&[6]).is_err());
    assert!(check_loaded_files(&root,"Content",&["Content/alias.bin".into()],&[6]).is_err());
    fs::remove_dir_all(root).unwrap();
}

#[test]
#[ignore = "Read-only index of the existing game root specified by UGDS_INDEX_ROOT"]
fn existing_game_index(){
    let root=std::env::var("UGDS_INDEX_ROOT").expect("Set UGDS_INDEX_ROOT");
    let result=index(Path::new(&root)).unwrap();
    println!("{}: {} entries, {} analysed, {} references, {} checks, partial={}",
        result.profile.engine,result.entries.len(),result.analysed,
        result.entries.iter().map(|e|e.links.len()).sum::<usize>(),result.profile.checks.len(),result.truncated);
    assert!(!result.entries.is_empty());
    if std::env::var_os("UGDS_TEST_PREVIEW").is_some(){
        let dest=Path::new(env!("CARGO_MANIFEST_DIR")).join("../harness/artifacts/scan.json");
        std::fs::write(dest,serde_json::to_string(&result).unwrap()).unwrap();
    }
}
