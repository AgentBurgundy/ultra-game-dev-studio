//! Scoped, local undo for Director builds. The UI can select recorded paths only.
//! Store before-images and final fingerprints outside the project and Git index.
use crate::{jobs, sources, store::Store, verify, workspace};
use base64::{engine::general_purpose::STANDARD, Engine};
use rusqlite::{params, OptionalExtension};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{collections::{BTreeMap, BTreeSet}, fs, io::{Read,Write}, path::{Path,PathBuf}};

const FILE_LIMIT:usize=32*1024*1024;
const TOTAL_LIMIT:usize=128*1024*1024;
const UNREADABLE:&str="skip";
const CHANGED:&str="This checkpoint has changed or expired. Reopen the build to review its files.";
const UNSAFE:&str="File is unavailable, linked or outside this project.";
fn err(e:impl std::fmt::Display)->String{e.to_string()}
fn hash(bytes:&[u8])->String{Sha256::digest(bytes).iter().map(|b|format!("{b:02x}")).collect()}
fn allowed(rel:&str)->bool{
    rel.len()<=4096 && !rel.split('/').any(|s|s.is_empty()||!sources::eligible(s)||s.chars().any(char::is_control)
        ||matches!(s.to_ascii_lowercase().as_str(),"studioinputs"|"saved")
        ||s.split(['.','-','_']).any(|word|matches!(word.to_ascii_lowercase().as_str(),
            "credentials"|"credential"|"secret"|"secrets"|"tokens"|"token"|"password"|"apikey"|"privatekey")))
        && workspace::kind(Path::new(rel)).is_some()
}
fn root(store:&Store,project:i64,plan:i64)->Result<PathBuf,String>{
    let dir=PathBuf::from(store.project(project)?.path);
    if !sources::regular(&dir.symlink_metadata().map_err(|_|UNSAFE)?){return Err(UNSAFE.into())}
    let db=store.conn.lock().map_err(err)?;
    let valid:bool=db.query_row("SELECT EXISTS(SELECT 1 FROM studio_jobs WHERE project_id=?1 AND id=?2
      AND json_extract(payload,'$.spec.role')='orchestrator')",[project,plan],|r|r.get(0)).map_err(err)?;
    if !valid{return Err("Choose a Director build in this project.".into())}
    db.execute_batch("CREATE TABLE IF NOT EXISTS director_undo(
        plan INTEGER PRIMARY KEY,project INTEGER NOT NULL,stamp TEXT NOT NULL,root TEXT NOT NULL,
        scopes TEXT NOT NULL,sealed INTEGER NOT NULL,skipped INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS director_undo_files(
        plan INTEGER NOT NULL,path TEXT NOT NULL,prior BLOB,after_hash TEXT NOT NULL,
        PRIMARY KEY(plan,path));
        CREATE TRIGGER IF NOT EXISTS clear_director_undo AFTER DELETE ON projects
        BEGIN DELETE FROM director_undo WHERE project=OLD.id; END;
        CREATE TRIGGER IF NOT EXISTS clear_director_files AFTER DELETE ON director_undo
        BEGIN DELETE FROM director_undo_files WHERE plan=OLD.plan; END;").map_err(err)?;
    dir.canonicalize().map_err(|_|UNSAFE.into())
}
struct Entry{prior:Option<Vec<u8>>,after:String}
struct Snapshot{
    project:i64,plan:i64,stamp:String,root:PathBuf,scopes:Vec<String>,sealed:bool,skipped:usize,files:BTreeMap<String,Entry>
}
#[derive(Serialize)]
pub(crate) struct Status{stamp:String,skipped:usize,files:usize,sealed:bool}
impl Snapshot{
    fn status(&self)->Status{Status{stamp:self.stamp.clone(),skipped:self.skipped,files:self.files.len(),sealed:self.sealed}}
    fn read(store:&Store,project:i64,plan:i64,stamp:Option<&str>)->Result<Option<Self>,String>{
        let root=root(store,project,plan)?;
        let db=store.conn.lock().map_err(err)?;
        let row:Option<(String,String,String,bool,i64)>=db.query_row(
            "SELECT stamp,root,scopes,sealed,skipped FROM director_undo WHERE project=?1 AND plan=?2",
            [project,plan],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?,r.get(4)?))).optional().map_err(err)?;
        let Some((saved,original,raw,sealed,skipped))=row else{return Ok(None)};
        if stamp.is_some_and(|s|s!=saved)||Path::new(&original)!=root{return Err(CHANGED.into())}
        let mut q=db.prepare("SELECT path,prior,after_hash FROM director_undo_files WHERE plan=?1").map_err(err)?;
        let files=q.query_map([plan],|r|Ok((r.get(0)?,Entry{prior:r.get(1)?,after:r.get(2)?}))).map_err(err)?
            .collect::<Result<BTreeMap<_,_>,_>>().map_err(err)?;
        Ok(Some(Self{project,plan,stamp:saved,root,scopes:serde_json::from_str(&raw).map_err(err)?,sealed,skipped:skipped as usize,files}))
    }
    fn write(&self,store:&Store,expected:Option<&str>)->Result<Status,String>{
        let mut db=store.conn.lock().map_err(err)?;
        let tx=db.transaction().map_err(err)?;
        let old:Option<String>=tx.query_row("SELECT stamp FROM director_undo WHERE project=?1 AND plan=?2",
            [self.project,self.plan],|r|r.get(0)).optional().map_err(err)?;
        if old.as_deref()!=expected{return Err(CHANGED.into())}
        tx.execute("DELETE FROM director_undo WHERE plan=?1",[self.plan]).map_err(err)?;
        tx.execute("INSERT INTO director_undo VALUES(?1,?2,?3,?4,?5,?6,?7)",params![
            self.plan,self.project,self.stamp,self.root.to_str().ok_or(UNSAFE)?,
            serde_json::to_string(&self.scopes).map_err(err)?,self.sealed,self.skipped as i64]).map_err(err)?;
        {
            let mut insert=tx.prepare("INSERT INTO director_undo_files VALUES(?1,?2,?3,?4)").map_err(err)?;
            for (path,e) in &self.files{insert.execute(params![self.plan,path,e.prior,e.after]).map_err(err)?;}
        }
        // Keep only the three most recent completed builds for each project.
        tx.execute("DELETE FROM director_undo WHERE project=?1 AND plan IN
          (SELECT plan FROM director_undo WHERE project=?1 ORDER BY stamp DESC LIMIT -1 OFFSET 3)",[self.project]).map_err(err)?;
        tx.commit().map_err(err)?;
        Ok(self.status())
    }
    fn paths(&self)->Result<BTreeSet<String>,String>{
        let (list,truncated)=sources::scan(&self.root)?;
        if truncated{return Err("The project scan is incomplete. File undo is unavailable for this build.".into())}
        Ok(list.into_iter().filter_map(|(p,_,_)|{
            let lower=p.to_lowercase();
            let scoped=self.scopes.is_empty()||self.scopes.iter().any(|s|lower==*s||lower.strip_prefix(s).is_some_and(|r|r.starts_with('/')));
            (scoped&&allowed(&p)).then_some(p)
        }).collect())
    }
    fn current(&self,path:&str)->Result<Option<Vec<u8>>,String>{
        self.bounded(path,FILE_LIMIT)
    }
    fn bounded(&self,path:&str,budget:usize)->Result<Option<Vec<u8>>,String>{
        let file=checked(&self.root,path)?;
        if !file.try_exists().map_err(|_|UNSAFE)?{return Ok(None)}
        let limit=budget.min(FILE_LIMIT);
        if file.metadata().map_err(|_|UNSAFE)?.len()>limit as u64{return Err(UNSAFE.into())}
        let mut data=Vec::new();
        fs::File::open(sources::resolve(&self.root,path)?).map_err(|_|UNSAFE)?
            .take(limit as u64+1).read_to_end(&mut data).map_err(|_|UNSAFE)?;
        if data.len()>limit{return Err(UNSAFE.into())}
        Ok(Some(data))
    }
}
pub(crate) fn checked(root:&Path,rel:&str)->Result<PathBuf,String>{
    if !allowed(rel){return Err(UNSAFE.into())}
    let mut current=root.to_path_buf();
    for part in rel.split('/'){
        current.push(part);
        match current.symlink_metadata(){
            Ok(m) if sources::regular(&m)&&(m.is_file()||m.is_dir())=>(),
            Err(e) if e.kind()==std::io::ErrorKind::NotFound=>(),
            _=>return Err(UNSAFE.into()),
        }
    }
    Ok(current)
}
fn signature(data:&Option<Vec<u8>>)->String{
    data.as_deref().map(hash).unwrap_or_default()
}
fn begin(store:&Store,project:i64,plan:i64,scopes:Vec<String>)->Result<Status,String>{
    if scopes.is_empty()||scopes.len()>256||scopes.iter().any(|s|s.len()>1600){return Err("Check build scopes.".into())}
    let limits=if scopes.iter().any(|s|s.trim().is_empty()){vec![]}else{jobs::paths(&scopes.join(","))?};
    let mut previous=Snapshot::read(store,project,plan,None)?;
    let mut snap=Snapshot{project,plan,root:root(store,project,plan)?,scopes:limits,sealed:false,skipped:0,
        stamp:std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_err(err)?.as_nanos().to_string(),
        files:BTreeMap::new()};
    let mut paths=snap.paths()?;
    if let Some(prev)=previous.as_ref().filter(|p|p.sealed){paths.extend(prev.files.keys().cloned())}
    let mut total=0;
    for path in paths{
        let Ok(mut prior)=snap.bounded(&path,TOTAL_LIMIT-total) else{
            snap.files.insert(path,Entry{prior:None,after:UNREADABLE.into()});continue
        };
        // On Continue, carry over the original baseline only for unmodified deliveries.
        // Any intervening edits become the new baseline for their paths.
        if let Some(old)=previous.as_mut().filter(|p|p.sealed).and_then(|p|p.files.remove(&path)){
            if old.after==signature(&prior){prior=old.prior;}
        }
        let n=prior.as_ref().map_or(0,Vec::len);
        if total+n>TOTAL_LIMIT{
            snap.files.insert(path,Entry{prior:None,after:UNREADABLE.into()});
        }else{
            total+=n;snap.files.insert(path,Entry{prior,after:String::new()});
        }
    }
    snap.skipped=snap.files.values().filter(|f|f.after==UNREADABLE).count();
    snap.write(store,previous.as_ref().map(|p|p.stamp.as_str()))
}
fn finish(store:&Store,mut snap:Snapshot)->Result<Status,String>{
    if snap.sealed{return Ok(snap.status())}
    let mut paths=snap.paths()?;
    let mut before=std::mem::take(&mut snap.files);
    paths.extend(before.keys().cloned());
    let mut total=0;
    for path in paths{
        let mut row=before.remove(&path).unwrap_or(Entry{prior:None,after:String::new()});
        if row.after==UNREADABLE{continue}
        let Ok(after)=snap.bounded(&path,TOTAL_LIMIT-total) else{snap.skipped+=1;continue};
        if after==row.prior{continue}
        total+=after.as_ref().map_or(0,Vec::len);
        row.after=signature(&after);
        snap.files.insert(path,row);
    }
    snap.sealed=true;
    snap.write(store,Some(&snap.stamp))
}

#[derive(Serialize)]
pub(crate) struct Review{path:String,before:Option<usize>,after:Option<usize>,conflict:bool,
    original:Option<String>,current:Option<String>,kind:String,original_asset:Option<String>,current_asset:Option<String>}
fn asset_preview(bytes:Option<&Vec<u8>>)->Option<String>{
    let b=bytes?;
    let mime=match b{
        _ if b.starts_with(b"\x89PNG\r\n\x1a\n")=>"image/png",
        _ if b.starts_with(b"\xff\xd8\xff")=>"image/jpeg",
        _ if b.starts_with(b"RIFF")&&b.get(8..12)==Some(b"WEBP")=>"image/webp",
        _ if b.starts_with(b"RIFF")&&b.get(8..12)==Some(b"WAVE")=>"audio/wav",
        _ if b.starts_with(b"OggS")=>"audio/ogg",
        _ if b.starts_with(b"ID3")=>"audio/mpeg",
        _=>"",
    };
    if mime.is_empty()||b.len()>4*1024*1024{return Some(format!("SHA-256 {}",hash(b)))}
    Some(format!("data:{mime};base64,{}",STANDARD.encode(b)))
}
fn excerpt(data:Option<&Vec<u8>>)->Option<String>{
    let data=data?;
    if data.contains(&0){return None}
    let text=std::str::from_utf8(data).ok()?;
    Some(text.chars().take(8000).collect())
}
fn review(snap:&Snapshot,focus:Option<&str>)->Result<Vec<Review>,String>{
    if !snap.sealed{return Err("Wait for Studio to finish recording build changes.".into())}
    let mut out=vec![];
    for (path,row) in &snap.files{
        if focus.is_some_and(|f|f!=path){continue}
        let file=snap.current(path);
        let conflict=file.as_ref().map_or(true,|f|signature(f)!=row.after);
        let now=file.unwrap_or_default();
        let text=focus.is_some()&&sources::preview_text(Path::new(path));
        let asset=focus.is_some()&&!text;
        out.push(Review{path:path.clone(),before:row.prior.as_ref().map(Vec::len),after:now.as_ref().map(Vec::len),conflict,
            original_asset:if asset{asset_preview(row.prior.as_ref())}else{None},
            current_asset:if asset{asset_preview(now.as_ref())}else{None},
            original:if text{excerpt(row.prior.as_ref())}else{None},
            current:if text{excerpt(now.as_ref())}else{None},
            kind:workspace::kind(Path::new(path)).unwrap_or("Asset").into()});
    }
    Ok(out)
}

// Use an exclusive temporary file on the same volume. The reviewed fingerprint
// is checked immediately before replacing or removing a file, even after Preview.
fn restore_one(snap:&Snapshot,path:&str,row:&Entry)->Result<(),String>{
    let target=checked(&snap.root,path)?;
    let compare=||->Result<(),String>{
        if signature(&snap.current(path)?)!=row.after{return Err("File changed.".into())}
        Ok(())
    };
    compare()?;
    let Some(bytes)=row.prior.as_ref() else{
        return fs::remove_file(&target).map_err(err);
    };
    let dir=target.parent().ok_or(UNSAFE)?;
    if !dir.is_dir(){fs::create_dir_all(dir).map_err(err)?;checked(&snap.root,path)?;}
    let tmp=dir.join(format!(".ultra-restore-{}-{}",snap.plan,snap.stamp));
    let mut handle=fs::OpenOptions::new().create_new(true).write(true).open(&tmp).map_err(err)?;
    let result=(||{
        handle.write_all(bytes).map_err(err)?;
        if let Ok(meta)=target.metadata(){handle.set_permissions(meta.permissions()).map_err(err)?;}
        handle.sync_all().map_err(err)?;
        drop(handle);
        compare()?;
        if row.after.is_empty(){
            // A concurrent create must not be overwritten.
            fs::hard_link(&tmp,&target).map_err(err)?;
        }else{fs::rename(&tmp,&target).map_err(err)?;}
        Ok(())
    })();
    let _=fs::remove_file(&tmp);
    result
}
#[derive(Serialize)]
pub(crate) struct Restored{restored:Vec<String>,conflicts:Vec<String>}
fn restore(store:&Store,snap:&Snapshot,paths:Vec<String>)->Result<Restored,String>{
    if !snap.sealed||paths.is_empty()||paths.len()>snap.files.len()||paths.iter().any(|p|!snap.files.contains_key(p)){
        return Err("Choose files from this completed checkpoint.".into());
    }
    let db=store.conn.lock().map_err(err)?;
    let current:bool=db.query_row("SELECT EXISTS(SELECT 1 FROM director_undo WHERE project=?1 AND plan=?2 AND stamp=?3 AND sealed)",
        params![snap.project,snap.plan,snap.stamp],|r|r.get(0)).map_err(err)?;
    if !current{return Err(CHANGED.into())}
    let mut result=Restored{restored:vec![],conflicts:vec![]};
    for path in paths.into_iter().collect::<BTreeSet<_>>(){
        if restore_one(snap,&path,&snap.files[&path]).is_err(){result.conflicts.push(path);continue}
        db.execute("DELETE FROM director_undo_files WHERE plan=?1 AND path=?2",params![snap.plan,path]).map_err(err)?;
        result.restored.push(path);
    }
    Ok(result)
}
#[tauri::command]
pub(crate) async fn checkpoint_begin(store:tauri::State<'_,Store>,project_id:i64,plan_id:i64,scopes:Vec<String>)->Result<Status,String>{
    let db=(*store).clone();
    tauri::async_runtime::spawn_blocking(move||begin(&db,project_id,plan_id,scopes)).await.map_err(err)?
}
#[tauri::command]
pub(crate) async fn checkpoint_finish(store:tauri::State<'_,Store>,hub:tauri::State<'_,jobs::Hub>,project_id:i64,plan_id:i64,stamp:String)->Result<Status,String>{
    let snap=Snapshot::read(&store,project_id,plan_id,Some(&stamp))?.ok_or(CHANGED)?;
    hub.with_idle_project(&snap.root.clone(),||finish(&store,snap))
}
#[tauri::command]
pub(crate) async fn checkpoint_preview(store:tauri::State<'_,Store>,project_id:i64,plan_id:i64,stamp:String,path:Option<String>)->Result<Vec<Review>,String>{
    let db=(*store).clone();
    tauri::async_runtime::spawn_blocking(move||{
        let snap=Snapshot::read(&db,project_id,plan_id,Some(&stamp))?.ok_or(CHANGED)?;
        review(&snap,path.as_deref())
    }).await.map_err(err)?
}
#[tauri::command]
pub(crate) async fn checkpoint_restore(store:tauri::State<'_,Store>,hub:tauri::State<'_,jobs::Hub>,running:tauri::State<'_,verify::Running>,
    project_id:i64,plan_id:i64,stamp:String,paths:Vec<String>)->Result<Restored,String>{
    let snap=Snapshot::read(&store,project_id,plan_id,Some(&stamp))?.ok_or(CHANGED)?;
    let _guard=running.reserve(&snap.root)?;
    hub.with_idle_project(&snap.root,||restore(&store,&snap,paths))
}

#[cfg(test)]
mod tests{
    use super::*;
    fn demo(name:&str)->(Store,PathBuf){
        let dir=std::env::temp_dir().join(format!("ugds-checkpoint-{name}-{}-{}",std::process::id(),
            std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
        let root=dir.join("game");
        fs::create_dir_all(root.join("src")).unwrap();
        let store=Store::open(&dir.join("test.sqlite3")).unwrap();
        store.create_project("Checkpoint",root.to_str().unwrap()).unwrap();
        store.conn.lock().unwrap().execute(r#"INSERT INTO studio_jobs(project_id,payload)
            VALUES(1,'{"spec":{"role":"orchestrator"},"status":"review"}')"#,[]).unwrap();
        (store,root)
    }
    fn read(db:&Store)->Snapshot{Snapshot::read(db,1,1,None).unwrap().unwrap()}
    #[test]
    fn cancelled_build_preserves_before_images_and_later_hand_edits(){
        let (db,root)=demo("cancel");
        fs::write(root.join("src/a.ts"),"unsaved in Git").unwrap();
        fs::write(root.join("src/b.ts"),"second").unwrap();
        fs::write(root.join("src/remove.ts"),"previous").unwrap();
        begin(&db,1,1,vec!["src".into()]).unwrap();
        fs::write(root.join("src/a.ts"),"generated A").unwrap();
        fs::write(root.join("src/b.ts"),"generated B").unwrap();
        fs::write(root.join("src/new.glb"),[0,1,2]).unwrap();
        fs::write(root.join("outside.ts"),"unrelated").unwrap();
        fs::write(root.join("src/.hidden.ts"),"ignore").unwrap();
        fs::remove_file(root.join("src/remove.ts")).unwrap();
        let status=finish(&db,read(&db)).unwrap();
        assert_eq!(status.files,4);
        let snap=read(&db);
        let preview=review(&snap,Some("src/a.ts")).unwrap();
        assert_eq!(preview[0].original.as_deref(),Some("unsaved in Git"));
        assert!(!preview[0].conflict);
        fs::write(root.join("src/b.ts"),"hand edit after preview").unwrap();
        assert!(review(&snap,Some("src/b.ts")).unwrap()[0].conflict);
        assert!(restore(&db,&snap,vec!["outside.ts".into()]).is_err());
        let result=restore(&db,&snap,snap.files.keys().cloned().collect()).unwrap();
        assert_eq!(result.conflicts,vec!["src/b.ts"]);
        assert_eq!(result.restored.len(),3);
        assert_eq!(fs::read_to_string(root.join("src/a.ts")).unwrap(),"unsaved in Git");
        assert_eq!(fs::read_to_string(root.join("src/b.ts")).unwrap(),"hand edit after preview");
        assert_eq!(fs::read_to_string(root.join("src/remove.ts")).unwrap(),"previous");
        assert!(!root.join("src/new.glb").exists());
        assert_eq!(read(&db).files.len(),1);
        db.conn.lock().unwrap().execute("DELETE FROM projects WHERE id=1",[]).unwrap();
        assert_eq!(db.conn.lock().unwrap().query_row("SELECT count(*) FROM director_undo_files",[],|r|r.get::<_,i64>(0)).unwrap(),0);
    }
    #[test]
    fn continued_build_keeps_initial_baseline_and_excludes_intervening_edits(){
        let (db,root)=demo("resume");
        let path=root.join("src/a.ts");
        fs::write(&path,"before").unwrap();
        let first=begin(&db,1,1,vec!["src".into()]).unwrap();
        assert!(review(&read(&db),None).is_err());
        fs::write(&path,"first delivery").unwrap();
        fs::write(root.join("src/helper.ts"),"first").unwrap();
        finish(&db,read(&db)).unwrap();
        fs::write(root.join("src/helper.ts"),"author").unwrap();
        begin(&db,1,1,vec!["src".into()]).unwrap();
        assert!(Snapshot::read(&db,1,1,Some(&first.stamp)).is_err());
        fs::write(&path,"second delivery").unwrap();
        finish(&db,read(&db)).unwrap();
        assert_eq!(read(&db).files.len(),1);
        restore(&db,&read(&db),vec!["src/a.ts".into()]).unwrap();
        assert_eq!(fs::read_to_string(path).unwrap(),"before");
        assert_eq!(fs::read_to_string(root.join("src/helper.ts")).unwrap(),"author");
    }
    #[test]
    fn previews_assets_and_rejects_invalid_paths_and_newer_versions(){
        let (db,root)=demo("assets");
        for rel in ["../src/a.ts","src/.env","src/credentials.ts","/outside.cs","src/private.json","src/../avatar.png"]{
            assert!(checked(&root,rel).is_err());
        }
        let path=root.join("src/avatar.png");
        let before=b"\x89PNG\r\n\x1a\nbefore";
        fs::write(&path,before).unwrap();
        begin(&db,1,1,vec!["src/avatar.png".into()]).unwrap();
        fs::write(&path,b"\x89PNG\r\n\x1a\nafter").unwrap();
        fs::write(root.join("src/other.ts"),"not in scope").unwrap();
        finish(&db,read(&db)).unwrap();
        let snap=read(&db);
        assert_eq!(snap.files.len(),1);
        let rows=review(&snap,Some("src/avatar.png")).unwrap();
        assert!(rows[0].original_asset.as_ref().unwrap().starts_with("data:image/png;base64,"));
        assert_ne!(rows[0].original_asset,rows[0].current_asset);
        begin(&db,1,1,vec!["src/avatar.png".into()]).unwrap();
        assert!(restore(&db,&snap,vec!["src/avatar.png".into()]).is_err());
        assert_ne!(fs::read(path).unwrap(),before);
    }
}
