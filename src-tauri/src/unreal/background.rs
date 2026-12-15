//! Serialize only editor work. The lock is held by the ACP session until it
//! disconnects. A user's editor is borrowed, never stored as an owned child.
use super::{descriptor,editor,mcp};
use crate::{spawn,store::Store};
use serde_json::{json,Value};
use std::{collections::HashMap,net::TcpListener,path::{Path,PathBuf},process::{Child,Command,Stdio},sync::atomic::{AtomicU64,Ordering},
    sync::{atomic::AtomicBool,Arc,Mutex,OnceLock},time::Duration};
use tokio::sync::{Mutex as Gate,OwnedMutexGuard};
use tokio::time::sleep;
#[cfg(test)]
mod tests;

const IDLE:Duration=Duration::from_secs(90);
#[derive(Clone,Copy,PartialEq,Eq,Debug)]
pub enum Mode{Auto,Headless,Manual}
impl Mode{
    fn parse(value:&str)->Result<Self,String>{
        match value{"auto"=>Ok(Self::Auto),"headless"=>Ok(Self::Headless),"manual"=>Ok(Self::Manual),_=>Err("Unknown engine policy".into())}
    }
    pub fn load(store:&Store,id:i64)->Self{
        use rusqlite::OptionalExtension;
        let Ok(db)=store.conn.lock() else{return Self::Manual};
        match db.query_row("SELECT mode FROM engine_mode WHERE project_id=?1",[id],|r|r.get::<_,String>(0)).optional(){
            Ok(None)=>Self::Auto,Ok(Some(s))=>Self::parse(&s).unwrap_or(Self::Manual),Err(_)=>Self::Manual
        }
    }
    pub fn allow_interactive(self)->Result<(),String>{
        if self==Self::Headless{return Err("Headless only disables live editors. Choose Automatic or Manual in Engine control.".into())}
        Ok(())
    }
    fn name(self)->&'static str{match self{Self::Auto=>"auto",Self::Headless=>"headless",Self::Manual=>"manual"}}
}

#[derive(Clone,Copy,PartialEq,Eq,Debug)]
pub enum Need { Files, Edit, Render }

fn contains_any(text:&str, terms:&[&str])->bool {
    terms.iter().any(|term|text.contains(term))
}

// Use the request, not the compiled brief. The latter includes generic advice
// about testing and screenshots even for a simple source edit.
pub fn visual_qa(goal:&str)->bool {
    let text=goal.to_lowercase();
    !contains_any(&text, &["files only","no editor","headless","no graphics","no render","without render",
        "no screenshot","skip screenshot","without screenshot","do not capture","don't capture",
        "do not take","don't take","avoid screenshot","do not render","don't render",
        "skip visual","no visual","without visual","automated tests only","automation only"])
        && contains_any(&text, &["visual qa","visual check","visual test","visual review","screenshot",
            "screen shot","capture frame","capture a frame","gameplay capture","render preview"])
}

pub fn need(role:&str,goal:&str,scope:&str)->Need {
    if matches!(role,"review"|"orchestrator"|"import"|"concept"|"branding"|"narrative"|"storyboard"){
        return Need::Files
    }
    let goal=goal.to_lowercase();
    if contains_any(&goal,&["files only","file only","source only","code only","no editor","without the editor",
        "without opening","do not open","don't open","headless only","no mcp","without mcp","commandlet only"]){
        return Need::Files
    }
    let path=scope.replace('\\',"/").to_lowercase();
    let content=path.split(',').map(str::trim).any(|item|item=="content"||item.starts_with("content/")||
        item.ends_with(".uasset")||item.ends_with(".umap"));
    let render=visual_qa(&goal)||matches!(role,"shaders"|"materials"|"post-process"|"lighting"|"cinematography")||
        contains_any(&goal,&["viewport","lighting pass","niagara","material instance","gpu profile"]);
    if render && !contains_any(&goal,&["no render","no graphics","without render","headless","no viewport"]){
        return Need::Render
    }
    // Source and batch-tool specialists can work before the project has
    // an imported level. Explicit live work still gets an editor lease.
    let source_only=path.split(',').map(str::trim).all(|p|p.starts_with("source/")||p.starts_with("tools/unreal/"));
    if content || (!source_only&&matches!(role,"interface"|"technical-art"|"animation"|"rigging"))||
        matches!(role,"world"|"cinematic-animation"|"cinematic-engineering")||
        contains_any(&goal,&["blueprint",".uasset",".umap","control rig","mcp","editor tools","pcg graph",
            "sequencer","unreal editor","place actors","author level","import mesh","import asset"]){
        return Need::Edit
    }
    Need::Files
}

struct Owned{child:Child,port:u16,instance:String,render:bool}
impl Owned{
    fn exited(&mut self)->bool{matches!(self.child.try_wait(),Ok(Some(_)))}
}
// Only an unfinished launch can be cancelled by killing its child. After MCP
// verification the editor may have unsaved work and only ExitEditor is allowed.
struct Boot(Option<Child>);
impl Drop for Boot{
    fn drop(&mut self){
        if let Some(mut c)=self.0.take(){
            if c.try_wait().is_ok_and(|s|s.is_none()){
                let _=c.kill();
                std::thread::spawn(move||{let _=c.wait();});
            }
        }
    }
}
#[derive(Default)]
struct Managed{
    child:Option<Owned>,
    // A user clicking Play latest owns that editor. Keep the handle only
    // to detect another launch before the editor can start its MCP server.
    interactive:Option<Child>,
    generation:u64,
}
const BATCH_EDITOR_BUSY:&str="Unreal Editor has this project open and can lock its modules. Save your work, close this project in Unreal, then choose Continue build. Studio left your editor running.";
impl Managed {
    fn tracked_editor(&mut self)->bool{
        if self.interactive.as_mut().is_some_and(|c|c.try_wait().is_ok_and(|s|s.is_some())){
            self.interactive=None;
        }
        self.interactive.is_some()
    }
    async fn check_available(&mut self,root:&Path,slot:&Slot,batch:bool)->Result<(),String>{
        let reason=if self.tracked_editor(){
            if batch{BATCH_EDITOR_BUSY}else{"Studio already opened this project in Unreal Editor. Check the existing window before opening another."}
        }else{
            let mut state=project_activity(root).await;
            // A short commandlet often exits between writing its last log and
            // the next job asking for access. Give it time to release its files.
            if state==Activity::Task{
                slot.show("checking","Waiting for a background Unreal task to finish",None,false);
                for _ in 0..20{
                    sleep(Duration::from_millis(400)).await;
                    if !locked_log(root){break}
                }
                state=project_activity(root).await;
            }
            match state{
                Activity::Free=>{
                    if slot.status.lock().unwrap()["phase"]=="checking"{
                        slot.show("ready","The project is available again",None,false);
                    }
                    return Ok(())
                },
                Activity::Editor if batch=>BATCH_EDITOR_BUSY,
                Activity::Editor=>"An Unreal Editor process is using this project. Use the running editor or close it before opening another.",
                Activity::Task=>"A background Unreal commandlet is using this project. Retry when the task finishes.",
                Activity::Unknown=>"A project log is locked and Studio could not verify its owner. Retry when the background task finishes.",
            }
        };
        slot.show("occupied",reason,None,false);
        Err(reason.into())
    }
}

// A writer in Saved/Logs is only a clue. Standalone games, commandlets,
// third-party tools and the editor can all hold these handles.
#[cfg(windows)]
fn locked_log(root:&Path)->bool {
    use std::os::windows::fs::OpenOptionsExt;
    let Ok(logs)=root.join("Saved/Logs").read_dir() else{return false};
    logs.flatten().any(|entry|{
        let path=entry.path();
        path.extension().is_some_and(|s|s.eq_ignore_ascii_case("log"))
            && path.symlink_metadata().is_ok_and(|m|m.is_file()&&crate::sources::regular(&m))
            && std::fs::OpenOptions::new().read(true).share_mode(1|4).open(path)
                .is_err_and(|err|err.raw_os_error()==Some(32))
    })
}
#[cfg(not(windows))]
fn locked_log(_: &Path)->bool {false}

#[derive(Debug,Clone,Copy,PartialEq,Eq)]
#[cfg_attr(not(windows),allow(dead_code))]
enum Activity{Free,Editor,Task,Unknown}

#[cfg(windows)]
async fn inspect_processes(project:&Path,query:&str)->Activity{
    // No project or process text is interpolated into PowerShell. Only the
    // classification returns to Studio. Avoid a console and bound CIM latency.
    let Some(system)=std::env::var_os("SystemRoot") else{return Activity::Unknown};
    let exe=PathBuf::from(system).join(r"System32\WindowsPowerShell\v1.0\powershell.exe");
    let mut cmd=tokio::process::Command::new(exe);
    let script=format!("{}\n{}\nGet-UltraProjectActivity $unreal $env:ULTRA_CHECK_PROJECT",
        include_str!("background/project_activity.ps1"),query);
    spawn::hide_window_async(&mut cmd).kill_on_drop(true)
        .args(["-NoLogo","-NoProfile","-NonInteractive","-Command",&script])
        .env("ULTRA_CHECK_PROJECT",super::engine_path(project))
        .stdin(Stdio::null()).stderr(Stdio::null());
    // Cold PowerShell startup can exceed five seconds on shared Windows runners.
    // Give only the test binary extra time to exercise the real classifier.
    let limit=Duration::from_secs(if cfg!(test){30}else{5});
    let Ok(Ok(out))=tokio::time::timeout(limit,cmd.output()).await else{return Activity::Unknown};
    if !out.status.success(){return Activity::Unknown}
    match out.stdout.trim_ascii(){
        b"free"=>Activity::Free,b"editor"=>Activity::Editor,b"task"=>Activity::Task,_=>Activity::Unknown
    }
}
#[cfg(windows)]
async fn project_activity(root:&Path)->Activity{
    if !locked_log(root){return Activity::Free}
    let Ok(project)=descriptor(root) else{return Activity::Unknown};
    let state=inspect_processes(&project,r#"$unreal = Get-CimInstance -ClassName Win32_Process -Filter "Name LIKE 'UnrealEditor%.exe' OR Name LIKE 'UE4Editor%.exe'" -Property Name,CommandLine"#).await;
    if state!=Activity::Free&&!locked_log(root){Activity::Free}else{state}
}
#[cfg(not(windows))]
async fn project_activity(_: &Path)->Activity{Activity::Free}
#[derive(Default)]
struct Slot{
    gate:Arc<Gate<Managed>>,
    status:Mutex<Value>,
    policy:AtomicU64,
    shutting_down:AtomicBool,
}
impl Slot{
    fn show(&self,phase:&str,detail:&str,port:Option<u16>,owned:bool){
        *self.status.lock().unwrap()=json!({"phase":phase,"detail":detail,"port":port,"owned":owned});
    }
}
static POOL:OnceLock<Mutex<HashMap<PathBuf,Arc<Slot>>>>=OnceLock::new();
fn pool()->&'static Mutex<HashMap<PathBuf,Arc<Slot>>>{POOL.get_or_init(Mutex::default)}
fn slot(root:&Path)->Arc<Slot>{
    pool().lock().unwrap().entry(root.to_path_buf()).or_default().clone()
}
pub struct Request{root:PathBuf,need:Need,mode:Mode,policy:u64,preferred:Option<u16>}
impl Request{
    pub fn new(root:PathBuf,need:Need,mode:Mode)->Self{
        let policy=slot(&root).policy.load(Ordering::Acquire);
        let preferred=mcp::active(&root);
        Self{root,need,mode,policy,preferred}
    }
    fn current(&self,slot:&Slot)->bool{
        !slot.shutting_down.load(Ordering::Acquire)&&self.policy==slot.policy.load(Ordering::Acquire)&&self.preferred==mcp::active(&self.root)
    }
}
pub struct Lease{
    slot:Arc<Slot>,root:PathBuf,guard:OwnedMutexGuard<Managed>,policy:u64,
    pub port:u16,pub report:Value,pub owned:bool,
}
fn idle_cleanup(root:PathBuf,slot:Arc<Slot>,generation:u64,delay:Duration){
    let Ok(rt)=tokio::runtime::Handle::try_current() else{return};
    rt.spawn(async move{
        sleep(delay).await;
        let mut guard=slot.gate.lock().await;
        if !slot.shutting_down.load(Ordering::Acquire)&&guard.generation==generation&&guard.child.is_some(){
            let _=close(&root,&slot,&mut guard).await;
        }
    });
}
impl Drop for Lease{
    fn drop(&mut self){
        if let Some(child)=self.guard.child.as_ref(){
            self.slot.show("idle","Waiting 90 seconds for another editor job",Some(child.port),true);
            let delay=if self.policy==self.slot.policy.load(Ordering::Acquire){IDLE}else{Duration::ZERO};
            idle_cleanup(self.root.clone(),self.slot.clone(),self.guard.generation,delay);
        }else{
            self.slot.show("ready","Your editor stays open",Some(self.port),false);
        }
    }
}
async fn close(root:&Path,slot:&Slot,managed:&mut Managed)->Result<(),String>{
    if let Some(c)=managed.child.as_mut(){
        if !c.exited(){
            slot.show("closing","Checking for unsaved work",Some(c.port),true);
            let result=tokio::time::timeout(Duration::from_secs(15),mcp::exit_owned(root,c.port,c.child.id(),&c.instance)).await
                .unwrap_or_else(|_|Err("Unreal did not confirm it was safe to exit. Editor kept open.".into()));
            for _ in 0..50{
                if c.exited(){break}
                if result.is_err(){break}
                sleep(Duration::from_millis(200)).await;
            }
            if !c.exited(){
                let reason=result.err().unwrap_or_else(||"Waiting for Unreal to finish closing. No forced shutdown.".to_owned());
                slot.show("retained",&reason,Some(c.port),true);
                return Err(reason)
            }
        }
        managed.child=None;
    }
    slot.show("ready","No managed editor running",None,false);
    Ok(())
}
fn command(exe:&Path,project:&Path,port:u16,render:bool)->Command{
    let mut cmd=Command::new(exe);
    cmd.arg(super::engine_path(project)).args(["-AgentMode","-Unattended","-NoSplash","-NoSound","-NoLiveCoding","-NoStartupMovies","-NoP4",
        "-ModelContextProtocolStartServer","-EnablePlugins=ModelContextProtocol,AllToolsets"])
        .arg(format!("-ModelContextProtocolPort={port}"))
        .arg(if render{"-RenderOffScreen"}else{"-NullRHI"})
        .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    spawn::hide_window(&mut cmd);
    cmd
}
pub(super) fn check_report(report:&Value)->Result<(),String>{
    if report["browser"]!=false||report["verified"]!=true{return Err("No matching editor project was verified.".into())}
    if report["playing"]!=false{return Err("Play in Editor is active or its status is unknown. Live edits are paused.".into())}
    Ok(())
}

// Read a snapshot only when nobody is editing. An advisory job never starts
// an editor, receives a writable endpoint, or waits in the writers' queue.
pub async fn snapshot(root:&Path,mode:Mode)->Option<Value>{
    if mode==Mode::Headless{return None}
    let slot=slot(root);
    let guard=slot.gate.try_lock().ok()?;
    let preferred=mcp::active(root);
    let child=guard.child.as_ref().filter(|_|mode==Mode::Auto&&preferred.is_none());
    let port=preferred.or_else(||child.map(|c|c.port))?;
    let report=mcp::probe(root,port).await.ok()?;
    if child.is_some_and(|c|!mcp::matches_owner(&report,c.child.id(),&c.instance)){return None}
    (report["verified"]==true).then_some(report)
}

async fn launch(request:&Request,slot:&Slot,managed:&mut Managed)->Result<(u16,Value),String>{
    let project=descriptor(&request.root)?;
    let exe=editor(&project,true)?;
    managed.check_available(&request.root,slot,false).await?;
    if !request.current(slot){return Err("Engine settings changed before startup.".into())}
    let render=request.need==Need::Render;
    let listener=TcpListener::bind(("127.0.0.1",0)).map_err(|e|e.to_string())?;
    let port=listener.local_addr().map_err(|e|e.to_string())?.port();
    let mut cmd=command(&exe,&project,port,render);
    cmd.current_dir(&request.root);
    drop(listener);
    slot.show("starting",if render{"Starting offscreen Unreal"}else{"Starting headless Unreal"},Some(port),true);
    let mut boot=Boot(Some(cmd.spawn().map_err(|e|format!("Unreal could not start: {e}"))?));
    let child=boot.0.as_mut().unwrap();
    // Bound startup only. A long-running agent or a busy editor is never timed out.
    let started=tokio::time::Instant::now();
    while started.elapsed()<Duration::from_secs(180){
        if !request.current(slot){return Err("Engine settings changed during startup.".into())}
        if let Some(status)=child.try_wait().map_err(|e|e.to_string())?{
            return Err(format!("Unreal exited during startup ({status}). Inspect Saved/Logs and the project's plugins."))
        }
        if let Ok(report)=mcp::probe(&request.root,port).await{
            let instance=report["instance"].as_str().unwrap_or_default().to_owned();
            if !mcp::matches_owner(&report,child.id(),&instance){
                return Err("The server did not identify the launched editor. Editor access withheld.".into())
            }
            if report["playing"].is_null(){
                sleep(Duration::from_secs(2)).await;
                continue
            }
            managed.child=Some(Owned{child:boot.0.take().unwrap(),port,instance,render});
            check_report(&report)?;
            return Ok((port,report));
        }
        sleep(Duration::from_secs(2)).await;
    }
    Err("Unreal MCP did not become ready during startup. Continuing with project files.".into())
}
async fn prepare(req:&Request,slot:&Slot,state:&mut Managed)->Result<(u16,Value),String>{
    if state.child.as_mut().is_some_and(Owned::exited){state.child=None}
    if let Some(c)=state.child.as_ref(){
        if req.mode==Mode::Auto && req.preferred.is_none() && (c.render||req.need!=Need::Render){
            let report=mcp::probe(&req.root,c.port).await?;
            if !mcp::matches_owner(&report,c.child.id(),&c.instance){return Err("The editor instance changed. No live access.".into())}
            check_report(&report)?;
            return Ok((c.port,report))
        }
        close(&req.root,slot,state).await?;
    }
    if let Some(report)=mcp::find_external(&req.root,req.preferred).await? {
        check_report(&report)?;
        return Ok((req.preferred.unwrap_or(8000),report))
    }
    if req.mode!=Mode::Auto||req.preferred.is_some(){return Err("No matching editor is available for manual access.".into())}
    launch(req,slot,state).await
}
struct Attempt{slot:Arc<Slot>,root:PathBuf,guard:Option<OwnedMutexGuard<Managed>>}
impl Drop for Attempt{
    fn drop(&mut self){
        if let Some(guard)=self.guard.as_ref(){
            if guard.child.is_some(){
                idle_cleanup(self.root.clone(),self.slot.clone(),guard.generation,IDLE)
            }else if matches!(self.slot.status.lock().unwrap()["phase"].as_str(),Some("starting"|"checking")){
                self.slot.show("ready","Editor startup cancelled",None,false);
            }
        }
    }
}
pub async fn acquire(request:Request)->Result<Lease,String>{
    if request.need==Need::Files||request.mode==Mode::Headless||
        (request.mode==Mode::Manual&&request.preferred.is_none()){
        return Err("This task uses project files only.".into())
    }
    let slot=slot(&request.root);
    let mut guard=slot.gate.clone().lock_owned().await;
    if !request.current(&slot){
        return Err("Engine settings changed. Skipping live editor access.".into())
    }
    guard.generation=guard.generation.wrapping_add(1);
    let mut attempt=Attempt{slot:slot.clone(),root:request.root.clone(),guard:Some(guard)};
    let guard=attempt.guard.as_mut().unwrap();
    if slot.status.lock().unwrap()["phase"]=="occupied"{
        slot.show("checking","Checking Unreal availability",None,false);
    }
    let (port,report)=match prepare(&request,&slot,guard).await{
        Ok(pair)=>pair,
        Err(reason)=>{
            if slot.status.lock().unwrap()["phase"]!="occupied"{
                slot.show("files",&reason,guard.child.as_ref().map(|c|c.port),guard.child.is_some());
            }
            return Err(reason)
        }
    };
    if !request.current(&slot){
        if guard.child.is_some(){let _=close(&request.root,&slot,guard).await;}
        return Err("Editor access was turned off while connecting.".into())
    }
    let owned=guard.child.is_some();
    slot.show("active",if !owned{"Using your open Unreal project"}else if guard.child.as_ref().unwrap().render{"Offscreen rendering"}else{"Headless editor"},Some(port),owned);
    Ok(Lease{root:request.root,slot,guard:attempt.guard.take().unwrap(),port,report,owned,policy:request.policy})
}
pub async fn shutdown(){
    let slots=pool().lock().unwrap().clone();
    let mut closing=tokio::task::JoinSet::new();
    for (root,slot) in slots{
        slot.shutting_down.store(true,Ordering::Release);
        slot.policy.fetch_add(1,Ordering::Release);
        closing.spawn(async move{
            // An idle cleanup may already be in its bounded graceful close.
            if let Ok(mut state)=tokio::time::timeout(Duration::from_secs(30),slot.gate.lock()).await{
                let _=close(&root,&slot,&mut state).await;
            }
        });
    }
    while closing.join_next().await.is_some(){}
}
// Hold the same project lock throughout a standalone check. A live editor
// session cannot start between the safety check and the command line launch.
pub struct Offline(OwnedMutexGuard<Managed>);
impl Offline {
    pub fn remember_user_editor(&mut self,child:Child){self.0.interactive=Some(child)}
}
pub async fn offline(root:&Path)->Result<Offline,String>{
    reserve_offline(root,false).await
}
pub async fn batch(root:&Path)->Result<Offline,String>{
    reserve_offline(root,true).await
}
async fn reserve_offline(root:&Path,batch:bool)->Result<Offline,String>{
    let slot=slot(root);
    let guard=slot.gate.clone().try_lock_owned().map_err(|_|if batch{
        "Unreal is busy. Wait for the current editor task to finish, then choose Continue build."
    }else{"Editor is busy. Standalone launch skipped."})?;
    let mut attempt=Attempt{slot:slot.clone(),root:root.to_owned(),guard:Some(guard)};
    let guard=attempt.guard.as_mut().unwrap();
    close(root,&slot,guard).await?;
    guard.check_available(root,&slot,batch).await?;
    if (!batch||descriptor(root).is_ok())&&mcp::project_open(root).await?{
        if batch{
            slot.show("occupied",BATCH_EDITOR_BUSY,None,false);
            return Err(BATCH_EDITOR_BUSY.into())
        }
        return Err("This project is open in Unreal. Skipped opening a second instance.".into())
    }
    if slot.shutting_down.load(Ordering::Acquire){return Err("Studio is shutting down.".into())}
    Ok(Offline(attempt.guard.take().unwrap()))
}
pub async fn release_idle(root:&Path)->Result<(),String>{
    let slot=slot(root);
    let mut state=slot.gate.try_lock().map_err(|_|"An editor job is active. Wait for it to finish or stop its task.")?;
    close(root,&slot,&mut state).await
}
pub async fn forget(root:&Path){
    mcp::disable(root);
    preference_changed(root);
    let _=release_idle(root).await;
}
pub(super) fn preference_changed(root:&Path){
    slot(root).policy.fetch_add(1,Ordering::Release);
}
pub(super) fn owned_port(root:&Path,port:u16)->bool {
    let slot=slot(root);
    let state=slot.status.lock().unwrap();
    state["owned"]==true && state["port"]==port
}
async fn control(store:&Store,project_id:i64,action:&str)->Result<Value,String>{
    let root=PathBuf::from(store.project(project_id)?.path).canonicalize().map_err(|_|"Missing project folder")?;
    let slot=slot(&root);
    match action{
        "status"=>{
            if let Ok(mut guard)=slot.gate.try_lock(){
                if guard.child.as_mut().is_some_and(Owned::exited){
                    guard.child=None;
                    slot.show("ready","Background editor has exited",None,false);
                }else if slot.status.lock().unwrap()["phase"]=="occupied"&&!guard.tracked_editor()&&!locked_log(&root){
                    slot.show("ready","The project is available again",None,false);
                }
            }
        },
        "release"=>release_idle(&root).await?,
        text=>{
            let mode=Mode::parse(text)?;
            store.conn.lock().map_err(|e|e.to_string())?.execute("INSERT OR REPLACE INTO engine_mode(project_id,mode) VALUES(?1,?2)",rusqlite::params![project_id,mode.name()]).map_err(|e|e.to_string())?;
            slot.policy.fetch_add(1,Ordering::Release);
            if mode==Mode::Headless{mcp::disable(&root);}
            if mode!=Mode::Auto{let _=release_idle(&root).await;}
        }
    }
    let state=slot.status.lock().unwrap().clone();
    Ok(json!({"mode":Mode::load(store,project_id).name(),"editor":state}))
}
#[tauri::command]
pub async fn engine_control(store:tauri::State<'_,Store>,project_id:i64,action:String)->Result<Value,String>{
    control(&store,project_id,&action).await
}
