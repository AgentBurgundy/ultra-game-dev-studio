import {useCallback,useEffect,useRef,useState} from 'react';
import {call,type Draft} from './game';
import {managedEngine,policies,visualQA,nativeBuild,type Policy} from './enginePolicy';
import {UnrealTools} from './UnrealTools';
import {GodotPilot} from './GodotPilot';
import './unreal.css';

interface State{
  mode:Policy;
  editor?:{phase:string;detail:string;owned:boolean;port?:number|null}|null;
}
type Engine=NonNullable<ReturnType<typeof managedEngine>>;
const help:Record<Engine,Record<Policy,string>>={
  Unreal:{
    auto:'File tasks run in parallel. Live edits take turns in a verified open editor or one Studio starts in the background. Playtester runs Project automation.',
    headless:'Use files, commandlets and Project automation. Skip live editor access and rendering.',
    manual:'Share an open editor below to allow live edits. Studio skips automatic launches and checks.'
  },
  Unity:{
    auto:'EditMode and PlayMode run in the background. Compatible development builds can replay gameplay offscreen. Use Play to open a game window yourself.',
    headless:'Studio prepares missing project files and runs EditMode and PlayMode without graphics. Visual checks are off.',
    manual:'Studio skips automatic setup and tests. Run PlayMode from Playtests for checks that need graphics.'
  },
  Roblox:{
    auto:'Playtester builds Rojo projects locally. When available, Roblox Studio opens a temporary copy for a load check. A window may appear. Nothing is published.',
    headless:'Playtester can build projects with Rojo. Studio skips place launches and live connections.',
    manual:'Studio skips automatic checks. Choose individual checks in Playtests.'
  }
};

type Props={projectId:number;draft:(d:Draft)=>void;ask?:(text:string)=>void;onMode?:(mode?:Policy)=>void};
export function EngineControls({engine,...props}:Props&{engine:string}){
  if(engine==='Godot')return <GodotPilot key={props.projectId} projectId={props.projectId} ask={props.ask}/>;
  const target=managedEngine(engine);
  return target?<Controls key={props.projectId+'-'+target} engine={target} {...props}/>:null;
}

function Controls({projectId,engine,ask,draft,onMode}:Props&{engine:Engine}){
  const [status,setStatus]=useState<State>();
  const [error,fail]=useState(''),[pollError,setPollError]=useState('');
  const [busy,work]=useState(false);
  const [connecting,setConnecting]=useState(false);
  const version=useRef(0);
  const read=useCallback(async(action:Policy|'release'|'status')=>{
    const token=++version.current;
    if(action!=='status'){work(true);fail('')}
    try{
      const next=await call<State>('engine_control',{projectId,action});
      if(token===version.current){setStatus(next);setPollError('')}
    }catch(e){
      if(token===version.current)(action==='status'?setPollError:fail)(String(e));
    }finally{if(action!=='status')work(false)}
  },[projectId]);
  useEffect(()=>{
    if(busy)return;
    let stopped=false,timer:number|undefined;
    async function poll(){
      if(!document.hidden||engine!=='Unreal')await read('status');
      if(!stopped&&engine==='Unreal')timer=window.setTimeout(poll,4000);
    }
    void poll();
    return ()=>{stopped=true;window.clearTimeout(timer)};
  },[read,engine,busy]);
  const mode=busy||pollError?undefined:status?.mode;
  useEffect(()=>{onMode?.(mode)},[mode,onMode]);
  const info=status?.editor;
  const active=info&&info.phase!=='ready'&&engine==='Unreal';
  const issue=error||pollError;
  return <details className="ue-tools engine-controls" data-mode={status?.mode}>
    <summary>{engine} <span className="engine-mode">{busy?'Updating…':mode?policies[mode]:issue?'Settings unavailable':'Checking…'}</span>
      {active&&<small className="engine-phase" data-phase={info.phase} aria-live="polite">{info.detail}</small>}
    </summary>
    <div>
      {status&&<>
        <label>Engine control
          <select aria-label="Engine control" disabled={busy||connecting} value={status.mode} onChange={e=>void read(e.target.value as Policy)}>
            {Object.entries(policies).map(([value,label])=><option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <small>{help[engine][status.mode]}</small>
        {engine==='Unreal'&&<>
          {status.mode==='auto'&&<small>Studio asks its own editor to close after 90 seconds idle. Your editor stays open.</small>}
          {!!info?.port&&<small>{info.owned?'Studio session':'External session'} · Local port {info.port}</small>}
          {info?.owned&&['idle','retained','files'].includes(info.phase)&&
            <button className="deck-btn" disabled={busy||connecting} onClick={()=>void read('release')}>Close background editor</button>}
          {status.mode==='auto'&&<div className="engine-qa">
            <b>Visual QA</b>
            <small>The Playtester can capture the default map at startup without the HUD. This offscreen image shows framing and lighting. Gameplay needs a separate check. Find captures in Director → Playtests.</small>
            <button className="deck-btn" disabled={!mode} onClick={()=>draft(visualQA)}>Draft visual QA</button>
            {ask&&<button className="deck-btn" disabled={!mode} onClick={()=>ask(nativeBuild)}>Draft native build and QA</button>}
          </div>}
          {status.mode!=='headless'&&<UnrealTools key={status.mode} projectId={projectId} automatic={status.mode==='auto'} disabled={!mode} onBusy={setConnecting}/>}
        </>}
        <small>Saved for this project. Changes apply to new tasks. Use trusted projects only because checks can run game code.</small>
      </>}
      {issue&&<small role="alert">{issue}</small>}
      {issue&&<button className="deck-btn" disabled={busy} onClick={()=>{fail('');void read('status')}}>Refresh status</button>}
    </div>
  </details>;
}
