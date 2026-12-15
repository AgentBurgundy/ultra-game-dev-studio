//! Explicit handoff verification only. Content and gameplay binary digests
//! do not depend on mutable mtimes, the launcher stub or the Git revision.
use super::{manifest,relative,FileStamp,Package,Target};
use crate::sources;
use sha2::{Digest,Sha256};
use std::{fs,io::Read,path::Path};

const CHANGED:&str="Unreal inputs or output changed during verification. Wait for the build to finish, then retry.";
const LIMIT:&str="This project is too large to verify within Studio's scan limits. Check the build manually.";

fn native(ext:&str)->bool{
    matches!(ext,"cpp"|"c"|"cc"|"cxx"|"h"|"hpp"|"inl"|"cs"|"mm")
}

fn inputs(root:&Path,project:&Path)->Result<Vec<FileStamp>,String>{
    let mut files=vec![FileStamp::read(project).ok_or(CHANGED)?];
    let mut budget=100_000usize;
    let mut dirs=Vec::new();
    for name in ["Source","Content","Config","Plugins","Shaders"]{
        let path=root.join(name);
        match path.symlink_metadata(){
            Ok(m) if m.is_dir()&&sources::regular(&m)=>dirs.push((path,0)),
            Err(e) if e.kind()==std::io::ErrorKind::NotFound=>{},
            _=>return Err(format!("Check {name}. Studio only verifies regular project folders.")),
        }
    }
    while let Some((dir,depth))=dirs.pop(){
        if depth>32{return Err(LIMIT.into())}
        for entry in dir.read_dir().map_err(|_|CHANGED)?{
            budget=budget.checked_sub(1).ok_or(LIMIT)?;
            let path=entry.map_err(|_|CHANGED)?.path();
            let name=path.file_name().and_then(|s|s.to_str()).ok_or(CHANGED)?;
            if name.starts_with('.') {continue}
            let m=path.symlink_metadata().map_err(|_|CHANGED)?;
            if m.is_dir()&&matches!(name,"Binaries"|"Intermediate"|"Saved"|"DerivedDataCache"|"Editor"|"Tests"|"Developers"){continue}
            if !sources::regular(&m){return Err("Cannot establish build currency through linked Unreal inputs.".into())}
            if m.is_dir(){dirs.push((path,depth+1));continue}
            // Only fingerprint runtime source, assets and settings. Do not
            // inspect local secrets or unrelated project files.
            let ext=path.extension().and_then(|s|s.to_str()).unwrap_or("").to_ascii_lowercase();
            if (native(&ext)&&!name.ends_with("Editor.Target.cs"))||
                matches!(ext.as_str(),"umap"|"uasset"|"uexp"|"ubulk"|"usf"|"ush"|"uplugin"|"rcmotion")||
                matches!(name,"DefaultEngine.ini"|"DefaultInput.ini"|"DefaultGame.ini"){
                files.push(FileStamp::read(&path).ok_or(CHANGED)?);
            }
        }
    }
    files.sort();
    Ok(files)
}

fn hex(hash:Sha256)->String{
    hash.finalize().iter().map(|b|format!("{b:02x}")).collect()
}
fn digest<'a>(root:&Path,files:impl IntoIterator<Item=&'a FileStamp>,buffer:&mut [u8],budget:&mut u64)->Result<String,String>{
    let mut hash=Sha256::new();
    for file in files{
        *budget=budget.checked_sub(file.bytes).ok_or(LIMIT)?;
        let path=relative(root,&file.path);
        // The private cook directory is atomically published after verification.
        // Hash its final project-relative name while reading the hidden files.
        let path=if let Some(rest)=path.strip_prefix("Builds/.Studio-"){
            format!("Builds/Studio-{rest}")
        }else{path};
        hash.update((path.len() as u64).to_le_bytes());
        hash.update(path);
        hash.update(file.bytes.to_le_bytes());
        let mut current=root.to_owned();
        for part in file.path.strip_prefix(root).map_err(|_|CHANGED)?{
            current.push(part);
            if !sources::regular(&current.symlink_metadata().map_err(|_|CHANGED)?){return Err(CHANGED.into())}
        }
        let mut reader=fs::File::open(&current).map_err(|_|CHANGED)?.take(file.bytes);
        while reader.limit()>0{
            let n=reader.read(buffer).map_err(|_|CHANGED)?;
            if n==0{return Err(CHANGED.into())}
            hash.update(&buffer[..n]);
        }
        if FileStamp::read(&current).as_ref()!=Some(file){return Err(CHANGED.into())}
    }
    Ok(hex(hash))
}

// Include deployed libraries and loose motion, audio and video alongside the
// executable and cooked packs. Replacing any of them invalidates prior QA.
fn deployed(root:&Path,project:&Path,p:&Package)->Result<(Vec<FileStamp>,Vec<FileStamp>),String>{
    let base=root.join(&p.archive);
    let game=project.file_stem().and_then(|s|s.to_str()).ok_or(CHANGED)?;
    let launch=p.launch.strip_prefix(&format!("{}/",p.archive)).ok_or(CHANGED)?;
    let program=relative(&base,&p.runtime.path);
    let (files,_)=manifest::inventory(&base,game,launch,&program)?;
    let (mut code,mut content)=(Vec::new(),Vec::new());
    for item in files{
        let stamp=FileStamp{path:base.join(&item.path),bytes:item.bytes,modified:item.modified};
        let path=item.path.to_ascii_lowercase();
        if item.path==program||item.path==launch||path.ends_with(".exe")||path.ends_with(".dll")||
            path.ends_with(".dylib")||path.ends_with(".so")||path.contains(".so."){
            code.push(stamp);
        }else{content.push(stamp)}
    }
    Ok((code,content))
}

fn output(root:&Path,project:&Path,p:&Package,target:&mut Target,buffer:&mut [u8],budget:&mut u64)->Result<(),String>{
    let files=deployed(root,project,p)?;
    target.code_id=Some(digest(root,&files.0,buffer,budget)?);
    target.content_id=Some(digest(root,&files.1,buffer,budget)?);
    let check=super::package(root,&root.join(&p.archive),project.file_stem().unwrap().to_str().unwrap(),&mut 16_384);
    if check.as_ref().is_none_or(|new|new.runtime!=p.runtime||new.bootstrap!=p.bootstrap||new.packs!=p.packs)||
        deployed(root,project,p)?!=files{return Err(CHANGED.into())}
    Ok(())
}

// Explicit replay of a previously verified archive. No current-build identity
// is minted here. Callers must match both digests to the saved record.
pub(super) fn saved(root:&Path,project:&Path,p:&Package,target:&mut Target)->Result<(),String>{
    let mut budget=64*1024*1024*1024u64;
    output(root,project,p,target,&mut vec![0;1024*1024],&mut budget)
}

pub(super) fn verify(root:&Path,project:&Path,p:&Package,target:&mut Target,since:Option<u64>)->Result<(),String>{
    if since.is_some_and(|start|target.assets_at.unwrap_or_default()<start){
        return Err("The Unreal cook predates this integration. Rebuild and archive the project before QA.".into());
    }
    let files=inputs(root,project)?;
    for file in &files{
        let ext=file.path.extension().and_then(|s|s.to_str()).unwrap_or("").to_ascii_lowercase();
        let code=native(&ext);
        let time=if code {p.runtime.modified}else{p.cooked};
        if file.modified>time{
            let part=if code{"game binary"}else{"cook"};
            return Err(format!("The Unreal {part} predates {}. Rebuild and package the game before QA.",relative(root,&file.path)));
        }
    }
    let mut buffer=vec![0;1024*1024];
    let mut budget=64*1024*1024*1024u64;
    let source=digest(root,&files,&mut buffer,&mut budget)?;
    output(root,project,p,target,&mut buffer,&mut budget)?;
    // A fresh scan also catches files added or removed while hashing.
    if inputs(root,project)?!=files{return Err(CHANGED.into())}
    let mut hash=Sha256::new();
    hash.update("ultra-unreal-v1");
    hash.update(target.code_id.as_ref().unwrap());hash.update(target.content_id.as_ref().unwrap());hash.update(&source);
    target.build_id=Some(hex(hash));
    target.source_id=Some(source);
    let raw=fs::read_to_string(project).map_err(|_|CHANGED)?;
    let json:serde_json::Value=serde_json::from_str(raw.trim_start_matches('\u{feff}')).map_err(|_|CHANGED)?;
    target.engine_version=json["EngineAssociation"].as_str().filter(|s|s.len()<=128).map(str::to_owned);
    Ok(())
}
