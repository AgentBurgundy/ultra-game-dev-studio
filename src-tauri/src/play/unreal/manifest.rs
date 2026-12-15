//! One runtime file list for QA identity, saved games and tester exports.
use super::valid;
use crate::sources;
use serde::Serialize;
use std::{collections::HashSet,path::Path,time::SystemTime};

const CHANGED:&str="The deployed game changed. Check the archive and try again.";
const LIMIT:&str="Too many files in this archive. Select a single packaged game.";
const UNSAFE:&str="This build contains linked or unsafe paths. Archive ordinary runtime files and try again.";

#[derive(Serialize,PartialEq,Debug)]
pub(in crate::play) struct Item {
    pub(in crate::play) path:String,
    pub(in crate::play) bytes:u64,
    #[serde(skip)]
    pub(in crate::play) modified:SystemTime,
    #[serde(skip)]
    pub(in crate::play) executable:bool,
}
fn clean(part:&str)->bool{
    valid(part)&&!part.chars().any(|c|c.is_control()||"<>|?*\"".contains(c))&&
        !matches!(part.to_ascii_lowercase().as_str(),"source"|"studioinputs"|"saved"|"chats"|"playtests"|
            "intermediate"|"private"|"deriveddatacache"|"art"|"symbols"|"backups")
}

fn runtime_file(path:&str,game:&str,launch:&str,program:&str)->bool{
    if path==launch||path==program||path=="NOTICES.txt"{return true}
    let rel=if cfg!(target_os="macos"){
        let Some(entry)=path.strip_prefix(&format!("{launch}/Contents/")) else{return false};
        if matches!(entry,"Info.plist"|"PkgInfo"|"_CodeSignature/CodeResources")||
            entry.starts_with("Resources/")&&entry.ends_with(".icns"){return true}
        if entry.starts_with("Frameworks/") {return entry.ends_with(".dylib")||entry.ends_with(".plist")}
        let Some(rel)=entry.strip_prefix("UE/") else{return false};
        rel
    }else{path};
    if matches!(rel,"Engine/Extras/Redist/en-us/UEPrereqSetup_x64.exe"|"Engine/Content/Renderer/TessellationTable.bin"|
        "Engine/Content/Slate/Cursor/invisible.cur"|"Engine/Content/SlateDebug/Fonts/LastResort.ttf"|
        "Engine/Content/SlateDebug/Fonts/LastResort.tps"){return true}
    let Some((owner,tail))=rel.split_once('/') else{return false};
    if owner!=game&&owner!="Engine"{return false}
    let leaf=tail.rsplit('/').next().unwrap();
    let ext=leaf.rsplit_once('.').map_or("",|(_,e)|e).to_ascii_lowercase();
    if tail.starts_with("Binaries/")||tail.starts_with("Plugins/")&&tail.contains("/Binaries/"){
        return matches!(ext.as_str(),"dll"|"so"|"dylib"|"metallib"|"manifest")||
            owner=="Engine"&&tail.starts_with("Binaries/ThirdParty/Vulkan/")&&leaf.starts_with("VkLayer_")&&ext=="json"||
            leaf.split_once(".so.").is_some_and(|(_,n)|n.bytes().all(|b|b.is_ascii_digit()||b==b'.'));
    }
    if tail.starts_with("Content/Paks/"){
        return matches!(ext.as_str(),"pak"|"utoc"|"ucas"|"sig")
    }
    (tail.starts_with("Content/")||tail.starts_with("Plugins/")&&tail.contains("/Content/"))&&
        matches!(ext.as_str(),"locres"|"locmeta"|"udic"|"icu"|"metallib"|"ushaderbytecode"|"mp4"|"bik"|"bk2"|"wem"|"bnk"|"rcmotion")
}

// Only walk the selected game's deployed directories. Do not descend into
// other variants, source trees, player saves or project-level input folders.
pub(in crate::play) fn inventory(base:&Path,game:&str,launch:&str,program:&str)->Result<(Vec<Item>,usize),String>{
    let mut pending=vec![(String::new(),0)];
    let mut files=Vec::new();
    let mut seen=HashSet::new();
    let mut remaining=32_768usize;
    let mut excluded=0;
    while let Some((prefix,depth))=pending.pop(){
        if depth>32{return Err(LIMIT.into())}
        for child in base.join(&prefix).read_dir().map_err(|_|CHANGED)?{
            remaining=remaining.checked_sub(1).ok_or(LIMIT)?;
            let child=child.map_err(|_|CHANGED)?;
            let name=child.file_name().into_string().map_err(|_|UNSAFE)?;
            if !clean(&name)||depth==0&&name!=game&&name!="Engine"&&name!=launch&&name!="NOTICES.txt"{excluded+=1;continue}
            let path=format!("{prefix}{name}");
            let m=child.path().symlink_metadata().map_err(|_|CHANGED)?;
            if !sources::regular(&m)||path.len()>1024{return Err(UNSAFE.into())}
            if m.is_dir(){pending.push((format!("{path}/"),depth+1));continue}
            if !m.is_file()||!runtime_file(&path,game,launch,program){excluded+=1;continue}
            if !seen.insert(path.to_lowercase()){return Err("Two runtime files have the same name ignoring case.".into())}
            #[cfg(unix)]
            let executable=crate::detect::executable(&child.path());
            #[cfg(windows)]
            let executable=path.to_lowercase().ends_with(".exe");
            files.push(Item{path,bytes:m.len(),modified:m.modified().map_err(|_|CHANGED)?,executable});
        }
    }
    files.sort_by(|a,b|a.path.cmp(&b.path));
    if !files.iter().any(|f|f.path==program&&f.executable)||
        !files.iter().any(|f|f.path==launch||f.executable&&f.path.starts_with(&format!("{launch}/Contents/MacOS/")))||
        !files.iter().any(|f|f.path.contains("/Content/Paks/")){return Err(CHANGED.into())}
    Ok((files,excluded))
}
