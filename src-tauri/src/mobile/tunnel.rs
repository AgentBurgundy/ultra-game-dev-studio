use super::*;
use std::path::PathBuf;
use tokio::io::{AsyncBufReadExt,BufReader};

fn hostname(line:&str)->Option<String>{
    let (_,tail)=line.split_once("https://")?;
    let host=tail.split_whitespace().next()?.trim_end_matches('/');
    let name=host.strip_suffix(".trycloudflare.com")?;
    if !(1..=63).contains(&name.len())||name.starts_with('-')||name.ends_with('-')
        ||!name.bytes().all(|b|b.is_ascii_lowercase()||b.is_ascii_digit()||b==b'-'){return None}
    Some(host.to_owned())
}

#[cfg(unix)]
fn installed()->Result<PathBuf,String>{
    ["/opt/homebrew/bin","/usr/local/bin","/usr/bin","/snap/bin"].into_iter()
        .map(|dir|PathBuf::from(dir).join("cloudflared")).find(|p|p.is_file())
        .ok_or_else(||"Install cloudflared from Cloudflare or your package manager, then try Anywhere again.".into())
}

pub(super) async fn start(local:&str,dir:PathBuf)->Result<(Child,crate::process_tree::ProcessTree,String),String>{
    std::fs::create_dir_all(&dir).map_err(|_|"Could not prepare the Cloudflare helper folder.")?;
    #[cfg(windows)]
    let exe={
        let folder=dir.clone();
        tokio::task::spawn_blocking(move||crate::updates::tunnel_helper(&folder)).await.map_err(|e|e.to_string())??
    };
    #[cfg(unix)]
    let exe=installed()?;
    // Do not load the user's named tunnel configuration or credentials.
    let mut cmd=Command::new(exe);
    cmd.env_clear();
    for key in ["SystemRoot","WINDIR","TMP","TEMP","TMPDIR","LANG"]{
        if let Some(val)=std::env::var_os(key){cmd.env(key,val);}
    }
    let error="Cloudflare could not open a temporary tunnel. Check internet access or choose Home Wi-Fi.";
    spawn::hide_window_async(&mut cmd).current_dir(&dir)
        .env("HOME",&dir).env("USERPROFILE",&dir)
        .args(["tunnel","--no-autoupdate","--url",&format!("http://{local}")])
        .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::piped());
    let (mut child,group)=crate::process_tree::spawn(&mut cmd).map_err(|_|error)?;
    let mut logs=BufReader::new(child.stderr.take().ok_or(error)?).lines();
    // The temporary URL is announced on stderr. Keep draining the bounded
    // pipe so the helper never stalls. No diagnostic lines are persisted.
    let host=timeout(Duration::from_secs(30),async{
        while let Ok(Some(line))=logs.next_line().await{
            if let Some(host)=hostname(&line){return Some(host)}
        }
        None
    }).await.map_err(|_|error)?.ok_or(error)?;
    tokio::spawn(async move{while let Ok(Some(_))=logs.next_line().await{}});
    Ok((child,group,host))
}

#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn accept_only_the_announced_quick_tunnel(){
        assert_eq!(hostname("INF | https://falling-green-cloud.trycloudflare.com    |").as_deref(),Some("falling-green-cloud.trycloudflare.com"));
        for s in ["http://bad.trycloudflare.com","https://cloudflare.com/terms","https://.trycloudflare.com","https://host.trycloudflare.com.evil.com","https://user@host.trycloudflare.com","https://home.trycloudflare.com/another"]{
            assert_eq!(hostname(s),None);
        }
    }
}
