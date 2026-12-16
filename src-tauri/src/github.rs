//! GitHub.com uses the developer's GitHub CLI. Neither agent credentials nor
//! tokens are copied into Studio. Only fixed routes and validated names cross IPC.
use crate::{detect,play,process_tree,sources,spawn,store::Store};
use std::{path::{Path,PathBuf},process::Stdio,time::Duration};
use tokio::process::Command;

pub(crate) mod cloud;
pub(crate) mod team;

#[derive(serde::Serialize)]
pub(crate) struct Status {
    disabled:bool, installed:bool, git:bool, login:Option<String>,
    root:&'static str, origin:Option<String>,
}

#[derive(serde::Serialize,serde::Deserialize)]
pub(crate) struct Repo {name:String,private:bool}

fn available(name:&str)->Option<PathBuf>{
    detect::find_on_path(name).filter(|path|path.is_absolute()&&
        (!cfg!(windows)||path.extension().is_some_and(|e|e.eq_ignore_ascii_case("exe"))))
}

fn enabled()->Result<(),String>{
    if crate::probing_disabled(){return Err("GitHub is disabled for this test session.".into())}
    Ok(())
}

fn valid_owner(name:&str)->bool{
    (1..=39).contains(&name.len()) && !name.starts_with('-') && !name.ends_with('-') &&
        name.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'-')
}
fn slug(name:&str)->Result<&str,String>{
    let invalid="Enter a GitHub repository as owner/name.";
    let (owner,repo)=name.split_once('/').ok_or(invalid)?;
    let reserved=repo.split('.').next().unwrap_or("").to_ascii_uppercase();
    if !valid_owner(owner)||!(1..=100).contains(&repo.len())||
        !repo.bytes().all(|b|b.is_ascii_alphanumeric()||b"-._".contains(&b))||
        repo.ends_with('.')||repo.to_ascii_lowercase().ends_with(".git")||
        matches!(reserved.as_str(),"AUX"|"NUL"|"PRN"|"CON")||
        (reserved.len()==4&&(reserved.starts_with("COM")||reserved.starts_with("LPT"))&&reserved.as_bytes()[3].is_ascii_digit()){
        return Err(invalid.into())
    }
    Ok(repo)
}

fn tool(name:&str)->Result<Command,String>{
    let exe=available(name).ok_or_else(||format!("Install {name} and restart Ultra Studio."))?;
    let mut cmd=Command::new(&exe);
    // Run GitHub CLI outside the workspace, including when it starts git.
    cmd.current_dir(exe.parent().unwrap());
    spawn::hide_window_async(&mut cmd)
        .stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null())
        .env("GH_HOST","github.com").env("GH_PROMPT_DISABLED","1").env("GH_NO_UPDATE_NOTIFIER","1")
        .env("GH_PAGER","").env("GIT_TERMINAL_PROMPT","0").env("GCM_INTERACTIVE","never");
    for key in ["GH_DEBUG","GH_REPO","GIT_DIR","GIT_WORK_TREE","GIT_INDEX_FILE","GIT_COMMON_DIR","GIT_CONFIG","GIT_CONFIG_COUNT","GIT_TRACE","GIT_TRACE_CURL"]{
        cmd.env_remove(key);
    }
    Ok(cmd)
}

async fn run(cmd:&mut Command,seconds:u64,fail:&str)->Result<String,String>{
    let (child,_tree)=process_tree::spawn(cmd).map_err(|_|fail)?;
    let output=tokio::time::timeout(Duration::from_secs(seconds),child.wait_with_output()).await
        .map_err(|_|format!("{fail} The request timed out."))?.map_err(|_|fail)?;
    if !output.status.success()||output.stdout.len()>65536{return Err(fail.into())}
    Ok(String::from_utf8(output.stdout).map_err(|_|fail)?.trim().to_owned())
}

async fn api(route:&str,fields:&str)->Result<String,String>{
    enabled()?;
    run(tool("gh")?.args(["api","--hostname","github.com",route,"--jq",fields]),18,
        "GitHub could not verify access. Check your connection, CLI sign-in and repository permissions.").await
}
async fn verify_repo(repo:&str)->Result<String,String>{
    slug(repo)?;
    let canonical=api(&format!("repos/{repo}"),".full_name").await?;
    slug(&canonical)?;
    if !canonical.eq_ignore_ascii_case(repo){return Err("The repository was renamed or moved. Refresh before continuing.".into())}
    Ok(canonical)
}

async fn git(root:&Path,args:&[&str])->Result<String,String>{
    run(tool("git")?.current_dir(root).args(args),10,"Git could not complete the request. Check the project root and Git permissions.").await
}
fn origin_name(url:&str)->Option<String>{
    let path=url.strip_prefix("https://github.com/").or_else(||url.strip_prefix("git@github.com:"))
        .or_else(||url.strip_prefix("ssh://git@github.com/"))?;
    let name=path.strip_suffix(".git").unwrap_or(path);
    slug(name).ok()?;
    Some(name.to_owned())
}
async fn root_info(root:&Path)->(&'static str,Option<String>){
    let unsafe_root=("other",None);
    if root.parent().is_none()||!root.symlink_metadata().is_ok_and(|m|sources::regular(&m)&&m.is_dir()){return unsafe_root}
    let marker=root.join(".git");
    match marker.symlink_metadata(){
        Err(e) if e.kind()==std::io::ErrorKind::NotFound=>{
            if root.ancestors().skip(1).any(|p|p.join(".git").try_exists().unwrap_or(true)){return ("nested",None)}
            return ("local",None)
        }
        Ok(m) if m.is_dir()&&sources::regular(&m)=>{}
        _=>return unsafe_root,
    }
    if !marker.join("config").symlink_metadata().is_ok_and(|m|m.is_file()&&sources::regular(&m)){return unsafe_root}
    let Ok(remotes)=git(root,&["remote"]).await else{return unsafe_root};
    if !remotes.lines().any(|line|line=="origin"){return ("git",None)}
    // Have Git filter before stdout so a userinfo-bearing URL is never read.
    let safe=r"^(https://github[.]com/|git@github[.]com:|ssh://git@github[.]com/)[A-Za-z0-9-]+/[A-Za-z0-9._-]+$";
    match git(root,&["config","--local","--no-includes","--get","remote.origin.url",safe]).await.ok().and_then(|v|origin_name(&v)){
        Some(origin)=>("linked",Some(origin)),
        None=>unsafe_root,
    }
}

#[tauri::command]
pub(crate) async fn github_status(store:tauri::State<'_,Store>,project_id:Option<i64>)->Result<Status,String>{
    let mut status=Status{disabled:crate::probing_disabled(),installed:false,git:false,login:None,root:"none",origin:None};
    if status.disabled{return Ok(status)}
    status.installed=available("gh").is_some();
    status.git=available("git").is_some();
    if let Some(id)=project_id.filter(|_|status.git){
        (status.root,status.origin)=root_info(Path::new(&store.project(id)?.path)).await;
    }
    if status.installed {status.login=api("user",".login").await.ok().filter(|login|valid_owner(login));}
    Ok(status)
}

#[tauri::command]
pub(crate) async fn github_repos()->Result<Vec<Repo>,String>{
    let data=api("user/repos?sort=pushed&direction=desc&per_page=50","map({name: .full_name, private: .private})").await?;
    let repos=serde_json::from_str::<Vec<Repo>>(&data).map_err(|_|"Unexpected repository list.")?;
    Ok(repos.into_iter().filter(|r|slug(&r.name).is_ok()).take(50).collect())
}

#[tauri::command]
pub(crate) async fn github_clone(repo:String,parent:String)->Result<String,String>{
    let folder=slug(&repo)?;
    let parent=Path::new(&parent);
    if !parent.is_absolute()||!parent.is_dir(){return Err("Choose a parent folder first.".into())}
    let repo=verify_repo(&repo).await?;
    let destination=parent.join(folder);
    let mut command=tool("gh")?;
    command.args(["repo","clone","--no-upstream",&format!("https://github.com/{repo}.git")])
        .arg(&destination).args(["--","--no-recurse-submodules"]).stdout(Stdio::null());
    // Claim the directory before cloning. Never reuse or delete an existing checkout.
    std::fs::create_dir(&destination).map_err(|e|if e.kind()==std::io::ErrorKind::AlreadyExists{
        "The destination already exists. Choose another parent or import the local folder."
    }else{"Unable to create a new folder there."})?;
    if let Err(e)=run(&mut command,900,"Clone failed. Check Git, repository access and available disk space.").await{
        // Only removes an empty directory. Leave partial work intact for inspection.
        let _=std::fs::remove_dir(&destination);
        return Err(e)
    }
    if !destination.join(".git").is_dir(){return Err("The clone did not produce a Git checkout. Check the destination.".into())}
    Ok(destination.display().to_string())
}

async fn link(root:&Path,repo:&str,initialize:bool)->Result<(),String>{
    slug(repo)?;
    match (root_info(root).await.0,initialize) {
        ("local",true)=>{git(root,&["init","--quiet"]).await?;}
        ("git",false)=>{}
        _=>return Err("Project Git settings changed or an origin already exists. Refresh and check the game folder.".into())
    }
    git(root,&["remote","add","origin",&format!("https://github.com/{repo}.git")]).await?;
    Ok(())
}
#[tauri::command]
pub(crate) async fn github_link(store:tauri::State<'_,Store>,project_id:i64,repo:String,initialize:bool)->Result<String,String>{
    let repo=verify_repo(&repo).await?;
    let project=store.project(project_id)?;
    link(Path::new(&project.path),&repo,initialize).await?;
    Ok(repo)
}

#[tauri::command]
pub(crate) fn github_guide(tool:String)->Result<(),String>{
    enabled()?;
    let url=match tool.as_str(){
        "gh"=>"https://cli.github.com/",
        "git"=>"https://git-scm.com/downloads",
        _=>return Err("Unknown installation guide.".into())
    };
    play::open(url.as_ref())
}

#[tauri::command]
pub(crate) fn github_login()->Result<(),String>{
    enabled()?;
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // Only the explicit sign-in button opens this interactive terminal.
        // GitHub CLI owns the browser, login prompts and credential store.
        let exe=available("gh").ok_or("Install GitHub CLI first.")?;
        std::process::Command::new(&exe).current_dir(exe.parent().unwrap())
            .args(["auth","login","--hostname","github.com","--web"])
            .creation_flags(0x00000010).spawn().map_err(|_|"Open a terminal and run the sign-in command.")?;
        Ok(())
    }
    #[cfg(not(windows))]
    Err("Run the GitHub CLI sign-in command in a terminal.".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn repo_input_is_never_an_arbitrary_url_argument_or_path(){
        for bad in ["-a/x","evil.example/a/b","../dir","a/..","a/.git","a/aux.zip","o/COM1","o/r\\x","a/b?q","https://github.com/o/r","a/b\nc"]{
            assert!(slug(bad).is_err(),"{bad}");
        }
        assert_eq!(slug("team-x/game_1.2").unwrap(),"game_1.2");
        assert_eq!(origin_name("git@github.com:team/game.git").unwrap(),"team/game");
        assert!(origin_name("https://userinfo@github.com/example/game.git").is_none());
        assert!(origin_name("https://github.com.invalid/example/game.git").is_none());
    }
    #[tokio::test]
    #[ignore = "Uses GitHub CLI to check access and clone a small public fixture."]
    async fn live_clone_and_verify(){
        assert!(valid_owner(&api("user",".login").await.unwrap()));
        assert!(github_repos().await.is_ok());
        let dir=std::env::temp_dir().join(format!("studio-clone-{:x}",getrandom::u64().unwrap()));
        std::fs::create_dir(&dir).unwrap();
        let repo="octocat/Hello-World";
        let path=github_clone(repo.into(),dir.to_str().unwrap().into()).await.unwrap();
        assert_eq!(Path::new(&path),dir.join("Hello-World"));
        assert_eq!(root_info(Path::new(&path)).await,("linked",Some(repo.into())));
        assert!(github_clone(repo.into(),dir.to_str().unwrap().into()).await.is_err());
        std::fs::remove_dir_all(dir).unwrap();
    }
    #[tokio::test]
    async fn linking_is_local_only_and_preserves_existing_origins(){
        if available("git").is_none(){return}
        let dir=std::env::temp_dir().join(format!("studio-link-{:x}",getrandom::u64().unwrap()));
        std::fs::create_dir(&dir).unwrap();
        std::fs::write(dir.join("game.txt"),"keep").unwrap();
        assert!(link(&dir,"team/demo",false).await.is_err());
        link(&dir,"team/demo",true).await.unwrap();
        assert_eq!(root_info(&dir).await,("linked",Some("team/demo".into())));
        assert!(link(&dir,"team/other",false).await.is_err());
        assert_eq!(std::fs::read_to_string(dir.join("game.txt")).unwrap(),"keep");
        assert!(git(&dir,&["rev-parse","--verify","HEAD"]).await.is_err());
        std::fs::remove_dir_all(dir).unwrap();
    }
}
