import {useLayoutEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {call} from './game';
import {Icon,ICONS} from './kit';
import type {PackageTarget} from './unrealPackage';
import './unityPlayer.css';

type Session={projectId:number;session:string;target:PackageTarget};
type Props={projectId:number;target:PackageTarget;disabled?:boolean;className?:string;title?:string};
type Action='start'|'resize'|'hide'|'status'|'focus'|'stop';
type State='starting'|'playing'|'hidden'|'stopped';
type Bounds={x:number;y:number;width:number;height:number;scale:number};

export function canEmbedUnity(target?:PackageTarget|null){
  return window.__STUDIO_OS__==='windows'&&!!window.__TAURI__?.core?.invoke&&!window.__TAURI__.preview&&
    target?.kind==='Windows'&&/\.exe$/i.test(target.path);
}

// The caller supplies the native Unity candidate from Studio's project scan.
// Only an explicit click creates a session. Keep that exact player selected
// while focus changes and background scans refresh the launcher's props.
export function UnityPlayer(props:Props){
  return canEmbedUnity(props.target)?<Launcher key={props.projectId} {...props}/>:null;
}

function Launcher({projectId,target,disabled,className='',title}:Props){
  const [active,select]=useState<Session>();
  function play(candidate:PackageTarget){
    if(canEmbedUnity(candidate))select({projectId,session:crypto.randomUUID(),target:candidate});
  }
  return <>
    <button type="button" className={'deck-btn unity-embed-launch '+className}
      aria-haspopup="dialog" disabled={disabled||!!active} title={title??'Run this Unity build inside Studio · '+target.path} onClick={()=>play(target)}>
      <Icon size={15} d="M6 4l13 8-13 8z"/><span>Play in Studio</span>
    </button>
    {active&&createPortal(
      <PlayerWindow key={active.session} run={active} close={()=>select(undefined)} retry={()=>play(active.target)}/>,document.body)}
  </>;
}

// A native child window paints over the WebView, even above HTML dialogs.
// Never show it when the surface is clipped, hidden or behind another modal.
function viewport(surface:HTMLElement):Bounds|undefined{
  if(document.hidden)return;
  const {x,y,width,height}=surface.getBoundingClientRect();
  if(x<0||y<0||width<1||height<1||x+width>innerWidth||y+height>innerHeight)return;
  if(!surface.contains(document.elementFromPoint(x+width/2,y+height/2)))return;
  return {x,y,width,height,scale:window.devicePixelRatio||1};
}

function PlayerWindow({run,close,retry}:{run:Session;close:()=>void;retry:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null),surface=useRef<HTMLDivElement>(null);
  const controls=useRef<{stop:()=>void;focus:()=>void}>();
  const [state,setState]=useState<State|'stopping'|'error'>('starting');
  const [error,warn]=useState('');
  const [size,setSize]=useState('');
  const {projectId,session,target}=run;
  const name=target.path.split(/[\\/]/).pop()!.replace(/\.exe$/i,'');

  useLayoutEffect(()=>{
    const modal=dialog.current!,screen=surface.current!;
    modal.showModal();
    let live=true,launched=false,finished=false,stopping=false,busy=false,queued=false,check=false;
    let starting=false,frame=0,last='';
    function send(action:Action,bounds?:Bounds){
      return call<State>('unity_embed',{projectId,session,action,...(bounds&&{bounds}),
        ...(action==='start'&&{expected:target.path,...(target.build_id&&{buildId:target.build_id})})});
    }
    function stop(message=''){
      if(stopping||!live)return;
      if(finished||!launched){close();return}
      stopping=true;
      setState('stopping');
      void send('stop').then(()=>{
        finished=true;
        if(!live)return;
        if(message){warn(message);setState('error')}
        else close();
      }).catch(e=>{
        if(!live)return;
        warn('Could not stop the player. '+String(e).replace(/^Error: /,''));
        setState('error');
      }).finally(()=>{stopping=false});
    }
    // Collapse resize bursts to the latest bounds. Closing always goes straight
    // to the host, including while it is still starting the Unity process.
    function schedule(){
      if(!live||finished||stopping)return;
      if(busy){queued=true;return}
      if(document.hidden){
        cancelAnimationFrame(frame);frame=0;
        void sync();
      }else if(!frame)frame=requestAnimationFrame(()=>{frame=0;void sync()});
    }
    async function sync(){
      if(!live||finished||stopping)return;
      const bounds=viewport(screen),next=bounds?JSON.stringify(bounds):'';
      let action:Action;
      if(!bounds&&last)action='hide';
      else if(!bounds)return;
      else if(!launched)action='start';
      else if(next!==last)action='resize';
      else if(check&&!starting)action='status';
      else return;
      // The host records bounds immediately but the launch reply waits for
      // graphics initialization. Keep updating the reserved native surface
      // while that reply is pending, especially if a second modal opens.
      if(action==='start'){starting=true;launched=true;last=next}
      else busy=true;
      check=false;
      try{
        const result=await send(action,action==='start'||action==='resize'?bounds:undefined);
        if(!live||finished||stopping)return;
        if(action==='start'&&(busy||last!==next)){queued=true;check=true;return}
        if(result==='stopped')finished=true;
        last=result==='hidden'?'':next;
        setState(result);
        if(bounds)setSize(Math.round(bounds.width*bounds.scale)+' × '+Math.round(bounds.height*bounds.scale));
      }catch(e){
        if(live&&!finished&&!stopping)stop(String(e).replace(/^Error: /,'')||'Could not open this build.');
      }finally{
        if(action==='start')starting=false;
        else busy=false;
        if(queued){queued=false;schedule()}
      }
    }
    controls.current={stop,focus:()=>{
      if(!live||finished||stopping||!viewport(screen))return;
      void send('focus').catch(e=>{if(live&&!finished&&!stopping)warn(String(e).replace(/^Error: /,''))});
    }};
    const resize=new ResizeObserver(schedule);
    resize.observe(screen);
    const layers=new MutationObserver(schedule);
    layers.observe(document.body,{subtree:true,attributes:true,attributeFilter:['open']});
    document.addEventListener('visibilitychange',schedule);
    window.addEventListener('resize',schedule);
    // Foreground changes may be from the child itself. Avoid hiding it on
    // WebView blur. Periodically check for exits and monitor DPI changes.
    const timer=window.setInterval(()=>{check=true;schedule()},1000);
    schedule();
    return ()=>{
      live=false;
      window.clearInterval(timer);
      cancelAnimationFrame(frame);
      resize.disconnect();layers.disconnect();
      document.removeEventListener('visibilitychange',schedule);
      window.removeEventListener('resize',schedule);
      if(launched&&!finished&&!stopping)void send('stop').catch(()=>{});
      modal.close();
    };
  },[run]);

  const ended=state==='stopped'||state==='error';
  const playing=state==='playing';
  const label={starting:'Opening game',playing:'Playing',hidden:'Game hidden',stopping:'Stopping game',stopped:'Game closed',error:'Player unavailable'}[state];
  return <dialog className="unity-player" aria-label="Unity player" data-state={state} ref={dialog}
    onCancel={e=>{e.preventDefault();controls.current?.stop()}}
    onClose={e=>{if(!e.currentTarget.open)controls.current?.stop()}}>
    <header>
      <div className="unity-player-mark"><Icon size={22} d="M3 4h18v13H3zM9 21h6M12 17v4M10 8l4 2.5-4 2.5z"/></div>
      <strong title={target.path}>{name}</strong>
      <span role="status" className="unity-player-state">{label}</span>
      {playing&&<button type="button" className="deck-btn unity-player-focus" onClick={()=>controls.current?.focus()}>
        <Icon size={15} d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M9 9h6v6H9z"/>Focus game</button>}
      <button type="button" className="deck-btn unity-player-stop" aria-label={ended?'Close player':'Stop game'}
        disabled={state==='stopping'} onClick={()=>controls.current?.stop()}>
        <Icon size={15} d={ended?ICONS.x:'M5 5h14v14H5z'}/>{ended?'Close':'Stop game'}
      </button>
    </header>
    <div className="unity-player-screen" ref={surface}>
      {!playing&&<div className="unity-player-message">
        {!ended&&<i aria-hidden="true"/>}
        <strong>{label}</strong>
        {ended&&error&&<p role="alert">{error}</p>}
        {ended&&<button type="button" className="deck-btn" onClick={retry}><Icon d={ICONS.refresh}/>{error?'Retry':'Play again'}</button>}
      </div>}
    </div>
    <footer>
      <span>Unity · Windows</span>
      {playing&&<span>{size}</span>}
      <span title={target.path}>{playing?error||'Click the game to play. Stop game returns you to Studio.':target.path}</span>
    </footer>
  </dialog>;
}
