//! A detached worktree protects a creator's working copy from routine edits.
//! It is not an OS sandbox. Only explicitly reviewed source patches can cross back.
use crate::{spawn,detect,sources,store::Store};
use std::{path::{Path,PathBuf},process::{Command,Stdio},io::Write};
use serde::Serialize;
use sha2::{Digest, Sha256};

fn git(root:&Path)->Result<Command,String>{
    let exe=detect::find_on_path("git").filter(|p|p.is_absolute()).ok_or("Git is not on PATH.")?;
    let mut c=Command::new(exe);
    spawn::hide_window(&mut c);
    c.current_dir(root).env("GIT_TERMINAL_PROMPT","0").env("GIT_OPTIONAL_LOCKS","0")
        .args(["-c",if cfg!(windows){"core.hooksPath=NUL"}else{"core.hooksPath=/dev/null"},"-c","core.fsmonitor=false","-c","color.ui=false"]);
    Ok(c)
}
fn output(c:&mut Command)->Result<String,String>{
    let out=c.output().map_err(|e|e.to_string())?;
    if !out.status.success(){return Err("Git could not complete the operation. Check the repository, permissions and current changes.".into());}
    String::from_utf8(out.stdout).map_err(|_|"Only UTF-8 patches can be previewed.".into())
}
fn head(root:&Path)->Result<String,String>{
    if !root.join(".git").exists(){return Err("Select a Git repository root with an initial commit.".into());}
    Ok(output(git(root)?.args(["rev-parse","--verify","HEAD"]))?.trim().to_owned())
}
pub fn revision(root:&Path)->String{
    let Ok(h)=head(root) else{return "No revision".into()};
    let clean=git(root).and_then(|mut c|output(c.args(["status","--porcelain"]))).is_ok_and(|s|s.is_empty());
    format!("{}{}",&h[..h.len().min(10)],if clean{""}else{" + edits"})
}
pub fn prepare(root:&Path,id:i64)->Result<String,String>{
    let base=head(root)?;
    if !output(git(root)?.args(["status","--porcelain"]))?.is_empty(){return Err("Isolation needs a clean checkout. Save the baseline in Git or run directly in this folder.".into());}
    let name=root.file_name().ok_or("No project folder.")?.to_string_lossy();
    let target=root.with_file_name(format!("{name}-studio-{id}"));
    if target.exists(){return Err("A worktree with this task ID already exists.".into());}
    output(git(root)?.args(["worktree","add","--detach"]).arg(&target).arg(&base))?;
    Ok(target.to_string_lossy().into_owned())
}
#[derive(Serialize)]
pub struct Review {pub patch:String,pub tree:String,pub applied:bool}
fn diff(tree:&Path,scope:&str)->Result<String,String>{
    let files=output(git(tree)?.args(["ls-files","-z","--others","--exclude-standard"]))?;
    let tracked=output(git(tree)?.args(["diff","--no-ext-diff","--no-textconv","--name-only","-z","HEAD","--"]))?;
    let limits=crate::jobs::paths(scope)?;
    let mut names=Vec::new();
    let mut count=0;
    for f in files.split('\0').chain(tracked.split('\0')).filter(|x|!x.is_empty()){
        let lower=f.to_lowercase();
        if !limits.is_empty() && !limits.iter().any(|s|*s==lower||lower.starts_with(&format!("{s}/"))){
            return Err(format!("Outside the assigned scope: {f}. Inspect the worktree manually."));
        }
        if !sources::source(Path::new(f)) || f.split('/').any(|part|part.starts_with('.')) ||
            f.contains(['\\',':','\n','\r']) || names.len()>=120 {
            return Err("Only small source changes are eligible. Review assets and other files in the worktree.".into());
        }
        if tree.join(f).exists(){
            let p=sources::resolve(tree,f)?;
            count+=p.metadata().map_err(|e|e.to_string())?.len();
            if count>2_000_000 {return Err("Review this large change in the worktree.".into());}
        }
        names.push(f);
    }
    if names.is_empty(){return Ok(String::new());}
    // Never stage in the creator's index or the worker's index.
    let tmp=std::env::temp_dir().join(format!("ugds-{}-{}.index",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_nanos()));
    let cmd=||->Result<Command,String>{
        let mut c=git(tree)?;
        c.env("GIT_INDEX_FILE",&tmp).env("GIT_LITERAL_PATHSPECS","1");
        Ok(c)
    };
    let result=(||{
        output(cmd()?.args(["read-tree","HEAD"]))?;
        output(cmd()?.args(["add","-A","--"]).args(&names))?;
        let patch=output(cmd()?.args(["diff","--cached","--no-ext-diff","--no-textconv","--no-renames","HEAD","--"]))?;
        if patch.len()>500_000||patch.contains("Binary files ")||patch.contains("mode 120000")||patch.contains("mode 160000"){
            return Err("Review this change manually in the worktree.".into());
        }
        Ok(patch)
    })();
    let _=std::fs::remove_file(tmp);
    result
}
fn apply(root:&Path,patch:&str,reverse:bool)->Result<(),String>{
    for check in [true,false]{
        let mut cmd=git(root)?;
        cmd.args(["apply","--whitespace=nowarn"]);
        if reverse{cmd.arg("--reverse");}
        if check{cmd.arg("--check");}
        let mut child=cmd.arg("-").stdin(Stdio::piped()).stderr(Stdio::null()).spawn().map_err(|e|e.to_string())?;
        let sent=child.stdin.take().unwrap().write_all(patch.as_bytes());
        let status=child.wait().map_err(|e|e.to_string())?;
        if sent.is_err()||!status.success(){return Err("The patch no longer applies cleanly. Review both folders.".into());}
    }
    Ok(())
}
pub fn review(store:&Store,project:i64,id:i64,expected:Option<String>,reverse:bool)->Result<Review,String>{
    let root=PathBuf::from(store.project(project)?.path);
    let db=store.conn.lock().map_err(|e|e.to_string())?;
    let payload:String=db.query_row("SELECT payload FROM studio_jobs WHERE project_id=?1 AND id=?2",rusqlite::params![project,id],|r|r.get(0)).map_err(|e|e.to_string())?;
    let mut j:crate::jobs::Job=serde_json::from_str(&payload).map_err(|e|e.to_string())?;
    if j.ended.is_none(){return Err("Wait for the task to finish.".into());}
    let tree=j.tree.clone().ok_or("Not an isolated task.")?;
    if head(Path::new(&tree))?!=head(&root)? {return Err("The baseline changed. Review the worktree manually.".into());}
    let patch=diff(Path::new(&tree),&j.spec.scope)?;
    if let Some(approved)=expected{
        if patch.is_empty()||approved!=patch||reverse!=j.applied{return Err("Review the current patch again.".into());}
        let hash:String=Sha256::digest(patch.as_bytes()).iter().map(|b|format!("{b:02x}")).collect();
        if reverse && j.applied_patch.as_deref()!=Some(&hash){return Err("The applied patch changed. Review manually.".into());}
        apply(&root,&patch,reverse)?;
        j.applied=!reverse;
        j.applied_patch=if reverse{None}else{Some(hash)};
        db.execute("UPDATE studio_jobs SET payload=?1 WHERE id=?2",rusqlite::params![serde_json::to_string(&j).map_err(|e|e.to_string())?,id]).map_err(|e|e.to_string())?;
    }
    Ok(Review{tree,patch,applied:j.applied})
}

#[test]
fn patch_scope_and_round_trip(){
    let root=std::env::temp_dir().join(format!("studio-patch-{}",std::process::id())).join("demo");
    std::fs::create_dir_all(&root).unwrap();
    output(git(&root).unwrap().arg("init")).unwrap();
    std::fs::write(root.join("test.ts"),"before\n").unwrap();
    output(git(&root).unwrap().args(["add","test.ts"])).unwrap();
    output(git(&root).unwrap().args(["-c","user.name=Test","-c","user.email=test@example.invalid","commit","--no-gpg-sign","-m","baseline"])).unwrap();
    let tree=PathBuf::from(prepare(&root,1).unwrap());
    std::fs::write(tree.join("test.ts"),"after\n").unwrap();
    std::fs::write(tree.join("new.ts"),"new\n").unwrap();
    assert!(diff(&tree,"test.ts").is_err());
    let patch=diff(&tree,"test.ts,new.ts").unwrap();
    apply(&root,&patch,false).unwrap();
    assert!(root.join("new.ts").is_file());
    apply(&root,&patch,true).unwrap();
    assert!(!root.join("new.ts").exists());
    assert_eq!(std::fs::read_to_string(root.join("test.ts")).unwrap().trim(),"before");
}
