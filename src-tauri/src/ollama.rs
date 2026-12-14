//! One user-selected endpoint. Only its address and model names are saved.
use crate::store::Store;
use rusqlite::OptionalExtension;
use serde::{Deserialize,Serialize};
use serde_json::{json,Value};
use std::{path::PathBuf, process::Stdio};
use tokio::{io::AsyncReadExt,process::Command};

pub const PREFIX:&str="studio-ollama/";

#[derive(Serialize,Deserialize,Clone,Debug)]
pub struct Server {
    pub url:String,
    pub models:Vec<String>,
}

fn address(input:&str)->Result<String,String>{
    let raw=input.trim();
    let hint="Enter the server address without credentials or a path, such as http://nas.local:11434.";
    if raw.is_empty()||raw.len()>512||raw.contains(['@','\\','?','#','{','}'])||raw.chars().any(char::is_whitespace){
        return Err(hint.into());
    }
    let bare=!raw.contains("://");
    let full=if bare{format!("http://{raw}")}else{raw.to_owned()};
    let mut url=tauri::Url::parse(&full).map_err(|_|hint)?;
    if !matches!(url.scheme(),"http"|"https")||!url.has_host()||url.port()==Some(0)
        || !matches!(url.path(),"/"|"/v1"|"/v1/"){return Err(hint.into())}
    if bare && url.port().is_none() && !raw.trim_end_matches('/').ends_with(":80"){
        url.set_port(Some(11434)).map_err(|_|hint)?;
    }
    Ok(url.origin().ascii_serialization())
}

fn tags(body:&[u8])->Result<Vec<String>,String>{
    let data:Value=serde_json::from_slice(body).map_err(|_|"Expected an Ollama model list.")?;
    let list=data["models"].as_array().ok_or("This server did not return an Ollama model list.")?;
    let mut names=Vec::new();
    for item in list{
        let Some(name)=item["name"].as_str().or_else(||item["model"].as_str()) else{continue};
        // Reject config substitutions or reserved object keys from the remote host.
        if name.len()>180||!name.bytes().all(|c|c.is_ascii_alphanumeric()||b"-._:/".contains(&c))
            ||name.split('/').any(|s|matches!(s,""|"."|".."|"__proto__"|"constructor"|"prototype")){continue}
        if !names.iter().any(|s|s==name){names.push(name.to_string())}
        if names.len()>=256{break}
    }
    if names.is_empty(){return Err("No models found. Pull a coding model with tool support on the Ollama server first.".into())}
    Ok(names)
}

// Keep response bodies and curl's stderr out of the UI. The exit code tells
// us which part of discovery failed without printing remote content.
fn discovery_error(url:&str,code:Option<i32>)->String{
    match code{
        Some(6)=>format!("Could not resolve the host for {url}. Check the name or use the server’s IP address."),
        Some(7)=>format!("Could not connect to {url}. Check that Ollama is running and reachable on this port. For a server listening only on localhost, use the SSH instructions below."),
        Some(22)=>format!("The server rejected {url}/api/tags. Check the Ollama port and any proxy login requirements."),
        Some(28)=>format!("No response from {url}/api/tags within 10 seconds. Check the network and firewall."),
        Some(35|60)=>format!("Could not verify the HTTPS connection to {url}. Check the protocol and certificate."),
        Some(63)=>"The Ollama model list exceeds the 1 MiB limit.".into(),
        _=>format!("Could not read {url}/api/tags. Check the Ollama service and any active SSH tunnel."),
    }
}

impl Server{
    pub async fn discover(input:&str)->Result<Self,String>{
        let url=address(input)?;
        #[cfg(windows)]
        let curl=PathBuf::from(std::env::var_os("SystemRoot").ok_or("Missing Windows folder.")?).join("System32/curl.exe");
        #[cfg(unix)]
        let curl=PathBuf::from("/usr/bin/curl");
        let mut cmd=Command::new(curl);
        crate::spawn::hide_window_async(&mut cmd);
        let mut child=cmd.args(["-q","--silent","--fail","--globoff","--noproxy","*","--max-time","10",
            "--max-filesize","1048576","--url",&format!("{url}/api/tags")])
            .stdin(Stdio::null()).stderr(Stdio::null()).stdout(Stdio::piped()).kill_on_drop(true)
            .spawn().map_err(|_|"Install curl to find Ollama models.")?;
        let mut body=Vec::new();
        child.stdout.take().ok_or_else(||discovery_error(&url,None))?.take(1_048_577)
            .read_to_end(&mut body).await.map_err(|_|discovery_error(&url,None))?;
        if body.len()>1_048_576{return Err(discovery_error(&url,Some(63)))}
        let status=child.wait().await.map_err(|_|discovery_error(&url,None))?;
        if !status.success(){return Err(discovery_error(&url,status.code()))}
        let models=tags(&body)?;
        Ok(Self{url,models})
    }

    pub fn config(&self)->Value{
        let models:serde_json::Map<String,Value>=self.models.iter().map(|m|(m.clone(),json!({"name":m}))).collect();
        json!({
            "enabled_providers":["studio-ollama"],
            "model":format!("{PREFIX}{}",self.models[0]),
            "provider":{"studio-ollama":{"name":"Ollama","npm":"@ai-sdk/openai-compatible",
                "options":{"baseURL":format!("{}/v1",self.url)},"models":models}}
        })
    }
}

impl Store{
    pub fn ollama(&self)->Result<Option<Server>,String>{
        let db=self.conn.lock().map_err(|e|e.to_string())?;
        let data:Option<String>=db.query_row("SELECT settings FROM studio_ollama WHERE id=1",[],|r|r.get(0))
            .optional().map_err(|e|e.to_string())?;
        data.map(|raw|{
            let server:Server=serde_json::from_str(&raw).map_err(|e|e.to_string())?;
            if server.models.is_empty() || address(&server.url)?!=server.url {
                return Err("Refresh your Ollama server in AI providers.".into())
            }
            Ok(server)
        }).transpose()
    }

    pub fn set_ollama(&self,server:Option<&Server>)->Result<(),String>{
        let db=self.conn.lock().map_err(|e|e.to_string())?;
        if let Some(s)=server{
            db.execute("INSERT OR REPLACE INTO studio_ollama(id,settings) VALUES(1,?1)",[json!(s).to_string()])
        }else{db.execute("DELETE FROM studio_ollama WHERE id=1",[])}.map_err(|e|e.to_string())?;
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
        let found=Server::discover(&url).await.unwrap();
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
        assert!(discovery_error(url,None).contains("/api/tags"));
    }

    #[test]
    fn addresses_and_models_stay_in_the_selected_provider(){
        assert_eq!(address("nas.local").unwrap(),"http://nas.local:11434");
        assert_eq!(address("https://gpu.example.org/v1").unwrap(),"https://gpu.example.org");
        assert_eq!(address("[::1]:11434").unwrap(),"http://[::1]:11434");
        for bad in ["file:///etc","http://key@nas","http://nas?a=b","nas/api/tags","https://nas/#key"]{
            assert!(address(bad).is_err());
        }
        let models=tags(br#"{"models":[{"name":"team/code:q4"},{"name":"{env:VAR}"},{"name":"team/code:q4"},{"model":"b"}]}"#).unwrap();
        assert_eq!(models,["team/code:q4","b"]);
        assert!(tags(br#"{"models":[]}"#).is_err());
        let server=Server{url:address("nas").unwrap(),models};
        let db=Store::open(std::path::Path::new(":memory:")).unwrap();
        db.set_ollama(Some(&server)).unwrap();
        let config=db.ollama().unwrap().unwrap().config();
        assert_eq!(config["provider"]["studio-ollama"]["options"]["baseURL"],"http://nas:11434/v1");
        assert_eq!(config["model"],"studio-ollama/team/code:q4");
        db.set_ollama(None).unwrap();
        assert!(db.ollama().unwrap().is_none());
    }
}
