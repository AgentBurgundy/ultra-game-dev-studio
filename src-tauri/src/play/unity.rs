//! On-demand identity for Unity players. Ordinary discovery stays metadata-only.
//! Keep the deployed game, packaged data and dirty project inputs separate.
use super::Target;
use crate::sources;
use sha2::{Digest,Sha256};
use std::{fs,io::Read,path::{Path,PathBuf},time::SystemTime};

const CHANGED:&str="Unity files changed during verification. Finish the export and retry.";
const LIMIT:&str="The Unity export and project exceed the verification limit of 100,000 entries or 64 GiB.";
const UNSAFE:&str="Unity verification needs regular folders and files without links.";
const MISSING:&str="Cannot identify the shipped Unity code and data. Rebuild the full player before testing.";

#[derive(Eq,PartialEq,Ord,PartialOrd)]
struct File {path:String,size:u64,at:SystemTime}
#[derive(Default,PartialEq)]
struct Files {code:Vec<File>,data:Vec<File>,source:Vec<File>}

fn path(root:&Path,relative:&str)->Result<PathBuf,String>{
    let mut p=root.to_owned();
    for part in relative.split('/'){
        if part.is_empty()||part=="."||part==".."||part.contains([':', '\\'])||part.chars().any(char::is_control){
            return Err(UNSAFE.into())
        }
        p.push(part);
        if !sources::regular(&p.symlink_metadata().map_err(|_|CHANGED)?){return Err(UNSAFE.into())}
    }
    Ok(p)
}

fn source_file(name:&str,ext:&str)->bool{
    matches!(ext,"cs"|"asmdef"|"asmref"|"dll"|"unity"|"prefab"|"asset"|"meta"|"controller"|"overridecontroller"|
        "anim"|"mask"|"playable"|"mat"|"shader"|"shadergraph"|"compute"|"cginc"|"hlsl"|"vfx"|"uxml"|"uss"|
        "png"|"jpg"|"jpeg"|"tga"|"exr"|"psd"|"wav"|"mp3"|"ogg"|"fbx"|"obj"|"glb"|"gltf"|"inputactions"|"bytes")||
        matches!(name,"projectversion.txt"|"manifest.json"|"packages-lock.json")
}

fn gameplay(name:&str,managed:bool)->bool{
    matches!(name,"gameassembly.dll"|"gameassembly.so"|"gameassembly.dylib")||
        managed&&name.ends_with(".dll")&&!["system.","microsoft.","unity.","unityengine.","mono."]
            .iter().any(|prefix|name.starts_with(prefix))&&
        !matches!(name,"system.dll"|"mscorlib.dll"|"unityengine.dll"|"netstandard.dll")
}

fn collect(root:&Path,target:&Target,web:bool)->Result<Files,String>{
    let mut result=Files::default();
    let player=path(root,&target.path)?;
    let dir=player.parent().ok_or(CHANGED)?;
    let mut dirs=vec![(root.join("Assets"),true),(root.join("ProjectSettings"),true)];
    let packages=root.join("Packages");
    if packages.symlink_metadata().is_ok(){dirs.push((packages,true))}
    let mut code=false;
    let add=|file:&Path,group:&mut Vec<File>|->Result<(),String>{
        let m=file.symlink_metadata().map_err(|_|CHANGED)?;
        if !sources::regular(&m)||!m.is_file(){return Err(UNSAFE.into())}
        let relative=file.strip_prefix(root).map_err(|_|UNSAFE)?.to_str().ok_or(UNSAFE)?.replace('\\',"/");
        group.push(File{path:relative,size:m.len(),at:m.modified().map_err(|_|CHANGED)?});
        Ok(())
    };
    if web{
        add(&player,&mut result.code)?;
        dirs.push((dir.join("Build"),false));
        let streaming=dir.join("StreamingAssets");
        if streaming.symlink_metadata().is_ok(){dirs.push((streaming,false))}
    }else if cfg!(target_os="macos"){
        dirs.push((player.join("Contents"),false));
    }else{
        add(&player,&mut result.code)?;
        let mut name=player.file_stem().ok_or(CHANGED)?.to_os_string();
        name.push("_Data");
        dirs.push((dir.join(name),false));
        let (runtime,game)=if cfg!(windows){("UnityPlayer.dll","GameAssembly.dll")}else{("UnityPlayer.so","GameAssembly.so")};
        add(&dir.join(runtime),&mut result.code)?;
        if dir.join(game).symlink_metadata().is_ok(){
            add(&dir.join(game),&mut result.code)?;
            code=result.code.last().is_some_and(|f|f.size>0);
        }
    }
    let mut remaining=100_000usize;
    while let Some((folder,source))=dirs.pop(){
        if folder.components().count()>root.components().count()+40{return Err(LIMIT.into())}
        if !super::real_folder(&folder){return Err(UNSAFE.into())}
        for entry in folder.read_dir().map_err(|_|CHANGED)?{
            remaining=remaining.checked_sub(1).ok_or(LIMIT)?;
            let entry=entry.map_err(|_|CHANGED)?;
            let name=entry.file_name().into_string().map_err(|_|UNSAFE)?.to_ascii_lowercase();
            if name.starts_with('.')||matches!(name.as_str(),"studioinputs"|"editor"|"tests"|"test"|"logs"|"temp"|"library"|"obj"|"node_modules"){continue}
            if name.contains([':', '\\'])||name.chars().any(char::is_control){return Err(UNSAFE.into())}
            let child=entry.path();
            let m=child.symlink_metadata().map_err(|_|CHANGED)?;
            if !sources::regular(&m){return Err(UNSAFE.into())}
            if m.is_dir(){dirs.push((child,source));continue}
            if !m.is_file(){continue}
            let ext=name.rsplit_once('.').map_or("",|(_,s)|s);
            if source{
                if source_file(&name,ext){add(&child,&mut result.source)?}
                continue
            }
            let parent=folder.file_name().and_then(|s|s.to_str()).unwrap_or("");
            if matches!(ext,"dll"|"so"|"dylib"|"wasm"|"js")||parent=="MacOS"{
                code|=m.len()>0&&if web{ext=="wasm"}else{gameplay(&name,parent.eq_ignore_ascii_case("Managed"))};
                add(&child,&mut result.code)?;
            }else if matches!(ext,"data"|"assets"|"ress"|"resource"|"unity3d"|"bundle"|"bytes"|"bank"|"mp4"|"wav"|"ogg"|"png"|"jpg")||
                matches!(name.as_str(),"globalgamemanagers"|"resources.resource"|"boot.config"|"global-metadata.dat"|"app.info"|"info.plist")||
                name.strip_prefix("level").is_some_and(|n|n.parse::<u32>().is_ok()){
                add(&child,&mut result.data)?;
            }
        }
    }
    if !code||!result.data.iter().any(|f|f.size>0)||target.assets_at.is_none(){return Err(MISSING.into())}
    result.code.sort();
    result.data.sort();
    result.source.sort();
    Ok(result)
}

fn hex(hash:Sha256)->String{hash.finalize().iter().map(|b|format!("{b:02x}")).collect()}

fn digest(root:&Path,files:&[File],buffer:&mut [u8],budget:&mut u64)->Result<String,String>{
    let mut hash=Sha256::new();
    for file in files{
        *budget=budget.checked_sub(file.size).ok_or(LIMIT)?;
        hash.update((file.path.len() as u64).to_le_bytes());
        hash.update(&file.path);
        hash.update(file.size.to_le_bytes());
        let mut reader=fs::File::open(path(root,&file.path)?).map_err(|_|CHANGED)?.take(file.size);
        while reader.limit()>0{
            let n=reader.read(buffer).map_err(|_|CHANGED)?;
            if n==0{return Err(CHANGED.into())}
            hash.update(&buffer[..n]);
        }
    }
    Ok(hex(hash))
}

pub(super) fn identify(root:&Path,target:&mut Target,web:bool)->Result<(),String>{
    if !super::real_folder(root){return Err(UNSAFE.into())}
    let version=crate::verify::unity_version(root).map_err(|_|"Check ProjectSettings/ProjectVersion.txt before verifying a Unity game.")?;
    let files=collect(root,target,web)?;
    let mut budget=64*1024*1024*1024u64;
    let mut buffer=vec![0;1024*1024];
    let code=digest(root,&files.code,&mut buffer,&mut budget)?;
    let content=digest(root,&files.data,&mut buffer,&mut budget)?;
    let source=digest(root,&files.source,&mut buffer,&mut budget)?;
    if files!=collect(root,target,web)?{return Err(CHANGED.into())}
    let mut id=Sha256::new();
    id.update("ultra-unity-v1");
    id.update(target.kind);
    id.update(&target.path);
    id.update(&code);id.update(&content);id.update(&source);
    target.build_id=Some(hex(id));
    target.engine_version=Some(version);
    target.code_id=Some(code);
    target.content_id=Some(content);
    target.source_id=Some(source);
    Ok(())
}
