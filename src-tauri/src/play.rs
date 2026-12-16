//! Project launch is explicitly user initiated. Never run package scripts or
//! accept executable paths, shell commands or URLs from the renderer.
use crate::{sources,spawn,store::Store};
use serde::Serialize;
use std::{collections::VecDeque,ffi::OsStr,fs,path::{Path,PathBuf},process::Command,time::{SystemTime,Duration}};
use tokio::{net::TcpListener,io::{AsyncBufReadExt,AsyncWriteExt,BufReader},sync::Mutex,task::JoinHandle};

mod unreal;
mod unity;
pub(crate) mod embedded;
pub(crate) mod unity_web;
mod web;
pub(crate) mod share;
pub(crate) use unreal::{verified_unreal_build,verify_pending_archive};

#[derive(Clone,Default,Serialize,Debug,PartialEq)]
pub struct Target {
    pub(crate) path:String,
    pub(crate) kind:&'static str,
    // A Unity player executable is often a reusable engine stub. Its mtime
    // alone cannot establish when the shipped game content was built.
    pub(crate) assets_at:Option<u64>,
    pub(crate) code_at:Option<u64>,
    // Archive choices come exclusively from native discovery. The renderer
    // can select a known variant, but cannot supply a program to execute.
    #[serde(skip_serializing_if="Option::is_none")]
    pub(crate) archive:Option<String>,
    #[serde(skip_serializing_if="Vec::is_empty")]
    pub(crate) archives:Vec<String>,
    #[serde(skip_serializing_if="Option::is_none")]
    pub(crate) stale_reason:Option<String>,
    // Content digests are computed on demand, never on every focus change.
    #[serde(skip_serializing_if="Option::is_none")]
    pub(crate) build_id:Option<String>,
    #[serde(skip_serializing_if="Option::is_none")]
    pub(crate) engine_version:Option<String>,
    #[serde(skip_serializing_if="Option::is_none")]
    pub(crate) code_id:Option<String>,
    #[serde(skip_serializing_if="Option::is_none")]
    pub(crate) content_id:Option<String>,
    #[serde(skip_serializing_if="Option::is_none")]
    pub(crate) source_id:Option<String>,
    #[serde(skip)]
    pub(crate) runtime:Option<PathBuf>,
}
#[derive(Default)]
pub struct Preview(Mutex<Option<(PathBuf,u16,JoinHandle<()>)>>);

fn valid(s:&str)->bool {
    !s.is_empty() && !s.starts_with('.') && !s.ends_with([' ','.']) && !s.contains([':', '\\','/','\0']) &&
    !matches!(s.to_ascii_lowercase().as_str(),"node_modules"|"vendor"|"library"|"obj"|"logs"|"temp"|"target"|"packagescache"|"tests"|"docs"|"coverage"|"fixtures"|"examples"|"__pycache__")
}
fn build_dir(s:&str)->bool {
    matches!(s,"build"|"builds"|"dist"|"release"|"windows"|"win64"|"mac"|"macos"|"linux"|"export"|"exports"|"webgl")
}
#[cfg(target_os="linux")]
fn linux_game(path: &Path, name: &str, output: bool) -> bool {
    use std::io::Read;
    if !output || !(name.ends_with(".x86_64") || name.ends_with(".amd64") ||
        path.with_file_name(format!("{}_Data",path.file_stem().unwrap().to_string_lossy())).is_dir())
        || !crate::detect::executable(path) { return false; }
    let mut header = [0; 4];
    fs::File::open(path).and_then(|mut f| f.read_exact(&mut header)).is_ok() && header == *b"\x7fELF"
}

fn real_folder(path:&Path)->bool {
    path.symlink_metadata().is_ok_and(|m|m.is_dir()&&sources::regular(&m))
}
fn nonempty(path:&Path)->bool {
    path.symlink_metadata().is_ok_and(|m|m.is_file()&&m.len()>0&&sources::regular(&m))
}

fn timestamp(path:&Path)->Option<u64>{
    let meta=path.symlink_metadata().ok()?;
    if !meta.is_file()||meta.len()==0||!sources::regular(&meta){return None}
    Some(meta.modified().ok()?.duration_since(SystemTime::UNIX_EPOCH).ok()?.as_secs())
}

fn unity_times(player:&Path,web:bool)->(Option<u64>,Option<u64>){
    let Some(dir)=player.parent() else{return (None,None)};
    let data=if web{
        dir.join("Build")
    }else if cfg!(target_os="macos"){
        let contents=player.join("Contents");
        let resources=contents.join("Resources");
        if !real_folder(&contents)||!real_folder(&resources){return (None,None)}
        resources.join("Data")
    }else{
        let Some(stem)=player.file_stem() else{return (None,None)};
        let mut name=stem.to_os_string();
        name.push("_Data");
        dir.join(name)
    };
    if !real_folder(&data){return (None,None)}
    let Some(entries)=data.read_dir().ok() else{return (None,None)};
    let mut assets=None;
    let mut code=None;
    for entry in entries.flatten().take(2048){
        let name=entry.file_name().to_string_lossy().to_ascii_lowercase();
        if web && name.ends_with(".wasm"){
            code=code.max(timestamp(&entry.path()));
        }else if (web&&name.ends_with(".data"))||(!web&&(name.ends_with(".assets")||
            name=="globalgamemanagers"||name=="data.unity3d"||
            name.strip_prefix("level").is_some_and(|n|n.parse::<u32>().is_ok()))){
            assets=assets.max(timestamp(&entry.path()));
        }
    }
    if !web{
        let managed=data.join("Managed");
        if real_folder(&managed){
            code=timestamp(&managed.join("Assembly-CSharp.dll"));
        }
        if code.is_none()&&cfg!(windows){code=timestamp(&dir.join("GameAssembly.dll"))}
    }
    (assets,code)
}

// Unity Web is a deliberate export. A standalone HTML prototype is never
// evidence of a Unity build, even if its timestamp is newer.
fn unity_web(dir:&Path)->bool {
    let build=dir.join("Build");
    if !real_folder(&build){return false;}
    let Ok(entries)=build.read_dir() else{return false};
    let mut loader=false;
    let mut wasm=false;
    let mut data=false;
    for entry in entries.flatten().take(256){
        let name=entry.file_name().to_string_lossy().to_ascii_lowercase();
        if !nonempty(&entry.path()){continue}
        loader|=name.ends_with(".loader.js");
        wasm|=name.ends_with(".wasm");
        data|=name.ends_with(".data");
    }
    loader&&wasm&&data
}

#[cfg(not(target_os="macos"))]
fn unity_player(path:&Path)->bool {
    let Some(stem)=path.file_stem() else{return false};
    let mut data=stem.to_os_string();
    data.push("_Data");
    let runtime=if cfg!(windows) {"UnityPlayer.dll"} else {"UnityPlayer.so"};
    real_folder(&path.with_file_name(data))&&nonempty(&path.with_file_name(runtime))
}

#[cfg(test)]
fn discover(root:&Path,engine:&str)->Result<Option<Target>,String>{
    select(root,engine,None,false,None)
}

fn select(root:&Path,engine:&str,archive:Option<&str>,verify:bool,since:Option<u64>)->Result<Option<Target>,String>{
    if !root.is_dir()||!root.is_absolute()||root.parent().is_none(){return Err("Game folder is unavailable.".into())}
    let version="ProjectSettings/ProjectVersion.txt";
    if engine=="Unreal"||((engine=="Auto"||engine.is_empty())&&crate::unreal::descriptor(root).is_ok()){
        return if verify{verified_unreal_build(root,archive,since).map(Some)}else{unreal::discover(root,archive)}
    }
    if archive.is_some(){return Err("The selected archive needs an Unreal project.".into())}
    let has_project=real_folder(&root.join("Assets"))&&sources::resolve(root,version).is_ok_and(|p|nonempty(&p));
    let web=engine=="Unity Web";
    let unity=engine=="Unity"||((engine=="Auto"||engine.is_empty())&&crate::jobs::inspect(root).engine=="Unity");
    let browser_only=web||engine=="three.js"||engine=="Browser";
    let mut dirs=VecDeque::from([(root.to_owned(),0,false)]);
    let mut found=vec![];
    let mut count=0;
    'scan: while let Some((folder,depth,output))=dirs.pop_front(){
        let Ok(entries)=folder.read_dir() else {continue};
        for e in entries.flatten(){
            count+=1;
            if count>20000 {break 'scan}
            let path=e.path();
            let Some(name)=path.file_name().and_then(OsStr::to_str).filter(|s|valid(s)) else{continue};
            let lower=name.to_ascii_lowercase();
            let Ok(meta)=path.symlink_metadata() else{continue};
            if !sources::regular(&meta){continue}
            let relative=||path.strip_prefix(root).unwrap().to_string_lossy().replace('\\',"/");
            if depth==0 && lower=="studioinputs" {continue;}
            if meta.is_dir() && lower.ends_with(".app") {
                #[cfg(target_os="macos")]
                if !browser_only && (output || depth==0) && path.join("Contents/Info.plist").is_file() && path.join("Contents/MacOS").is_dir()
                    && (!unity||real_folder(&path.join("Contents/Resources/Data"))) {
                    found.push((output,true,meta.modified().unwrap_or(SystemTime::UNIX_EPOCH),relative(),"macOS"));
                }
                continue;
            }
            if meta.is_dir()&&depth<7&&!lower.ends_with("_data"){
                if build_dir(&lower){dirs.push_front((path,depth+1,true))}
                else if !matches!(lower.as_str(),"assets"|"packages"|"projectsettings"|"plugins"){dirs.push_back((path,depth+1,output))}
                continue;
            }
            if !meta.is_file()||meta.len()==0{continue}
            #[cfg(windows)]
            let native=lower.ends_with(".exe") && (output||depth==0) &&
                (folder.join(format!("{}_Data",&name[..name.len()-4])).is_dir() ||
                 (output && !["uninstall","setup","crash","helper","redist","installer","updater","server","launcher","handler"].iter().any(|s|lower.contains(s))));
            #[cfg(target_os="linux")]
            let native=linux_game(&path,&lower,output);
            #[cfg(target_os="macos")]
            let native=false;
            let browser=matches!(lower.as_str(),"index.html"|"game.html"|"play.html"|"main.html")||
                (lower.ends_with(".html")&&(depth==0||output));
            if !native&&!browser{continue;}
            if browser_only&&!browser || unity&&browser {continue;}
            if web&&(lower!="index.html"||!unity_web(&folder)){continue;}
            #[cfg(not(target_os="macos"))]
            if unity&&!unity_player(&path){continue;}
            let kind=if browser {"Browser"} else if cfg!(windows) {"Windows"} else {"Linux"};
            found.push((output,native||lower=="index.html",meta.modified().unwrap_or(SystemTime::UNIX_EPOCH),relative(),kind));
        }
    }
    if found.is_empty()&&unity&&has_project {
        return Ok(Some(Target{path:version.into(),kind:"Unity project",..Target::default()}));
    }
    // Prefer an existing static export. A dev-server page cannot run on
    // the local preview server, which only serves files as written.
    found.sort_unstable();
    let mut pending=None;
    let mut reads=0;
    for (_,_,_,path,kind) in found.into_iter().rev(){
        if kind=="Browser"&&!web{
            if reads==32{continue}
            reads+=1;
            if web::needs_bundle(&root.join(&path))?{
                pending.get_or_insert(path);
                continue;
            }
        }
        let (assets_at,code_at)=if unity||web{unity_times(&root.join(&path),web)}else{(None,None)};
        let mut target=Target{path,kind,assets_at,code_at,..Target::default()};
        if verify&&(unity||web){
            if let Err(reason)=unity::identify(root,&mut target,web){target.stale_reason=Some(reason)}
        }
        return Ok(Some(target))
    }
    if let Some(entry)=pending{
        return Err(format!("{entry} needs a web build. Review the project's build command, export JavaScript to dist/index.html and retry. Studio never runs package scripts during discovery."))
    }
    Ok(None)
}

/// Completion-time verification is strict. An ordinary discovery target or
/// source project cannot establish that the reviewed export is unchanged.
pub(crate) fn verified_unity_build(root:&Path,engine:&str)->Result<Target,String>{
    if !matches!(engine,"Unity"|"Unity Web"){return Err("Expected a Unity player.".into())}
    let target=select(root,engine,None,true,None)?.ok_or("No Unity player is available.")?;
    if target.build_id.is_none(){
        return Err(target.stale_reason.unwrap_or_else(||"Export a Unity player before testing.".into()))
    }
    Ok(target)
}

async fn latest(root:PathBuf,engine:String,archive:Option<String>,verify:bool,since:Option<u64>)->Result<Option<Target>,String>{
    tokio::task::spawn_blocking(move||select(&root,&engine,archive.as_deref(),verify,since)).await.map_err(|e|e.to_string())?
}
#[tauri::command]
pub async fn latest_build(store:tauri::State<'_,Store>,project_id:i64,engine:Option<String>,
    archive:Option<String>,verify:Option<bool>,since:Option<u64>)->Result<Option<Target>,String>{
    latest(PathBuf::from(store.project(project_id)?.path),engine.unwrap_or_else(||"Auto".into()),archive,verify.unwrap_or(false),since).await
}
pub(crate) fn open(value:&OsStr)->Result<(),String>{
    #[cfg(windows)]
    let mut cmd=Command::new(PathBuf::from(std::env::var_os("SystemRoot").ok_or("Windows folder not found.")?).join("explorer.exe"));
    #[cfg(target_os="macos")]
    let mut cmd=Command::new("open");
    #[cfg(not(any(windows,target_os="macos")))]
    let mut cmd=Command::new("xdg-open");
    spawn::hide_window(&mut cmd).arg(value).spawn().map(|_|()).map_err(|e|e.to_string())
}
#[tauri::command]
pub fn open_game_folder(store:tauri::State<'_,Store>,project_id:i64)->Result<(),String>{
    let root=PathBuf::from(store.project(project_id)?.path);
    if !root.is_absolute()||!root.is_dir(){return Err("Game folder is unavailable.".into())}
    open(root.as_os_str())
}

#[tauri::command]
pub async fn launch_latest(store:tauri::State<'_,Store>,preview:tauri::State<'_,Preview>,checks:tauri::State<'_,crate::verify::Running>,project_id:i64,expected:String,engine:Option<String>,archive:Option<String>,build_id:Option<String>)->Result<(),String>{
    let root=PathBuf::from(store.project(project_id)?.path);
    let verify=archive.is_some()||build_id.is_some();
    let target=latest(root.clone(),engine.unwrap_or_else(||"Auto".into()),archive,verify,None).await?.ok_or("No playable game found yet.")?;
    if target.path!=expected || build_id.is_some()&&target.build_id!=build_id {return Err("The latest build changed. Click Play latest again.".into())}
    let interactive=||crate::unreal::background::Mode::load(&store,project_id).allow_interactive();
    if target.kind=="Unreal project"{
        interactive()?;
        let _check=checks.reserve(&root)?;
        let path=root.canonicalize().map_err(|_|"Project unavailable.")?;
        let mut guard=crate::unreal::background::offline(&path).await?;
        interactive()?;
        let project=crate::unreal::descriptor(&root)?;
        let mut cmd=Command::new(crate::unreal::editor(&project,false)?);
        let child=spawn::hide_window(&mut cmd).arg(crate::unreal::engine_path(&project)).spawn().map_err(|e|e.to_string())?;
        guard.remember_user_editor(child);
        return Ok(());
    }
    if target.kind=="Unity project"{
        interactive()?;
        let check=checks.reserve(&root)?;
        let mut cmd=tokio::process::Command::new(crate::verify::unity(&root)?);
        let mut child=spawn::hide_window_async(&mut cmd).arg("-projectPath").arg(&root).spawn().map_err(|e|e.to_string())?;
        // Block a second launch until Unity takes over with its own project lock.
        // This is a user-launched session. Dropping the handle never kills it.
        tokio::spawn(async move{
            while !root.join("Temp/UnityLockfile").exists() && matches!(child.try_wait(),Ok(None)){
                tokio::time::sleep(Duration::from_millis(250)).await;
            }
            drop(check);
            let _=child.wait().await;
        });
        return Ok(());
    }
    if matches!(target.kind,"macOS"|"Windows"|"Linux"){return launch_native(&root,&target)}
    let url=preview.url(&root,&target.path,None).await?;
    open(OsStr::new(&url))
}

#[tauri::command]
pub async fn launch_saved(store:tauri::State<'_,Store>,checks:tauri::State<'_,crate::verify::Running>,
    project_id:i64,plan_id:i64,build_id:String)->Result<(),String>{
    let root=PathBuf::from(store.project(project_id)?.path);
    let _check=checks.reserve(&root)?;
    // Use only saved project history. The UI selects a receipt by identity,
    // never the program to execute or the hashes to accept.
    let raw:String=store.conn.lock().map_err(|e|e.to_string())?.query_row(
        "SELECT COALESCE(json_extract(state,'$.savedPlayer'),
            CASE WHEN json_extract(state,'$.complete')=1 THEN json_extract(state,'$.player') END)
         FROM build_checkpoints WHERE project_id=?1 AND plan_id=?2",
        rusqlite::params![project_id,plan_id],|row|row.get(0)
    ).map_err(|_|"The saved player could not be found for this project.")?;
    let receipt:serde_json::Value=serde_json::from_str(&raw).map_err(|_|"Invalid player receipt.")?;
    if receipt["build_id"]!=build_id{return Err("The selected player changed. Open the project library again.".into())}
    tokio::task::spawn_blocking(move||{
        let target=unreal::saved_player(&root,&receipt)?;
        launch_native(&root,&target)
    }).await.map_err(|e|e.to_string())?
}

fn launch_native(root:&Path,target:&Target)->Result<(),String>{
    let file=root.join(&target.path);
    if target.kind=="macOS" { return open(file.as_os_str()); }
    if matches!(target.kind,"Windows"|"Linux"){
        let mut cmd=Command::new(&file);
        return spawn::hide_window(&mut cmd).current_dir(file.parent().unwrap()).spawn().map(|_|()).map_err(|e|e.to_string());
    }
    Err("Choose a native game build.".into())
}

impl Preview {
    async fn url(&self,root:&Path,entry:&str,capture:Option<std::sync::Arc<Recorder>>)->Result<String,String>{
        // Keep siblings such as src/world reachable by src/game/main.mjs.
        let (base,relative)=match entry.split_once('/') {
            Some((first,_)) if !build_dir(&first.to_ascii_lowercase()) => (root.to_owned(),entry),
            Some(_) => (root.join(entry).parent().unwrap().to_owned(),entry.rsplit('/').next().unwrap()),
            None => (root.to_owned(),entry)
        };
        let mut guard=self.0.lock().await;
        if !guard.as_ref().is_some_and(|(p,_,h)|p==&base&&!h.is_finished()){
            let socket=TcpListener::bind(("127.0.0.1",0)).await.map_err(|e|e.to_string())?;
            let port=socket.local_addr().map_err(|e|e.to_string())?.port();
            if let Some((_,_,old))=guard.take(){old.abort()}
            let dir=base.clone();
            let handle=tokio::spawn(async move {
                let permits=std::sync::Arc::new(tokio::sync::Semaphore::new(48));
                while let Ok(Ok((stream,_)))=tokio::time::timeout(Duration::from_secs(3600),socket.accept()).await{
                    let Ok(slot)=permits.clone().try_acquire_owned() else{continue};
                    let root=dir.clone();
                    let capture=capture.clone();
                    tokio::spawn(async move{
                        let _slot=slot;
                        let _=tokio::time::timeout(Duration::from_secs(30),serve(stream,&root,port,capture.as_deref())).await;
                    });
                }
            });
            *guard=Some((base,port,handle));
        }
        let port=guard.as_ref().unwrap().1;
        let mut url=tauri::Url::parse(&format!("http://127.0.0.1:{port}/")).map_err(|e|e.to_string())?;
        url.path_segments_mut().map_err(|_|"Invalid game path.")?.extend(relative.split('/'));
        Ok(url.into())
    }
}

fn asset(root:&Path,request:&str)->Option<(PathBuf,&'static str)>{
    let path=request.split('?').next()?.strip_prefix('/')?;
    let mut bytes=Vec::new();
    let mut chars=path.bytes();
    while let Some(c)=chars.next(){
        bytes.push(if c==b'%' {
            let a=(chars.next()? as char).to_digit(16)?;
            let b=(chars.next()? as char).to_digit(16)?;
            (a*16+b) as u8
        }else{c});
    }
    let rel=String::from_utf8(bytes).ok()?;
    let mut file=root.to_owned();
    for part in rel.split('/'){
        if !valid(part)||part.eq_ignore_ascii_case("StudioInputs"){return None}
        file.push(part);
        if !sources::regular(&file.symlink_metadata().ok()?){return None}
    }
    if !file.is_file()||!file.canonicalize().ok()?.starts_with(root.canonicalize().ok()?){return None}
    let mime=match file.extension()?.to_str()?.to_ascii_lowercase().as_str(){
        "js"|"mjs"=>"text/javascript","html"=>"text/html","css"=>"text/css",
        "wasm"=>"application/wasm","json"|"gltf"=>"application/json","glb"=>"model/gltf-binary",
        "png"=>"image/png","jpg"|"jpeg"=>"image/jpeg","webp"=>"image/webp","svg"=>"image/svg+xml",
        "gif"=>"image/gif","ico"=>"image/x-icon","mp3"=>"audio/mpeg","ogg"=>"audio/ogg","wav"=>"audio/wav",
        "webm"=>"video/webm","mp4"=>"video/mp4","woff2"=>"font/woff2","ttf"=>"font/ttf",
        "bin"|"data"|"fbx"|"obj"|"ktx2"|"hdr"|"basis"=>"application/octet-stream",
        "glsl"|"frag"|"vert"|"wgsl"=>"text/plain",_=>return None
    };
    Some((file,mime))
}

async fn serve<S:tokio::io::AsyncRead+tokio::io::AsyncWrite+Unpin>(stream:S,root:&Path,port:u16,capture:Option<&Recorder>)->std::io::Result<()>{
    use tokio::io::AsyncReadExt;
    let mut reader=BufReader::new(stream).take(16384);
    let mut line=String::new();
    reader.read_line(&mut line).await?;
    let mut tokens=line.split_whitespace();
    let method=tokens.next().unwrap_or("");
    let path=tokens.next().unwrap_or("");
    let mut header=String::new();
    let mut host=false;
    let mut token=false;
    let mut length=0usize;
    loop{
        header.clear();
        if reader.read_line(&mut header).await?==0{return Ok(())}
        if header.trim().is_empty(){break}
        if let Some((key,value))=header.split_once(':'){
            if key.eq_ignore_ascii_case("x-studio-frame"){token=capture.is_some_and(|r|value.trim()==r.token)}
            if key.eq_ignore_ascii_case("content-length"){length=value.trim().parse().unwrap_or(0)}
            if key.eq_ignore_ascii_case("host"){host=value.trim()==format!("127.0.0.1:{port}")}
            if key.eq_ignore_ascii_case("sec-fetch-site") && !matches!(value.trim(),"none"|"same-origin"){return Ok(())}
        }
    }
    let mut input=reader.into_inner();
    if let Some(recorder)=capture.filter(|_|host&&token&&method=="POST"&&path=="/__studio_frame"&&(48..=5_000_000).contains(&length)){
        let mut data=vec![0;length];
        input.read_exact(&mut data).await?;
        recorder.write(&data)?;
        return input.get_mut().write_all(b"HTTP/1.1 204 No Content\r\nConnection: close\r\n\r\n").await;
    }
    let mut socket=input.into_inner();
    let selected=if host&&matches!(method,"GET"|"HEAD"){asset(root,path)}else{None};
    let Some((file,mime))=selected else{return socket.write_all(b"HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n").await};
    let mut f=tokio::fs::File::open(file).await?;
    let mut len=f.metadata().await?.len();
    let script=if let Some(recorder)=capture.filter(|_|mime=="text/html"){
        format!("\n<script>{}</script>",include_str!("capture.js").replace("STUDIO_TOKEN",&recorder.token))
    }else{String::new()};
    len+=script.len() as u64;
    let response=format!("HTTP/1.1 200 OK\r\nContent-Type: {mime}\r\nContent-Length: {len}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n");
    socket.write_all(response.as_bytes()).await?;
    if method=="GET"{tokio::io::copy(&mut f,&mut socket).await?;socket.write_all(script.as_bytes()).await?;}
    Ok(())
}

impl Drop for Preview {
    fn drop(&mut self){
        if let Some((_,_,server))=self.0.get_mut().take(){server.abort()}
    }
}

struct Recorder{
    root:PathBuf, id:i64, token:String, frames:std::sync::atomic::AtomicUsize
}
impl Recorder{
    fn new(root:PathBuf,id:i64)->Self{
        use std::hash::{BuildHasher,Hasher};
        let random=||std::collections::hash_map::RandomState::new().build_hasher().finish();
        Self{root,id,token:format!("{:016x}{:016x}",random(),random()),frames:Default::default()}
    }
    fn write(&self,data:&[u8])->std::io::Result<()>{
        use std::io::{Error,Write};
        if data.len()<48||!data.starts_with(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR")||!data.ends_with(b"IEND\xaeB\x60\x82"){
            return Err(Error::other("Expected a game frame."))
        }
        let w=u32::from_be_bytes(data[16..20].try_into().unwrap());
        let h=u32::from_be_bytes(data[20..24].try_into().unwrap());
        if !(1..=1280).contains(&w)||!(1..=900).contains(&h){return Err(Error::other("Unexpected size."))}
        let n=self.frames.fetch_add(1,std::sync::atomic::Ordering::Relaxed);
        if n>=16{return Err(Error::other("Frame limit reached."))}
        let mut dir=self.root.canonicalize()?;
        for folder in ["Playtests","Captures",&format!("task-{}",self.id)]{
            dir.push(folder);
            if !dir.exists(){fs::create_dir(&dir)?}
            let meta=dir.symlink_metadata()?;
            if !meta.is_dir()||!sources::regular(&meta){return Err(Error::other("Invalid capture folder."))}
        }
        let mut file=fs::OpenOptions::new().write(true).create_new(true).open(dir.join(format!("frame-{:02}.png",n+1)))?;
        file.write_all(data)
    }
}

pub async fn for_qa(root:&Path,id:i64,engine:&str)->Option<(Preview,String)>{
    let target=latest(root.to_owned(),engine.to_owned(),None,false,None).await.ok()??;
    if target.kind!="Browser"{return None}
    let server=Preview::default();
    let recorder=std::sync::Arc::new(Recorder::new(root.to_owned(),id));
    let url=server.url(root,&target.path,Some(recorder)).await.ok()?;
    Some((server,url))
}

#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn unreal_ignores_browser_and_unverified_executables(){
        let root=std::env::temp_dir().join(format!("ultra-ue-target-{}",std::process::id()));
        fs::create_dir_all(root.join("Builds/Windows")).unwrap();
        fs::write(root.join("Sky.uproject"),r#"{"FileVersion":3,"EngineAssociation":"5.9"}"#).unwrap();
        fs::write(root.join("index.html"),"browser").unwrap();
        fs::write(root.join("Builds/Windows/Sky.exe"),"fixture").unwrap();
        for engine in ["Auto","Unreal"]{assert_eq!(discover(&root,engine).unwrap().unwrap().kind,"Unreal project")}
        #[cfg(windows)]
        {
            fs::create_dir_all(root.join("Builds/Windows/Sky/Content/Paks")).unwrap();
            fs::write(root.join("Builds/Windows/Sky/Content/Paks/Sky.pak"),"fixture").unwrap();
            assert_eq!(discover(&root,"Unreal").unwrap().unwrap().kind,"Unreal project");
        }
        fs::remove_dir_all(root).unwrap();
    }
    use tokio::io::{AsyncReadExt,AsyncWriteExt};
    async fn get(root:&Path,path:&str,capture:bool)->String{
        let port=3456;
        let (mut client,server)=tokio::io::duplex(64*1024);
        let recorder=capture.then(||Recorder::new(root.to_owned(),2));
        client.write_all(format!("GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n\r\n").as_bytes()).await.unwrap();
        serve(server,root,port,recorder.as_ref()).await.unwrap();
        let mut body=String::new();
        client.read_to_string(&mut body).await.unwrap();body
    }
    #[test]
    fn attachments_are_neither_a_game_nor_web_assets(){
        let root=std::env::temp_dir().join(format!("ugds-inputs-{}-{}",std::process::id(),SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).unwrap().as_nanos()));
        let inputs=root.join("StudioInputs");
        fs::create_dir_all(&inputs).unwrap();
        fs::write(inputs.join("index.html"),"attached sample").unwrap();
        assert!(discover(&root,"three.js").unwrap().is_none());
        assert!(sources::scan(&root).unwrap().0.is_empty());
        assert!(asset(&root,"/Studio%49nputs/index.html").is_none());
        fs::remove_dir_all(root).unwrap();
    }
    #[tokio::test]
    async fn unity_ignores_browser_prototypes_and_requires_a_real_target(){
        let root=std::env::temp_dir().join(format!("ugds-unity-{}-{}",std::process::id(),SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).unwrap().as_nanos()));
        let web=root.join("Builds/Web");
        fs::create_dir_all(web.join("Build")).unwrap();
        fs::write(web.join("index.html"),"old browser game").unwrap();
        assert_eq!(discover(&root,"Unity").unwrap(),None);
        assert_eq!(discover(&root,"Unity Web").unwrap(),None);
        assert!(for_qa(&root,1,"Unity").await.is_none());
        fs::create_dir_all(root.join("Assets")).unwrap();
        fs::create_dir_all(root.join("ProjectSettings")).unwrap();
        fs::write(root.join("ProjectSettings/ProjectVersion.txt"),"m_EditorVersion: 6000.0.1f1").unwrap();
        assert_eq!(discover(&root,"Auto").unwrap().unwrap().kind,"Unity project");
        assert_eq!(discover(&root,"three.js").unwrap().unwrap().kind,"Browser");
        let out=root.join("Builds/Desktop");
        fs::create_dir_all(&out).unwrap();
        fs::write(out.join("helper.exe"),"fake").unwrap();
        fs::write(out.join("Ghost.exe"),"fake").unwrap();
        assert_eq!(discover(&root,"Unity").unwrap().unwrap().kind,"Unity project");
        fs::create_dir_all(out.join("Ghost_Data")).unwrap();
        #[cfg(windows)]
        fs::write(out.join("UnityPlayer.dll"),"fixture").unwrap();
        #[cfg(target_os="linux")]
        {
            use std::os::unix::fs::PermissionsExt;
            let player=out.join("Ghost.x86_64");
            fs::write(&player,b"\x7fELF").unwrap();
            fs::set_permissions(&player,fs::Permissions::from_mode(0o755)).unwrap();
            fs::write(out.join("UnityPlayer.so"),"fixture").unwrap();
        }
        #[cfg(target_os="macos")]
        {
            let contents=out.join("Ghost.app/Contents");
            fs::create_dir_all(contents.join("Resources/Data")).unwrap();
            fs::create_dir_all(contents.join("MacOS")).unwrap();
            fs::write(contents.join("Info.plist"),"fixture").unwrap();
        }
        let data=if cfg!(target_os="macos"){out.join("Ghost.app/Contents/Resources/Data")}else{out.join("Ghost_Data")};
        let managed=data.join("Managed");
        fs::create_dir_all(&managed).unwrap();
        let dll=managed.join("Assembly-CSharp.dll");
        let assets=data.join("sharedassets0.assets");
        fs::write(&dll,"old gameplay").unwrap();
        fs::write(&assets,"current data").unwrap();
        fs::File::options().write(true).open(&dll).unwrap().set_modified(SystemTime::UNIX_EPOCH+Duration::from_secs(1600000000)).unwrap();
        for f in ["game.loader.js","game.wasm","game.data"]{
            fs::write(web.join("Build").join(f),"fixture").unwrap();
        }
        fs::write(web.join("index.html"),"newer web build").unwrap();
        for engine in ["Unity","Auto"]{
            let player=discover(&root,engine).unwrap().unwrap();
            assert!(player.path.starts_with("Builds/Desktop/Ghost."));
            assert_eq!(player.code_at,Some(1600000000));
            assert_eq!(player.assets_at,timestamp(&assets));
        }
        assert_eq!(discover(&root,"Unity Web").unwrap().unwrap().path,"Builds/Web/index.html");
        assert_eq!(discover(&root,"Unity Web").unwrap().unwrap().assets_at,timestamp(&web.join("Build/game.data")));
        assert!(discover(&root,"Unity").unwrap().unwrap().build_id.is_none());
        assert!(discover(&root,"Unity Web").unwrap().unwrap().build_id.is_none());
        let script=root.join("Assets/Game.cs");
        fs::write(&script,"class A {}").unwrap();
        for (engine,code,content) in [("Unity",dll.clone(),assets),("Unity Web",web.join("Build/game.wasm"),web.join("Build/game.data"))]{
            let check=||verified_unity_build(&root,engine).unwrap();
            let first=check();
            assert_eq!(first.engine_version.as_deref(),Some("6000.0.1f1"));
            assert!(first.build_id.is_some());
            fs::create_dir_all(root.join("Library")).unwrap();
            fs::write(root.join("Library/cache.bin"),"cache").unwrap();
            assert_eq!(check(),first);
            // Change bytes without changing size, timestamp, executable or revision.
            let change=|path:&Path|{
                let at=path.metadata().unwrap().modified().unwrap();
                let mut data=fs::read(path).unwrap();
                data[0]^=1;
                fs::write(path,data).unwrap();
                fs::File::options().write(true).open(path).unwrap().set_modified(at).unwrap();
            };
            change(&content);
            let repacked=check();
            assert_ne!(repacked.content_id,first.content_id);
            assert_eq!(repacked.code_id,first.code_id);
            assert_ne!(repacked.build_id,first.build_id);
            change(&code);
            let recompiled=check();
            assert_ne!(recompiled.code_id,repacked.code_id);
            assert_ne!(recompiled.build_id,repacked.build_id);
            change(&script);
            let edited=check();
            assert_ne!(edited.source_id,recompiled.source_id);
            assert_ne!(edited.build_id,recompiled.build_id);
            assert_eq!(edited.code_id,recompiled.code_id);
            let qa=serde_json::json!({"target":first.path,"buildId":first.build_id});
            let result=crate::evidence::package_identity("Unity package identity",&qa,Ok(edited));
            assert_eq!(result.status,"Skipped");
        }
        fs::remove_file(dll).unwrap();
        assert!(verified_unity_build(&root,"Unity").is_err());
        assert!(select(&root,"Unity",None,true,None).unwrap().unwrap().stale_reason.is_some());
        assert!(discover(&root,"Unity").unwrap().unwrap().stale_reason.is_none());
        fs::remove_dir_all(&root).unwrap();
    }

    #[tokio::test]
    async fn browser_source_needs_a_build_and_dist_runs_offline(){
        let root=std::env::temp_dir().join(format!("ugds-web-{:x}",getrandom::u64().unwrap()));
        fs::create_dir(&root).unwrap();
        fs::write(root.join("index.html"),"<SCRIPT type='module' SRC='/src/main.tsx'></SCRIPT>").unwrap();
        fs::write(root.join("package.json"),r#"{"scripts":{"build":"echo ran > script-output.txt"}}"#).unwrap();
        for engine in ["three.js","Browser","Auto"]{
            assert!(discover(&root,engine).unwrap_err().contains("dist/index.html"));
        }
        assert!(for_qa(&root,1,"three.js").await.is_none());
        let dist=root.join("dist");
        fs::create_dir_all(dist.join("assets")).unwrap();
        fs::write(dist.join("index.html"),"<script type='module' src='/assets/main.js'></script>").unwrap();
        fs::write(dist.join("assets/main.js"),"window.started = true").unwrap();
        let t=discover(&root,"three.js").unwrap().unwrap();
        assert_eq!(t.path,"dist/index.html");
        let preview=Preview::default();
        let url=preview.url(&root,&t.path,None).await.unwrap();
        assert!(url.starts_with("http://127.0.0.1:")&&url.ends_with("/index.html"));
        let guard=preview.0.lock().await;
        let (base,_,server)=guard.as_ref().unwrap();
        assert_eq!(base,&dist);
        assert!(get(base,"/index.html",false).await.contains("/assets/main.js"));
        assert!(get(base,"/assets/main.js",false).await.ends_with("window.started = true"));
        server.abort();
        assert!(!root.join("script-output.txt").exists());
        fs::remove_dir_all(&root).unwrap();
    }
    #[tokio::test]
    async fn nested_game_preview_and_qa_are_separate_and_local(){
        let discover=|root:&Path|super::discover(root,"Auto");
        let root=std::env::temp_dir().join(format!("ugds-play-{}-{:?}",std::process::id(),SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).unwrap().as_nanos()));
        let game=root.join("src/game");
        fs::create_dir_all(&game).unwrap();
        assert_eq!(discover(&root).unwrap(),None);
        fs::write(game.join("index.html"),"<canvas></canvas>").unwrap();
        fs::write(game.join("main.mjs"),"export const game=1;").unwrap();
        fs::write(root.join(".private.json"),"{}").unwrap();
        let t=discover(&root).unwrap().unwrap();
        assert_eq!(t.path,"src/game/index.html");
        let url=format!("/{}",t.path);
        assert!(get(&root,&url,false).await.ends_with("</canvas>"));
        assert!(get(&root,"/src/game/main.mjs?v=1",false).await.contains("text/javascript"));
        for blocked in ["/%2e%2e/game.js","/.private.json","/C:%5cfile.js","/src/game/../game/index.html"]{
            assert!(get(&root,blocked,false).await.contains("404"))
        }
        let injected=get(&root,&url,true).await;
        assert!(injected.contains("requestAnimationFrame")&&!injected.contains("STUDIO_TOKEN"));
        let recorder=Recorder::new(root.clone(),3);
        assert!(recorder.write(b"invalid").is_err());
        let (mut client,server)=tokio::io::duplex(20000);
        let png=b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\0\x01\0\0\0\x01\x08\x04\0\0\0\xb5\x1c\x0c\x02\0\0\0\x0bIDAT\x78\xda\x63\xfc\xff\x1f\0\x03\x03\x02\0\xef\x97\xda\x2a\0\0\0\0IEND\xaeB\x60\x82";
        client.write_all(format!("POST /__studio_frame HTTP/1.1\r\nHost: 127.0.0.1:3456\r\nX-Studio-Frame: {}\r\nContent-Length: {}\r\n\r\n",recorder.token,png.len()).as_bytes()).await.unwrap();
        client.write_all(png).await.unwrap();
        serve(server,&root,3456,Some(&recorder)).await.unwrap();
        assert_eq!(fs::read(root.join("Playtests/Captures/task-3/frame-01.png")).unwrap(),png);
        fs::create_dir_all(root.join("Builds/Windows")).unwrap();
        fs::write(root.join("Builds/Windows/CrashHandler.exe"),"fake").unwrap();
        assert_eq!(discover(&root).unwrap().unwrap(),t);
        fs::write(root.join("Builds/Windows/Game.exe"),"fake").unwrap();
        #[cfg(windows)]
        assert_eq!(discover(&root).unwrap().unwrap().kind,"Windows");
        #[cfg(unix)]
        assert_eq!(discover(&root).unwrap().unwrap(),t);
        #[cfg(target_os="linux")]
        {
            use std::os::unix::fs::PermissionsExt;
            let file=root.join("Builds/Game.x86_64");
            fs::write(&file,b"\x7fELF").unwrap();
            assert_eq!(discover(&root).unwrap().unwrap(),t);
            fs::set_permissions(&file,fs::Permissions::from_mode(0o755)).unwrap();
            assert_eq!(discover(&root).unwrap().unwrap().kind,"Linux");
        }
        #[cfg(target_os="macos")]
        {
            let app=root.join("Builds/Game.app/Contents");
            fs::create_dir_all(app.join("MacOS")).unwrap();
            fs::write(app.join("Info.plist"),"test").unwrap();
            assert_eq!(discover(&root).unwrap().unwrap().kind,"macOS");
        }
        fs::remove_dir_all(&root).unwrap();
    }
}
