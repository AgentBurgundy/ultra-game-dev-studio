//! Read only named dependencies and output files. A repository-wide problem
//! must not hold unrelated work. Do not fetch, run filters or create leases.
use super::*;

#[derive(Default,Serialize)]
pub(crate) struct Findings {
    pointers:Vec<String>,
    missing:Vec<String>,
    conflicts:Vec<String>,
    reserved:Vec<String>,
}

pub(super) fn pointer(root:&Path,rel:&str)->bool{
    if !binary(rel){return false}
    let Ok(path)=sources::resolve(root,rel) else{return false};
    if !path.metadata().is_ok_and(|m|(75..=1024).contains(&m.len())){return false}
    let Ok(file)=fs::File::open(path) else{return false};
    let mut text=String::new();
    if file.take(1025).read_to_string(&mut text).is_err()||text.len()>1024{return false}
    text.lines().next()==Some("version https://git-lfs.github.com/spec/v1")&&
        text.lines().any(|line|line.strip_prefix("oid sha256:").is_some_and(|d|
            d.len()==64&&d.bytes().all(|b|b.is_ascii_hexdigit())))&&
        text.lines().any(|line|line.strip_prefix("size ").is_some_and(|n|n.parse::<u64>().is_ok()))
}

fn key(path:&str)->String{
    if cfg!(windows){path.to_lowercase()}else{path.to_owned()}
}

async fn inspect(root:PathBuf,project:i64,reads:Vec<String>,writes:Vec<String>)->Result<Findings>{
    if reads.len()+writes.len()>512{return Err("Narrow the checkout check to 512 paths.".into())}
    let paths:Vec<String>=reads.into_iter().chain(writes.iter().cloned()).filter(|s|path_ok(s)).collect();
    let targets=paths.iter().map(|s|key(s)).collect::<std::collections::HashSet<_>>();
    let (pointers,git)=tokio::task::spawn_blocking({
        let root=root.clone();
        move||{
            folder(&root)?;
            let pointers=paths.iter().filter(|s|pointer(&root,s)).cloned().collect();
            let git=root.ancestors().any(|p|p.join(".git").exists());
            Ok::<_,String>((pointers,git))
        }
    }).await.map_err(|_|"Could not inspect assignment inputs.")??;
    let mut out=Findings{pointers,..Default::default()};
    if git&&!targets.is_empty(){
        let mut checkout=Checkout::default();
        // A missing Git executable or an unreadable index doesn't prove
        // anything is missing. Team handoff reports those scan limitations.
        if review::git_index(&root,&mut checkout).await.is_ok(){
            let mut ancestors=targets.clone();
            for target in &targets {
                for (i,_) in target.match_indices('/') {ancestors.insert(target[..i].into());}
            }
            out.missing=checkout.missing.into_iter().filter(|s|ancestors.contains(&key(s))).collect();
            out.conflicts=checkout.conflicts.into_iter().filter(|s|targets.contains(&key(s))).collect();
        }
    }
    out.reserved=reservations::conflicts(project,writes).await;
    out.pointers.sort();
    out.pointers.dedup();
    Ok(out)
}

#[tauri::command]
pub(crate) async fn team_preflight(store:tauri::State<'_,Store>,project_id:i64,reads:Vec<String>,writes:Vec<String>)->Result<Findings>{
    inspect(PathBuf::from(store.project(project_id)?.path),project_id,reads,writes).await
}

#[cfg(test)]
pub(super) async fn checked(root:&Path,reads:&[&str],writes:&[&str])->(Vec<String>,Vec<String>){
    let out=inspect(root.to_owned(),-1,reads.iter().map(|p|p.to_string()).collect(),writes.iter().map(|p|p.to_string()).collect()).await.unwrap();
    (out.pointers,out.missing)
}
