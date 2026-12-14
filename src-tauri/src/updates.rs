//! Desktop release discovery and portable Windows updater. The webview may request a version, never a URL,
//! executable, path, hash, shell command or repository.
use serde::{Deserialize,Serialize};
#[cfg(any(test,windows))]
use sha2::{Digest,Sha256};
#[cfg(any(test,windows))]
use std::{fs,io::Write};
use std::{path::Path,process::Command};

#[cfg(windows)]
#[path="update_http.rs"]
mod http;

pub const RELEASES:&str="https://github.com/AgentBurgundy/ultra-game-dev-studio/releases";
const API:&str="/repos/AgentBurgundy/ultra-game-dev-studio/releases/latest";
#[cfg(windows)]
const EXE:&str="Ultra-Studio-Latest.exe";

fn package() -> &'static str {
    #[cfg(windows)]
    return EXE;
    #[cfg(target_os="macos")]
    return "Ultra-Studio-macOS-universal.dmg";
    #[cfg(target_os="linux")]
    if Path::new("/etc/debian_version").exists() {
        "Ultra-Studio-Linux-x64.deb"
    } else {
        "Ultra-Studio-Linux-x64.tar.gz"
    }
}
const CURRENT:&str=env!("CARGO_PKG_VERSION");
const MAX_BYTES:usize=128*1024*1024;

#[derive(Default)]
pub struct Installer(pub tokio::sync::Mutex<()>);
#[derive(Deserialize)]
struct Release{
    tag_name:String, draft:bool, prerelease:bool, assets:Vec<Asset>,
    #[serde(default)] body:Option<String>,
}
#[derive(Deserialize)]
struct Asset{
    name:String, state:String, size:usize, digest:Option<String>,
    browser_download_url:String, uploader:Option<Uploader>,
}
#[derive(Deserialize)]
struct Uploader{login:String}
#[derive(Serialize,Debug)]
pub struct Offer{
    version:String, bytes:usize, notes:String, package:&'static str,
    #[serde(skip)] hash:String,
}
#[cfg(any(test,windows))]
pub struct Verified(Vec<u8>);

fn version(s:&str)->Option<[u16;3]>{
    let mut parts=s.split('.');
    let mut out=[0u16;3];
    for part in &mut out{
        let raw=parts.next()?;
        *part=raw.parse().ok()?;
        if part.to_string()!=raw{return None}
    }
    parts.next().is_none().then_some(out)
}

#[cfg(any(test,windows))]
fn asset_redirect(url:&str)->Result<&str,String>{
    url.strip_prefix("https://release-assets.githubusercontent.com")
        .filter(|p|p.starts_with('/')&&!p.starts_with("//")&&!p.contains(['\\','#'])&&!p.chars().any(char::is_control))
        .ok_or_else(||"GitHub returned an unexpected download location.".into())
}
fn parse_release(data:&[u8],installed:&str)->Result<Option<Offer>,String>{
    let release:Release=serde_json::from_slice(data).map_err(|_|"GitHub returned an unreadable release.")?;
    if release.draft||release.prerelease{return Ok(None)}
    let tag=release.tag_name.strip_prefix('v').ok_or("Invalid release tag.")?;
    if version(tag).ok_or("Invalid release version.")?<=version(installed).ok_or("Invalid installed version.")?{
        return Ok(None);
    }
    let asset=release.assets.into_iter().find(|a|a.name==package()).ok_or("No compatible download in this release. Check GitHub for details.")?;
    if asset.state!="uploaded"||!(1..=MAX_BYTES).contains(&asset.size)
        ||asset.uploader.as_ref().map(|u|u.login.as_str())!=Some("github-actions[bot]")
        ||asset.browser_download_url!=format!("{RELEASES}/download/v{tag}/{}",package()){
        return Err("Could not confirm the release came from Studio’s GitHub Actions workflow.".into());
    }
    let hash=asset.digest.as_deref().and_then(|d|d.strip_prefix("sha256:"))
        .filter(|h|h.len()==64&&h.bytes().all(|b|b.is_ascii_hexdigit()))
        .ok_or("GitHub has not supplied a valid SHA-256 digest. Try again later.")?.to_ascii_lowercase();
    Ok(Some(Offer{package:package(),version:tag.into(),bytes:asset.size,hash,notes:release.body.unwrap_or_default().chars().take(1800).collect()}))
}

pub fn check()->Result<Option<Offer>,String>{
    #[cfg(all(windows, not(target_arch="x86_64")))]
    return Err("No Windows package for this architecture.".into());
    #[cfg(windows)]
    let Some(data)=http::get("api.github.com",API,1024*1024)? else{return Ok(None)};
    #[cfg(unix)]
    let data = {
        if cfg!(target_os="linux") && !cfg!(target_arch="x86_64") {
            return Err("No Linux package for this architecture.".into());
        }
        // Use the system HTTPS client without loading user config or following
        // redirects. Only release metadata is fetched here, never executable code.
        let response = Command::new("/usr/bin/curl")
            .args(["--disable","--proto","=https","--silent","--fail","--max-time","15",
                "--max-filesize","1048576","--user-agent","Ultra-Studio"])
            .arg(format!("https://api.github.com{API}"))
            .output().map_err(|_| "Install curl to check for Studio updates.")?;
        if !response.status.success() || response.stdout.len()>1048576 {
            return Err("Could not reach GitHub. Try again later.".into());
        }
        response.stdout
    };
    parse_release(&data,CURRENT)
}

#[cfg(any(test,windows))]
fn sha256(data:&[u8])->String{
    Sha256::digest(data).iter().map(|b|format!("{b:02x}")).collect()
}

#[cfg(any(test,windows))]
fn verify(offer:&Offer,data:Vec<u8>)->Result<Verified,String>{
    let pe=data.get(60..64).and_then(|b|b.try_into().ok()).map(u32::from_le_bytes).unwrap_or(0) as usize;
    if data.len()!=offer.bytes||!data.starts_with(b"MZ")||
        !data.get(pe..).is_some_and(|header|header.starts_with(b"PE\0\0\x64\x86"))||
        sha256(&data)!=offer.hash{
        return Err("The Windows download failed verification. Your current app is unchanged.".into());
    }
    Ok(Verified(data))
}

#[cfg(unix)]
pub fn open_package(expected:&str) -> Result<(),String> {
    let offer=check()?.filter(|offer|offer.version==expected)
        .ok_or("The release changed. Check for updates again.")?;
    let url=format!("{RELEASES}/download/v{}/{}",offer.version,offer.package);
    crate::play::open(std::ffi::OsStr::new(&url))
}

// Portable helper only for an explicitly requested Anywhere session.
// Pinned to the checksum published at github.com/cloudflare/cloudflared/releases/tag/2026.12.0.
#[cfg(windows)]
pub(crate) fn tunnel_helper(dir:&Path)->Result<std::path::PathBuf,String>{
    const EXPECTED:&str="d0e5ea55d46d0d28e5b55029f5a960b08751594634eb75e43652aeeb0082bcba";
    const SIZE:usize=55_584_112;
    const DOWNLOAD:&str="/cloudflare/cloudflared/releases/download/2026.12.0/cloudflared-windows-amd64.exe";
    let path=dir.join("cloudflared-2026.12.0.exe");
    let invalid="The Cloudflare helper did not match its published checksum. Nothing started.";
    if let Ok(meta)=path.symlink_metadata(){
        if !meta.is_file()||!crate::sources::regular(&meta)||meta.len()!=SIZE as u64{return Err(invalid.into())}
        if sha256(&fs::read(&path).map_err(|_|invalid)?)!=EXPECTED{return Err(invalid.into())}
        return Ok(path)
    }
    let bytes=http::get("github.com",DOWNLOAD,SIZE)?.ok_or("The Cloudflare download was unavailable.")?;
    if bytes.len()!=SIZE||sha256(&bytes)!=EXPECTED{return Err(invalid.into())}
    let tmp=dir.join(format!(".cloudflare-{}-{}.tmp",std::process::id(),getrandom::u64().map_err(|_|invalid)?));
    let mut file=fs::OpenOptions::new().write(true).create_new(true).open(&tmp)
        .map_err(|_|"Cannot create a temporary file for the Cloudflare helper.")?;
    let save=||->std::io::Result<()>{
        file.write_all(&bytes)?;
        file.sync_all()?;
        drop(file);
        fs::rename(&tmp,&path)
    };
    if save().is_err(){
        let _=fs::remove_file(tmp);
        return Err("Could not save the Cloudflare helper in Studio's app data folder.".into())
    }
    Ok(path)
}

#[cfg(windows)]
pub fn download(expected:&str)->Result<Verified,String>{
    let offer=check()?.filter(|offer|offer.version==expected)
        .ok_or("The release changed. Check for updates again.")?;
    let path=format!("/AgentBurgundy/ultra-game-dev-studio/releases/download/v{}/{EXE}",offer.version);
    let data=http::get("github.com",&path,offer.bytes)?.ok_or("The update is unavailable.")?;
    verify(&offer,data)
}

// A portable executable can be renamed on Windows while it is running.
// Stage in the same directory, so both renames stay on the same volume.
#[cfg(any(test,windows))]
fn replace(current:&Path,verified:Verified,launch:impl FnOnce(&Path)->std::io::Result<()>)->Result<(),String>{
    let mut stage=current.as_os_str().to_owned();
    stage.push(format!(".{}.download",std::process::id()));
    let stage=Path::new(&stage);
    let mut backup=current.as_os_str().to_owned();
    backup.push(format!(".v{CURRENT}.previous"));
    let backup=Path::new(&backup);
    if backup.try_exists().unwrap_or(true){
        return Err(format!("Move the existing backup {} before retrying.",backup.display()));
    }
    let mut file=fs::OpenOptions::new().write(true).create_new(true).open(stage)
        .map_err(|e|format!("Cannot stage the update beside Studio. Use a writable folder or download from GitHub. {e}"))?;
    let result=file.write_all(&verified.0).and_then(|_|file.sync_all());
    drop(file);
    if let Err(e)=result.and_then(|_|fs::rename(current,backup)){
        let _=fs::remove_file(stage);
        return Err(format!("Could not prepare the update. The current app is unchanged. {e}"));
    }
    // The old executable is kept as a rollback copy. Do not start a shell or
    // accept command-line arguments from GitHub or from the renderer.
    if let Err(e)=fs::rename(stage,current).and_then(|_|launch(current)){
        if let Err(rollback)=fs::rename(backup,current){
            return Err(format!("Update failed. Recover the previous version from {}. {rollback}",backup.display()));
        }
        let _=fs::remove_file(stage);
        return Err(format!("Could not launch the update. Restored the previous version. {e}"));
    }
    Ok(())
}

#[cfg(windows)]
pub fn install(verified:Verified)->Result<(),String>{
    let current=std::env::current_exe().map_err(|e|e.to_string())?;
    replace(&current,verified,|path|{
        let mut command=Command::new(path);
        if let Some(dir)=path.parent(){command.current_dir(dir);}
        command.spawn().map(|_|())
    })
}

#[cfg(test)]
mod tests{
    use super::*;
    use serde_json::json;
    fn sample()->(serde_json::Value,Vec<u8>){
        let mut bytes=vec![0u8;1024];
        bytes[..2].copy_from_slice(b"MZ");
        bytes[60]=80;
        bytes[80..86].copy_from_slice(b"PE\0\0\x64\x86");
        (json!({"tag_name":"v1.10.1","draft":false,"prerelease":false,"assets":[{
            "name":package(),"state":"uploaded","uploader":{"login":"github-actions[bot]"},
            "browser_download_url":format!("{RELEASES}/download/v1.10.1/{}",package()),
            "size":bytes.len(),"digest":format!("sha256:{}",sha256(&bytes))
        }]}),bytes)
    }
    #[test]
    fn stable_versions_compare_numerically_and_only_move_forward(){
        let (mut meta,_)=sample();
        let parse=|m:&serde_json::Value,v:&str|parse_release(m.to_string().as_bytes(),v);
        assert_eq!(parse(&meta,"1.9.9").unwrap().unwrap().version,"1.10.1");
        for v in ["1.10.1","2.0.0"]{assert!(parse(&meta,v).unwrap().is_none())}
        for v in ["+2.0.0","2.3","1.10.1-rc","1.02.0","1.0.1/other","2.0.0.0"]{assert!(version(v).is_none())}
        for flag in ["draft","prerelease"]{
            meta[flag]=json!(true);
            assert!(parse(&meta,"0.1.0").unwrap().is_none());
            meta[flag]=json!(false);
        }
    }
    #[test]
    fn rejects_unexpected_location_uploader_hash_and_corrupt_download(){
        let (meta,mut bytes)=sample();
        let read=|m:&serde_json::Value|parse_release(m.to_string().as_bytes(),"1.0.0");
        for (key,value) in [("browser_download_url",json!("https://example.org/file")),("uploader",json!({"login":"other"})),("digest",json!(null)),("name",json!("other.exe")),("size",json!(MAX_BYTES+1))]{
            let mut altered=meta.clone();
            altered["assets"][0][key]=value;
            assert!(read(&altered).is_err());
        }
        let offer=read(&meta).unwrap().unwrap();
        assert!(verify(&offer,bytes.clone()).is_ok());
        bytes[100]^=1;
        assert!(verify(&offer,bytes).is_err());
        for url in ["https://release-assets.githubusercontent.com.attacker.invalid/file","http://release-assets.githubusercontent.com/file","https://evil.invalid/"]{
            assert!(asset_redirect(url).is_err());
        }
        assert!(asset_redirect("https://release-assets.githubusercontent.com/path?signature=a%2Bb").is_ok());
    }
    #[test]
    fn portable_swap_preserves_backup_and_rolls_back_a_failed_launch(){
        let dir=std::env::temp_dir().join(format!("Studio update {} {}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
        fs::create_dir(&dir).unwrap();
        let file=dir.join("My Studio.exe");
        fs::write(&file,b"old").unwrap();
        assert!(replace(&file,Verified(b"new".to_vec()),|_|Err(std::io::Error::other("test failure"))).is_err());
        assert_eq!(fs::read(&file).unwrap(),b"old");
        replace(&file,Verified(b"new".to_vec()),|p|{assert_eq!(fs::read(p)?,b"new");Ok(())}).unwrap();
        let previous=dir.join(format!("My Studio.exe.v{CURRENT}.previous"));
        assert_eq!(fs::read(&previous).unwrap(),b"old");
        assert!(replace(&file,Verified(vec![]),|_|panic!("must not overwrite backup")).is_err());
        assert_eq!(fs::read(&file).unwrap(),b"new");
        fs::remove_file(file).unwrap();
        fs::remove_file(previous).unwrap();
        fs::remove_dir(dir).unwrap();
    }
}
