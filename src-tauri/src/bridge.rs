//! Narrow Studio MCP client. A fresh handshake and live tool check precede each
//! action. The bridge never runs Luau, writes the place, syncs or publishes.
#![cfg_attr(not(windows),allow(dead_code))]
use serde_json::{Value,json};
use tokio::{process::{Command,ChildStdout,ChildStdin},io::{AsyncBufReadExt,AsyncWriteExt,BufReader}};
use std::process::Stdio;
#[cfg(windows)]
use std::time::Duration;
struct Pipe{input:ChildStdin,out:BufReader<ChildStdout>}
impl Pipe{
    async fn send(&mut self,message:Value)->Result<(),String>{
        self.input.write_all(format!("{message}\n").as_bytes()).await.map_err(|e|e.to_string())
    }
    async fn request(&mut self,id:u32,method:&str,params:Value)->Result<Value,String>{
        self.send(json!({"jsonrpc":"2.0","id":id,"method":method,"params":params})).await?;
        loop{
            let mut line=String::new();
            if self.out.read_line(&mut line).await.map_err(|e|e.to_string())?==0{return Err("Studio MCP closed. Check Studio MCP settings.".into());}
            if line.len()>16_000_000{return Err("Studio response too large.".into());}
            let Ok(msg)=serde_json::from_str::<Value>(&line) else{continue};
            if let Some(m)=msg["method"].as_str(){
                if !msg["id"].is_null(){
                    let reply=if m=="ping"{json!({"id":msg["id"],"jsonrpc":"2.0","result":{}})}
                        else{json!({"id":msg["id"],"jsonrpc":"2.0","error":{"code":-32601,"message":"Unsupported"}})};
                    self.send(reply).await?;
                }
                continue
            }
            if msg["id"]!=id{continue}
            if msg.get("error").is_some()||msg["result"]["isError"]==true{return Err(format!("Studio rejected {method}. Confirm the selected place and tool arguments."));}
            return Ok(msg["result"].clone())
        }
    }
}
fn permitted(name:&str)->bool{
    matches!(name,"list_roblox_studios"|"get_studio_state"|"get_console_output"|"start_stop_play"|"screen_capture")
}
fn validate(name:&str,args:&Value,tools:&Value)->Result<(),String>{
    if !permitted(name){return Err("Unsupported Studio tool.".into());}
    let tool=tools["tools"].as_array().and_then(|items|items.iter().find(|v|v["name"]==name)).ok_or("Tool unavailable in this Studio version.")?;
    let pairs=args.as_object().ok_or("Expected a JSON object.")?;
    if name!="list_roblox_studios" && !args["studio_id"].as_str().is_some_and(|s|!s.trim().is_empty()){
        return Err("Select an explicit Studio ID.".into());
    }
    let schema=&tool["inputSchema"];
    if pairs.keys().any(|key|schema["properties"].get(key).is_none())||
        schema["required"].as_array().is_some_and(|a|a.iter().any(|k|!pairs.contains_key(k.as_str().unwrap_or("")))){
        return Err("Use the fields required by this version of Studio.".into());
    }
    Ok(())
}
async fn exchange(mut cmd:Command,name:String,args:Value)->Result<Value,String>{
    crate::spawn::hide_window_async(&mut cmd);
    cmd.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
    let (mut child,_tree)=crate::process_tree::spawn(&mut cmd)?;
    let mut pipe=Pipe{input:child.stdin.take().unwrap(),out:BufReader::new(child.stdout.take().unwrap())};
    pipe.request(1,"initialize",json!({"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"UltraStudio","version":env!("CARGO_PKG_VERSION")}})).await?;
    pipe.send(json!({"jsonrpc":"2.0","method":"notifications/initialized"})).await?;
    let mut tools=pipe.request(2,"tools/list",json!({})).await?;
    if let Some(arr)=tools["tools"].as_array_mut(){arr.retain(|v|permitted(v["name"].as_str().unwrap_or("")));}
    if name.is_empty(){return Ok(tools)}
    validate(&name,&args,&tools)?;
    pipe.request(3,"tools/call",json!({"name":name,"arguments":args})).await
}
#[cfg(not(windows))]
pub async fn invoke(_:String,_:Value)->Result<Value,String>{
    Err("The Roblox Studio MCP bridge is currently available on Windows only.".into())
}

#[cfg(windows)]
pub async fn invoke(name:String,args:Value)->Result<Value,String>{
    let local=std::env::var_os("LOCALAPPDATA").ok_or("Missing Windows profile.")?;
    let bat=std::path::PathBuf::from(local).join("Roblox/mcp.bat");
    if !bat.is_file(){return Err("Roblox MCP launcher missing. Enable MCP in Roblox Studio.".into());}
    let mut cmd=Command::new("cmd.exe");
    cmd.args(["/d","/c"]).arg(bat);
    tokio::time::timeout(Duration::from_secs(30),exchange(cmd,name,args)).await.map_err(|_|"Studio did not answer. Verify play mode in Studio before retrying.".to_string())?
}
#[test]
fn restrict_to_current_tool_and_place(){
    let tools=json!({"tools":[{"name":"get_studio_state","inputSchema":{"properties":{"studio_id":{}}}}]});
    assert!(validate("get_studio_state",&json!({}),&tools).is_err());
    assert!(validate("start_stop_play",&json!({"studio_id":"1"}),&tools).is_err());
    assert!(validate("execute_luau",&json!({"studio_id":"1"}),&tools).is_err());
    assert!(validate("get_studio_state",&json!({"studio_id":"1"}),&tools).is_ok());
}

#[tokio::test]
async fn simulated_mcp_session_checks_discovery_and_place(){
    // Exercise the real transport without launching or changing a Studio instance.
    let script=r#"
    const input=require('node:readline').createInterface({input:process.stdin});
    let ready=false;
    input.on('line',line=>{
      let {method,id,params}=JSON.parse(line);
      if(method==='notifications/initialized'){ready=true;return}
      let result={};
      if(method==='tools/list'&&ready)
        result={tools:[{name:'execute_luau'},{name:'get_studio_state',inputSchema:{properties:{studio_id:{type:'string'}}}}]};
      if(method==='tools/call')result={content:[{type:'text',text:params.arguments.studio_id}]};
      console.log(JSON.stringify({jsonrpc:'2.0',id,result}));
    });"#;
    let launch=||{
        let mut cmd=Command::new(crate::detect::find_on_path("node").unwrap());
        cmd.args(["-e",script]);
        cmd
    };
    let list=exchange(launch(),String::new(),json!({})).await.unwrap();
    assert_eq!(list["tools"].as_array().unwrap().len(),1);
    let reply=exchange(launch(),"get_studio_state".into(),json!({"studio_id":"test"})).await.unwrap();
    assert_eq!(reply["content"][0]["text"],"test");
}
