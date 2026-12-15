//! Native Unreal archives. Only discover binaries below known output roots.
use super::{real_folder,valid,Target};
use crate::sources;
use std::{collections::{BTreeSet,VecDeque},fs,io::{Read,Seek,SeekFrom},path::{Path,PathBuf},time::SystemTime};
mod identity;
pub(super) mod manifest;
#[cfg(test)]
mod tests;

const MISSING:&str="No packaged Unreal game found. Archive a native game under Builds with its runtime binary and cooked Content/Paks. A launcher alone is incomplete.";
#[cfg(windows)]
const KIND:&str="Windows";
#[cfg(target_os="linux")]
const KIND:&str="Linux";
#[cfg(target_os="macos")]
const KIND:&str="macOS";

#[derive(PartialEq,Eq,PartialOrd,Ord)]
struct FileStamp {path:PathBuf,bytes:u64,modified:SystemTime}
impl FileStamp {
    fn read(path:&Path)->Option<Self>{
        let m=path.symlink_metadata().ok()?;
        if !sources::regular(&m)||!m.is_file(){return None}
        Some(Self{path:path.into(),bytes:m.len(),modified:m.modified().ok()?})
    }
}
struct Package {
    archive:String, launch:String,
    runtime:FileStamp, bootstrap:Option<FileStamp>,
    cooked:SystemTime, packs:Vec<FileStamp>,
}

// Guard every intermediate component, including Windows junctions.
fn folder(dir:&Path,parts:&[&str])->Option<PathBuf>{
    let mut path=dir.to_owned();
    for part in parts {path.push(part);if !real_folder(&path){return None}}
    Some(path)
}
fn relative(root:&Path,path:&Path)->String{
    path.strip_prefix(root).unwrap().to_str().unwrap().replace('\\',"/")
}
fn host_binary(path:&Path)->Option<FileStamp>{
    let stamp=FileStamp::read(path)?;
    if stamp.bytes<4096{return None}
    #[cfg(unix)]
    if !crate::detect::executable(path){return None}
    let mut reader=fs::File::open(path).ok()?;
    let mut h=[0;64]; reader.read_exact(&mut h).ok()?;
    #[cfg(windows)]
    {
        // PE64 application, not a DLL, renamed script or DOS placeholder.
        let offset=u32::from_le_bytes(h[60..].try_into().ok()?);
        if &h[..2]!=b"MZ"||!(64..=1_048_576).contains(&offset){return None}
        reader.seek(SeekFrom::Start(offset.into())).ok()?;
        reader.read_exact(&mut h).ok()?;
        let flags=u16::from_le_bytes([h[22],h[23]]);
        if !h.starts_with(b"PE\0\0\x64\x86")||flags&0x2002!=2||h[24..26]!=[11,2]{return None}
    }
    #[cfg(target_os="linux")]
    {
        if !h.starts_with(b"\x7fELF\x02\x01")||!matches!(h[16..18],[2|3,0]){return None}
        if h[18..20]!=[if cfg!(target_arch="aarch64"){183}else{62},0]{return None}
    }
    #[cfg(target_os="macos")]
    if !(h.starts_with(b"\xcf\xfa\xed\xfe")&&h[12..16]==[2,0,0,0]||
        h.starts_with(b"\xca\xfe\xba\xbe")||h.starts_with(b"\xca\xfe\xba\xbf")) {return None}
    Some(stamp)
}
fn runtime(dir:&Path,stems:&[&str],platform:&str)->Option<FileStamp>{
    let ext=if cfg!(windows){".exe"}else{""};
    for stem in stems{
        for suffix in ["Shipping","Development","DebugGame","Test",""]{
            let filename=if suffix.is_empty(){format!("{stem}{ext}")}
                else{format!("{stem}-{platform}-{suffix}{ext}")};
            if let Some(file)=host_binary(&dir.join(filename)){return Some(file)}
        }
    }
    None
}

fn package(root:&Path,dir:&Path,name:&str,budget:&mut usize)->Option<Package>{
    #[cfg(not(target_os="macos"))]
    let (runtime,bootstrap,launch,paks)={
        let paks=folder(dir,&[name,"Content","Paks"])?;
        let platform=if cfg!(windows){"Win64"}else{"Linux"};
        let bootstrap=cfg!(windows).then(||host_binary(&dir.join(format!("{name}.exe")))).flatten();
        // Native modules ship in the project. A content-only Windows game
        // has a project-specific bootstrap and a shared engine player.
        let runtime=folder(dir,&[name,"Binaries",platform])
            .and_then(|bin|runtime(&bin,&[name,&format!("{name}Game"),"UnrealGame"],platform))
            .or_else(||{
                if cfg!(windows)&&bootstrap.is_none(){return None}
                runtime(&folder(dir,&["Engine","Binaries",platform])?,&["UnrealGame"],platform)
            })?;
        let launch=relative(root,&bootstrap.as_ref().unwrap_or(&runtime).path);
        (runtime,bootstrap,launch,paks)
    };
    #[cfg(target_os="macos")]
    let (runtime,bootstrap,launch,paks)={
        let app=folder(dir,&[&format!("{name}.app")])?;
        let contents=folder(&app,&["Contents"])?;
        if !super::nonempty(&contents.join("Info.plist")){return None}
        let bin=folder(&contents,&["MacOS"])?;
        let paks=folder(&contents,&["UE",name,"Content","Paks"])?;
        (runtime(&bin,&[name,&format!("{name}Game"),"UnrealGame"],"Mac")?,None,relative(root,&app),paks)
    };
    let (packs,cooked)=cooked_files(&paks,budget)?;
    Some(Package{archive:relative(root,dir),launch,runtime,bootstrap,cooked,packs})
}

// A pak or a complete IoStore pair carries data. A standalone index, a
// signature or a freshly copied launcher cannot establish the cook date.
fn cooked_files(dir:&Path,budget:&mut usize)->Option<(Vec<FileStamp>,SystemTime)>{
    let mut files=Vec::new();
    let (mut paks,mut data)=(None,None);
    let (mut toc,mut containers)=(BTreeSet::new(),BTreeSet::new());
    for entry in dir.read_dir().ok()?{
        *budget=budget.checked_sub(1)?;
        let path=entry.ok()?.path();
        let filename=path.file_name()?.to_str()?;
        if !valid(filename){continue}
        let Some((name,ext))=filename.rsplit_once('.') else{continue};
        let ext=ext.to_ascii_lowercase();
        if !matches!(ext.as_str(),"pak"|"utoc"|"ucas"|"sig"){continue}
        let file=FileStamp::read(&path)?;
        if file.bytes==0{return None}
        match ext.as_str(){
            "pak"=>{
                let mut reader=fs::File::open(&path).ok()?;
                let n=file.bytes.min(512) as usize;
                if n<44{return None}
                let mut footer=[0;512];
                reader.seek(SeekFrom::End(-(n as i64))).ok()?;
                reader.read_exact(&mut footer[..n]).ok()?;
                if !footer[..n].windows(4).any(|s|s==[0xe1,0x12,0x6f,0x5a]){return None}
                paks=paks.max(Some(file.modified));
            }
            "utoc"=>{
                let mut header=[0;16];
                fs::File::open(&path).ok()?.read_exact(&mut header).ok()?;
                if file.bytes<64||&header!=b"-==--==--==--==-"{return None}
                if !name.eq_ignore_ascii_case("global"){toc.insert(name.to_owned());}
            }
            "ucas" if !name.eq_ignore_ascii_case("global")=>{
                if file.bytes<16{return None}
                containers.insert(name.to_owned());
                data=data.max(Some(file.modified));
            }
            _=>{}
        }
        files.push(file);
    }
    // IoStore can split a single container across numbered partitions.
    if !toc.is_subset(&containers)||containers.iter().any(|k|!toc.contains(k)&&
        !k.rsplit_once("_s").is_some_and(|(stem,n)|toc.contains(stem)&&n.parse::<usize>().is_ok())){return None}
    files.sort();
    Some((files,data.or(paks)?))
}

fn matches_archive(path:&str,selected:&str)->bool{
    path==selected||path.strip_prefix(selected).is_some_and(|tail|tail.starts_with('/'))
}
fn output_folder(label:&str)->bool{
    valid(label)&&!label.chars().any(char::is_control)&&!label.ends_with(".app")&&
        !matches!(label.to_ascii_lowercase().as_str(),"engine"|"content"|"binaries"|"intermediate"|"plugins"|"saved"|"studioinputs")
}
fn selection(raw:Option<&str>)->Result<Option<&str>,String>{
    let Some(value)=raw else{return Ok(None)};
    let base=if value.starts_with("Saved/"){"Saved/StagedBuilds"}else{"Builds"};
    let parts=value.split('/').skip(base.split('/').count());
    if value.len()>1024||!matches_archive(value,base)||parts.clone().count()>7||!parts.into_iter().all(output_folder){
        return Err("Choose a discovered Unreal archive in Builds or Saved/StagedBuilds.".into());
    }
    Ok(Some(value))
}

fn scan(root:&Path,name:&str,preferred:Option<&str>)->Vec<Package>{
    let mut queue=VecDeque::new();
    let mut seen=BTreeSet::new();
    // A previously selected archive must still work if its parent folder
    // has since grown beyond the directory enumeration limit.
    if let Some(selected)=preferred{
        let parts=selected.split('/').collect::<Vec<_>>();
        let depth=parts.len()-if selected.starts_with("Saved/"){2}else{1};
        if let Some(dir)=folder(root,&parts){queue.push_back((dir,depth));}
    }
    for parts in [&["Builds"][..],&["Saved","StagedBuilds"]]{
        if let Some(dir)=folder(root,parts){queue.push_back((dir,0));}
    }
    let mut result=Vec::new();
    let mut budget=16_384usize;
    // Deterministic breadth first traversal. Skip oversized folders in full
    // rather than return a random subset from the OS enumeration order.
    for _ in 0..512{
        let Some((dir,depth))=queue.pop_front() else{break};
        if !seen.insert(dir.clone()){continue}
        if let Some(p)=package(root,&dir,name,&mut budget){
            result.push(p);
            if result.len()>=64{break}
        }
        if depth==7||budget==0{continue}
        let Ok(reader)=dir.read_dir() else{continue};
        let limit=budget.min(2048);
        let entries=reader.take(limit+1).collect::<Vec<_>>();
        budget=budget.saturating_sub(entries.len());
        if entries.len()>limit{continue}
        let mut children=Vec::new();
        for entry in entries.into_iter().flatten(){
            let path=entry.path();
            let Some(label)=path.file_name().and_then(|s|s.to_str()) else{continue};
            if output_folder(label)&&real_folder(&path){
                children.push(path);
            }
        }
        children.sort();
        for child in children{
            if preferred.is_some_and(|p|matches_archive(&relative(root,&child),p)){
                queue.push_front((child,depth+1));
            }else{queue.push_back((child,depth+1))}
        }
    }
    // UAT overwrites staging before the archive finishes. Do not let a
    // cancelled run silently replace the last completed archive.
    result.sort_by(|a,b|a.archive.starts_with("Saved/").cmp(&b.archive.starts_with("Saved/"))
        .then_with(||b.cooked.cmp(&a.cooked))
        .then_with(||b.runtime.modified.cmp(&a.runtime.modified))
        .then_with(||a.archive.cmp(&b.archive)));
    result
}

enum Inspection { Discover, Current(Option<u64>), Saved, Pending }

fn find(root:&Path,archive:Option<&str>,inspection:Inspection)->Result<Option<Target>,String>{
    let verify=!matches!(inspection,Inspection::Discover);
    if !root.is_absolute()||root.parent().is_none()||!real_folder(root){return Err("Use an ordinary Unreal project folder.".into())}
    // Only the native packager can inspect its own validated hidden directory.
    let selected=if matches!(inspection,Inspection::Pending){archive}else{selection(archive)?};
    let project=match crate::unreal::descriptor(root){
        Ok(p)=>p,
        Err(e) if verify=>return Err(e),
        Err(_)=>return Ok(None),
    };
    let name=project.file_stem().and_then(|s|s.to_str()).filter(|s|valid(s)).ok_or("Invalid Unreal project name.")?;
    let packages=scan(root,name,selected);
    let archives=packages.iter().map(|p|p.archive.clone()).collect();
    let Some(p)=packages.iter().find(|p|selected.is_none_or(|dir|matches_archive(&p.archive,dir))) else{
        let reason=if selected.is_some(){"The selected Unreal archive is missing or incomplete. Choose a different build or package the game again."}else{MISSING};
        if verify{return Err(reason.into())}
        return Ok(Some(Target{path:relative(root,&project),kind:"Unreal project",archives,
            stale_reason:Some(reason.into()),..Target::default()}))
    };
    let mut target=Target{path:p.launch.clone(),kind:KIND,archives,archive:Some(p.archive.clone()),
        assets_at:Some(p.cooked.duration_since(SystemTime::UNIX_EPOCH).unwrap_or_default().as_secs()),
        code_at:Some(p.runtime.modified.duration_since(SystemTime::UNIX_EPOCH).unwrap_or_default().as_secs()),
        runtime:Some(p.runtime.path.clone()),..Target::default()};
    match inspection {
        Inspection::Discover=>{},
        Inspection::Current(since)=>identity::verify(root,&project,p,&mut target,since)?,
        Inspection::Pending=>identity::verify(root,&project,p,&mut target,None)?,
        Inspection::Saved=>identity::saved(root,&project,p,&mut target)?,
    }
    Ok(Some(target))
}

pub(super) fn discover(root:&Path,archive:Option<&str>)->Result<Option<Target>,String>{
    find(root,archive,Inspection::Discover)
}

/// Blocking. Accept an approved relative archive subtree and the start of
/// this integration in Unix seconds. Missing or stale output fails closed.
pub(crate) fn verified_unreal_build(root:&Path,archive:Option<&str>,since:Option<u64>)->Result<Target,String>{
    find(root,archive,Inspection::Current(since))?.ok_or_else(||MISSING.to_owned())
}

/// The blocking worker only reads files, even if its caller drops the future.
/// Return the receipt for the final name. Publishing is a separate atomic rename.
pub(crate) fn verify_pending_archive(root:&Path,name:&str)->Result<Target,String>{
    if !name.strip_prefix("Studio-").is_some_and(|key|key.len()==16&&key.bytes().all(|b|b.is_ascii_hexdigit())){
        return Err("Invalid Unreal archive name.".into())
    }
    let pending=format!("Builds/.{name}");
    let published=format!("Builds/{name}");
    let mut target=find(root,Some(&pending),Inspection::Pending)?.ok_or(MISSING)?;
    let relocate=|path:&str|path.replacen(&pending,&published,1);
    target.path=relocate(&target.path);
    target.archive=target.archive.as_deref().map(relocate);
    for path in &mut target.archives{
        if matches_archive(path,&pending){*path=relocate(path)}
    }
    let runtime=target.runtime.as_ref().ok_or(MISSING)?;
    target.runtime=Some(root.join(&published).join(runtime.strip_prefix(root.join(&pending)).map_err(|_|MISSING)?));
    Ok(target)
}

/// Launch only. A saved player can survive edits to the working copy, but its
/// receipt cannot verify the current source tree for integration or testing.
pub(super) fn saved_player(root:&Path,receipt:&serde_json::Value)->Result<Target,String>{
    let stale="The saved player changed or is no longer available. Open the project to choose another build.";
    let archive=receipt["archive"].as_str().ok_or(stale)?;
    let player=find(root,Some(archive),Inspection::Saved)?.ok_or(stale)?;
    if player.archive.as_deref()!=Some(archive)||receipt["path"]!=player.path||
       player.code_id.as_deref().ok_or(stale)?!=receipt["code_id"].as_str().ok_or(stale)?||
       player.content_id.as_deref().ok_or(stale)?!=receipt["content_id"].as_str().ok_or(stale)?{
        return Err(stale.into())
    }
    Ok(player)
}
