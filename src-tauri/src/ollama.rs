//! Self-hosted model servers. Ollama and Magnitude are separate providers,
//! each with one saved server. Only its address, model names and an optional
//! API key are saved. The key is encrypted for the current Windows user and is
//! never sent back to the UI.
use crate::store::Store;
use base64::{engine::general_purpose::STANDARD, Engine};
use rusqlite::OptionalExtension;
use serde::{Deserialize,Serialize};
use serde_json::{json,Value};
use std::{path::PathBuf, process::Stdio};
use tokio::{io::{AsyncReadExt,AsyncWriteExt},process::Command};

/// Which self-hosted provider a server belongs to. Each has its own saved
/// server, OpenCode provider id and model prefix, so the two never mix.
#[derive(Serialize,Deserialize,Clone,Copy,Debug,Default,PartialEq,Eq)]
#[serde(rename_all="lowercase")]
pub enum Kind{#[default]Ollama,Magnitude}

impl Kind{
    pub const ALL:[Kind;2]=[Kind::Ollama,Kind::Magnitude];
    pub fn from_agent(id:&str)->Option<Self>{
        match id{"ollama"=>Some(Self::Ollama),"magnitude"=>Some(Self::Magnitude),_=>None}
    }
    pub fn agent(self)->&'static str{match self{Self::Ollama=>"ollama",Self::Magnitude=>"magnitude"}}
    pub fn name(self)->&'static str{match self{Self::Ollama=>"Ollama",Self::Magnitude=>"Magnitude"}}
    fn row(self)->i64{match self{Self::Ollama=>1,Self::Magnitude=>2}}
    fn provider(self)->&'static str{match self{Self::Ollama=>"studio-ollama",Self::Magnitude=>"studio-magnitude"}}
    pub fn prefix(self)->&'static str{match self{Self::Ollama=>"studio-ollama/",Self::Magnitude=>"studio-magnitude/"}}
    fn default_port(self)->u16{match self{Self::Ollama=>11434,Self::Magnitude=>10100}}
}

/// True for a model id served by one of the self-hosted providers.
pub fn local_model(id:&str)->bool{Kind::ALL.iter().any(|k|id.starts_with(k.prefix()))}

#[derive(Serialize,Deserialize,Clone,Debug,Default)]
pub struct Server {
    #[serde(default)]
    pub kind:Kind,
    pub url:String,
    pub models:Vec<String>,
    /// Models came from the OpenAI-style /v1/models list instead of Ollama's /api/tags.
    #[serde(default)]
    pub openai:bool,
    /// An API key is saved for this server. The key itself never leaves Rust.
    #[serde(default)]
    pub keyed:bool,
    #[serde(skip)]
    pub(crate) key:Option<String>,
}

const HINT:&str="Enter the server address without credentials, such as http://nas.local:11434 or http://gpu-box:10100/inference/v1.";

fn address(kind:Kind,input:&str)->Result<String,String>{
    let raw=input.trim();
    if raw.is_empty()||raw.len()>512||raw.contains(['@','\\','?','#','{','}'])||raw.chars().any(char::is_whitespace){
        return Err(HINT.into());
    }
    let bare=!raw.contains("://");
    let full=if bare{format!("http://{raw}")}else{raw.to_owned()};
    let mut url=tauri::Url::parse(&full).map_err(|_|HINT)?;
    if !matches!(url.scheme(),"http"|"https")||!url.has_host()||url.port()==Some(0){return Err(HINT.into())}
    // Keep a short path prefix (Magnitude serves under /inference/v1) but never
    // an endpoint: Studio appends /api/tags or /v1/models itself.
    let path=url.path().to_owned();
    let mut parts:Vec<&str>=path.split('/').filter(|p|!p.is_empty()).collect();
    if parts.last()==Some(&"v1"){parts.pop();}
    if parts.len()>3||parts.iter().any(|p|p.len()>40||matches!(*p,"api"|"v1"|"models"|"tags"|"chat"|"completions"|"."|"..")
        ||!p.bytes().all(|c|c.is_ascii_alphanumeric()||b"-_.".contains(&c))){return Err(HINT.into())}
    if bare && url.port().is_none() && !raw.split('/').next().unwrap_or("").ends_with(":80"){
        url.set_port(Some(kind.default_port())).map_err(|_|HINT)?;
    }
    let mut base=url.origin().ascii_serialization();
    for p in parts{base.push('/');base.push_str(p)}
    Ok(base)
}

/// True when `input` names the saved server address.
pub fn same_address(kind:Kind,saved:&str,input:&str)->bool{address(kind,input).is_ok_and(|a|a==saved)}

fn clean_key(key:&str)->Result<String,String>{
    let key=key.trim();
    if key.is_empty()||key.len()>512||!key.bytes().all(|c|c.is_ascii_graphic()){
        return Err("The API key should be one line of letters, numbers and symbols.".into())
    }
    Ok(key.to_owned())
}

fn keep(names:&mut Vec<String>,name:&str){
    // Reject config substitutions or reserved object keys from the remote host.
    if name.len()>180||!name.bytes().all(|c|c.is_ascii_alphanumeric()||b"-._:/".contains(&c))
        ||name.split('/').any(|s|matches!(s,""|"."|".."|"__proto__"|"constructor"|"prototype")){return}
    if names.len()<256&&!names.iter().any(|s|s==name){names.push(name.to_string())}
}

fn tags(body:&[u8])->Result<Vec<String>,String>{
    let data:Value=serde_json::from_slice(body).map_err(|_|"Expected an Ollama model list.")?;
    let list=data["models"].as_array().ok_or("This server did not return an Ollama model list.")?;
    let mut names=Vec::new();
    for item in list{
        if let Some(name)=item["name"].as_str().or_else(||item["model"].as_str()){keep(&mut names,name)}
    }
    if names.is_empty(){return Err("No models found. Pull a coding model with tool support on the Ollama server first.".into())}
    Ok(names)
}

fn openai_models(body:&[u8])->Result<Vec<String>,String>{
    let data:Value=serde_json::from_slice(body).map_err(|_|"Expected a model list.")?;
    let list=data["data"].as_array().ok_or("This server did not return a model list.")?;
    let mut names=Vec::new();
    for item in list{
        if let Some(name)=item["id"].as_str(){keep(&mut names,name)}
    }
    if names.is_empty(){return Err("No models found. Load a model on the server first.".into())}
    Ok(names)
}

// Keep response bodies and curl's stderr out of the UI. The exit code tells
// us which part of discovery failed without printing remote content.
fn discovery_error(url:&str,code:Option<i32>)->String{
    match code{
        Some(6)=>format!("Could not resolve the host in {url}. Check the name or use the server’s IP address."),
        Some(7)=>format!("Could not connect to {url}. Check that the server is running and reachable on this port. For a server listening only on localhost, use the SSH instructions below."),
        Some(22)=>format!("The server rejected {url}. Check the address, and the API key if the server needs one."),
        Some(28)=>format!("No response from {url} within 10 seconds. Check the network and firewall."),
        Some(35|60)=>format!("Could not verify the HTTPS connection to {url}. Check the protocol and certificate."),
        Some(63)=>"The model list exceeds the 1 MiB limit.".into(),
        _=>format!("Could not read {url}. Check the server and any active SSH tunnel."),
    }
}

async fn fetch(url:&str,key:Option<&str>)->Result<Vec<u8>,String>{
    #[cfg(windows)]
    let curl=PathBuf::from(std::env::var_os("SystemRoot").ok_or("Missing Windows folder.")?).join("System32/curl.exe");
    #[cfg(unix)]
    let curl=PathBuf::from("/usr/bin/curl");
    let mut cmd=Command::new(curl);
    crate::spawn::hide_window_async(&mut cmd);
    cmd.args(["-q","--silent","--fail","--globoff","--noproxy","*","--max-time","10","--max-filesize","1048576"]);
    // The key goes through stdin, so it never appears in the process list.
    if key.is_some(){cmd.args(["--header","@-"]);}
    let mut child=cmd.args(["--url",url])
        .stdin(if key.is_some(){Stdio::piped()}else{Stdio::null()}).stderr(Stdio::null()).stdout(Stdio::piped()).kill_on_drop(true)
        .spawn().map_err(|_|"Install curl to find server models.")?;
    if let Some(key)=key{
        let mut stdin=child.stdin.take().ok_or_else(||discovery_error(url,None))?;
        stdin.write_all(format!("Authorization: Bearer {key}\n").as_bytes()).await.map_err(|_|discovery_error(url,None))?;
        drop(stdin);
    }
    let mut body=Vec::new();
    child.stdout.take().ok_or_else(||discovery_error(url,None))?.take(1_048_577)
        .read_to_end(&mut body).await.map_err(|_|discovery_error(url,None))?;
    if body.len()>1_048_576{return Err(discovery_error(url,Some(63)))}
    let status=child.wait().await.map_err(|_|discovery_error(url,None))?;
    if !status.success(){return Err(discovery_error(url,status.code()))}
    Ok(body)
}

impl Server{
    /// Finds the models on a server. For Ollama without a key, its own list
    /// is tried first. The OpenAI-compatible /v1/models list is the fallback,
    /// and the only path for Magnitude or when a key is given.
    pub async fn discover(kind:Kind,input:&str,key:Option<&str>)->Result<Self,String>{
        let url=address(kind,input)?;
        let key=key.map(clean_key).transpose()?;
        if kind==Kind::Ollama&&key.is_none(){
            if let Ok(models)=fetch(&format!("{url}/api/tags"),None).await.and_then(|b|tags(&b)){
                return Ok(Self{kind,url,models,..Self::default()})
            }
        }
        let body=fetch(&format!("{url}/v1/models"),key.as_deref()).await.map_err(|e|match kind{
            Kind::Magnitude if key.is_none()=>e+" Magnitude needs the API key from Settings → Network access.",
            _=>e,
        })?;
        let models=openai_models(&body)?;
        Ok(Self{kind,url,models,openai:true,keyed:key.is_some(),key})
    }

    /// Lists the models again with the saved key.
    pub async fn refresh(&self)->Result<Self,String>{
        Self::discover(self.kind,&self.url,self.key.as_deref()).await
    }

    pub fn key(&self)->Option<&str>{self.key.as_deref()}

    pub fn config(&self)->Value{
        let models:serde_json::Map<String,Value>=self.models.iter().map(|m|(m.clone(),json!({"name":m}))).collect();
        let mut options=json!({"baseURL":format!("{}/v1",self.url)});
        // OPENCODE_CONFIG_CONTENT only reaches the child process environment.
        if let Some(key)=&self.key{options["apiKey"]=json!(key)}
        let id=self.kind.provider();
        json!({
            "enabled_providers":[id],
            "model":format!("{}{}",self.kind.prefix(),self.models[0]),
            "provider":{id:{"name":self.kind.name(),"npm":"@ai-sdk/openai-compatible",
                "options":options,"models":models}}
        })
    }
}

#[cfg(windows)]
fn protect(data:&[u8],encrypt:bool)->Result<Vec<u8>,String>{
    use windows_sys::Win32::{Foundation::LocalFree,Security::Cryptography::{CryptProtectData,CryptUnprotectData,CRYPT_INTEGER_BLOB,CRYPTPROTECT_UI_FORBIDDEN}};
    let input=CRYPT_INTEGER_BLOB{cbData:data.len() as u32,pbData:data.as_ptr() as *mut u8};
    let mut output=CRYPT_INTEGER_BLOB{cbData:0,pbData:std::ptr::null_mut()};
    // SAFETY: input points at live memory for the call; output is freed with LocalFree.
    let ok=unsafe{
        if encrypt{CryptProtectData(&input,std::ptr::null(),std::ptr::null(),std::ptr::null(),std::ptr::null(),CRYPTPROTECT_UI_FORBIDDEN,&mut output)}
        else{CryptUnprotectData(&input,std::ptr::null_mut(),std::ptr::null(),std::ptr::null(),std::ptr::null(),CRYPTPROTECT_UI_FORBIDDEN,&mut output)}
    };
    if ok==0||output.pbData.is_null(){return Err("Re-enter the server's API key in AI providers.".into())}
    let out=unsafe{std::slice::from_raw_parts(output.pbData,output.cbData as usize).to_vec()};
    unsafe{LocalFree(output.pbData as _)};
    Ok(out)
}

#[cfg(not(windows))]
fn protect(data:&[u8],_encrypt:bool)->Result<Vec<u8>,String>{Ok(data.to_vec())}

impl Store{
    pub fn model_server(&self,kind:Kind)->Result<Option<Server>,String>{
        let db=self.conn.lock().map_err(|e|e.to_string())?;
        let data:Option<String>=db.query_row("SELECT settings FROM studio_ollama WHERE id=?1",[kind.row()],|r|r.get(0))
            .optional().map_err(|e|e.to_string())?;
        data.map(|raw|{
            let value:Value=serde_json::from_str(&raw).map_err(|e|e.to_string())?;
            let mut server:Server=serde_json::from_value(value.clone()).map_err(|e|e.to_string())?;
            server.kind=kind;
            if server.models.is_empty() || address(kind,&server.url)?!=server.url {
                return Err("Refresh your model server in AI providers.".into())
            }
            if let Some(secret)=value["secret"].as_str(){
                let plain=protect(&STANDARD.decode(secret).map_err(|_|"Re-enter the server's API key in AI providers.")?,false)?;
                server.key=Some(String::from_utf8(plain).map_err(|_|"Re-enter the server's API key in AI providers.")?);
            }
            server.keyed=server.key.is_some();
            Ok(server)
        }).transpose()
    }

    pub fn set_model_server(&self,kind:Kind,server:Option<&Server>)->Result<(),String>{
        let db=self.conn.lock().map_err(|e|e.to_string())?;
        if let Some(s)=server{
            if s.kind!=kind{return Err("This server belongs to a different provider.".into())}
            let mut value=json!(s);
            if let Some(key)=&s.key{value["secret"]=json!(STANDARD.encode(protect(key.as_bytes(),true)?))}
            db.execute("INSERT OR REPLACE INTO studio_ollama(id,settings) VALUES(?1,?2)",rusqlite::params![kind.row(),value.to_string()])
        }else{db.execute("DELETE FROM studio_ollama WHERE id=?1",[kind.row()])}.map_err(|e|e.to_string())?;
        Ok(())
    }
}

#[cfg(test)]
mod tests{
    use super::*;
    #[tokio::test]
    #[ignore = "requires curl and permission to connect to loopback, run separately in CI"]
    async fn fetches_only_the_model_list_from_the_selected_host(){
        use tokio::io::{AsyncBufReadExt,AsyncWriteExt,BufReader};
        let listener=tokio::net::TcpListener::bind(("127.0.0.1",0)).await.unwrap();
        let url=format!("http://{}",listener.local_addr().unwrap());
        let request=tokio::spawn(async move{
            let (stream,_)=listener.accept().await.unwrap();
            let mut reader=BufReader::new(stream);
            let mut request=String::new();
            reader.read_line(&mut request).await.unwrap();
            assert!(request.starts_with("GET /api/tags HTTP/"));
            loop {
                let mut header=String::new();
                if reader.read_line(&mut header).await.unwrap()==0 || header=="\r\n" {break}
                assert!(!header.to_ascii_lowercase().starts_with("authorization:"));
            }
            let body=r#"{"models":[{"name":"my-local-model:latest"}]}"#;
            let reply=format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",body.len());
            reader.get_mut().write_all(reply.as_bytes()).await.unwrap();
        });
        let found=Server::discover(Kind::Ollama,&url,None).await.unwrap();
        request.await.unwrap();
        assert_eq!(found.models,["my-local-model:latest"]);
        assert_eq!(found.url,url);
    }

    #[test]
    fn model_discovery_errors_distinguish_host_port_and_service(){
        let url="http://nas.local:11434";
        for (code,detail) in [(6,"resolve"),(7,"localhost"),(22,"rejected"),(28,"10 seconds"),(60,"certificate"),(63,"1 MiB")]{
            assert!(discovery_error(url,Some(code)).contains(detail));
        }
        assert!(discovery_error(url,Some(7)).contains(url));
        assert!(discovery_error(url,None).contains(url));
    }

    #[test]
    fn addresses_and_models_stay_in_the_selected_provider(){
        assert_eq!(address(Kind::Ollama,"nas.local").unwrap(),"http://nas.local:11434");
        assert_eq!(address(Kind::Ollama,"https://gpu.example.org/v1").unwrap(),"https://gpu.example.org");
        assert_eq!(address(Kind::Ollama,"[::1]:11434").unwrap(),"http://[::1]:11434");
        assert_eq!(address(Kind::Ollama,"http://100.82.235.9:10100/inference/v1").unwrap(),"http://100.82.235.9:10100/inference");
        assert_eq!(address(Kind::Ollama,"gpu-box:10100/inference/").unwrap(),"http://gpu-box:10100/inference");
        for bad in ["file:///etc","http://key@nas","http://nas?a=b","nas/api/tags","https://nas/#key","http://nas/v1/models","http://nas/a/b/c/d"]{
            assert!(address(Kind::Ollama,bad).is_err());
        }
        let models=tags(br#"{"models":[{"name":"team/code:q4"},{"name":"{env:VAR}"},{"name":"team/code:q4"},{"model":"b"}]}"#).unwrap();
        assert_eq!(models,["team/code:q4","b"]);
        assert!(tags(br#"{"models":[]}"#).is_err());
        let server=Server{url:address(Kind::Ollama,"nas").unwrap(),models,..Server::default()};
        let db=Store::open(std::path::Path::new(":memory:")).unwrap();
        db.set_model_server(Kind::Ollama,Some(&server)).unwrap();
        assert!(db.model_server(Kind::Magnitude).unwrap().is_none());
        let config=db.model_server(Kind::Ollama).unwrap().unwrap().config();
        assert_eq!(config["provider"]["studio-ollama"]["options"]["baseURL"],"http://nas:11434/v1");
        assert_eq!(config["model"],"studio-ollama/team/code:q4");
        assert!(config["provider"]["studio-ollama"]["options"].get("apiKey").is_none());
        db.set_model_server(Kind::Ollama,None).unwrap();
        assert!(db.model_server(Kind::Ollama).unwrap().is_none());
    }

    #[test]
    fn magnitude_style_servers_keep_their_key_private(){
        let models=openai_models(br#"{"object":"list","data":[{"id":"LFM3 1.7B"},{"id":"lfm3-1.7b"},{"id":"qwen3:8b"}]}"#).unwrap();
        assert_eq!(models,["lfm3-1.7b","qwen3:8b"]);
        assert!(openai_models(br#"{"data":[]}"#).is_err());
        assert!(clean_key("two words").is_err());
        assert_eq!(address(Kind::Magnitude,"gpu").unwrap(),"http://gpu:10100");
        let server=Server{kind:Kind::Magnitude,url:address(Kind::Magnitude,"http://gpu:10100/inference/v1").unwrap(),models,openai:true,keyed:true,key:Some(clean_key(" sk-test-123 ").unwrap())};
        let shown=serde_json::to_string(&server).unwrap();
        assert!(!shown.contains("sk-test-123"));
        let db=Store::open(std::path::Path::new(":memory:")).unwrap();
        assert!(db.set_model_server(Kind::Ollama,Some(&server)).is_err());
        db.set_model_server(Kind::Magnitude,Some(&server)).unwrap();
        assert!(db.model_server(Kind::Ollama).unwrap().is_none());
        let raw:String=db.conn.lock().unwrap().query_row("SELECT settings FROM studio_ollama WHERE id=2",[],|r|r.get(0)).unwrap();
        #[cfg(windows)]
        assert!(!raw.contains("sk-test-123"));
        let _=raw;
        let saved=db.model_server(Kind::Magnitude).unwrap().unwrap();
        assert!(saved.keyed);
        assert_eq!(saved.key(),Some("sk-test-123"));
        let config=saved.config();
        assert_eq!(config["enabled_providers"][0],"studio-magnitude");
        assert_eq!(config["model"],"studio-magnitude/lfm3-1.7b");
        assert_eq!(config["provider"]["studio-magnitude"]["options"]["baseURL"],"http://gpu:10100/inference/v1");
        assert_eq!(config["provider"]["studio-magnitude"]["options"]["apiKey"],"sk-test-123");
        assert!(local_model("studio-magnitude/x")&&local_model("studio-ollama/x")&&!local_model("deepseek/x"));
    }
}
