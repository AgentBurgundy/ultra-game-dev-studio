//! Discovery is read-only, loopback-only, explicitly enabled per project and
//! never sourced from project configuration. Re-check before each new writer.
use std::{path::{Path,PathBuf},process::Stdio,sync::Mutex};
use serde_json::{json,Value};
use tokio::{io::AsyncReadExt,process::Command};
static ACTIVE:Mutex<Option<(PathBuf,u16)>>=Mutex::new(None);
pub fn enable(root:PathBuf,port:u16){*ACTIVE.lock().unwrap()=Some((root,port));}
pub fn active(root:&Path)->Option<u16>{
    ACTIVE.lock().ok()?.as_ref().filter(|(r,_)|r==root).map(|(_,p)|*p)
}
pub fn disable(root:&Path){
    if let Ok(mut session)=ACTIVE.lock(){if session.as_ref().is_some_and(|(r,_)|r==root){*session=None}}
}
fn url(port:u16)->String{format!("http://127.0.0.1:{port}/mcp")}
pub fn server(port:u16)->Value{json!({"name":"unreal-mcp","type":"http","url":url(port),"headers":[]})}
fn safe(s:&str)->bool{!s.is_empty()&&s.len()<=256&&s.bytes().all(|b|b.is_ascii_graphic())}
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
    async fn call(&mut self,id:Option<u64>,method:&str,params:Value)->Result<Value,String>{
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
        if !status.success()&&status.code()!=Some(28)||bytes.is_empty(){return Err(format!("No Unreal MCP server at {}. Open the project, enable Unreal MCP and its toolsets, then check the port.",url(self.port)))}
        let (value,sid)=response(&bytes,id)?;
        if sid.is_some(){self.session=sid}
        Ok(value)
    }
    async fn discover(&mut self,root:&Path)->Result<Value,String>{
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
        if names.is_empty(){return Err("No tools available. Enable All Toolsets or the toolset plugins you need and restart Unreal Editor.".into())}
        let mut groups=vec![];
        if names.iter().any(|t|t=="list_toolsets"){
            if let Ok(r)=self.call(Some(11),"tools/call",json!({"name":"list_toolsets","arguments":{}})).await{
                catalog(&r["structuredContent"],&mut groups);
                for item in r["content"].as_array().into_iter().flatten(){
                    if let Some(s)=item["text"].as_str(){
                        if let Ok(v)=serde_json::from_str::<Value>(s){catalog(&v,&mut groups)}
                        else{
                            for line in s.lines(){
                                if let Some((name,_))=line.strip_prefix("- ").and_then(|l|l.split_once(':')){
                                    if safe(name){groups.push(name.into())}
                                }
                            }
                        }
                    }
                }
            }
        }
        groups.sort();groups.dedup();groups.truncate(512);
        let mut pie=Value::Null;
        if groups.iter().any(|s|s=="EditorToolset.EditorAppToolset"){
            if let Ok(r)=self.call(Some(12),"tools/call",json!({"name":"call_tool","arguments":{"toolset_name":"EditorToolset.EditorAppToolset","tool_name":"IsPIERunning","arguments":{}}})).await{
                if let Some(v)=r["structuredContent"]["returnValue"].as_bool(){pie=v.into()}
            }
        }
        let mut level=Value::Null;
        if verified && groups.iter().any(|s|s=="EditorToolset.LevelToolset"){
            if let Ok(r)=self.call(Some(13),"tools/call",json!({"name":"call_tool","arguments":{"toolset_name":"EditorToolset.LevelToolset","tool_name":"GetCurrentLevel","arguments":{}}})).await{
                if let Some(s)=r["structuredContent"]["returnValue"].as_str().filter(|s|s.starts_with('/')&&s.len()<=512&&!s.chars().any(char::is_control)){
                    level=s.into()
                }
            }
        }
        Ok(json!({"verified":verified,"browser":browser,"engine":init["serverInfo"]["version"],"playing":pie,"level":level,"version":self.version,"tools":names,"toolsets":groups,"port":self.port}))
    }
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
fn check_instance(root:&Path,v:&Value)->Result<bool,String>{
    let mut verified=false;
    if let Some(o)=v.as_object(){
        for (key,value) in o{
            let Some(s)=value.as_str().filter(|s|!s.is_empty()) else{continue};
            let key=key.to_ascii_lowercase().replace('_',"");
            if key=="projectname"{
                if !super::descriptor(root)?.file_stem().unwrap().to_string_lossy().eq_ignore_ascii_case(s){
                    return Err("The editor is running a different project.".into())
                }
            }
            if matches!(key.as_str(),"projectdir"|"projectdirectory"|"projectfolder"|"projectpath"|"projectfilepath"){
                let path=Path::new(s);
                let dir=if path.extension().is_some_and(|x|x.eq_ignore_ascii_case("uproject")){path.parent().unwrap_or(path)}else{path};
                if !dir.is_absolute()||dir.canonicalize().ok().as_deref()!=Some(root){return Err("Editor project folder mismatch. Select this project's port.".into())}
                verified=true;
            }
        }
    }
    Ok(verified)
}
pub async fn probe(root:&Path,port:u16)->Result<Value,String>{
    if port<1024{return Err("Choose a local port between 1024 and 65535.".into())}
    let mut s=Session{port,session:None,version:String::new()};
    let result=s.discover(root).await;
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
    #[tokio::test]
    async fn discovery_roundtrip(){
        use tokio::{net::TcpListener,io::AsyncWriteExt};
        let Ok(listener)=TcpListener::bind("127.0.0.1:0").await else {return};
        let port=listener.local_addr().unwrap().port();
        let mock=tokio::spawn(async move{
            for (index,msg) in [
                json!({"id":1,"result":{"protocolVersion":"2025-11-25","serverInfo":{"name":"unreal-mcp"}}}),
                Value::Null,
                json!({"id":2,"result":{"tools":[{"name":"list_toolsets"}]}}),
                json!({"id":11,"result":{"structuredContent":{"toolsets":[{"name":"PCG"}]}}}),
                Value::Null
            ].iter().enumerate(){
                let (mut stream,_)=listener.accept().await.unwrap();
                let mut buf=[0;8192];let n=stream.read(&mut buf).await.unwrap();
                if index>0{assert!(String::from_utf8_lossy(&buf[..n]).contains("Mcp-Session-Id: abc"))}
                let mut body=msg.clone();
                let text=if body.is_null(){String::new()}else{body["jsonrpc"]="2.0".into();body.to_string()};
                let reply=format!("HTTP/1.1 200 OK\r\nMcp-Session-Id: abc\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{text}",text.len());
                stream.write_all(reply.as_bytes()).await.unwrap();
            }
        });
        let tools=probe(Path::new("."),port).await.unwrap();mock.await.unwrap();
        assert_eq!(tools["toolsets"][0],"PCG");
    }
}
