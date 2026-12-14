//! Read-only discovery uses loopback ports chosen by Studio or the user.
//! Re-check the project before every new writer, even on a preferred port.
use std::{collections::HashMap,path::{Path,PathBuf},process::Stdio,sync::{LazyLock,Mutex}};
use serde_json::{json,Value};
use tokio::{io::AsyncReadExt,process::Command};
static ACTIVE: LazyLock<Mutex<HashMap<PathBuf,u16>>> = LazyLock::new(Mutex::default);
pub fn enable(root:PathBuf,port:u16){ACTIVE.lock().unwrap().insert(root,port);}
pub fn active(root:&Path)->Option<u16>{
    ACTIVE.lock().ok()?.get(root).copied()
}
pub fn disable(root:&Path){
    if let Ok(mut sessions)=ACTIVE.lock(){sessions.remove(root);}
}
const EDITOR:&str="EditorToolset.EditorAppToolset";
const LEVEL:&str="EditorToolset.LevelToolset";
const DEFAULT_PORT:u16=8000;
fn url(port:u16)->String{format!("http://127.0.0.1:{port}/mcp")}
pub fn server(port:u16)->Value{json!({"name":"unreal-mcp","type":"http","url":url(port),"headers":[]})}
fn safe(s:&str)->bool{!s.is_empty()&&s.len()<=256&&s.bytes().all(|b|b.is_ascii_graphic())}

// Only the first two errors can safely fall through to a dedicated port.
// An unresponsive server or contradictory metadata could be our own project.
#[derive(Debug)]
enum ProbeError{
    NoListener(u16),
    OtherProject,
    Failed(String),
}
impl From<&str> for ProbeError{
    fn from(s:&str)->Self{Self::Failed(s.to_owned())}
}
impl From<String> for ProbeError{
    fn from(s:String)->Self{Self::Failed(s)}
}
impl From<ProbeError> for String{
    fn from(error:ProbeError)->Self{
        match error{
            ProbeError::NoListener(port)=>format!("No Unreal MCP server at {}. Check the editor's MCP settings and port.",url(port)),
            ProbeError::OtherProject=>"The editor is running a different project.".into(),
            ProbeError::Failed(reason)=>reason,
        }
    }
}
struct Session{port:u16,session:Option<String>,version:String}
fn response(bytes:&[u8],id:Option<u64>)->Result<(Value,Option<String>),String>{
    let boundary=bytes.windows(4).position(|b|b==b"\r\n\r\n").ok_or("Invalid MCP response")?;
    let headers=std::str::from_utf8(&bytes[..boundary]).map_err(|_|"Invalid MCP headers")?;
    let status=headers.split_whitespace().nth(1).unwrap_or_default();
    if !matches!(status,"200"|"202"|"204"){return Err(format!("Editor returned HTTP {status}. Check the Unreal MCP port and /mcp path."))}
    let session=headers.lines().filter_map(|l|l.split_once(':')).find(|(k,_)|k.eq_ignore_ascii_case("mcp-session-id"))
        .map(|(_,v)|v.trim().to_owned()).filter(|v|safe(v));
    let Some(id)=id else{return Ok((Value::Null,session))};
    let body=std::str::from_utf8(&bytes[boundary+4..]).map_err(|_|"Invalid MCP response")?;
    let msg=serde_json::from_str::<Value>(body).ok().or_else(||body.lines().filter_map(|l|l.strip_prefix("data:"))
        .filter_map(|s|serde_json::from_str::<Value>(s).ok()).find(|v|v["id"]==id))
        .filter(|v|v["id"]==id&&v["jsonrpc"]=="2.0"&&v.get("error").is_none()&&v["result"].is_object())
        .ok_or("Expected a matching MCP JSON-RPC result")?;
    Ok((msg["result"].clone(),session))
}
impl Session{
    async fn call(&mut self,id:Option<u64>,method:&str,params:Value)->Result<Value,ProbeError>{
        #[cfg(windows)]
        let exe=PathBuf::from(std::env::var_os("SystemRoot").ok_or("Missing Windows folder")?).join("System32/curl.exe");
        #[cfg(unix)]
        let exe=PathBuf::from("/usr/bin/curl");
        let mut command=Command::new(exe);
        crate::spawn::hide_window_async(&mut command);
        command.args(["-q","-si","--http1.1","--noproxy","*","--max-time","5","--max-filesize","4194304","--url",&url(self.port),
            "-H","Accept: application/json, text/event-stream","-H","Content-Type: application/json"]);
        if let Some(s)=&self.session{command.arg("-H").arg(format!("Mcp-Session-Id: {s}"));}
        if safe(&self.version){command.arg("-H").arg(format!("MCP-Protocol-Version: {}",self.version));}
        let mut msg=json!({"jsonrpc":"2.0","method":method,"params":params});
        if let Some(n)=id{msg["id"]=n.into()}
        if method=="DELETE"{command.args(["-X","DELETE"]);}else{command.arg("--data-binary").arg(msg.to_string());}
        let mut child=command.stdin(Stdio::null()).stderr(Stdio::null()).stdout(Stdio::piped()).kill_on_drop(true).spawn().map_err(|_|"Install curl for Unreal MCP discovery")?;
        let mut bytes=Vec::new();
        child.stdout.take().ok_or("MCP pipe unavailable")?.take(4194305).read_to_end(&mut bytes).await.map_err(|e|e.to_string())?;
        if bytes.len()>4194304{return Err("Unreal tool catalog exceeds 4 MB".into())}
        let status=child.wait().await.map_err(|e|e.to_string())?;
        // Only an initial connection refusal means there is no listener. Failure
        // partway through discovery can indicate a busy editor, not an empty port.
        if status.code()==Some(7)&&method=="initialize"{
            return Err(ProbeError::NoListener(self.port))
        }
        if (!status.success()&&status.code()!=Some(28))||bytes.is_empty(){
            return Err("Unreal MCP did not respond. The editor may still be starting or busy.".into())
        }
        let (value,sid)=response(&bytes,id)?;
        if method=="initialize"{self.session=sid}
        else if sid.is_some()&&sid!=self.session{
            return Err("Unreal MCP changed sessions during discovery.".into())
        }
        Ok(value)
    }
    async fn discover(&mut self,root:&Path)->Result<Value,ProbeError>{
        let init=self.call(Some(1),"initialize",json!({"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"UltraStudio","version":env!("CARGO_PKG_VERSION")}})).await?;
        if init["serverInfo"]["name"]!="unreal-mcp"{return Err("That endpoint is not Epic Unreal MCP.".into())}
        self.version=init["protocolVersion"].as_str().filter(|s|safe(s)).ok_or("Missing MCP version")?.to_owned();
        let instance=&init["_meta"]["com.epicgames.unrealengine/instance"];
        let browser=instance["projectName"].as_str()==Some("");
        let verified=!browser&&check_instance(root,instance)?;
        self.call(None,"notifications/initialized",json!({})).await?;
        let mut names=vec![];
        let mut params=json!({});
        for page in 0..8{
            let result=self.call(Some(2+page),"tools/list",params).await?;
            for t in result["tools"].as_array().ok_or("No tools array in MCP response")?{
                if let Some(name)=t["name"].as_str().filter(|s|safe(s)){names.push(name.to_string())}
            }
            let Some(cursor)=result["nextCursor"].as_str().filter(|s|safe(s)) else{break};
            params=json!({"cursor":cursor});
        }
        if !browser&&names.is_empty(){return Err("No tools available. Enable All Toolsets or the toolset plugins you need and restart Unreal Editor.".into())}
        let mut groups=vec![];
        if names.iter().any(|t|t=="list_toolsets"){
            if let Ok(r)=self.call(Some(11),"tools/call",json!({"name":"list_toolsets","arguments":{}})).await{
                if r["isError"]==true{return Err("Unreal MCP could not list editor toolsets.".into())}
                catalog(&r["structuredContent"],&mut groups);
                for item in r["content"].as_array().into_iter().flatten(){
                    if let Some(s)=item["text"].as_str(){
                        if let Ok(v)=serde_json::from_str::<Value>(s){catalog(&v,&mut groups)}
                        else{
                            for line in s.lines(){
                                if let Some(entry)=line.strip_prefix("- "){
                                    let name=entry.split(':').next().unwrap_or_default();
                                    if safe(name){groups.push(name.into())}
                                }
                            }
                        }
                    }
                }
            }
        }
        groups.sort();groups.dedup();groups.truncate(512);
        let mut report=json!({"verified":verified,"browser":browser,"engine":init["serverInfo"]["version"],"playing":null,"level":null,"version":self.version,"tools":names,"toolsets":groups,"port":self.port,
            "pid":instance["processId"],"instance":instance["instanceId"]});
        if verified{
            if let Some(params)=tool(&report,LEVEL,"GetCurrentLevel"){
                if let Ok(r)=self.call(Some(12),"tools/call",params).await{
                    if let Some(s)=r["structuredContent"]["returnValue"].as_str().filter(|s|r["isError"]!=true&&s.starts_with('/')&&s.len()<=512&&!s.chars().any(char::is_control)){
                        report["level"]=s.into()
                    }
                }
            }
            // Keep this last so an owned shutdown checks play state immediately
            // before requesting exit. A failed or absent check leaves it unknown.
            if let Some(params)=tool(&report,EDITOR,"IsPIERunning"){
                if let Ok(r)=self.call(Some(13),"tools/call",params).await{
                    if let Some(v)=r["structuredContent"]["returnValue"].as_bool().filter(|_|r["isError"]!=true){
                        report["playing"]=v.into()
                    }
                }
            }
        }
        Ok(report)
    }
}
// UE can expose individual qualified tool names, or a searchable catalog
// with a dispatcher. Never assume the dispatcher is available.
fn tool(report:&Value,group:&str,name:&str)->Option<Value>{
    let names=report["tools"].as_array()?;
    let qualified=format!("{group}.{name}");
    if names.iter().any(|v|v==qualified.as_str()){
        return Some(json!({"name":qualified,"arguments":{}}))
    }
    if names.iter().any(|v|v=="call_tool")&&report["toolsets"].as_array()?.iter().any(|v|v==group){
        return Some(json!({"name":"call_tool","arguments":{"toolset_name":group,"tool_name":name,"arguments":{}}}))
    }
    None
}
fn catalog(v:&Value,out:&mut Vec<String>){
    match v{
        Value::Array(a)=>for x in a{catalog(x,out)},
        Value::Object(o)=>for (k,x) in o{
            if matches!(k.to_lowercase().as_str(),"name"|"toolsetname"|"toolset"|"toolset_name"){
                if let Some(s)=x.as_str().filter(|s|safe(s)){out.push(s.into())}
            }else if x.is_object()||x.is_array(){catalog(x,out)}
        },
        Value::String(s) if safe(s)=>out.push(s.clone()),
        _=>{}
    }
}
fn check_instance(root:&Path,v:&Value)->Result<bool,ProbeError>{
    // UE 5.9 supplies both projectDirectory and (when set) projectFile.
    // Require all supplied identifiers to agree. A matching name alone does
    // not distinguish a user's project from another checkout of that project.
    let Some(fields)=v.as_object() else{return Ok(false)};
    let project=super::descriptor(root)?;
    let mut reported_dir=None;
    let mut wrong_name=false;
    for (key,value) in fields{
        let key=key.to_ascii_lowercase().replace('_',"");
        let file=match key.as_str(){
            "projectname"=>{
                if !value.as_str().is_some_and(|s|project.file_stem().unwrap().to_string_lossy().eq_ignore_ascii_case(s)){
                    wrong_name=true;
                }
                continue
            }
            "projectfile"|"projectfilepath"=>true,
            "projectdir"|"projectdirectory"|"projectfolder"=>false,
            "projectpath"=>value.as_str().is_some_and(|s|s.to_ascii_lowercase().ends_with(".uproject")),
            _=>continue,
        };
        let path=Path::new(value.as_str().unwrap_or_default());
        if !path.is_absolute(){return Err("Unreal MCP returned a relative project path.".into())}
        let actual=path.canonicalize().map_err(|_|"Unreal MCP reported an inaccessible project path.")?;
        let dir=if !file{
            if !actual.is_dir(){return Err("Unreal MCP reported an invalid project folder.".into())}
            actual
        }else{
            if !actual.is_file()||!actual.extension().is_some_and(|e|e.eq_ignore_ascii_case("uproject")){
                return Err("Unreal MCP reported an invalid project file.".into())
            }
            let parent=actual.parent().ok_or("Invalid Unreal project path.")?;
            if parent==root&&actual!=project{
                return Err("The editor's project file does not match this project.".into())
            }
            parent.to_owned()
        };
        if reported_dir.as_ref().is_some_and(|prior|prior!=&dir){
            return Err("Unreal MCP reported conflicting project paths.".into())
        }
        reported_dir=Some(dir);
    }
    if reported_dir.as_deref().is_some_and(|dir|dir!=root){return Err(ProbeError::OtherProject)}
    if wrong_name{return Err("The editor's project name does not match this project.".into())}
    Ok(reported_dir.is_some())
}
async fn contact(root:&Path,port:u16)->Result<Value,ProbeError>{
    if port<1024{return Err("Choose a local port between 1024 and 65535.".into())}
    let mut s=Session{port,session:None,version:String::new()};
    let result=s.discover(root).await;
    if s.session.is_some(){let _=s.call(None,"DELETE",Value::Null).await;}
    result
}
pub async fn probe(root:&Path,port:u16)->Result<Value,String>{
    contact(root,port).await.map_err(String::from)
}

fn default_report(result:Result<Value,ProbeError>)->Result<Option<Value>,String>{
    match result{
        Err(ProbeError::NoListener(_)|ProbeError::OtherProject)=>Ok(None),
        Ok(report) if report["browser"]==true=>Ok(None),
        other=>other.map(Some).map_err(String::from),
    }
}
pub(crate) async fn find_default(root:&Path)->Result<Option<Value>,String>{
    default_report(contact(root,DEFAULT_PORT).await)
}
// A preferred endpoint can outlive its editor. Check both ports before a
// standalone launch, retaining the preference for future writer sessions.
pub(super) async fn project_open(root:&Path)->Result<bool,String>{
    if let Some(port)=active(root).filter(|p|*p!=DEFAULT_PORT){
        if default_report(contact(root,port).await)?.is_some(){return Ok(true)}
    }
    Ok(find_default(root).await?.is_some())
}
pub(crate) async fn find_external(root:&Path,preferred:Option<u16>)->Result<Option<Value>,String>{
    let Some(port)=preferred else{return find_default(root).await};
    // A chosen port is a binding. Don't silently launch a different editor
    // if a user's existing session is unavailable or has changed projects.
    let report=probe(root,port).await?;
    if report["browser"]==true{return Err("Open this project in your selected Unreal Editor.".into())}
    Ok(Some(report))
}

// Exit is separate from discovery and is never exposed as an arbitrary UI tool.
// Verify the process AND unique engine instance again in the session that exits.
pub(crate) fn matches_owner(report:&Value,pid:u32,instance:&str)->bool{
    pid!=0&&safe(instance)&&report["verified"]==true&&report["browser"]==false
        &&report["pid"].as_f64()==Some(f64::from(pid))&&report["instance"].as_str()==Some(instance)
}
pub(super) async fn exit_owned(root:&Path,port:u16,pid:u32,instance:&str)->Result<(),String>{
    let mut s=Session{port,session:None,version:String::new()};
    let result=async{
        let report=s.discover(root).await?;
        if s.session.is_none()||!matches_owner(&report,pid,instance){return Err("Editor identity changed. No close request sent.".into())}
        if report["playing"]!=false{return Err("Play status is active or unknown. Editor kept open.".into())}
        // UE's no-argument ExitEditor checks dirty levels and content. Never
        // pass bDiscardUnsavedChanges or issue a fallback process termination.
        let params=tool(&report,EDITOR,"ExitEditor").ok_or("Unreal did not advertise an editor exit tool.")?;
        let result=s.call(Some(14),"tools/call",params).await?;
        if result["isError"]==true{return Err("Unreal declined to close. Check for unsaved packages.".into())}
        Ok(())
    }.await;
    if s.session.is_some(){let _=s.call(None,"DELETE",Value::Null).await;}
    result
}
#[cfg(test)]
mod tests{
    use super::*;
    #[tokio::test]
    #[ignore="Read-only probe of a running Unreal Editor, set ULTRA_UE_TEST_ROOT to its project root"]
    async fn live_editor(){
        let root=PathBuf::from(std::env::var_os("ULTRA_UE_TEST_ROOT").expect("set ULTRA_UE_TEST_ROOT")).canonicalize().unwrap();
        let result=probe(&root,8000).await.unwrap();
        let count=result["toolsets"].as_array().unwrap().len();
        println!("Current level {}",result["level"]);
        if result["verified"]==true{
            let project=super::super::descriptor(&root).unwrap();
            println!("Matching editor {}",super::super::editor(&project,false).is_ok());
        }
        println!("Editor {}. Project verified {}. Project browser {}. Toolsets {}. PIE {}",result["engine"],result["verified"],result["browser"],count,result["playing"]);
        assert!(count>0||result["tools"].as_array().unwrap().len()>4);
    }
    #[test]
    fn sse_and_mismatched_project(){
        let (v,id)=response(b"HTTP/1.1 200 OK\r\nMcp-Session-Id: abc\r\n\r\ndata: {\"jsonrpc\":\"2.0\",\"id\":9,\"result\":{\"ok\":true}}\n\n",Some(9)).unwrap();
        assert_eq!(id.as_deref(),Some("abc"));assert_eq!(v["ok"],true);
        assert!(check_instance(Path::new("game"),&json!({"projectDir":"other"})).is_err());
    }
    fn project(label:&str)->PathBuf{
        let root=std::env::temp_dir().join(format!("ultra-ue-mcp-{label}-{}",std::process::id()));
        std::fs::create_dir(&root).unwrap();
        std::fs::write(root.join("Sky.uproject"),r#"{"FileVersion":3}"#).unwrap();
        root.canonicalize().unwrap()
    }
    #[test]
    fn project_identity_checks_every_path_and_keeps_preferences_separate(){
        let a=project("first");
        let b=project("second");
        let meta=json!({"projectDirectory":a,"projectFile":a.join("Sky.uproject"),"projectName":"Sky"});
        assert!(check_instance(&a,&meta).unwrap());
        assert!(matches!(check_instance(&b,&meta),Err(ProbeError::OtherProject)));
        assert!(!check_instance(&a,&json!({"projectName":"Sky"})).unwrap());
        assert!(matches!(check_instance(&a,&json!({"projectDirectory":a,"projectFile":b.join("Sky.uproject")})),Err(ProbeError::Failed(_))));
        assert!(check_instance(&a,&json!({"projectDirectory":a,"projectFile":a.join("Wrong.uproject")})).is_err());
        enable(a.clone(),8042);
        enable(b.clone(),8043);
        assert_eq!(active(&a),Some(8042));
        disable(&a);
        assert_eq!(active(&b),Some(8043));
        disable(&b);
        for path in [a,b]{std::fs::remove_dir_all(path).unwrap()}
    }
    #[test]
    fn only_clear_default_port_misses_allow_launch(){
        for result in [Err(ProbeError::NoListener(8000)),Err(ProbeError::OtherProject),Ok(json!({"browser":true}))]{
            assert_eq!(default_report(result).unwrap(),None);
        }
        assert!(default_report(Err("Server busy".into())).is_err());
        for verified in [true,false]{
            let report=json!({"browser":false,"verified":verified});
            assert_eq!(default_report(Ok(report.clone())).unwrap(),Some(report));
        }
    }
    #[test]
    fn owner_identity_is_stricter_than_borrowing(){
        let mut report=json!({"verified":true,"browser":false,"instance":"managed","pid":413.0});
        assert!(matches_owner(&report,413,"managed"));
        assert!(!matches_owner(&report,419,"managed"));
        assert!(!matches_owner(&report,413,"another"));
        report["verified"]=false.into();
        assert!(!matches_owner(&report,413,"managed"));
        report["verified"]=true.into();
        report["browser"]=true.into();
        assert!(!matches_owner(&report,413,"managed"));
    }
    #[test]
    fn uses_the_advertised_tool_mode(){
        let eager=json!({"tools":["EditorToolset.EditorAppToolset.IsPIERunning"]});
        let params=tool(&eager,EDITOR,"IsPIERunning").unwrap();
        assert_eq!(params["name"],"EditorToolset.EditorAppToolset.IsPIERunning");
        assert!(tool(&eager,EDITOR,"ExitEditor").is_none());
        assert!(tool(&json!({"tools":["list_toolsets"],"toolsets":[EDITOR]}),EDITOR,"ExitEditor").is_none());
    }

    // One HTTP request per curl invocation. Read through the complete body so
    // tests verify which editor actions were actually sent, even on failure.
    async fn mock_server(messages:Vec<Value>)->(u16,tokio::task::JoinHandle<Vec<Value>>){
        use tokio::{net::TcpListener,io::{AsyncBufReadExt,AsyncWriteExt,BufReader}};
        let listener=TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port=listener.local_addr().unwrap().port();
        let mock=tokio::spawn(async move{
            let mut calls=vec![];
            let count=messages.len();
            for (index,mut body) in messages.into_iter().enumerate(){
                let (stream,_)=tokio::time::timeout(std::time::Duration::from_secs(10),listener.accept()).await.unwrap().unwrap();
                let mut stream=BufReader::new(stream);
                let mut headers=String::new();
                while !headers.ends_with("\r\n\r\n"){
                    assert!(stream.read_line(&mut headers).await.unwrap()>0);
                }
                if index>0{assert!(headers.contains("Mcp-Session-Id: abc"))}
                if index+1==count{
                    assert!(headers.starts_with("DELETE /mcp "));
                }else{
                    let size=headers.lines().find_map(|line|line.strip_prefix("Content-Length: ")).unwrap().parse().unwrap();
                    let mut bytes=vec![0;size];
                    stream.read_exact(&mut bytes).await.unwrap();
                    let request=serde_json::from_slice::<Value>(&bytes).unwrap();
                    assert_eq!(request["id"],body["id"]);
                    calls.push(request);
                }
                let text=if body.is_null(){String::new()}else{body["jsonrpc"]="2.0".into();body.to_string()};
                let reply=format!("HTTP/1.1 200 OK\r\nMcp-Session-Id: abc\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{text}",text.len());
                stream.get_mut().write_all(reply.as_bytes()).await.unwrap();
            }
            calls
        });
        (port,mock)
    }
    #[tokio::test]
    async fn discovery_roundtrip(){
        let (port,mock)=mock_server(vec![
            json!({"id":1,"result":{"protocolVersion":"2025-11-25","serverInfo":{"name":"unreal-mcp"}}}),
            Value::Null,
            json!({"id":2,"result":{"tools":[{"name":"list_toolsets"}]}}),
            json!({"id":11,"result":{"structuredContent":{"toolsets":[{"name":"PCG"}]}}}),
            Value::Null
        ]).await;
        let tools=probe(Path::new("."),port).await.unwrap();mock.await.unwrap();
        assert_eq!(tools["toolsets"][0],"PCG");
    }
    #[tokio::test]
    async fn never_fall_back_from_explicit_port(){
        let (port,mock)=mock_server(vec![
            json!({"id":1,"result":{"protocolVersion":"2025-11-25","serverInfo":{"name":"unreal-mcp"},
                "_meta":{"com.epicgames.unrealengine/instance":{"projectName":""}}}}),
            Value::Null,
            json!({"id":2,"result":{"tools":[]}}),
            Value::Null
        ]).await;
        assert!(find_external(Path::new("."),Some(port)).await.is_err());
        mock.await.unwrap();
        assert!(find_external(Path::new("."),Some(1)).await.is_err());
    }
    #[tokio::test]
    async fn only_http_capable_acp_sessions_borrow_the_verified_editor(){
        use crate::{acp::{AcpManager,ConnectOptions,EventSink},store::Store,unreal::background::{self,Request,Need,Mode}};
        use std::{fs,sync::Arc};
        struct Quiet;
        impl EventSink for Quiet {fn emit(&self,_:&str,_:Value){}}
        let root=project("borrow");
        let store=Store::open(Path::new(":memory:")).unwrap();
        let id=store.create_project("Sky",root.to_str().unwrap()).unwrap().id;
        let (port,mock)=mock_server(vec![
            json!({"id":1,"result":{"protocolVersion":"2025-11-25","serverInfo":{"name":"unreal-mcp"},
                "_meta":{"com.epicgames.unrealengine/instance":{"projectName":"Sky","projectDirectory":root,"processId":42,"instanceId":"external"}}}}),
            Value::Null,
            json!({"id":2,"result":{"tools":[{"name":"EditorToolset.EditorAppToolset.IsPIERunning"}]}}),
            json!({"id":13,"result":{"structuredContent":{"returnValue":false}}}),
            Value::Null,
        ]).await;
        enable(root.clone(),port);
        let script=Path::new(env!("CARGO_MANIFEST_DIR")).join("../harness/fake-agent.mjs");
        let dir=crate::unreal::engine_path(&root);
        for supported in [false,true]{
            let log=dir.join(format!("calls-{supported}.jsonl"));
            let cfg=dir.join("config.json");
            fs::write(&cfg,json!({"httpMcp":supported,"log":log}).to_string()).unwrap();
            let opts=ConnectOptions{agent_id:"mcode".into(),project_id:id,cwd:dir.display().to_string(),
                model:None,effort:Some("medium".into()),context_window:None,permission_mode:Some("default".into()),
                command_override:Some(format!(r#"node "{}" --config "{}""#,script.display(),cfg.display()))};
            let manager=AcpManager::default();
            let req=Request::new(root.clone(),Need::Edit,Mode::Manual);
            let info=manager.connect_specialist(&store,Arc::new(Quiet),opts,Some(req)).await.unwrap();
            assert_eq!(info.applied.iter().any(|s|s=="unreal-mcp"),supported);
            let wire=fs::read_to_string(log).unwrap().lines().filter_map(|l|serde_json::from_str::<Value>(l).ok())
                .find(|v|v["method"]=="session/new").unwrap();
            assert_eq!(wire["params"]["mcpServers"],if supported{json!([server(port)])}else{json!([])});
            if supported{
                let (owned,report)=manager.editor_snapshot().await.unwrap();
                assert!(!owned&&report["verified"]==true);
                assert!(background::release_idle(&root).await.is_err());
            }else{
                assert!(manager.editor_snapshot().await.is_none());
                assert!(info.warnings.iter().any(|w|w.contains("HTTP MCP")));
            }
            manager.disconnect().await.unwrap();
            background::release_idle(&root).await.unwrap();
        }
        assert_eq!(mock.await.unwrap().len(),4);
        assert_eq!(active(&root),Some(port));
        background::forget(&root).await;
        assert_eq!(active(&root),None);
        fs::remove_dir_all(root).unwrap();
    }

    #[tokio::test]
    async fn shutdown_requires_verified_idle_owner_and_respects_dirty_refusal(){
        let root=project("exit");
        for (instance,playing,dirty) in [("changed",false,false),("managed",true,false),("managed",false,true),("managed",false,false)]{
            let mut messages=vec![
                json!({"id":1,"result":{"protocolVersion":"2025-11-25","serverInfo":{"name":"unreal-mcp"},
                    "_meta":{"com.epicgames.unrealengine/instance":{"projectName":"Sky","projectDirectory":root,"processId":42,"instanceId":instance}}}}),
                Value::Null,
                json!({"id":2,"result":{"tools":[{"name":"list_toolsets"},{"name":"call_tool"}]}}),
                json!({"id":11,"result":{"content":[{"type":"text","text":"- EditorToolset.EditorAppToolset\n"}]}}),
                json!({"id":13,"result":{"structuredContent":{"returnValue":playing}}}),
            ];
            let send=instance=="managed"&&!playing;
            if send{messages.push(json!({"id":14,"result":{"isError":dirty}}))}
            messages.push(Value::Null);
            let (port,mock)=mock_server(messages).await;
            let result=exit_owned(&root,port,42,"managed").await;
            let calls=mock.await.unwrap();
            assert_eq!(calls[4]["params"]["arguments"]["tool_name"],"IsPIERunning");
            if send{
                assert_eq!(calls[5]["params"],json!({"name":"call_tool","arguments":{
                    "toolset_name":EDITOR,"tool_name":"ExitEditor","arguments":{}
                }}));
            }
            assert_eq!(result.is_ok(),send&&!dirty);
        }
        std::fs::remove_dir_all(root).unwrap();
    }
}
