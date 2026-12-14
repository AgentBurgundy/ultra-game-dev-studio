//! Explicitly launched project checks. Only numeric observations and outcomes
//! are retained. Never persist arbitrary process output, which can contain secrets.
use crate::{sources,store::Store,spawn,detect,process_tree};
use serde::{Serialize,Deserialize};
use std::{collections::{BTreeMap,HashSet},path::{Path,PathBuf},time::{Instant,Duration,SystemTime,UNIX_EPOCH},process::Stdio,sync::Mutex};
use tokio::{io::AsyncReadExt,process::Command};

#[derive(Default)]
pub struct Running(Mutex<HashSet<PathBuf>>);
impl Running {
    pub fn busy(&self)->bool{self.0.lock().map_or(true,|active|!active.is_empty())}
    pub fn includes(&self,root:&Path)->bool{
        root.canonicalize().is_ok_and(|p|self.0.lock().unwrap().contains(&p))
    }
}
struct Guard<'a>(&'a Running,PathBuf);
impl Drop for Guard<'_>{
    fn drop(&mut self){if let Ok(mut s)=self.0.0.lock(){s.remove(&self.1);}}
}
#[derive(Serialize,Deserialize,Debug)]
pub struct Run {
    check:String, seed:u32, at:u64, ms:u64, status:String, detail:String,
    metrics:BTreeMap<String,f64>, revision:String,
}
pub fn history(store:&Store,project:i64)->Result<Vec<Run>,String>{
    let db=store.conn.lock().map_err(|e|e.to_string())?;
    let mut s=db.prepare("SELECT payload FROM studio_runs WHERE project_id=?1 ORDER BY id DESC LIMIT 40").map_err(|e|e.to_string())?;
    let items=s.query_map([project],|r|r.get::<_,String>(0)).map_err(|e|e.to_string())?;
    items.map(|v|serde_json::from_str(&v.map_err(|e|e.to_string())?).map_err(|e|e.to_string())).collect()
}
fn bin(name:&str)->Result<PathBuf,String>{
    detect::find_on_path(name).filter(|p|p.is_absolute()).ok_or_else(||format!("{name} was not found on PATH."))
}
pub(crate) fn unity(root:&Path)->Result<PathBuf,String>{
    let p=sources::resolve(root,"ProjectSettings/ProjectVersion.txt")?;
    let s=std::fs::read_to_string(p).map_err(|e|e.to_string())?;
    let version=s.lines().find_map(|l|l.strip_prefix("m_EditorVersion: ")).ok_or("Missing Unity version.")?.trim();
    if version.is_empty() || !version.chars().all(|c|c=='.'||c.is_ascii_alphanumeric())||!version.starts_with(|c:char|c.is_ascii_digit()){
        return Err("Invalid Unity version.".into());
    }
    let (editors, binary) = detect::unity_install();
    let exe = editors.join(version).join(binary);
    if !exe.is_file(){return Err(format!("Install Unity {version} with Unity Hub to run this check."));}
    Ok(exe)
}
fn command(root:&Path,check:&str,output:&Path)->Result<Command,String>{
    let mut cmd=match check {
        "Unreal Automation"=>crate::unreal::automation(root,output)?,
        "Rojo build"=>{
            sources::resolve(root,"default.project.json")?;
            let mut c=Command::new(bin("rojo")?);
            c.args(["build","default.project.json","-o"]).arg(output.join("game.rbxl"));
            c
        }
        "Unity EditMode"|"Unity PlayMode"=>{
            let mut c=Command::new(unity(root)?);
            c.args(["-batchmode","-projectPath"]).arg(root).args(["-runTests","-testPlatform",&check[6..],"-testResults"])
                .arg(output.join("results.xml")).arg("-logFile").arg("-");
            c
        }
        "Seeded smoke"=>{
            sources::resolve(root,"ugds.smoke.mjs")?;
            let mut c=Command::new(bin("node")?);
            c.arg("ugds.smoke.mjs");
            c
        }
        _=>{
            if !crate::jobs::inspect(root).checks.iter().any(|s|s==check) {return Err("This check is unavailable.".into());}
            let name=check.strip_prefix("npm run ").ok_or("Unknown runner.")?;
            let mut c=Command::new(bin("npm")?);
            c.args(["run",name]);
            c
        }
    };
    spawn::hide_window_async(&mut cmd);
    cmd.current_dir(root).kill_on_drop(true).stdin(Stdio::null()).stderr(Stdio::null()).stdout(Stdio::piped());
    Ok(cmd)
}
fn metrics(out:&[u8])->BTreeMap<String,f64>{
    let text=String::from_utf8_lossy(out);
    text.lines().rev().find_map(|line|{
        let json=line.strip_prefix("UGDS_METRICS ")?;
        let mut m=serde_json::from_str::<BTreeMap<String,f64>>(json).ok()?;
        m.retain(|k,v|k.len()<=48 && !k.is_empty() && k.chars().all(|c|c.is_ascii_alphanumeric()||c=='_') && v.is_finite());
        Some(m.into_iter().take(24).collect())
    }).unwrap_or_default()
}
fn unity_passed(xml:&str)->bool{
    let Some(tag)=xml.split("<test-run ").nth(1).and_then(|s|s.split('>').next()) else{return false};
    tag.contains("result=\"Passed\"") && tag.split(" passed=\"").nth(1)
        .and_then(|s|s.split('"').next()?.parse::<u32>().ok()).is_some_and(|n|n>0)
}
pub async fn run(store:&Store,running:&Running,id:i64,check:String,seed:u32)->Result<Run,String>{
    let root=PathBuf::from(store.project(id)?.path);
    let path=root.canonicalize().map_err(|_|"Project unavailable.")?;
    if !running.0.lock().map_err(|e|e.to_string())?.insert(path.clone()){return Err("A check is already running for this project.".into());}
    let _guard=Guard(running,path);
    let now=SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default();
    let output=std::env::temp_dir().join(format!("ugds-run-{}-{}",std::process::id(),now.as_nanos()));
    let mut cmd=command(&root,&check,&output)?;
    let revision=crate::changes::revision(&root);
    std::fs::create_dir(&output).map_err(|e|e.to_string())?;
    let start=Instant::now();
    cmd.env("UGDS_SEED",seed.to_string()).env("CI","true");
    let (mut child,tree)=process_tree::spawn(&mut cmd)?;
    let mut pipe=child.stdout.take().ok_or("No process pipe.")?;
    let result=tokio::time::timeout(Duration::from_secs(if check.starts_with("Unity ")||check=="Unreal Automation"{600}else{120}),async{
        let mut bytes=Vec::new();
        let mut chunk=[0;8192];
        loop {
            let n=pipe.read(&mut chunk).await.map_err(|e|e.to_string())?;
            if n==0 {break;}
            bytes.extend_from_slice(&chunk[..n]);
            if bytes.len()>131072{bytes.drain(..65536);}
        }
        let exit=child.wait().await.map_err(|e|e.to_string())?;
        Ok::<_,String>((exit,bytes))
    }).await;
    drop(tree);
    let (mut passed,mut detail,values)=match result {
        Ok(Ok((exit,bytes)))=>(exit.success(),format!("Process exited with code {}",exit.code().unwrap_or(-1)),metrics(&bytes)),
        Ok(Err(e))=>(false,e,BTreeMap::new()),
        Err(_)=>{let _=child.kill().await;(false,"Timed out".into(),BTreeMap::new())}
    };
    if passed && check=="Seeded smoke" && values.is_empty(){passed=false;detail="No UGDS_METRICS observation received.".into();}
    if passed && check=="Rojo build" && !output.join("game.rbxl").metadata().is_ok_and(|m|m.len()>0){passed=false;detail="No place was produced.".into();}
    if passed && check.starts_with("Unity ") && !std::fs::read_to_string(output.join("results.xml")).is_ok_and(|s|unity_passed(&s)){
        passed=false;detail="No passing Unity test run was reported.".into();
    }
    if check=="Unreal Automation"{
        if passed&&!crate::unreal::passed(&output){passed=false;detail="No complete passing Project automation suite. Verify that tests are registered.".into();}
        detail.push_str(&format!(" Report folder: {}",output.display()));
    }
    for name in ["results.xml","game.rbxl"]{let _=std::fs::remove_file(output.join(name));}
    let _=std::fs::remove_dir(output);
    let run=Run{check,seed,at:now.as_secs(),ms:start.elapsed().as_millis() as u64,status:if passed{"Passed"}else{"Failed"}.into(),detail,metrics:values,revision};
    let payload=serde_json::to_string(&run).map_err(|e|e.to_string())?;
    store.conn.lock().map_err(|e|e.to_string())?.execute("INSERT INTO studio_runs(project_id,payload) VALUES(?1,?2)",rusqlite::params![id,payload]).map_err(|e|e.to_string())?;
    Ok(run)
}

#[tokio::test]
async fn seed_pass_failure_and_history(){
    let root=std::env::temp_dir().join(format!("studio-verify-{}",std::process::id()));
    std::fs::create_dir_all(&root).unwrap();
    let db=Store::open(&root.join("runs.db")).unwrap();
    let id=db.create_project("Test",root.to_str().unwrap()).unwrap().id;
    let running=Running::default();
    let file=root.join("ugds.smoke.mjs");
    std::fs::write(&file,"console.log('UGDS_METRICS '+JSON.stringify({score:Number(process.env.UGDS_SEED)}))").unwrap();
    let res=run(&db,&running,id,"Seeded smoke".into(),43).await.unwrap();
    assert_eq!(res.status,"Passed");
    assert_eq!(res.metrics["score"],43.0);
    std::fs::write(&file,"process.exit(1)").unwrap();
    assert_eq!(run(&db,&running,id,"Seeded smoke".into(),43).await.unwrap().status,"Failed");
    assert!(run(&db,&running,id,"npm run test & echo".into(),1).await.is_err());
    assert_eq!(history(&db,id).unwrap().len(),2);
    assert!(history(&db,id+1).unwrap().is_empty());
    assert!(unity_passed("<test-run result=\"Passed\" passed=\"1\">"));
    assert!(!unity_passed("<test-run result=\"Passed\" passed=\"0\">"));
}

#[tokio::test]
async fn imported_three_game_replays_and_rejects_regression(){
    let root=Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap().join("ui/fixtures/relay");
    let profile=crate::workspace::index(&root).unwrap().profile;
    assert_eq!(profile.engine,"three.js");
    assert_eq!(profile.checks,["Seeded smoke","npm run test"]);
    let db=Store::open(Path::new(":memory:")).unwrap();
    let id=db.create_project("Relay",root.to_str().unwrap()).unwrap().id;
    let running=Running::default();
    let a=run(&db,&running,id,"Seeded smoke".into(),42).await.unwrap();
    let b=run(&db,&running,id,"Seeded smoke".into(),42).await.unwrap();
    assert_eq!(a.status,"Passed");
    assert_eq!(a.metrics,b.metrics);
    assert_eq!(a.metrics["gates"],6.0);
    let c=run(&db,&running,id,"npm run test".into(),42).await.unwrap();
    assert_eq!(c.metrics,a.metrics);
    assert_eq!(c.status,"Passed");
    let mut bad=command(&root,"Seeded smoke",Path::new(".")).unwrap();
    let regression=bad.env("UGDS_SEED","42").arg("--miss-first").output().await.unwrap();
    assert!(!regression.status.success());
}
