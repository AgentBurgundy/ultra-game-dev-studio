//! Explicit, interactive Play on Windows. The webview selects a discovered
//! Unity export and a viewport. It never supplies an HWND, PID or command line.
use crate::{store::Store,verify::Running};
use serde::Deserialize;

#[derive(Clone, Copy, Deserialize, Debug)]
#[serde(deny_unknown_fields)]
pub(crate) struct Bounds { x:f64, y:f64, width:f64, height:f64, scale:f64 }

#[derive(Clone, Copy, Deserialize, PartialEq)]
#[serde(rename_all="lowercase")]
pub(crate) enum Action { Start, Resize, Hide, Focus, Status, Stop }

#[derive(Default)]
pub(crate) struct Embedded(#[cfg(windows)] std::sync::Mutex<win::Slot>);
impl Embedded {
    pub(crate) fn close(&self) {
        #[cfg(windows)]
        if let Ok(mut slot)=self.0.lock(){slot.clear()}
    }
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) async fn unity_embed(
    window:tauri::WebviewWindow, store:tauri::State<'_,Store>, checks:tauri::State<'_,Running>,
    state:tauri::State<'_,Embedded>, project_id:i64, session:String, action:Action,
    expected:Option<String>, build_id:Option<String>, bounds:Option<Bounds>,
)->Result<&'static str,String>{
    #[cfg(windows)]
    {
        if window.label()!="main"||crate::probing_disabled(){return Err("Open the Studio desktop app to play this game.".into())}
        win::handle(&window,&store,&checks,&state,project_id,session,action,expected,build_id,bounds).await
    }
    #[cfg(not(windows))]
    {
        let _=(window,store,checks,state,project_id,session,action,expected,build_id,bounds);
        Err("Playing inside Studio requires a Windows Unity desktop export.".into())
    }
}

#[cfg(windows)]
mod win {
    use super::*;
    use crate::{play,process_tree,spawn};
    use std::{collections::VecDeque,io::{Read,Seek,SeekFrom},path::{Path,PathBuf},process::Stdio,ptr::null_mut,time::{Duration,Instant}};
    use tokio::process::{Child,Command};
    use windows_sys::Win32::{Foundation::{HWND,RECT}, UI::{Input::KeyboardAndMouse::SetFocus,WindowsAndMessaging::*}};

    const MAIN:&str="Studio’s play window is unavailable.";
    const AREA:&str="Resize Studio to make room for the game.";
    const PLAYER:&str="Unity could not open inside Studio. Check the exported Windows player.";
    const CHANGED:&str="The selected Unity player changed. Refresh the game and press Play again.";
    const CLOSED:&str="The game stopped before it was ready.";
    const BUSY:&str="Close the current game before starting another one.";
    const CLASS:[u16;7]=[83,84,65,84,73,67,0]; // STATIC
    type Rect=(i32,i32,i32,i32);

    fn clip(b:Bounds,w:i32,h:i32)->Result<Rect,&'static str>{
        if ![b.x,b.y,b.width,b.height,b.scale].iter().all(|n|n.is_finite())||
            !(0.1..=16.).contains(&b.scale)||w<=0||h<=0{return Err(AREA)}
        let px=|n:f64,max:i32|(n*b.scale).round().clamp(0.,max as f64) as i32;
        let (x,y)=(px(b.x,w),px(b.y,h));
        let (width,height)=(px(b.x+b.width,w)-x,px(b.y+b.height,h)-y);
        if width<32||height<32{return Err(AREA)}
        Ok((x,y,width,height))
    }

    // Never accept a renamed script or a DLL in place of the player.
    fn pe(path:&Path,dll:bool)->Option<()>{
        if !play::nonempty(path){return None}
        let mut file=std::fs::File::open(path).ok()?;
        let mut header=[0;64];
        file.read_exact(&mut header).ok()?;
        let offset=u32::from_le_bytes(header[60..].try_into().ok()?);
        if &header[..2]!=b"MZ"||!(64..=1_048_576).contains(&offset){return None}
        file.seek(SeekFrom::Start(offset.into())).ok()?;
        file.read_exact(&mut header).ok()?;
        let flags=u16::from_le_bytes([header[22],header[23]]);
        (header.starts_with(b"PE\0\0")&&flags&2!=0&&(flags&0x2000!=0)==dll&&
            matches!(&header[24..26],[11,1]|[11,2])).then_some(())
    }

    fn export(root:&Path,expected:&str,build:Option<&str>)->Result<PathBuf,String>{
        if !play::real_folder(root){return Err(CHANGED.into())}
        let target=play::select(root,"Unity",None,build.is_some(),None)?.ok_or(CHANGED)?;
        if target.kind!="Windows"||target.path!=expected||build.is_some()&&build!=target.build_id.as_deref(){
            return Err(CHANGED.into())
        }
        let player=root.join(target.path);
        let exe=player.file_stem().ok_or(CHANGED)?;
        let mut name=exe.to_os_string();
        name.push("_Data");
        let data=player.with_file_name(name);
        if !play::real_folder(&data)||!play::nonempty(&data.join("globalgamemanagers"))||
            pe(&player,false).is_none()||pe(&player.with_file_name("UnityPlayer.dll"),true).is_none(){
            return Err("Export a complete Unity Windows player with its data and UnityPlayer.dll.".into())
        }
        Ok(player)
    }

    // Store numeric handles, never borrowed pointers, across asynchronous
    // boundaries. Check the OS owner before each operation on a saved window.
    fn owned(handle:usize,pid:u32)->bool{
        let mut id=0;
        // SAFETY: Windows validates the handle. id points to a live DWORD.
        handle!=0&&unsafe{GetWindowThreadProcessId(handle as HWND,&mut id)}!=0&&id==pid
    }
    fn client(owner:usize,b:Bounds)->Result<Rect,&'static str>{
        let mut r=RECT::default();
        // SAFETY: the Tauri handle belongs to this process; r is writable.
        if !owned(owner,std::process::id())||unsafe{GetClientRect(owner as HWND,&mut r)}==0{return Err(MAIN)}
        clip(b,r.right,r.bottom)
    }

    // A child panel provides real Win32 clipping even if the game requests a
    // larger resolution. Tauri creates it on the thread that pumps UI messages.
    struct Panel { owner:usize, hwnd:usize }
    impl Panel {
        fn new(owner:usize,b:Bounds)->Result<Self,&'static str>{
            let (x,y,w,h)=client(owner,b)?;
            // SAFETY: built-in class name is NUL-terminated. No user pointer
            // or custom WndProc is used. WS_VISIBLE stays off until adoption.
            let hwnd=unsafe{CreateWindowExW(0,CLASS.as_ptr(),std::ptr::null(),
                WS_CHILD|WS_CLIPCHILDREN|WS_CLIPSIBLINGS,x,y,w,h,owner as HWND,
                null_mut(),null_mut(),std::ptr::null())} as usize;
            if hwnd==0{return Err(MAIN)}
            Ok(Self{owner,hwnd})
        }
        fn valid(&self)->bool{
            owned(self.hwnd,std::process::id())&&owned(self.owner,std::process::id())&&
                unsafe{GetParent(self.hwnd as HWND)} as usize==self.owner
        }
    }
    impl Drop for Panel{
        fn drop(&mut self){
            // SAFETY: only our private panel, on its own UI thread.
            if self.valid(){unsafe{PostMessageW(self.hwnd as HWND,WM_CLOSE,0,0);}}
        }
    }

    fn command(player:&Path,panel:usize,size:Rect)->Result<Command,&'static str>{
        let mut cmd=Command::new(player);
        cmd.current_dir(player.parent().ok_or(CHANGED)?)
            .arg("-parentHWND").arg(panel.to_string()).arg("delayed")
            .args(["-screen-fullscreen","0","-screen-width"]).arg(size.2.to_string())
            .arg("-screen-height").arg(size.3.to_string())
            .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
        spawn::hide_window_async(&mut cmd);
        Ok(cmd)
    }

    struct Lookup {pid:u32, found:usize}
    unsafe extern "system" fn find(hwnd:HWND,ptr:isize)->i32{
        // SAFETY: both Enum calls are synchronous and pass a unique live Lookup.
        let search=unsafe{&mut *(ptr as *mut Lookup)};
        if !owned(hwnd as usize,search.pid){return 1}
        let mut name=[0;64];
        let len=unsafe{GetClassNameW(hwnd,name.as_mut_ptr(),name.len() as i32)} as usize;
        if name[..len].iter().copied().eq("UnityWndClass".encode_utf16()){
            search.found=hwnd as usize;
            return 0
        }
        1
    }
    fn locate(pid:u32,panel:usize)->usize{
        let mut search=Lookup{pid,found:0};
        let ptr=std::ptr::addr_of_mut!(search) as isize;
        // SAFETY: find only reads the class of windows belonging to the child.
        unsafe{
            EnumChildWindows(panel as HWND,Some(find),ptr);
            if search.found==0{EnumWindows(Some(find),ptr);}
        }
        search.found
    }

    // Unity documents bit zero of GWLP_USERDATA as the graphics-ready latch.
    // Never expose a top-level game window as a fallback.
    fn adopt(hwnd:usize,pid:u32,panel:usize)->Result<bool,&'static str>{
        if !owned(hwnd,pid)||!owned(panel,std::process::id()){return Err(PLAYER)}
        let child=hwnd as HWND;
        // SAFETY: both handles were checked above. The process is held open
        // by the job and only its own UnityWndClass can reach this function.
        unsafe{
            if GetWindowLongPtrW(child,GWLP_USERDATA)&1==0{return Ok(false)}
            let style=GetWindowLongW(child,GWL_STYLE) as u32;
            let embedded=(style&!(WS_POPUP|WS_CAPTION|WS_THICKFRAME|WS_SYSMENU|WS_MINIMIZEBOX|WS_MAXIMIZEBOX))|WS_CHILD;
            if style!=embedded{SetWindowLongW(child,GWL_STYLE,embedded as i32);}
            if GetParent(child) as usize!=panel{SetParent(child,panel as HWND);}
            if GetParent(child) as usize!=panel||GetWindowLongW(child,GWL_STYLE) as u32&WS_CHILD==0{return Err(PLAYER)}
        }
        Ok(true)
    }

    struct Player {child:Child,_tree:process_tree::ProcessTree,pid:u32,panel:Panel,hwnd:usize}
    impl Player{
        fn launch(path:&Path,panel:Panel,b:Bounds)->Result<Self,String>{
            let mut cmd=command(path,panel.hwnd,client(panel.owner,b)?)?;
            let (child,tree)=process_tree::spawn(&mut cmd)?;
            let pid=child.id().ok_or(PLAYER)?;
            Ok(Self{child,_tree:tree,pid,panel,hwnd:0})
        }
        fn attached(&self)->bool{
            self.panel.valid()&&owned(self.hwnd,self.pid)&&unsafe{GetParent(self.hwnd as HWND)} as usize==self.panel.hwnd
        }
        fn alive(&mut self)->bool{
            matches!(self.child.try_wait(),Ok(None))&&self.panel.valid()&&(self.hwnd==0||self.attached())
        }
        fn show(&self,bounds:Option<Bounds>)->Result<(),&'static str>{
            if !self.attached(){return Err(PLAYER)}
            // SAFETY: handles remain associated with this player's process
            // and our child panel. Neither operation activates a window.
            unsafe{
                let panel=self.panel.hwnd as HWND;
                let Some(b)=bounds else{ShowWindowAsync(panel,SW_HIDE);return Ok(())};
                let (x,y,w,h)=client(self.panel.owner,b)?;
                let flags=SWP_ASYNCWINDOWPOS|SWP_NOACTIVATE|SWP_SHOWWINDOW;
                if SetWindowPos(self.hwnd as HWND,HWND_TOP,0,0,w,h,flags|SWP_FRAMECHANGED)==0||
                    SetWindowPos(panel,HWND_TOP,x,y,w,h,flags)==0{return Err(PLAYER)}
            }
            Ok(())
        }
        async fn stop(mut self){
            if self.attached(){
                let _=self.show(None);
                // SAFETY: give the owned player a chance to save and exit.
                unsafe{PostMessageW(self.hwnd as HWND,WM_CLOSE,0,0);}
                let _=tokio::time::timeout(Duration::from_millis(850),self.child.wait()).await;
            }
            // Dropping the job closes only Studio's process tree.
        }
    }

    struct Active {
        project:i64,key:String,expected:String,build:Option<String>,
        bounds:Option<Bounds>,player:Option<Player>,
    }
    impl Active{
        fn matches(&self,id:i64,key:&str)->bool{self.project==id&&self.key==key}
        fn status(&self)->&'static str{
            if self.player.as_ref().is_none_or(|p|p.hwnd==0){"starting"}
            else if self.bounds.is_some(){"playing"}else{"hidden"}
        }
    }
    #[derive(Default)]
    pub(super) struct Slot{live:Option<Active>,cancelled:VecDeque<(i64,String)>}
    impl Slot{
        fn remember(&mut self,id:i64,key:String){
            if self.cancelled.len()>=32{self.cancelled.pop_front();}
            self.cancelled.push_back((id,key));
        }
        pub(super) fn clear(&mut self){
            if let Some(old)=self.live.take(){self.remember(old.project,old.key);}
        }
        fn current(&mut self,id:i64,key:&str)->Option<&mut Active>{
            self.live.as_mut().filter(|s|s.matches(id,key))
        }
    }
    impl Embedded{
        fn slot(&self)->Result<std::sync::MutexGuard<'_,Slot>,String>{self.0.lock().map_err(|_|MAIN.into())}
    }

    async fn launch(window:&tauri::WebviewWindow,store:&Store,checks:&Running,state:&Embedded,id:i64,key:&str,
        expected:String,build:Option<String>,bounds:Bounds)->Result<&'static str,String>{
        let root=PathBuf::from(store.project(id)?.path);
        let guard=checks.reserve(&root)?;
        let path=tokio::task::spawn_blocking(move||export(&root,&expected,build.as_deref())).await.map_err(|_|CHANGED)??;
        if state.slot()?.current(id,key).is_none(){return Ok("stopped")}
        let owner=window.hwnd().map_err(|_|MAIN)?.0 as usize;
        let (tx,rx)=tokio::sync::oneshot::channel();
        window.run_on_main_thread(move||{let _=tx.send(Panel::new(owner,bounds));}).map_err(|_|MAIN)?;
        let panel=rx.await.map_err(|_|MAIN)??;
        {
            let mut slot=state.slot()?;
            let Some(s)=slot.current(id,key)else{return Ok("stopped")};
            if !panel.valid()||Path::new(&store.project(id)?.path).canonicalize().ok().as_deref()!=Some(guard.path()){
                return Err(CHANGED.into())
            }
            s.player=Some(Player::launch(&path,panel,bounds)?);
        }
        drop(guard);
        let started=Instant::now();
        loop{
            let (pid,panel)={
                let mut slot=state.slot()?;
                let Some(s)=slot.current(id,key)else{return Ok("stopped")};
                let p=s.player.as_mut().ok_or(CLOSED)?;
                if !p.alive(){return Err(CLOSED.into())}
                (p.pid,p.panel.hwnd)
            };
            let hwnd=locate(pid,panel);
            if hwnd!=0&&adopt(hwnd,pid,panel)?{
                let mut slot=state.slot()?;
                let Some(s)=slot.current(id,key)else{return Ok("stopped")};
                let p=s.player.as_mut().ok_or(CLOSED)?;
                p.hwnd=hwnd;
                p.show(s.bounds)?;
                return Ok(s.status())
            }
            if started.elapsed()>=Duration::from_secs(30){return Err("Unity did not provide a playable window within 30 seconds. Check the desktop export.".into())}
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub(super) async fn handle(window:&tauri::WebviewWindow,store:&Store,checks:&Running,state:&Embedded,id:i64,key:String,
        action:Action,expected:Option<String>,build:Option<String>,bounds:Option<Bounds>)->Result<&'static str,String>{
        if !(8..=80).contains(&key.len())||!key.bytes().all(|c|c.is_ascii_alphanumeric()||c==b'-'){
            return Err("Start a new play session.".into())
        }
        if action==Action::Stop{
            let game={
                let mut slot=state.slot()?;
                let game=if slot.current(id,&key).is_some(){slot.live.take().and_then(|s|s.player)}else{None};
                slot.remember(id,key);
                game
            };
            if let Some(p)=game{p.stop().await}
            return Ok("stopped")
        }
        if action==Action::Start{
            let bounds=bounds.ok_or(AREA)?;
            let expected=expected.filter(|s|!s.is_empty()&&s.len()<4096).ok_or(CHANGED)?;
            {
                let mut slot=state.slot()?;
                if slot.cancelled.iter().any(|(project,session)|*project==id&&session==&key){return Ok("stopped")}
                if let Some(s)=&mut slot.live{
                    if s.player.as_mut().is_some_and(|p|!p.alive()){slot.clear()}
                    else if s.matches(id,&key)&&s.expected==expected&&s.build==build{return Ok(s.status())}
                    else{return Err(BUSY.into())}
                }
                slot.live=Some(Active{project:id,key:key.clone(),expected:expected.clone(),build:build.clone(),bounds:Some(bounds),player:None});
            }
            let result=launch(window,store,checks,state,id,&key,expected,build,bounds).await;
            if result.is_err(){
                let mut slot=state.slot()?;
                if slot.current(id,&key).is_some(){slot.clear()}
            }
            return result
        }
        let mut slot=state.slot()?;
        let Some(s)=slot.current(id,&key)else{return Ok("stopped")};
        if s.player.as_mut().is_some_and(|p|!p.alive()){slot.clear();return Ok("stopped")}
        if matches!(action,Action::Resize|Action::Hide){
            s.bounds=if action==Action::Resize{Some(bounds.ok_or(AREA)?)}else{None};
            if let Some(p)=s.player.as_ref().filter(|p|p.hwnd!=0){p.show(s.bounds)?}
        }
        if action==Action::Focus&&s.bounds.is_some(){
            if let Some(p)=s.player.as_ref().filter(|p|p.hwnd!=0){
                let (host,panel,hwnd,pid)=(p.panel.owner,p.panel.hwnd,p.hwnd,p.pid);
                window.run_on_main_thread(move||unsafe{
                    // Only focus a visible, attached game on explicit user
                    // action and never steal focus from another application.
                    if GetForegroundWindow() as usize==host&&owned(hwnd,pid)&&IsWindowVisible(hwnd as HWND)!=0&&
                        GetParent(hwnd as HWND) as usize==panel&&GetParent(panel as HWND) as usize==host{
                        SetFocus(hwnd as HWND);
                    }
                }).map_err(|_|MAIN)?;
            }
        }
        Ok(s.status())
    }

    #[cfg(test)]
    mod tests{
        use super::*;
        use std::{env,fs,sync::mpsc,thread};

        fn bounds()->Bounds{Bounds{x:40.,y:48.,width:640.,height:360.,scale:1.}}

        #[test]
        fn css_pixels_are_scaled_and_intersect_the_client_area(){
            let b=Bounds{scale:1.25,..bounds()};
            assert_eq!(clip(b,1920,1080),Ok((50,60,800,450)));
            assert_eq!(clip(b,640,480),Ok((50,60,590,420)));
            assert_eq!(clip(Bounds{x:-20.,..b},640,480),Ok((0,60,640,420)));
            for b in [Bounds{scale:f64::NAN,..b},Bounds{width:-2.,..b},Bounds{x:2000.,..b}]{
                assert!(clip(b,1280,720).is_err());
            }
        }

        #[test]
        fn player_arguments_are_fixed_and_no_shell_or_batch_replay_is_used(){
            let exe=Path::new("Builds/Windows/Tiny Game.exe");
            let cmd=command(exe,192837,(8,9,640,360)).unwrap();
            let args=cmd.as_std().get_args().map(|s|s.to_str().unwrap()).collect::<Vec<_>>();
            assert_eq!(cmd.as_std().get_program(),exe);
            assert_eq!(args,["-parentHWND","192837","delayed","-screen-fullscreen","0",
                "-screen-width","640","-screen-height","360"]);
        }

        #[test]
        fn stale_commands_cannot_control_another_project_or_session(){
            let mut state=Slot::default();
            state.live=Some(Active{project:9,key:"current-key".into(),expected:"Builds/Game.exe".into(),
                build:None,bounds:Some(bounds()),player:None});
            assert!(state.current(9,"previous-key").is_none());
            assert!(state.current(8,"current-key").is_none());
            assert_eq!(state.current(9,"current-key").unwrap().status(),"starting");
            state.clear();
            assert!(state.live.is_none());
            assert_eq!(state.cancelled.back(),Some(&(9,"current-key".to_owned())));
        }

        struct Fixture(PathBuf);
        impl Fixture {
            fn fresh()->Self {
                let path=env::temp_dir().join(format!("ugds-embedded-{:016x}",getrandom::u64().unwrap()));
                fs::create_dir(&path).unwrap();
                Self(path)
            }
        }
        impl Drop for Fixture {
            fn drop(&mut self){
                if !self.0.join("Temp/UnityLockfile").try_exists().unwrap_or(true)&&play::real_folder(&self.0)&&
                    self.0.canonicalize().ok().and_then(|p|p.parent().map(Path::to_owned))==env::temp_dir().canonicalize().ok(){
                    let _=fs::remove_dir_all(&self.0);
                }
            }
        }

        #[test]
        fn only_real_discovered_windows_exports_can_be_played(){
            let fixture=Fixture::fresh();
            let root=&fixture.0;
            let output=root.join("Builds/Tiny_Data");
            fs::create_dir_all(&output).unwrap();
            fs::write(output.join("globalgamemanagers"),"x").unwrap();
            fs::write(root.join("Builds/UnityPlayer.dll"),"x").unwrap();
            fs::write(root.join("Builds/Tiny.exe"),"NOT AN EXE").unwrap();
            assert!(export(root,"Builds/Tiny.exe",None).is_err());
            assert!(export(root,"../Other.exe",None).is_err());
            assert!(export(root,"Builds/Tiny.exe",Some("incorrect")).is_err());
        }

        // Create a genuinely hidden native host with its own message loop.
        // Neither parent is ever brought to the desktop or given focus.
        fn hidden_host()->(Panel,mpsc::Sender<()>,thread::JoinHandle<()>){
            let (send,receive)=mpsc::sync_channel(1);
            let (shutdown,stop)=mpsc::channel();
            let thread=thread::spawn(move||unsafe{
                let host=CreateWindowExW(0,CLASS.as_ptr(),std::ptr::null(),WS_POPUP|WS_CLIPCHILDREN,
                    0,0,1024,768,null_mut(),null_mut(),null_mut(),std::ptr::null());
                assert!(!host.is_null()&&IsWindowVisible(host)==0);
                send.send(Panel::new(host as usize,bounds()).unwrap()).unwrap();
                while matches!(stop.try_recv(),Err(mpsc::TryRecvError::Empty)){
                    let mut msg=MSG::default();
                    while PeekMessageW(&mut msg,null_mut(),0,0,PM_REMOVE)!=0{DispatchMessageW(&msg);}
                    thread::sleep(Duration::from_millis(5));
                }
                DestroyWindow(host);
            });
            (receive.recv_timeout(Duration::from_secs(5)).unwrap(),shutdown,thread)
        }

        #[tokio::test]
        #[ignore="Builds a disposable Unity fixture and embeds it in a hidden local host. Set ULTRA_UNITY_TEST_VERSION."]
        async fn disposable_embedded_unity_player(){
            let fixture=Fixture::fresh();
            let root=&fixture.0;
            let version=env::var("ULTRA_UNITY_TEST_VERSION").unwrap();
            for dir in ["Assets/UltraStudio","Packages","ProjectSettings"]{fs::create_dir_all(root.join(dir)).unwrap();}
            fs::write(root.join("ProjectSettings/ProjectVersion.txt"),format!("m_EditorVersion: {version}\n")).unwrap();
            fs::write(root.join("Packages/manifest.json"),serde_json::json!({"dependencies":{
                "com.unity.modules.imageconversion":"1.0.0","com.unity.modules.jsonserialize":"1.0.0","com.unity.modules.physics":"1.0.0"
            }}).to_string()).unwrap();
            fs::write(root.join("Assets/UltraStudio/UltraReplay.cs"),include_str!("../verify/UltraReplay.cs")).unwrap();
            let mut build=Command::new(crate::verify::unity(root).unwrap());
            spawn::hide_window_async(&mut build).current_dir(root)
                .args(["-batchmode","-nographics","-quit","-projectPath"]).arg(root)
                .args(["-executeMethod","UltraReplay.Export","-logFile","-"])
                .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
            let (mut child,tree)=process_tree::spawn(&mut build).unwrap();
            assert!(tokio::time::timeout(Duration::from_secs(360),child.wait()).await.unwrap().unwrap().success());
            drop(tree);
            let path=export(root,"Builds/StudioReplay/Course.exe",None).unwrap();
            assert!(export(root,"Builds/StudioReplay/Other.exe",None).is_err());
            let (panel,stop,thread)=hidden_host();
            let mut player=Player::launch(&path,panel,bounds()).unwrap();
            let start=Instant::now();
            loop{
                assert!(player.alive());
                let hwnd=locate(player.pid,player.panel.hwnd);
                if hwnd!=0&&adopt(hwnd,player.pid,player.panel.hwnd).unwrap(){player.hwnd=hwnd;break}
                assert!(start.elapsed()<Duration::from_secs(30),"No ready Unity window, last HWND {hwnd}");
                tokio::time::sleep(Duration::from_millis(25)).await;
            }
            assert!(player.attached());
            println!("Ready in {} ms",start.elapsed().as_millis());
            for b in [Some(bounds()),None,Some(Bounds{scale:1.25,..bounds()})]{
                player.show(b).unwrap();
                let mut actual=RECT::default();
                let wait=Instant::now();
                loop {
                    assert!(player.alive());
                    unsafe{
                        assert_eq!(IsWindowVisible(player.hwnd as HWND),0);
                        assert_ne!(GetClientRect(player.hwnd as HWND,&mut actual),0);
                        let shown=GetWindowLongW(player.panel.hwnd as HWND,GWL_STYLE) as u32&WS_VISIBLE!=0;
                        if b.is_some()==shown&&b.is_none_or(|b|{
                            let (_,_,w,h)=client(player.panel.owner,b).unwrap();
                            actual.right==w&&actual.bottom==h
                        }){break}
                    }
                    assert!(wait.elapsed()<Duration::from_secs(5),"Unexpected {}x{} for {b:?}",actual.right,actual.bottom);
                    tokio::time::sleep(Duration::from_millis(30)).await;
                }
                println!("Hidden host verified {b:?}");
            }
            let hwnd=player.hwnd;
            let pid=player.pid;
            player.stop().await;
            for _ in 0..100 {
                if !owned(hwnd,pid){break}
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
            assert!(!owned(hwnd,pid));
            stop.send(()).unwrap();
            thread.join().unwrap();
        }
    }
}
