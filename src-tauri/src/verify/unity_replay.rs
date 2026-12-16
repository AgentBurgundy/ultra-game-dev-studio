//! Background QA of a Studio-built Unity development player. A review may
//! select an existing build receipt, never provide commands, scripts or args.
use super::{Mode, NativeCheck, Running, Store};
use crate::{play, process_tree, sources, spawn};
use serde::Deserialize;
use serde_json::Value;
use std::{fs, io::Read, path::{Path, PathBuf}, process::Stdio, time::Duration};
use tokio::process::Command;

const UNAVAILABLE:&str="No compatible Unity development replay. Ask integration to add the background replay hook and export a development player.";
const CHANGED:&str="The approved Unity export or its project changed. Rebuild before replaying.";
const CAPTURE:&str="The Unity replay needs a fresh, local task capture folder.";

// A downloaded game, a task description and a release binary don't opt in.
// Only the dedicated development output from a saved, integrated plan does.
fn approved(store:&Store,project:i64,plan:i64,qa:&Value)->bool{
    let (Some(path),Some(build))=(qa["target"].as_str(),qa["buildId"].as_str()) else{return false};
    if qa["backgroundReplay"]!=true||!path.starts_with("Builds/StudioReplay/")||build.len()!=64{return false}
    let Ok(db)=store.conn.lock() else{return false};
    let Ok(mut rows)=db.prepare("SELECT json_extract(j.payload,'$.spec.scope')
        FROM build_checkpoints b JOIN json_each(b.state,'$.links') l
        JOIN worker_attempts a ON l.value=a.job_id
        JOIN studio_jobs j ON j.id=a.job_id
        WHERE b.project_id=?1 AND b.version=1 AND
          (b.plan_id=?2 OR json_extract(b.state,'$.complete')=1)
          AND COALESCE(json_extract(b.state,'$.stopped'),0)=0
          AND COALESCE(json_extract(b.state,'$.testOnly'),0)=0
          AND json_extract(b.state,'$.player.path')=?3
          AND json_extract(b.state,'$.player.build_id')=?4
          AND a.project_id=b.project_id AND a.build_id=b.plan_id AND a.trial IS NULL
          AND a.role='code' AND json_extract(j.payload,'$.status')='review'
          AND json_extract(j.payload,'$.spec.engine')='Unity'")else{return false};
    let Ok(scopes)=rows.query_map(rusqlite::params![project,plan,path,build],|r|r.get::<_,String>(0))else{return false};
    let allowed=scopes.flatten().any(|scope|{
        let Ok(paths)=crate::jobs::paths(&scope)else{return false};
        paths.iter().any(|s|matches!(s.as_str(),"builds"|"builds/studioreplay"))&&
            paths.iter().any(|s|matches!(s.as_str(),"assets"|"assets/ultrastudio"|"assets/ultrastudio/ultrareplay.cs"))
    });
    allowed
}

fn executable(root:&Path,qa:&Value)->Result<PathBuf,String>{
    let hook=sources::read(root,"Assets/UltraStudio/UltraReplay.cs").map_err(|_|UNAVAILABLE)?;
    if !["DEVELOPMENT_BUILD","Application.isBatchMode","UGDS_REPLAY_DIRECTORY"].iter().all(|s|hook.contains(s)){
        return Err(UNAVAILABLE.into())
    }
    let target=play::verified_unity_build(root,"Unity")?;
    if Some(target.path.as_str())!=qa["target"].as_str()||target.build_id.as_deref()!=qa["buildId"].as_str()||
        !target.path.starts_with("Builds/StudioReplay/"){return Err(CHANGED.into())}
    let path=root.join(target.path);
    #[cfg(target_os="macos")]
    let path=path.join("Contents/MacOS").join(path.file_stem().ok_or(UNAVAILABLE)?);
    if !path.symlink_metadata().is_ok_and(|m|m.is_file()&&sources::regular(&m)){return Err(CHANGED.into())}
    Ok(path)
}

fn directory(root:&Path,task:i64)->Result<PathBuf,&'static str>{
    let mut path=root.to_owned();
    for folder in ["Playtests","Captures"]{
        path.push(folder);
        if let Err(e)=fs::create_dir(&path){
            if e.kind()!=std::io::ErrorKind::AlreadyExists{return Err(CAPTURE)}
        }
        if !path.symlink_metadata().is_ok_and(|m|m.is_dir()&&sources::regular(&m)){return Err(CAPTURE)}
    }
    path.push(format!("task-{task}"));
    fs::create_dir(&path).map_err(|_|CAPTURE)?;
    Ok(path)
}

fn command(exe:&Path,folder:&Path,nonce:&str)->Result<Command,&'static str>{
    let mut cmd=Command::new(exe);
    cmd.current_dir(exe.parent().ok_or(CHANGED)?)
        .args(["-batchmode","-logFile","-"])
        .arg(format!("-StudioReplay={nonce}"))
        .env("UGDS_REPLAY_DIRECTORY",folder)
        .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    #[cfg(windows)]
    cmd.arg("-silent-crashes");
    spawn::hide_window_async(&mut cmd);
    Ok(cmd)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Receipt { nonce:String, action:u32, miss:u32, retry:u32, again:u32 }

fn evidence(root:&Path,task:i64,nonce:&str,started:u64)->Result<String,&'static str>{
    let missing="No valid replay receipt for this run. Check the development hook and rebuild.";
    let file=sources::resolve(root,&format!("Playtests/Captures/task-{task}/replay.json")).map_err(|_|missing)?;
    let mut bytes=Vec::new();
    fs::File::open(file).map_err(|_|missing)?.take(4097).read_to_end(&mut bytes).map_err(|_|missing)?;
    if bytes.len()>4096{return Err(missing)}
    let report:Receipt=serde_json::from_slice(&bytes).map_err(|_|missing)?;
    if report.nonce!=nonce||report.action==0||report.action>=report.miss||report.miss>=report.retry||report.retry>=report.again{
        return Err(missing)
    }
    let frames=crate::evidence::captures(root,task,started);
    if frames.len()<2{return Err("Replay returned fewer than two distinct, fresh game frames. Check the in-game camera capture.")}
    Ok(format!("The development player reported action, miss, retry and next action at frames {}, {}, {} and {}. Inspect the {} offscreen frames in Playtests/Captures/task-{task} before judging gameplay.",
        report.action,report.miss,report.retry,report.again,frames.len()))
}

pub(crate) async fn run(store:&Store,checks:&Running,project:i64,plan:i64,qa:&Value,job:&crate::jobs::Job)->NativeCheck{
    const NAME:&str="Unity background replay";
    let replay=async {
        if crate::probing_disabled()||Mode::load(store,project)!=Mode::Auto||!approved(store,project,plan,qa){
            return Err(UNAVAILABLE.to_owned())
        }
        let root=PathBuf::from(store.project(project)?.path);
        let guard=checks.reserve(&root)?;
        let folder=root.clone();
        let request=qa.clone();
        let exe=tokio::task::spawn_blocking(move||executable(&folder,&request)).await.map_err(|_|CHANGED)??;
        if Mode::load(store,project)!=Mode::Auto||!approved(store,project,plan,qa)||root.canonicalize().ok().as_deref()!=Some(guard.path()){
            return Err(CHANGED.into())
        }
        let nonce=format!("{:016x}{:016x}",getrandom::u64().map_err(|_|CAPTURE)?,getrandom::u64().map_err(|_|CAPTURE)?);
        let folder=directory(&root,job.id)?;
        let mut cmd=command(&exe,&folder,&nonce)?;
        let (mut child,tree)=process_tree::spawn(&mut cmd)?;
        let status=tokio::time::timeout(Duration::from_secs(90),child.wait()).await;
        drop(tree);
        match status {
            Ok(Ok(s)) if s.success()=>{},
            Ok(_)=>return Ok(NativeCheck::new(NAME,"Failed","The background player exited abnormally. Inspect the replay hook and rebuild.")),
            Err(_)=>return Err("Stopped the background replay after 90 seconds. Check that the hook exits after retry.".into()),
        }
        let (task,started)=(job.id,job.started);
        let detail=tokio::task::spawn_blocking(move||evidence(&root,task,&nonce,started)).await.map_err(|_|CAPTURE)??;
        Ok(NativeCheck::new(NAME,"Passed",detail))
    };
    replay.await.unwrap_or_else(|error:String|NativeCheck::new(NAME,"Skipped",error))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn replay_only_runs_as_a_background_process(){
        let player=Path::new("Builds/StudioReplay/My Game.exe");
        let cmd=command(player,Path::new("folder with spaces"),"1234").unwrap();
        let cmd=cmd.as_std();
        assert_eq!(cmd.get_program(),player);
        let args:Vec<_>=cmd.get_args().map(|s|s.to_str().unwrap()).collect();
        assert_eq!(args[0],"-batchmode");
        assert!(args.contains(&"-StudioReplay=1234"));
        assert!(!args.contains(&"-nographics"));
        assert!(cmd.get_envs().any(|(k,v)|k=="UGDS_REPLAY_DIRECTORY"&&v.unwrap()=="folder with spaces"));
    }

    #[test]
    fn only_a_completed_writer_and_exact_saved_player_qualify(){
        let db=Store::open(Path::new(":memory:")).unwrap();
        let id=db.create_project("fixture","test").unwrap().id;
        let mut qa=json!({"target":"Builds/StudioReplay/Test.exe","buildId":"a".repeat(64),"backgroundReplay":true});
        let state=json!({"links":{"2":20},"player":{"path":qa["target"],"build_id":qa["buildId"]}});
        let job=json!({"status":"review","spec":{"engine":"Unity","scope":"Assets,Builds/StudioReplay"}});
        assert!(!approved(&db,id,3,&qa));
        {
            let conn=db.conn.lock().unwrap();
            conn.execute("INSERT INTO build_checkpoints VALUES(3,?1,1,1,0,0,?2)",rusqlite::params![id,state.to_string()]).unwrap();
            conn.execute("INSERT INTO studio_jobs(id,project_id,payload) VALUES(20,?1,?2)",rusqlite::params![id,job.to_string()]).unwrap();
        }
        assert!(!approved(&db,id,3,&qa));
        db.conn.lock().unwrap().execute("INSERT INTO worker_attempts(job_id,project_id,build_id,role,agent,started,status)
            VALUES(20,?1,3,'code','demo',1,'review')",[id]).unwrap();
        assert!(approved(&db,id,3,&qa));
        assert!(!approved(&db,id,4,&qa));
        assert!(!approved(&db,id+1,3,&qa));
        db.conn.lock().unwrap().execute("UPDATE build_checkpoints SET state=json_set(state,'$.complete',1)",[]).unwrap();
        assert!(approved(&db,id,4,&qa));
        db.conn.lock().unwrap().execute("UPDATE build_checkpoints SET state=json_set(state,'$.testOnly',1)",[]).unwrap();
        assert!(!approved(&db,id,3,&qa));
        db.conn.lock().unwrap().execute("UPDATE build_checkpoints SET state=json_set(state,'$.testOnly',0)",[]).unwrap();
        qa["buildId"]=json!("b".repeat(64));
        assert!(!approved(&db,id,3,&qa));
        qa["buildId"]=json!("a".repeat(64));
        qa["target"]=json!("Builds/Game.exe");
        assert!(!approved(&db,id,3,&qa));
    }

    #[test]
    fn receipt_needs_this_run_ordered_events_and_fresh_distinct_images(){
        let root=std::env::temp_dir().join(format!("ultra-replay-{:016x}",getrandom::u64().unwrap()));
        fs::create_dir(&root).unwrap();
        let dir=directory(&root,4).unwrap();
        assert!(directory(&root,4).is_err());
        let receipt=|retry:u32|fs::write(dir.join("replay.json"),json!({
            "nonce":"task4","action":10,"miss":15,"retry":retry,"again":30
        }).to_string()).unwrap();
        receipt(20);
        let write=|file:&str,n:u8|{
            let mut image=vec![0;128*72];
            image[33]=n;
            let encoder=png::Encoder::new(fs::File::create(dir.join(file)).unwrap(),128,72);
            encoder.write_header().unwrap().write_image_data(&image).unwrap();
        };
        write("a.png",22);
        write("b.png",22);
        assert!(evidence(&root,4,"task4",0).is_err());
        write("b.png",45);
        assert!(evidence(&root,4,"task4",0).is_ok());
        assert!(evidence(&root,4,"task4",u64::MAX).is_err());
        assert!(evidence(&root,4,"another",0).is_err());
        receipt(15);
        assert!(evidence(&root,4,"task4",0).is_err());
        fs::remove_dir_all(root).unwrap();
    }
}
