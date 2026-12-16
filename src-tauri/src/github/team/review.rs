use super::*;
use crate::github::tool;
use sha2::{Digest,Sha256};
use base64::Engine;
use tokio::io::AsyncReadExt;

// Read the index and raw objects only. Git status/diff may invoke user-defined
// clean, textconv or LFS filters. Partial clones must stay offline as well.
pub(in crate::github) async fn git(root:&Path,args:&[&str],limit:usize)->Result<Vec<u8>>{
    let mut cmd=tool("git")?;
    let null=if cfg!(windows){"NUL"}else{"/dev/null"};
    cmd.current_dir(root).env("GIT_OPTIONAL_LOCKS","0").env("GIT_NO_LAZY_FETCH","1")
        .env("GIT_ALLOW_PROTOCOL","").env("GIT_CONFIG_GLOBAL",null).env("GIT_CONFIG_NOSYSTEM","1")
        .args(["--no-replace-objects","--literal-pathspecs","-c","core.fsmonitor=false","-c","core.hooksPath="])
        .args(args);
    let (mut child,_group)=crate::process_tree::spawn(&mut cmd)?;
    let error="Git could not inspect this checkout locally.";
    tokio::time::timeout(std::time::Duration::from_secs(10),async {
        let mut out=Vec::new();
        child.stdout.take().ok_or(error)?.take(limit as u64+1).read_to_end(&mut out).await.map_err(|_|error)?;
        if out.len()>limit{return Err("Git output exceeds the local review limit.".into())}
        if !child.wait().await.map_err(|_|error)?.success(){return Err(error.into())}
        Ok(out)
    }).await.map_err(|_|"Git checkout inspection timed out.")?
}

pub(super) async fn git_check(root:&Path,checkout:&mut Checkout)->Result<()>{
    if !root.ancestors().any(|p|p.join(".git").exists()){return Ok(())}
    let branch=git(root,&["rev-parse","--abbrev-ref","HEAD"],512).await.ok();
    let branch=match branch {Some(b)=>b,None=>git(root,&["symbolic-ref","--short","HEAD"],512).await?};
    let title=String::from_utf8_lossy(&branch).trim().to_owned();
    checkout.branch=Some(if title=="HEAD"{"Detached HEAD".into()}else{title});
    git_index(root,checkout).await
}

pub(super) async fn git_index(root:&Path,checkout:&mut Checkout)->Result<()>{
    let index=git(root,&["ls-files","--stage","-z","--","."],8_000_000).await?;
    let index=std::str::from_utf8(&index).map_err(|_|"Some checkout paths cannot be displayed.")?;
    for item in index.split('\0'){
        let Some((meta,name))=item.split_once('\t') else{continue};
        if name.chars().any(char::is_control){checkout.partial=true;continue}
        if !meta.ends_with(" 0") {
            if checkout.conflicts.last().is_none_or(|s|s!=name){checkout.conflicts.push(name.into())}
        }else if meta.starts_with("160000 "){
            let mut path=root.to_path_buf();
            let found=path_ok(name) && name.split('/').all(|part|{
                path.push(part);
                path.symlink_metadata().is_ok_and(|m|m.is_dir()&&sources::regular(&m))
            }) && path.join(".git").symlink_metadata().is_ok_and(|m|sources::regular(&m)&&(m.is_dir()||m.len()>0));
            if !found{checkout.missing.push(name.into())}
        }
    }
    Ok(())
}

#[derive(Serialize)]
pub(crate) struct Record {
    path:String, bytes:u64, digest:String, before:Option<String>, after:Option<String>,
    previous:Option<String>, message:Option<String>,
}
fn data(root:&Path,rel:&str,preview:bool)->Result<(Record,Vec<u8>)>{
    if !path_ok(rel)|| !binary(rel)&&(!preview||!sources::source(Path::new(rel))) {return Err("Choose a project asset or source file.".into())}
    let path=sources::resolve(root,rel)?;
    let mut file=fs::File::open(path).map_err(|_|"Cannot open the selected file.")?;
    let metadata=file.metadata().map_err(|_|"Cannot inspect the selected file.")?;
    let bytes=metadata.len();
    if bytes==0 || bytes>256*1024*1024{return Err(format!("{rel} must be a nonempty file up to 256 MB."))}
    let mut hasher=Sha256::new();
    let mut copy=Vec::new();
    let mut read=0u64;
    let mut chunk=[0u8;65536];
    loop{
        let n=file.read(&mut chunk).map_err(|_|"Failed to read the selected file.")?;
        if n==0{break}
        read+=n as u64;
        if read>bytes{return Err("The selected file changed during review.".into())}
        hasher.update(&chunk[..n]);
        if preview && bytes<=4_000_000{copy.extend_from_slice(&chunk[..n])}
    }
    if read!=bytes{return Err("The selected file changed during review.".into())}
    let digest=hasher.finalize().iter().map(|b|format!("{b:02x}")).collect();
    Ok((Record{path:rel.into(),bytes,digest,before:None,after:None,previous:None,message:None},copy))
}

#[tauri::command]
pub(crate) async fn team_credits(store:tauri::State<'_,Store>,project_id:i64,paths:Vec<String>)->Result<Vec<Record>>{
    let root=PathBuf::from(store.project(project_id)?.path);
    if paths.is_empty()||paths.len()>16{return Err("Select 1 to 16 shipped assets or sources at a time.".into())}
    tokio::task::spawn_blocking(move||{
        folder(&root)?;
        paths.into_iter().map(|p|data(&root,&p,false).map(|pair|pair.0)).collect()
    }).await.map_err(|_|"Cannot check the selected files.")?
}

fn render(rel:&str,bytes:Vec<u8>)->Option<String>{
    if bytes.is_empty(){return None}
    if binary(rel){
        if matches!(workspace::kind(Path::new(rel)),Some("Image"|"GLB")){
            return Some(base64::engine::general_purpose::STANDARD.encode(bytes))
        }
        return None
    }
    if bytes.len()>128*1024 || bytes.contains(&0){return None}
    String::from_utf8(bytes).ok()
}

async fn packet_file(root:PathBuf,path:String)->Result<Record>{
    let (mut record,bytes)=tokio::task::spawn_blocking({let root=root.clone();let path=path.clone();move||data(&root,&path,true)})
        .await.map_err(|_|"Cannot inspect this file.")??;
    record.after=render(&path,bytes);
    let listing=git(&root,&["ls-tree","-z","HEAD","--",&path],4096).await?;
    if listing.is_empty(){record.message=Some("Added since HEAD".into());return Ok(record)}
    let entry=std::str::from_utf8(&listing).map_err(|_|"Unexpected Git path.")?;
    let (meta,name)=entry.trim_end_matches('\0').split_once('\t').ok_or("Unexpected Git entry.")?;
    let parts=meta.split_whitespace().collect::<Vec<_>>();
    if parts.len()!=3||!matches!(parts[0],"100644"|"100755")||parts[1]!="blob"||
        !parts[2].bytes().all(|b|b.is_ascii_hexdigit())||name!=path{return Err("Select an ordinary tracked file.".into())}
    let size=git(&root,&["cat-file","-s",parts[2]],80).await?;
    if String::from_utf8_lossy(&size).trim().parse::<u64>().unwrap_or(u64::MAX)>4_000_000 {
        record.message=Some("Previous asset exceeds the 4 MB preview limit.".into());
    } else {
        let before=git(&root,&["cat-file","blob",parts[2]],4_000_000).await?;
        record.previous=Some(Sha256::digest(&before).iter().map(|b|format!("{b:02x}")).collect());
        record.before=render(&path,before);
    }
    Ok(record)
}

#[tauri::command]
pub(crate) async fn team_packet(store:tauri::State<'_,Store>,project_id:i64,path:String)->Result<Record>{
    let root=PathBuf::from(store.project(project_id)?.path);
    folder(&root)?;
    packet_file(root,path).await
}
