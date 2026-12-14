//! A temporary remote for ONE running project. HTTPS proxies use loopback.
//! The LAN HTTP listener only bootstraps WebRTC and never carries control data.
mod network;
mod tunnel;
use tauri::Manager;
use std::net::Ipv4Addr;
use crate::{spawn, store::Store};
use serde_json::{json,Value};
use std::{process::Stdio,sync::{Arc,Mutex},time::{Duration,Instant}};
use tokio::{io::{AsyncReadExt,AsyncWriteExt},net::TcpListener,
    process::{Child,Command},sync::{mpsc,oneshot,Mutex as AsyncMutex},task::{JoinHandle,JoinSet},time::{sleep,timeout}};

const PAIR_FOR:u64=300;
const SESSION_FOR:u64=12*3600;
const COOKIE:&str="__Host-ultra";
const SERVICE:&str="Connect Tailscale on this computer and phone, then try again.";
const HTTPS:&str="Enable MagicDNS and HTTPS certificates for your Tailscale network, then try again. Check permission to run Tailscale Serve on this computer.";

fn random<const N:usize>()->Result<[u8;N],String>{
    let mut bytes=[0;N];
    getrandom::fill(&mut bytes).map_err(|_|"Could not generate a private pairing code.")?;
    Ok(bytes)
}
fn secret()->Result<String,String>{
    Ok(random::<32>()?.iter().map(|b|format!("{b:02x}")).collect())
}

fn tailscale()->Command {
    #[cfg(windows)]
    let mut cmd=Command::new(std::path::PathBuf::from(std::env::var_os("ProgramFiles").unwrap_or_else(||"C:\\Program Files".into())).join("Tailscale/tailscale.exe"));
    #[cfg(target_os="macos")]
    let mut cmd=Command::new(if std::path::Path::new("/Applications/Tailscale.app/Contents/MacOS/Tailscale").exists(){
        "/Applications/Tailscale.app/Contents/MacOS/Tailscale"
    }else{"tailscale"});
    #[cfg(not(any(windows,target_os="macos")))]
    let mut cmd=Command::new("tailscale");
    spawn::hide_window_async(&mut cmd).stdin(Stdio::null()).kill_on_drop(true);
    cmd
}
async fn status(args:&[&str])->Result<Value,String>{
    let out=timeout(Duration::from_secs(4),tailscale().args(args).output()).await
        .map_err(|_|SERVICE)?.map_err(|_|"Install Tailscale on this computer and your phone to use Mobile.")?;
    if !out.status.success(){return Err(SERVICE.into())}
    serde_json::from_slice(&out.stdout).map_err(|_|SERVICE.into())
}
fn occupied(config:&Value,port:&str)->bool {
    match config {
        Value::Object(items)=>items.iter().any(|(key,v)|key==port||key.ends_with(&format!(":{port}"))||occupied(v,port)),
        Value::Array(items)=>items.iter().any(|v|occupied(v,port)),
        _=>false
    }
}
fn routed(config:&Value,host:&str,target:&str)->bool {
    if config["Web"][host]["Handlers"]["/"]["Proxy"].as_str().is_some_and(|s|s.trim_end_matches('/')==target){return true}
    config["Foreground"].as_object().is_some_and(|items|items.values().any(|c|routed(c,host,target)))
}
async fn proxy(local:&str)->Result<(Child,crate::process_tree::ProcessTree,String),String>{
    let info=status(&["status","--json","--peers=false"]).await?;
    let dns=info["Self"]["DNSName"].as_str().unwrap_or("").trim_end_matches('.');
    if info["BackendState"]!="Running"{return Err(SERVICE.into())}
    if !dns.ends_with(".ts.net")||!dns.bytes().all(|b|b.is_ascii_alphanumeric()||b".-".contains(&b)){
        return Err(HTTPS.into())
    }
    let config=status(&["serve","status","--json"]).await?;
    let port=(9437..9453).map(|n|n.to_string()).find(|p|!occupied(&config,p)).ok_or("No free Studio port on Tailscale.")?;
    let host=format!("{dns}:{port}");
    let target=format!("http://{local}");
    // Foreground only. Never reset, replace, or persist any user routes.
    let (mut child,group)=crate::process_tree::spawn(tailscale().args(["serve",&format!("--https={port}"),&target])
        .stdout(Stdio::null()).stderr(Stdio::null())).map_err(|_|SERVICE)?;
    let until=Instant::now()+Duration::from_secs(10);
    while Instant::now()<until {
        sleep(Duration::from_millis(350)).await;
        if child.try_wait().map_err(|_|SERVICE)?.is_some(){break}
        let current=status(&["serve","status","--json"]).await?;
        if routed(&current,&host,&target){return Ok((child,group,host))}
    }
    Err(HTTPS.into())
}

struct Request {
    action:Value,
    reply:oneshot::Sender<Value>,
}
#[derive(Clone,Copy,PartialEq,serde::Deserialize,serde::Serialize)]
#[serde(rename_all="lowercase")]
pub enum Mode { Wifi, Anywhere, Tailscale }

struct Gate {
    ticket:Option<String>,
    code:String, token:String, nonce:String, attempts:u8, paired:bool,
    created:Instant, last_poll:Instant, last_seen:Option<Instant>,
}
impl Gate {
    fn new(mode:Mode)->Result<Self,String>{
        let code=if mode==Mode::Tailscale{format!("{:08}",u32::from_le_bytes(random()?)%100_000_000)}else{secret()?};
        let ticket=if mode==Mode::Wifi{Some(secret()?[..32].to_owned())}else{None};
        Ok(Self{ticket,code,
            token:secret()?,nonce:secret()?,attempts:0,paired:false,
            created:Instant::now(),last_poll:Instant::now(),last_seen:None})
    }
    // This is called from the desktop webview only, after DTLS opens.
    // The initial QR secret is single-use. A page resuming from sleep can
    // reconnect with its in-memory token until Studio revokes the session.
    fn pair_lan(&mut self,key:&str)->Result<String,String>{
        if self.ticket.is_none()||!self.alive(){return Err("Pairing ended.".into())}
        let expected=if self.paired{&self.token}else{&self.code};
        if expected!=key{
            if !self.paired{self.attempts+=1;}
            return Err("Scan the current QR code in Studio.".into())
        }
        self.paired=true;
        self.code.clear();
        self.last_seen=Some(Instant::now());
        Ok(self.token.clone())
    }
    fn alive(&self)->bool{
        self.attempts<5&&self.last_poll.elapsed().as_secs()<45&&
            self.created.elapsed().as_secs()<if self.paired{SESSION_FOR}else{PAIR_FOR}
    }
}
struct Server {
    host:String, local:String, gate:Arc<Mutex<Gate>>, tx:mpsc::Sender<Request>,
}
struct Host {
    project:i64, session:String, task:JoinHandle<()>, gate:Arc<Mutex<Gate>>,
    rx:Arc<AsyncMutex<mpsc::Receiver<Request>>>, next:u64,
    pending:Option<(u64,oneshot::Sender<Value>)>,
}
impl Drop for Host {fn drop(&mut self){self.task.abort()}}
#[derive(Default)]
pub struct Remote(AsyncMutex<Option<Host>>,AsyncMutex<()>);
impl Remote {
    // Tauri can terminate the process before asynchronous destructors run.
    // Wait for the foreground Serve task to release its process group.
    pub async fn shutdown(&self){
        if let Some(mut host)=self.0.lock().await.take(){
            host.task.abort();
            let _=(&mut host.task).await;
        }
    }
}

#[tauri::command]
pub fn mobile_addresses()->Vec<Ipv4Addr>{network::addresses()}

#[tauri::command]
pub async fn mobile_lan_pair(remote:tauri::State<'_,Remote>,session:String,project_id:i64,key:String)->Result<String,String>{
    let mut slot=remote.0.lock().await;
    let host=current(&mut slot,&session,project_id)?;
    let answer=host.gate.lock().unwrap().pair_lan(&key);
    answer
}

#[tauri::command]
pub async fn mobile_start(app:tauri::AppHandle,remote:tauri::State<'_,Remote>,store:tauri::State<'_,Store>,
    project_id:i64,mode:Mode,address:Option<String>)->Result<Value,String>{
    store.project(project_id)?;
    // Serialize setup separately. Quitting Studio must not wait for the helper download.
    let _setup=remote.1.try_lock().map_err(|_|"Mobile is busy. Try again in a moment.")?;
    if remote.0.lock().await.as_ref().is_some_and(|s|!s.task.is_finished()){return Err("Stop the current phone session first.".into())}
    let session=secret()?;
    let ip=if mode==Mode::Wifi{network::address(address.as_deref(),&network::addresses())?}else{Ipv4Addr::LOCALHOST};
    let listener=TcpListener::bind((ip,0)).await.map_err(|_|"Cannot open this interface. Check your network and try again.")?;
    let local=listener.local_addr().map_err(|_|"Cannot open the local port.")?.to_string();
    let route=match mode{
        Mode::Tailscale=>Some(proxy(&local).await?),
        Mode::Anywhere=>{
            let dir=app.path().app_local_data_dir().map_err(|_|"Studio data folder unavailable.")?.join("phone");
            Some(tunnel::start(&local,dir).await?)
        }
        Mode::Wifi=>None,
    };
    let host=route.as_ref().map(|(_,_,name)|name.clone()).unwrap_or_else(||local.clone());
    let scheme=if mode==Mode::Wifi{"http"}else{"https"};
    let auth=Gate::new(mode)?;
    let answer=json!({"mode":mode,"url":format!("{scheme}://{host}/"),"session":session,"code":auth.code,"ticket":auth.ticket,"seconds":PAIR_FOR});
    let gate=Arc::new(Mutex::new(auth));
    let (tx,rx)=mpsc::channel(4);
    let server=Arc::new(Server{host,local,gate:gate.clone(),tx});
    let task=tokio::spawn(async move{
        if let Some((mut child,_group,_))=route{
            tokio::select!{_=child.wait()=>{},_=listen(listener,server)=>{}}
        }else{listen(listener,server).await}
    });
    *remote.0.lock().await=Some(Host{project:project_id,session,task,gate,rx:Arc::new(AsyncMutex::new(rx)),next:0,pending:None});
    Ok(answer)
}
async fn listen(listener:TcpListener,server:Arc<Server>){
    let mut tasks=JoinSet::new();
    let mut tick=tokio::time::interval(Duration::from_secs(1));
    loop {
        tokio::select!{
            _=tick.tick()=>if !server.gate.lock().unwrap().alive(){break},
            Some(_)=tasks.join_next()=>{},
            result=listener.accept()=>{
                let Ok((socket,peer))=result else{break};
                if server.local==server.host&&!matches!(peer.ip(),std::net::IpAddr::V4(ip) if ip.is_private()){continue}
                if tasks.len()<12{
                    let server=server.clone();
                    tasks.spawn(async move{let _=timeout(Duration::from_secs(22),serve(socket,&server)).await;});
                }
            }
        }
    }
}

fn current<'a>(slot:&'a mut Option<Host>,session:&str,project:i64)->Result<&'a mut Host,String>{
    slot.as_mut().filter(|s|s.session==session&&s.project==project&&!s.task.is_finished()&&s.gate.lock().unwrap().alive())
        .ok_or_else(||"Mobile session ended. Pair again to reconnect.".into())
}

// A local long poll keeps the desktop responsive even when the webview is
// minimized. A disconnected or expired caller cannot leave a command queued.
#[tauri::command]
pub async fn mobile_next(remote:tauri::State<'_,Remote>,session:String,project_id:i64)->Result<Value,String>{
    let rx={
        let mut slot=remote.0.lock().await;
        let host=current(&mut slot,&session,project_id)?;
        host.gate.lock().unwrap().last_poll=Instant::now();
        host.rx.clone()
    };
    let request=timeout(Duration::from_secs(3),rx.lock().await.recv()).await.ok().flatten();
    let mut slot=remote.0.lock().await;
    let host=current(&mut slot,&session,project_id)?;
    let mut result={
        let auth=host.gate.lock().unwrap();
        json!({"paired":auth.paired,"recent":auth.last_seen.is_some_and(|v|v.elapsed().as_secs()<10),
            "seconds":(if auth.paired{SESSION_FOR}else{PAIR_FOR}).saturating_sub(auth.created.elapsed().as_secs())})
    };
    if let Some(req)=request.filter(|r|!r.reply.is_closed()){
        host.next+=1;
        host.pending=Some((host.next,req.reply));
        result["id"]=json!(host.next);
        result["action"]=req.action;
    }
    Ok(result)
}
#[tauri::command]
pub async fn mobile_reply(remote:tauri::State<'_,Remote>,session:String,project_id:i64,id:u64,result:Value)->Result<(),String>{
    let mut slot=remote.0.lock().await;
    let host=current(&mut slot,&session,project_id)?;
    if host.pending.as_ref().is_some_and(|(n,_)|*n==id){
        if let Some((_,tx))=host.pending.take(){let _=tx.send(result);}
    }
    Ok(())
}
#[tauri::command]
pub async fn mobile_stop(remote:tauri::State<'_,Remote>,session:String)->Result<(),String>{
    let mut slot=remote.0.lock().await;
    if slot.as_ref().is_some_and(|s|s.session==session){
        if let Some(mut host)=slot.take(){
            host.task.abort();
            let _=(&mut host.task).await;
        }
    }
    Ok(())
}

struct Response {
    status:u16,
    mime:&'static str,
    bytes:Vec<u8>,
    cookie:Option<String>,
}
impl Response {
    fn json(status:u16,value:Value)->Self{
        Self{status,mime:"application/json",bytes:value.to_string().into_bytes(),cookie:None}
    }
    fn error(status:u16,message:&str)->Self{Self::json(status,json!({"error":message}))}
    fn page(path:&str)->Self{
        let (mime,data):(&str,&[u8])=match path{
            "/"=>("text/html; charset=utf-8",include_bytes!("../phone/index.html")),
            "/phone.css"=>("text/css",include_bytes!("../phone/phone.css")),
            "/lan.js"=>("text/javascript",include_bytes!("../phone/lan.js")),
            "/phone.js"=>("text/javascript",include_bytes!("../phone/phone.js")),
            "/icon.svg"=>("image/svg+xml",include_bytes!("../phone/icon.svg")),
            "/icon.png"=>("image/png",include_bytes!("../icons/icon.png")),
            "/manifest.webmanifest"=>("application/manifest+json",include_bytes!("../phone/manifest.webmanifest")),
            _=>return Self::error(404,"No such page."),
        };
        Self{status:200,mime,bytes:data.into(),cookie:None}
    }
}

async fn serve<S:tokio::io::AsyncRead+tokio::io::AsyncWrite+Unpin>(mut socket:S,server:&Server)->std::io::Result<()>{
    let r=request(&mut socket,server).await.unwrap_or_else(||Response::error(400,"Invalid request."));
    let cookie=r.cookie.map(|token|format!("Set-Cookie: {COOKIE}={token}; Path=/; Max-Age={SESSION_FOR}; HttpOnly; Secure; SameSite=Strict\r\n")).unwrap_or_default();
    let headers=format!("HTTP/1.1 {} {}\r\nContent-Type: {}\r\nContent-Length: {}\r\n{cookie}Connection: close\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: same-origin\r\nContent-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; manifest-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'\r\n\r\n",
        r.status,if r.status==200{"OK"}else{"Error"},r.mime,r.bytes.len());
    socket.write_all(headers.as_bytes()).await?;
    socket.write_all(&r.bytes).await?;
    socket.shutdown().await
}

// One bounded request per socket. No filesystem mapping or forwarded headers.
async fn request<S:tokio::io::AsyncRead+Unpin>(socket:&mut S,server:&Server)->Option<Response>{
    let mut buf=vec![0;16384];
    let mut n=0;
    let end=loop{
        let count=socket.read(&mut buf[n..]).await.ok()?;
        if count==0{return None}
        n+=count;
        if let Some(i)=buf[..n].windows(4).position(|w|w==b"\r\n\r\n"){break i+4}
    };
    let mut lines=std::str::from_utf8(&buf[..end]).ok()?.split("\r\n");
    let mut first=lines.next()?.split(' ');
    let (method,path)=(first.next()?,first.next()?);
    if first.next()!=Some("HTTP/1.1")||first.next().is_some(){return None}
    let mut headers=std::collections::HashMap::new();
    for line in lines.take_while(|line|!line.is_empty()){
        let (k,v)=line.split_once(':')?;
        if k.trim()!=k||headers.insert(k.to_ascii_lowercase(),v.trim()).is_some(){return None}
    }
    let header=|k:&str|headers.get(k).copied().unwrap_or("");
    if (header("host")!=server.host&&header("host")!=server.local)||headers.contains_key("transfer-encoding"){return None}
    if method=="GET"{return Some(Response::page(path))}
    let lan=server.local==server.host;
    let (endpoint,scheme)=if lan{("/signal","http")}else{("/api","https")};
    if method!="POST"||path!=endpoint||header("origin")!=format!("{scheme}://{}",server.host)
        ||header("content-type")!="application/json"||header("x-studio")!="mobile"{
        return Some(Response::error(403,"Open Studio from your pairing link."));
    }
    let len=header("content-length").parse::<usize>().ok()?;
    if len>24000||n>end+len{return None}
    let mut body=vec![0;len];
    body[..n-end].copy_from_slice(&buf[end..n]);
    socket.read_exact(&mut body[n-end..]).await.ok()?;
    let action:Value=serde_json::from_slice(&body).ok()?;
    if lan{
        let offer=action["offer"].as_str()?;
        {
            let gate=server.gate.lock().unwrap();
            if !gate.alive()||gate.ticket.as_deref()!=Some(action["ticket"].as_str()?){
                return Some(Response::error(403,"Scan the current code."))
            }
        }
        if offer.len()>16000||!offer.starts_with("v=0\r\n"){return None}
        // Discard all other fields. No LAN HTTP action can reach the regular API.
        return Some(dispatch(server,json!({"kind":"signal","offer":offer}),String::new()).await)
    }
    let cookie=header("cookie").split(';').find_map(|c|c.trim().strip_prefix("__Host-ultra=")).unwrap_or("");
    Some(api(server,cookie,action).await)
}

async fn api(server:&Server,cookie:&str,action:Value)->Response{
    let kind=action["kind"].as_str().unwrap_or("");
    let nonce={
        let mut gate=server.gate.lock().unwrap();
        if !gate.alive(){return Response::error(410,"Session ended. Pair again in Studio.")}
        if gate.ticket.is_some(){return Response::error(403,"Use the local data channel.")}
        if kind=="pair"{
            if gate.paired{return Response::error(409,"A phone is already paired. Disconnect it on the desktop first.")}
            if action["code"]!=gate.code {
                gate.attempts+=1;
                return Response::error(401,"Check the code in Studio and try again.");
            }
            gate.paired=true;
            gate.code.clear();
            let mut response=Response::json(200,json!({"paired":true}));
            response.cookie=Some(gate.token.clone());
            return response;
        }
        if !gate.paired||cookie!=gate.token{return Response::error(401,"Enter the code from Studio.")}
        gate.last_seen=Some(Instant::now());
        match kind {
            "state"|"picture"=>{},
            "message"|"permission"|"stop"|"art"|"resume"=>{
                if action["nonce"]!=gate.nonce{return Response::error(409,"The session changed. Refresh before trying again.")}
                let Ok(next)=secret() else{return Response::error(500,"Reconnect the phone.")};
                gate.nonce=next;
            },
            _=>return Response::error(400,"Unavailable action."),
        }
        gate.nonce.clone()
    };
    dispatch(server,action,nonce).await
}

async fn dispatch(server:&Server,action:Value,nonce:String)->Response{
    let (reply,rx)=oneshot::channel();
    if server.tx.try_send(Request{action,reply}).is_err(){return Response::error(503,"Studio is busy.")}
    match timeout(Duration::from_secs(14),rx).await{
        Ok(Ok(result))=>Response::json(200,json!({"nonce":nonce,"result":result})),
        _=>Response::error(504,"Desktop response timed out. Check status before retrying."),
    }
}
#[cfg(test)]
mod tests{
    use super::*;
    fn fixture()->(Server,mpsc::Receiver<Request>){
        let (tx,rx)=mpsc::channel(4);
        (Server{host:"desk.demo.ts.net:9437".into(),local:"127.0.0.1:5555".into(),tx,gate:Arc::new(Mutex::new(Gate::new(Mode::Tailscale).unwrap()))},rx)
    }
    #[test]
    fn only_a_selected_private_adapter_can_host_local_pairing(){
        let ip=Ipv4Addr::new(192,168,1,7);
        assert_eq!(network::address(None,&[ip]),Ok(ip));
        for blocked in ["0.0.0.0","8.8.8.8","127.0.0.1","100.81.2.2","169.254.1.2","192.168.1.8"]{
            assert!(network::address(Some(blocked),&[ip]).is_err());
        }
        assert!(network::address(None,&[Ipv4Addr::UNSPECIFIED]).is_err());
    }
    #[tokio::test]
    async fn private_network_http_cannot_control_or_pair(){
        let (mut s,mut rx)=fixture();
        s.host="192.168.1.2:5555".into();
        s.local=s.host.clone();
        let auth=Gate::new(Mode::Wifi).unwrap();
        let ticket=auth.ticket.clone().unwrap();
        let key=auth.code.clone();
        *s.gate.lock().unwrap()=auth;
        let req=|path:&str,body:Value|{
            let raw=body.to_string();
            format!("POST {path} HTTP/1.1\r\nHost: {}\r\nOrigin: http://{}\r\nX-Studio: mobile\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{raw}",s.host,s.host,raw.len())
        };
        assert!(exchange(&s,&req("/api",json!({"kind":"pair","code":key}))).await.contains("403 Error"));
        let offer="v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n";
        assert!(exchange(&s,&req("/signal",json!({"offer":offer,"ticket":"invalid"}))).await.contains("403 Error"));
        let signal=req("/signal",json!({"kind":"stop","ticket":ticket,"offer":offer,"job":34}));
        let (response,())=tokio::join!(exchange(&s,&signal),async{
            let request=rx.recv().await.unwrap();
            assert_eq!(request.action,json!({"kind":"signal","offer":offer}));
            request.reply.send(json!({"answer":"example"})).unwrap();
        });
        assert!(!response.contains(&key)&&!response.contains("Set-Cookie")&&response.contains("example"));
        let token=s.gate.lock().unwrap().pair_lan(&key).unwrap();
        // Rescanning the used QR cannot evict the paired phone.
        for _ in 0..6{assert!(s.gate.lock().unwrap().pair_lan(&key).is_err());}
        assert!(s.gate.lock().unwrap().pair_lan(&token).is_ok());
        assert_eq!(api(&s,&token,json!({"kind":"state"})).await.status,403);
    }
    #[tokio::test]
    async fn public_route_requires_the_full_qr_secret(){
        let (s,_)=fixture();
        let auth=Gate::new(Mode::Anywhere).unwrap();
        let secret=auth.code.clone();
        assert_eq!(secret.len(),64);
        *s.gate.lock().unwrap()=auth;
        assert_eq!(api(&s,"",json!({"kind":"pair","code":&secret[..8]})).await.status,401);
        assert!(api(&s,"",json!({"kind":"pair","code":secret})).await.cookie.is_some());
        assert_eq!(api(&s,"",json!({"kind":"pair","code":secret})).await.status,409);
        assert!(s.gate.lock().unwrap().pair_lan(&secret).is_err());
    }
    #[test]
    fn protect_existing_routes_and_require_exact_proxy(){
        let config=json!({"Foreground":{"123":{"Web":{"desk.demo.ts.net:9437":{"Handlers":{"/":{"Proxy":"http://127.0.0.1:5555"}}}}}},"TCP":{"9438":{"HTTPS":true}}});
        assert!(occupied(&config,"9437")&&occupied(&config,"9438")&&!occupied(&config,"9439"));
        assert!(routed(&config,"desk.demo.ts.net:9437","http://127.0.0.1:5555"));
        assert!(!routed(&config,"desk.demo.ts.net:9437","http://127.0.0.1:5556"));
    }
    #[tokio::test]
    async fn one_phone_scoped_actions_no_replay_or_expired_access(){
        let (s,mut rx)=fixture();
        let pin=s.gate.lock().unwrap().code.clone();
        let pair=json!({"kind":"pair","code":pin});
        let token=api(&s,"",pair.clone()).await.cookie.unwrap();
        assert_eq!(api(&s,"",pair).await.status,409);
        assert_eq!(api(&s,"",json!({"kind":"state"})).await.status,401);
        assert_eq!(api(&s,&token,json!({"kind":"shell"})).await.status,400);
        let nonce=s.gate.lock().unwrap().nonce.clone();
        let action=json!({"kind":"message","text":"check art","nonce":nonce});
        let (response,())=tokio::join!(api(&s,&token,action.clone()),async{
            let request=rx.recv().await.unwrap();
            assert_eq!(request.action["text"],"check art");
            request.reply.send(json!({"ok":true})).unwrap();
        });
        assert_eq!(response.status,200);
        assert_eq!(api(&s,&token,action).await.status,409);
        s.gate.lock().unwrap().created-=Duration::from_secs(SESSION_FOR);
        assert_eq!(api(&s,&token,json!({"kind":"state"})).await.status,410);
    }
    #[tokio::test]
    async fn pairing_window_and_attempt_limits(){
        let (s,_)=fixture();
        for _ in 0..5{assert_eq!(api(&s,"",json!({"kind":"pair","code":"invalid"})).await.status,401)}
        assert!(!s.gate.lock().unwrap().alive());
        let (s,_)=fixture();
        s.gate.lock().unwrap().created-=Duration::from_secs(PAIR_FOR);
        assert!(!s.gate.lock().unwrap().alive());
    }
    async fn exchange(server:&Server,request:&str)->String{
        let (mut client,socket)=tokio::io::duplex(256*1024);
        client.write_all(request.as_bytes()).await.unwrap();
        client.shutdown().await.unwrap();
        serve(socket,server).await.unwrap();
        let mut answer=String::new();
        client.read_to_string(&mut answer).await.unwrap();
        answer
    }
    #[tokio::test]
    async fn stream_http_checks_origin_cookie_and_static_allowlist(){
        let (s,_)=fixture();
        let html=exchange(&s,"GET / HTTP/1.1\r\nHost: desk.demo.ts.net:9437\r\n\r\n").await;
        assert!(html.contains("HTTP/1.1 200")&&html.contains("frame-ancestors 'none'")&&html.contains("phone.js"));
        let pin=s.gate.lock().unwrap().code.clone();
        assert!(!html.contains(&pin));
        let unknown=exchange(&s,"GET /source HTTP/1.1\r\nHost: desk.demo.ts.net:9437\r\n\r\n").await;
        assert!(unknown.contains("404 Error"));
        let body=json!({"kind":"pair","code":pin}).to_string();
        let req=format!("POST /api HTTP/1.1\r\nHost: desk.demo.ts.net:9437\r\nOrigin: https://desk.demo.ts.net:9437\r\nX-Studio: mobile\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{body}",body.len());
        assert!(exchange(&s,&req.replace("https://desk","https://other")).await.starts_with("HTTP/1.1 403"));
        let paired=exchange(&s,&req).await;
        assert!(paired.contains("Set-Cookie: __Host-ultra=")&&paired.contains("HttpOnly; Secure; SameSite=Strict"));
    }
}
