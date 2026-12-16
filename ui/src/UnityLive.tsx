import {useCallback,useEffect,useRef,useState} from 'react';
import {call,type GameIndex} from './game';
import type {PackageTarget} from './unrealPackage';
import {UnityPlayer} from './UnityPlayer';
import './unity-live.css';

type Options={
  projectId?:number|null;game?:GameIndex|null;
  onStart:()=>void;onFrame:(canvas:HTMLCanvasElement|null)=>void;
};
type Live={projectId:number;ticket:string;url:string};
const exportNote='For live effects, make an uncompressed Unity Web build in Builds/Web. Reuse that build as you edit the look.';
const target=(projectId:number,engine:string)=>call<PackageTarget|null>('latest_build',{projectId,engine});
const end=({projectId,ticket}:Live)=>call('stop_unity_web',{projectId,ticket}).catch(()=>{});

// The sandbox receives real keyboard and pointer input. Only ImageBitmap
// transfers are consumed in Studio. Never route a game message to native IPC.
export function useUnityLive({projectId,game,onStart,onFrame}:Options){
  const enabled=!!projectId&&['Unity','Unity Web'].includes(game?.profile.engine??'')&&!window.__TAURI__?.preview;
  const [native,setNative]=useState<PackageTarget>();
  const [web,setWeb]=useState<PackageTarget>();
  const [status,note]=useState(''),[pending,wait]=useState(false);
  const [live,show]=useState<Live>();
  const [ready,paint]=useState(false);
  const [hint,explain]=useState(false);
  const owned=useRef<Live>(),channel=useRef<MessagePort>(),loading=useRef(false);
  const generation=useRef(0),surfaceRef=useRef<HTMLDivElement>(null);
  const output=useRef<HTMLCanvasElement>();
  const render=useRef(onFrame);render.current=onFrame;
  const active=!!live&&live.projectId===projectId&&enabled;
  function release(){
    generation.current++;
    channel.current?.close();channel.current=undefined;
    if(owned.current)void end(owned.current);
    owned.current=undefined;loading.current=false;output.current=undefined;
  }
  const stop=useCallback(()=>{
    const started=!!owned.current;
    release();
    show(undefined);paint(false);wait(false);note('');explain(false);
    if(started)render.current(null);
  },[]);
  useEffect(()=>{
    const request=generation.current;
    show(undefined);paint(false);wait(false);note('');explain(false);setNative(undefined);setWeb(undefined);
    if(!enabled||!projectId)return;
    // Discovery is metadata only. Launching always requires an explicit click.
    void target(projectId,'Unity Web').then(t=>{
      if(generation.current===request&&t?.kind==='Browser'&&/^Builds\//i.test(t.path))setWeb(t);
    }).catch(()=>{});
    if(window.__STUDIO_OS__==='windows')void target(projectId,'Unity').then(t=>{
      if(generation.current===request&&t?.kind==='Windows')setNative(t);
    }).catch(()=>{});
    return ()=>{const playing=!!owned.current;release();if(playing)render.current(null)};
  },[projectId,enabled]);
  async function start(){
    if(!enabled||loading.current||owned.current||!projectId)return;
    loading.current=true;wait(true);note('');explain(false);
    const request=++generation.current;
    const session={projectId,ticket:crypto.randomUUID(),url:''};
    try{
      const build=web??await target(projectId,'Unity Web');
      if(request!==generation.current)return;
      if(!build||build.kind!=='Browser'||!/^Builds\//i.test(build.path)){
        explain(true);return;
      }
      const url=await call<string>('start_unity_web',{projectId,expected:build.path,ticket:session.ticket});
      if(request!==generation.current){void end(session);return}
      const address=new URL(url);
      if(address.protocol!=='http:'||address.hostname!=='127.0.0.1'||!address.port||
        address.username||address.password||address.search||address.hash)throw Error();
      session.url=address.href;
      owned.current=session;
      onStart();
      paint(false);show(session);
    }catch{
      void end(session);
      if(request===generation.current){
        owned.current=undefined;setWeb(undefined);
        note('Couldn’t open the Unity Web build. Check the export and try again.');
      }
    }finally{if(request===generation.current){loading.current=false;wait(false)}}
  }
  function attach(frame:HTMLIFrameElement){
    if(!frame.contentWindow||!live||owned.current!==live)return;
    channel.current?.close();
    const {port1,port2}=new MessageChannel();
    channel.current=port1;
    let first=true;
    port1.onmessage=({data})=>{
      if(!(data instanceof ImageBitmap))return;
      try{
        if(owned.current!==live||channel.current!==port1||data.width<1||data.height<1||data.width>1280||data.height>720)return;
        if(!output.current){
          output.current=document.createElement('canvas');
          output.current.width=1280;output.current.height=720;
        }
        const canvas=output.current;
        const ctx=canvas.getContext('2d',{alpha:false});
        if(!ctx)return;
        ctx.drawImage(data,0,0,1280,720);
        render.current(canvas);
        if(first){first=false;paint(true);note('')}
      }catch{note('Live effects are unavailable. Stop and reopen the preview.')}
      finally{data.close();port1.postMessage(1)}
    };
    // Opaque sandbox origins require '*' for the initial transferable port.
    // No project identity, file names or other data travels through this call.
    frame.contentWindow.postMessage('studio-unity-video','*',[port2]);
  }
  useEffect(()=>{
    if(!active||ready)return;
    const timer=setTimeout(()=>note('Still waiting for Unity to render. Check the Web build if it stays blank.'),20000);
    return ()=>clearTimeout(timer);
  },[active,ready]);
  useEffect(()=>{
    const host=surfaceRef.current;
    if(!active||!host)return;
    const fit=()=>host.style.setProperty('--unity-scale',String(Math.min(host.clientWidth/1280,host.clientHeight/720)));
    const observer=new ResizeObserver(fit);
    observer.observe(host);fit();
    return ()=>observer.disconnect();
  },[active]);
  const controls=enabled&&<div className="unity-live">
    {active||pending?<button type="button" className="deck-btn unity-live-stop" onClick={stop}>Stop game</button>:
      <>
        {native&&!web&&<UnityPlayer projectId={projectId!} target={native}/>}
        <button type="button" className="deck-btn unity-live-start" onClick={start}
          title={web?'Play this Unity Web build with live effects · '+web.path:exportNote}>
          {native&&!web?'Live effects':'Play with effects'}
        </button>
      </>}
    {active&&<span className="unity-live-state" role="status">{ready?'Live · Click game to play':'Loading Unity…'}</span>}
    {(hint||status)&&<div className="unity-live-hint" role="status">
      <span>{status||exportNote}</span>
      <button type="button" onClick={()=>{note('');explain(false)}} aria-label="Dismiss game preview help">×</button>
    </div>}
  </div>;
  const surface=active&&live&&<div className="unity-live-surface" ref={surfaceRef} data-ready={ready}>
    <iframe title="Play Unity with effects" referrerPolicy="no-referrer" sandbox="allow-scripts allow-pointer-lock"
      src={live.url} onLoad={e=>attach(e.currentTarget)}/>
  </div>;
  return {active,pending,ready,controls,surface,stop};
}
