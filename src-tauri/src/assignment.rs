//! Hash indexed assignment inputs without sending their contents to the UI.
use crate::{sources,store::Store,workspace};
use sha2::{Digest,Sha256};
use std::{collections::BTreeMap,fs::File,io::Read,path::{Path,PathBuf}};

const LIMIT:u64=1024*1024*1024;

fn output(root:&Path,rel:&str,budget:&mut u64)->Option<String>{
    let relative=Path::new(rel);
    let tool=relative.starts_with("Tools/Unreal")&&relative.extension()?.eq_ignore_ascii_case("py");
    if !tool&&workspace::kind(relative).is_none(){return None}
    if rel.split('/').next()?.eq_ignore_ascii_case("StudioInputs"){return None}
    let path=sources::resolve(root,rel).ok()?;
    let mut file=File::open(path).ok()?;
    let len=file.metadata().ok()?.len();
    *budget=budget.checked_sub(len)?;
    let mut hasher=Sha256::new();
    let mut buf=vec![0;64*1024];
    let mut bytes=0u64;
    loop {
        let count=file.read(&mut buf).ok()?;
        if count==0{break}
        bytes+=count as u64;
        if bytes>len{return None}
        hasher.update(&buf[..count]);
    }
    if bytes!=len{return None}
    Some(hasher.finalize().iter().map(|b|format!("{b:02x}")).collect())
}

#[tauri::command]
pub async fn output_digests(store:tauri::State<'_,Store>,project_id:i64,paths:Vec<String>)->Result<BTreeMap<String,String>,String>{
    if paths.len()>512{return Err("Inspect up to 512 assignment files at a time.".into())}
    let root=PathBuf::from(store.project(project_id)?.path);
    tauri::async_runtime::spawn_blocking(move||{
        let mut budget=LIMIT;
        paths.into_iter().filter_map(|path|{
            let digest=output(&root,&path,&mut budget)?;
            Some((path,digest))
        }).collect()
    }).await.map_err(|e|e.to_string())
}

#[test]
fn digest_respects_the_project_file_allowlist(){
    let root=Path::new(env!("CARGO_MANIFEST_DIR"));
    let mut budget=LIMIT;
    assert!(output(root,"Cargo.toml",&mut budget).is_none());
    assert!(output(root,"../ui/src/App.tsx",&mut budget).is_none());
    assert!(output(root,"StudioInputs/input.png",&mut budget).is_none());
    assert_eq!(output(root,"src/assignment.rs",&mut budget).unwrap().len(),64);
    let mut small=1;
    assert!(output(root,"src/assignment.rs",&mut small).is_none());
}
