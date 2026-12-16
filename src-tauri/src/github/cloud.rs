//! Private GitHub storage for a single team board. The dedicated branch starts
//! with a parentless commit. No local checkout, index, remotes or Git hooks.
use super::{enabled, slug, team::review::git, tool, valid_owner};
use crate::process_tree;
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use std::{future::Future, process::Stdio, time::Duration};
use std::path::Path;
use tokio::io::{AsyncReadExt, AsyncWriteExt};

const BRANCH: &str = "ultra-studio-teams";
const FILE: &str = "UltraTeam.json";
const LIMIT: usize = 384 * 1024;
const ACCESS: &str = "GitHub could not verify this team. Check your CLI sign-in, connection and repository access.";
const BAD_BOARD: &str = "The ultra-studio-teams branch must contain only a valid UltraTeam.json. Nothing was overwritten.";
const STALE: &str = "Team changed on GitHub. Refresh the board and review the latest changes before trying again.";
const WRITE: &str = "Could not confirm the GitHub update. Refresh the board before retrying. Check repository write access and branch rules.";

// Ask for the board by its fixed path, never the contents of arbitrary tree entries.
const READ: &str = r#"
query TeamBoard($owner:String!,$name:String!,$branch:String!,$path:String!) {
  viewer { login }
  repository(owner:$owner, name:$name) {
    id nameWithOwner visibility isPrivate isArchived isEmpty viewerPermission
    defaultBranchRef { name }
    board:ref(qualifiedName:$branch) {
      id name
      target {
        ... on Commit {
          oid
          tree { entries { name mode } }
          file(path:$path) { object { ... on Blob { byteSize isTruncated text } } }
        }
      }
    }
  }
}"#;
const CREATE: &str = r#"
mutation CreateTeam($input:CreateRefInput!) {
  createRef(input:$input) { ref { name target { oid } } }
}"#;
const UPDATE: &str = r#"
mutation UpdateTeam($input:CreateCommitOnBranchInput!) {
  createCommitOnBranch(input:$input) { commit { oid } }
}"#;

#[derive(serde::Serialize)]
pub(crate) struct Board {
    repo: String,
    login: String,
    writable: bool,
    revision: Option<String>,
    data: Option<String>,
}

struct Edit {
    login: String,
    expected: Option<String>,
    data: String,
}

// The same API error string is used for all failures on purpose. Never pass
// gh stdout, stderr or a GitHub error containing board contents to the UI.
async fn post(route: String, body: Value) -> Result<Value, String> {
    let mut command = tool("gh")?;
    command.args([
        "api", "--hostname", "github.com", "--method", "POST", "--input", "-",
        "--header", "Content-Type: application/json", &route,
    ]).stdin(Stdio::piped());
    let bytes = serde_json::to_vec(&body).map_err(|_| ACCESS)?;
    let (mut child, _tree) = process_tree::spawn(&mut command).map_err(|_| ACCESS)?;
    let mut stdin = child.stdin.take().ok_or(ACCESS)?;
    // JSON escaping and CLI formatting can increase the size of the response.
    const MAX: u64 = 4 * 1024 * 1024;
    let mut stdout = child.stdout.take().ok_or(ACCESS)?.take(MAX + 1);
    tokio::time::timeout(Duration::from_secs(25), async {
        let mut reply = Vec::new();
        let send = async move {
            stdin.write_all(&bytes).await?;
            drop(stdin);
            Ok::<_, std::io::Error>(())
        };
        tokio::try_join!(send, stdout.read_to_end(&mut reply)).map_err(|_| ACCESS)?;
        if reply.len() as u64 > MAX || !child.wait().await.map_err(|_| ACCESS)?.success() {
            return Err(ACCESS.into());
        }
        let json: Value = serde_json::from_slice(&reply).map_err(|_| ACCESS)?;
        if json.get("errors").is_some() {
            return Err(ACCESS.into());
        }
        Ok(json)
    }).await.map_err(|_| "GitHub timed out. Check the connection and refresh the board.")?
}

fn oid(value: &str) -> bool {
    value.len() == 40 && value.bytes().all(|c| c.is_ascii_hexdigit())
}

#[derive(serde::Serialize)]
pub(crate) struct Revision {
    head: Option<String>,
    missing: Vec<String>,
}

fn validate_commits(commits: &[String]) -> Result<(), String> {
    if commits.len() > 12 || !commits.iter().all(|sha| oid(sha)) {
        return Err("Use up to 12 full 40-character Git commit IDs.".into());
    }
    Ok(())
}

fn root_head(output: &[u8]) -> Option<String> {
    let mut lines = std::str::from_utf8(output).ok()?.lines();
    // An empty --show-prefix line means this project is the worktree root.
    if lines.next()? != "true" || !lines.next()?.is_empty() { return None; }
    let head = lines.next()?;
    (oid(head) && lines.next().is_none()).then(|| head.to_owned())
}

async fn checkout_head(root: &Path) -> Option<String> {
    let dir = root.symlink_metadata().ok()?;
    let marker = root.join(".git").symlink_metadata().ok()?;
    if !root.is_absolute() || !dir.is_dir() || !crate::sources::regular(&dir)
        || !(marker.is_dir() || marker.is_file()) || !crate::sources::regular(&marker) {
        return None;
    }
    let args = ["rev-parse", "--is-inside-work-tree", "--show-prefix", "--verify", "HEAD^{commit}"];
    root_head(&git(root, &args, 1024).await.ok()?)
}

// Offline checkout inspection remains available without a provider or GitHub
// connection. Pin every ancestry check to the same commit, even if HEAD moves.
#[tauri::command]
pub(crate) async fn cloud_team_revision(
    window: tauri::WebviewWindow, store: tauri::State<'_, crate::store::Store>,
    project_id: i64, commits: Vec<String>,
) -> Result<Revision, String> {
    if window.label() != "main" { return Err("Open Teams in the main Studio window.".into()); }
    validate_commits(&commits)?;
    let project = store.project(project_id)?;
    let root = Path::new(&project.path);
    let Some(head) = checkout_head(root).await else {
        return Ok(Revision {head: None, missing: commits});
    };
    let mut missing = Vec::new();
    for sha in commits {
        if !head.eq_ignore_ascii_case(&sha)
            && git(root, &["merge-base", "--is-ancestor", &sha, &head], 64).await.is_err() {
            missing.push(sha);
        }
    }
    Ok(Revision {head: Some(head), missing})
}

fn board_id(data: &str) -> Result<String, String> {
    if data.len() > LIMIT {
        return Err("The team board exceeds the 384 KiB limit.".into());
    }
    // Validate the envelope here too. The client owns the nested schema.
    let doc: Value = serde_json::from_str(data).map_err(|_| BAD_BOARD)?;
    let id = doc["id"].as_str().ok_or(BAD_BOARD)?;
    let name = doc["name"].as_str().ok_or(BAD_BOARD)?;
    if doc["version"] != 1 || name.trim().is_empty() || name.chars().any(char::is_control)
        || !doc["engine"].is_string() || !doc.get("brief").is_some_and(|b| b.is_null() || b.is_object())
        || ["tasks","events","templates"].iter().any(|key| !doc[*key].is_array())
        || id.len() != 36 || !id.bytes().enumerate().all(|(i,c)| match i {
            8 | 13 | 18 | 23 => c == b'-',
            _ => c.is_ascii_hexdigit(),
        })
    {
        return Err(BAD_BOARD.into());
    }
    Ok(id.to_owned())
}

fn request(repo: &str) -> Result<Value, String> {
    let name = slug(repo)?;
    let (owner, _) = repo.split_once('/').ok_or(ACCESS)?;
    Ok(json!({"query": READ, "variables": {
        "owner":owner, "name":name, "branch":format!("refs/heads/{BRANCH}"), "path":FILE
    }}))
}

// A null ref in a successful, complete query is the only "create" state.
// A permission failure or partial response must never initialize a new board.
fn snapshot(repo: &str, reply: &Value) -> Result<Board, String> {
    let login = reply["data"]["viewer"]["login"].as_str().filter(|x| valid_owner(x)).ok_or(ACCESS)?;
    let r = &reply["data"]["repository"];
    let canonical = r["nameWithOwner"].as_str().ok_or(ACCESS)?;
    if reply.get("errors").is_some() || !canonical.eq_ignore_ascii_case(repo) {
        return Err(ACCESS.into());
    }
    if r["isPrivate"] != true || r["visibility"] != "PRIVATE" {
        return Err("Choose a private GitHub repository. Team data cannot be shared to a public or internal repository.".into());
    }
    if r["isEmpty"] != false {
        return Err("Add a first commit to the repository before connecting your team.".into());
    }
    if r["defaultBranchRef"]["name"].as_str().ok_or(ACCESS)? == BRANCH {
        return Err("Choose a repository whose default branch is not ultra-studio-teams.".into());
    }
    let writable = match r["viewerPermission"].as_str() {
        Some("ADMIN" | "MAINTAIN" | "WRITE") => r["isArchived"] == false,
        Some("READ" | "TRIAGE") => false,
        _ => return Err(ACCESS.into()),
    };
    let mut board = Board {
        repo: canonical.to_owned(), login: login.to_owned(), writable, revision: None, data: None
    };
    let branch = r.get("board").ok_or(ACCESS)?;
    if branch.is_null() {
        return Ok(board);
    }
    let head = &branch["target"];
    let entries = head["tree"]["entries"].as_array().ok_or(BAD_BOARD)?;
    let blob = &head["file"]["object"];
    let data = blob["text"].as_str().ok_or(BAD_BOARD)?;
    if branch["name"] != BRANCH || entries.len() != 1 || entries[0]["name"] != FILE
        || entries[0]["mode"] != 0o100644 || blob["isTruncated"] != false
        || blob["byteSize"].as_u64() != Some(data.len() as u64)
    {
        return Err(BAD_BOARD.into());
    }
    board_id(data)?;
    board.data = Some(data.to_owned());
    board.revision = Some(head["oid"].as_str().filter(|s| oid(s)).ok_or(BAD_BOARD)?.to_owned());
    Ok(board)
}

async fn sync<F, Fut>(repo: String, edit: Option<Edit>, mut send: F) -> Result<Board, String>
where
    F: FnMut(String, Value) -> Fut,
    Fut: Future<Output = Result<Value, String>>,
{
    let query = request(&repo)?;
    let response = send("graphql".into(), query.clone()).await?;
    let mut board = snapshot(&repo, &response)?;
    let Some(edit) = edit else {return Ok(board)};
    if !board.writable || board.login != edit.login {
        return Err("Refresh the team and use the same GitHub account with write access.".into());
    }
    if board.revision != edit.expected {
        return Err(STALE.into());
    }
    let id = board_id(&edit.data)?;
    let remote = &response["data"]["repository"];
    let (mutation, input, result_path) = if let Some(current) = board.data.as_deref() {
        if board_id(current)? != id {
            return Err("This repository belongs to a different team project.".into());
        }
        // Check the expected revision inside GitHub's commit transaction. A
        // second client can win the race even after the read directly above.
        let input = json!({
            "branch":{"id":remote["board"]["id"].as_str().ok_or(ACCESS)?},
            "expectedHeadOid":edit.expected,
            "message":{"headline":"Update Ultra Studio team board"},
            "fileChanges":{"additions":[{"path":FILE,"contents":STANDARD.encode(edit.data.as_bytes())}]}
        });
        (UPDATE, input, "/data/createCommitOnBranch/commit/oid")
    } else {
        // A fresh tree without a base and a root commit with no parents keep
        // game files and workflow definitions out of the collaboration branch.
        let tree = send(format!("repos/{}/git/trees",board.repo), json!({
            "tree":[{"path":FILE,"mode":"100644","type":"blob","content":edit.data}]
        })).await.map_err(|_| WRITE)?;
        let tree = tree["sha"].as_str().filter(|s| oid(s)).ok_or(WRITE)?;
        let commit = send(format!("repos/{}/git/commits",board.repo), json!({
            "tree":tree,"parents":[],"message":"Create Ultra Studio team board"
        })).await.map_err(|_| WRITE)?;
        let head = commit["sha"].as_str().filter(|s| oid(s)).ok_or(WRITE)?;
        let input = json!({
            "repositoryId":remote["id"].as_str().ok_or(ACCESS)?,
            "name":format!("refs/heads/{BRANCH}"),"oid":head
        });
        (CREATE, input, "/data/createRef/ref/target/oid")
    };
    let publish = json!({"query":mutation,"variables":{"input":input}});
    let published = send("graphql".into(),publish).await;
    let Some(head) = published.as_ref().ok().and_then(|r|r.pointer(result_path))
        .and_then(Value::as_str).filter(|s|oid(s)) else {
        // Distinguish an intervening commit from authorization, rules or
        // connectivity issues. Never replay an uncertain write automatically.
        if let Ok(latest) = send("graphql".into(),query).await {
            if snapshot(&repo,&latest).is_ok_and(|b|b.revision!=board.revision) {
                return Err(STALE.into());
            }
        }
        return Err(WRITE.into());
    };
    board.revision = Some(head.to_owned());
    board.data = Some(edit.data);
    Ok(board)
}

#[tauri::command]
pub(crate) async fn cloud_team_read(window: tauri::WebviewWindow, repo: String) -> Result<Board,String> {
    enabled()?;
    if window.label()!="main" {return Err("Open Teams in the main Studio window.".into())}
    sync(repo,None,post).await
}

#[tauri::command]
pub(crate) async fn cloud_team_write(
    window: tauri::WebviewWindow, repo: String, expected: Option<String>, data: String, login: String
) -> Result<Board,String> {
    enabled()?;
    if window.label()!="main" {return Err("Open Teams in the main Studio window.".into())}
    sync(repo,Some(Edit{login,expected,data}),post).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::future::ready;

    const REPO: &str = "team/game";
    const HEAD: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const NEXT: &str = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

    #[test]
    fn handoff_requires_exact_object_ids_and_the_worktree_root() {
        assert!(validate_commits(&[]).is_ok());
        assert!(validate_commits(&vec![HEAD.to_uppercase(); 12]).is_ok());
        assert!(validate_commits(&vec![HEAD.into(); 13]).is_err());
        for bad in ["--all", "HEAD", "main", "abc123", &"g".repeat(40), &"a".repeat(41)] {
            assert!(validate_commits(&[HEAD.into(), bad.into()]).is_err());
        }
        assert_eq!(root_head(format!("true\r\n\r\n{HEAD}\r\n").as_bytes()).as_deref(), Some(HEAD));
        for invalid in [format!("false\n\n{HEAD}"), format!("true\nGame/\n{HEAD}"),
            format!("true\n\n{HEAD}\nextra"), "true\n\nHEAD".into()] {
            assert!(root_head(invalid.as_bytes()).is_none());
        }
    }

    fn doc(name: &str) -> String {
        json!({"version":1, "id":"1216beea-3717-4566-a93e-528a8a839f0f","name":name,
            "engine":"Unreal","brief":null,"templates":[],"tasks":[],"events":[]}).to_string()
    }
    fn edit(base: Option<&str>) -> Edit {
        Edit {login:"artist".into(),expected:base.map(str::to_owned),data:doc("Harbor")}
    }
    fn fixture(head: Option<&str>) -> Value {
        let data=doc("Havre ⚓");
        let branch=head.map(|oid| json!({"id":"team-ref","name":BRANCH,"target":{
            "oid":oid,"tree":{"entries":[{"name":FILE,"mode":0o100644}]},
            "file":{"object":{"text":data,"byteSize":data.len(),"isTruncated":false}}
        }}));
        json!({"data":{"viewer":{"login":"artist"},"repository":{
            "id":"repo-id","nameWithOwner":REPO,"visibility":"PRIVATE","isPrivate":true,
            "isArchived":false,"isEmpty":false,"viewerPermission":"WRITE",
            "defaultBranchRef":{"name":"main"},"board":branch
        }}})
    }

    #[test]
    fn metadata_and_exact_tree_are_required_before_access() {
        assert!(request("../a").is_err());
        assert!(request("org/repo?path=elsewhere").is_err());
        let base=fixture(Some(HEAD));
        let board=snapshot(REPO,&base).unwrap();
        assert_eq!(board.data.as_deref(),Some(doc("Havre ⚓")).as_deref());
        assert_eq!(board.revision.as_deref(),Some(HEAD));
        for (field,value) in [
            ("visibility",json!("PUBLIC")), ("visibility",json!("INTERNAL")),
            ("isPrivate",json!(false)), ("nameWithOwner",json!("other/game")),
            ("isEmpty",json!(true)), ("defaultBranchRef/name",json!(BRANCH)),
            ("viewerPermission",Value::Null), ("board/target/file/object/isTruncated",json!(true)),
            ("board/target/file/object/byteSize",json!(0)), ("board/target/oid",json!("unknown")),
            ("board/target/tree/entries/0/mode",json!(0o120000)),
            ("board/target/tree/entries",json!([{"name":FILE,"mode":0o100644},{"name":"other"}])),
        ] {
            let mut bad=base.clone();
            *bad.pointer_mut(&format!("/data/repository/{field}")).unwrap()=value;
            assert!(snapshot(REPO,&bad).is_err(),"{field}");
        }
        let mut partial=fixture(None);
        partial["errors"]=json!([{"type":"FORBIDDEN"}]);
        assert!(snapshot(REPO,&partial).is_err());
        let mut missing=fixture(None);
        missing["data"]["repository"].as_object_mut().unwrap().remove("board");
        assert!(snapshot(REPO,&missing).is_err());
    }

    #[tokio::test]
    async fn edits_recheck_identity_permission_revision_and_board_shape() {
        for (login,access,expected,data) in [
            ("other","WRITE",Some(HEAD),doc("Harbor")),
            ("artist","READ",Some(HEAD),doc("Harbor")),
            ("artist","WRITE",Some(NEXT),doc("Harbor")),
            ("artist","WRITE",None,doc("Harbor")),
            ("artist","WRITE",Some(HEAD),doc("Harbor").replace("1216beea","2216beea")),
            ("artist","WRITE",Some(HEAD),doc(&"⚓".repeat(LIMIT / 2))),
            ("artist","WRITE",Some(HEAD),"{invalid".to_owned()),
        ] {
            let mut base=fixture(Some(HEAD));
            base["data"]["repository"]["viewerPermission"]=json!(access);
            let mut calls=0;
            let result=sync(REPO.into(),Some(Edit{login:login.into(),data,..edit(expected)}),|_,request|{
                calls+=1;
                assert_eq!(request["query"],READ);
                ready(Ok(base.clone()))
            }).await;
            assert!(result.is_err());
            assert_eq!(calls,1);
        }
    }

    #[tokio::test]
    async fn creates_one_data_only_branch_without_copying_game_history() {
        let mut calls=Vec::new();
        let mut replies=[
            fixture(None),json!({"sha":HEAD}),json!({"sha":NEXT}),
            json!({"data":{"createRef":{"ref":{"name":BRANCH,"target":{"oid":NEXT}}}}}),
        ].into_iter();
        let board=sync(REPO.into(),Some(edit(None)),|route,body|{
            calls.push((route,body));
            ready(Ok(replies.next().unwrap()))
        }).await.unwrap();
        assert_eq!(board.revision.as_deref(),Some(NEXT));
        assert_eq!(calls[1].0,"repos/team/game/git/trees");
        assert_eq!(calls[1].1,json!({"tree":[{"path":FILE,"mode":"100644","type":"blob","content":doc("Harbor")}]}));
        assert_eq!(calls[2].0,"repos/team/game/git/commits");
        assert_eq!(calls[2].1["parents"],json!([]));
        assert_eq!(calls[2].1["tree"],HEAD);
        assert_eq!(calls[3].1["query"],CREATE);
        assert_eq!(calls[3].1["variables"]["input"],json!({
            "repositoryId":"repo-id","name":"refs/heads/ultra-studio-teams","oid":NEXT
        }));
    }

    #[tokio::test]
    async fn each_write_checks_the_branch_head_atomically_and_never_retries() {
        for race in [false,true] {
            let mut writes=0;
            let result=sync(REPO.into(),Some(edit(Some(HEAD))),|route,body|{
                assert_eq!(route,"graphql");
                if body["query"]==READ {
                    return ready(Ok(fixture(Some(if writes==0 {HEAD} else {NEXT}))));
                }
                writes+=1;
                assert_eq!(body["query"],UPDATE);
                let input=&body["variables"]["input"];
                assert_eq!(input["branch"],json!({"id":"team-ref"}));
                assert_eq!(input["expectedHeadOid"],HEAD);
                assert_eq!(input["fileChanges"],json!({"additions":[
                    {"path":FILE,"contents":STANDARD.encode(doc("Harbor"))}
                ]}));
                ready(if race {Err(ACCESS.into())} else {Ok(json!({"data":{
                    "createCommitOnBranch":{"commit":{"oid":NEXT}}
                }}))})
            }).await;
            assert_eq!(writes,1);
            if race {assert_eq!(result.err().as_deref(),Some(STALE))}
            else {assert_eq!(result.unwrap().revision.as_deref(),Some(NEXT))}
        }
    }
}
