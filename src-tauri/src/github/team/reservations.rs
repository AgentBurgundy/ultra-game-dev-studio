//! Advisory leases on a shared filesystem. The picker grants access to a
//! dedicated folder for this session. Sync copies cannot provide mutual exclusion.
use super::*;
use sha2::{Digest,Sha256};
use std::{collections::HashMap,sync::{LazyLock,Mutex},time::{SystemTime,UNIX_EPOCH}};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Request {
    action:String, path:String, owner:String, task:String, minutes:u64,
}
#[derive(Serialize,Deserialize,Clone)]
#[serde(deny_unknown_fields)]
struct Lease {path:String,owner:String,task:String,expires:u64,claim:String}
#[derive(Serialize)]
pub(crate) struct State {board:String,lease:Option<Lease>,mine:bool}
static BOARDS:LazyLock<Mutex<HashMap<i64,(PathBuf,String)>>> = LazyLock::new(Default::default);
fn token()->Result<String>{
    Ok(format!("{:016x}",getrandom::u64().map_err(|_|"Could not create a reservation ID.")?))
}
fn lease_key(path:&str)->String{
    Sha256::digest(path.to_lowercase().as_bytes()).iter().map(|b|format!("{b:02x}")).collect()
}

struct ReservationLock(fs::File);
impl ReservationLock {
    fn acquire(file:fs::File)->Result<Self>{
        file.try_lock().map_err(|_|"Shared file locking is busy or unsupported. Refresh the reservation.")?;
        Ok(Self(file))
    }
}
impl Drop for ReservationLock {
    fn drop(&mut self){
        // A concurrent fork can keep the descriptor alive until exec on Unix.
        let _=self.0.unlock();
    }
}

// An advisory lookup never joins the board, creates a lock or publishes
// a worker's task. A read failure is not evidence of another editor.
fn foreign_claims(board:&Path,owner:&str,paths:Vec<String>,now:u64)->Vec<String>{
    if folder(board).is_err(){return Vec::new()}
    paths.into_iter().filter(|path|{
        if !binary(path){return false}
        let item=board.join(format!("ultra-{}.json",lease_key(path)));
        if !item.symlink_metadata().is_ok_and(|m|m.is_file()&&sources::regular(&m)&&m.len()<=4096){return false}
        let Ok(file)=fs::File::open(item) else{return false};
        serde_json::from_reader::<_,Lease>(file.take(4097)).is_ok_and(|lease|
            lease.path.to_lowercase()==path.to_lowercase()&&lease.expires>now&&lease.claim!=owner)
    }).collect()
}
pub(super) async fn conflicts(project:i64,paths:Vec<String>)->Vec<String>{
    let Some((board,owner))=BOARDS.lock().ok().and_then(|b|b.get(&project).cloned()) else{return Vec::new()};
    let Ok(now)=SystemTime::now().duration_since(UNIX_EPOCH) else{return Vec::new()};
    let lookup=tokio::task::spawn_blocking(move||foreign_claims(&board,&owner,paths,now.as_secs()));
    tokio::time::timeout(std::time::Duration::from_millis(750),lookup).await.ok().and_then(|r|r.ok()).unwrap_or_default()
}
fn lease(board:&Path,owner_key:&str,r:Request,now:u64)->Result<State>{
    folder(board)?;
    if !binary(&r.path){return Err("Select a binary game asset.".into())}
    let key=lease_key(&r.path);
    let guard=board.join(format!("ultra-{key}.guard"));
    let item=board.join(format!("ultra-{key}.json"));
    let failure="This board is unavailable. Check the shared folder and refresh.";
    if guard.symlink_metadata().is_ok_and(|m|!sources::regular(&m)||!m.is_file()||m.len()!=0){return Err(failure.into())}
    let lock=fs::OpenOptions::new().read(true).write(true).create(true).truncate(false).open(&guard).map_err(|_|failure)?;
    let _lock=ReservationLock::acquire(lock)?;
    let mut current=None;
    if item.try_exists().map_err(|_|failure)? {
        let meta=item.symlink_metadata().map_err(|_|failure)?;
        if !sources::regular(&meta)||!meta.is_file()||meta.len()>4096{return Err(failure.into())}
        let saved:Lease=serde_json::from_reader(fs::File::open(&item).map_err(|_|failure)?.take(4097)).map_err(|_|failure)?;
        if saved.path.to_lowercase()!=r.path.to_lowercase(){return Err(failure.into())}
        if saved.expires>now{current=Some(saved)}
    }
    let mine=current.as_ref().is_some_and(|c|c.claim==owner_key);
    match r.action.as_str(){
        "reserve" if current.is_none()=>{
            if ![15,60,240].contains(&r.minutes)||[(&r.owner,60),(&r.task,140)].iter().any(|(s,max)|s.trim().is_empty()||s.chars().count()>*max||s.chars().any(char::is_control)){
                return Err("Enter a short public name, a task and a duration.".into())
            }
            let record=Lease{path:r.path,owner:r.owner,task:r.task,expires:now+r.minutes*60,claim:owner_key.into()};
            let tmp=board.join(format!("ultra-{}.tmp",token()?));
            let mut f=fs::File::create_new(&tmp).map_err(|_|failure)?;
            let saved=f.write_all(&serde_json::to_vec(&record).map_err(|_|failure)?).and_then(|_|f.sync_all());
            drop(f);
            if saved.and_then(|_|fs::rename(&tmp,&item)).is_err(){let _=fs::remove_file(&tmp);return Err(failure.into())}
            current=Some(record);
        }
        "release" if mine=>{
            fs::remove_file(item).map_err(|_|failure)?;
            current=None;
        }
        "check"|"reserve"|"release"=>{},
        _=>return Err("Unknown reservation action.".into()),
    }
    let mine=current.as_ref().is_some_and(|l|l.claim==owner_key);
    if let Some(l)=current.as_mut(){l.claim.clear()}
    Ok(State{board:board.display().to_string(),lease:current,mine})
}

#[tauri::command]
pub(crate) async fn team_reservation(app:tauri::AppHandle,store:tauri::State<'_,Store>,project_id:i64,request:Request)->Result<Option<State>>{
    let root=PathBuf::from(store.project(project_id)?.path);
    let unavailable="Could not open the team board.";
    if request.action=="status"{
        return Ok(BOARDS.lock().map_err(|_|unavailable)?.get(&project_id).map(|(board,_)|
            State{board:board.display().to_string(),lease:None,mine:false}))
    }
    if request.action=="choose" {
        let picker=tauri::async_runtime::spawn_blocking(move||{
            use tauri_plugin_dialog::DialogExt;
            app.dialog().file().set_title("Choose a dedicated shared folder for this game's reservations").blocking_pick_folder()
        }).await.map_err(|_|unavailable)?;
        let Some(board)=picker.and_then(|p|p.as_path().map(PathBuf::from)) else{return Ok(None)};
        folder(&board)?;
        let mut map=BOARDS.lock().map_err(|_|unavailable)?;
        let key=map.entry(project_id).or_insert((board.clone(),token()?));
        key.0=board.clone();
        return Ok(Some(State{board:board.display().to_string(),lease:None,mine:false}))
    }
    let (board,key)=BOARDS.lock().map_err(|_|unavailable)?.get(&project_id).cloned().ok_or("Select a team board first.")?;
    tokio::task::spawn_blocking(move||{
        if request.action!="release"{sources::resolve(&root,&request.path)?;}
        let now=SystemTime::now().duration_since(UNIX_EPOCH).map_err(|_|unavailable)?.as_secs();
        lease(&board,&key,request,now).map(Some)
    }).await.map_err(|_|unavailable)?
}
#[cfg(all(test,unix))]
#[test]
fn reservation_unlocks_while_a_duplicate_descriptor_remains_open(){
    let path=std::env::temp_dir().join(format!("studio-guard-{}",token().unwrap()));
    let file=fs::File::create_new(&path).unwrap();
    let other=fs::OpenOptions::new().read(true).write(true).open(&path).unwrap();
    fs::remove_file(path).unwrap();
    let held=ReservationLock::acquire(file).unwrap();
    let inherited=held.0.try_clone().unwrap();
    assert!(matches!(other.try_lock(),Err(fs::TryLockError::WouldBlock)));
    drop(held);
    let _next=ReservationLock::acquire(other).unwrap();
    drop(inherited);
}

#[cfg(test)]
#[test]
fn two_checkouts_respect_release_and_expiry(){
    let board=std::env::temp_dir().join(format!("studio-board-{}",token().unwrap()));
    fs::create_dir(&board).unwrap();
    let take=|action:&str,who:&str,now:u64|lease(&board,who,Request{action:action.into(),path:"Art/Rig.glb".into(),task:"Pose".into(),owner:who.into(),minutes:15},now).unwrap();
    assert!(take("reserve","A",0).mine);
    let paths=||vec!["Art/Rig.glb".to_owned(),"Art/Sky.glb".to_owned()];
    assert!(foreign_claims(&board,"A",paths(),1).is_empty());
    assert_eq!(foreign_claims(&board,"B",paths(),1),["Art/Rig.glb"]);
    assert!(foreign_claims(&board,"B",paths(),901).is_empty());
    assert_eq!(board.read_dir().unwrap().count(),2,"preflight must not create a lock for Sky");
    assert_eq!(take("reserve","B",1).lease.unwrap().owner,"A");
    assert!(!take("release","B",1).mine);
    assert!(take("check","A",1).mine);
    assert!(take("release","A",1).lease.is_none());
    assert!(take("reserve","B",2).mine);
    assert!(take("reserve","A",903).mine);
    fs::remove_dir_all(board).unwrap();
}
