import {useEffect,useRef,useState} from 'react';
import type {AgentStatus,Project} from './types';
import {call,onboard,type GameIndex,type Draft} from './game';
import {folderKey,folderExample} from './platform';
import {Portrait} from './pixel';
import {fillDetails,getDetails} from './design';
import {importDetailsSpec} from './detailJobs';
import type {Spec} from './specialists';

export function ImportGame({agents,projects,director,done,close}:{agents:AgentStatus[];projects:Project[];director?:{provider:AgentStatus;model:string|null};done:(p:Project,draft?:Draft,issue?:string,profile?:Spec)=>void;close:()=>void}){
  const ref=useRef<HTMLDialogElement>(null);
  const [path,setPath]=useState('');
  const [name,setName]=useState('');
  const [game,setGame]=useState<GameIndex>();
  const [choice,setAgent]=useState<string>();
  const [acp,setAcp]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const existing=projects.find(p=>folderKey(p.path)===folderKey(path.trim()));
  const agent=choice??(director&&!existing?'director':'');
  useEffect(()=>{ref.current?.showModal()},[]);
  async function inspect(folder:string){
    if(!folder.trim())return;
    setBusy(true);setError('');setGame(undefined);setPath(folder);
    try{
      const result=await call<GameIndex>('inspect_game',{path:folder.trim()});
      setGame(result);setName(folder.trim().split(/[\\/]/).filter(Boolean).pop()?.slice(0,80)||'');
    }catch(e){setError(String(e))}finally{setBusy(false)}
  }
  async function browse(){
    setBusy(true);
    try{const chosen=await call<string|null>('pick_project_folder',{});if(chosen)await inspect(chosen)}
    catch(e){setError(String(e))}finally{setBusy(false)}
  }
  async function save(){
    if(!game||busy)return;
    if(agent==='director'&&!director){setError('Reconnect the Director or select Local scan only.');return}
    setBusy(true);setError('');
    try{
      const p=existing??await call<Project>('create_project',{name:name.trim(),path:path.trim(),createFolder:false});
      if(!existing){
        const current=getDetails(p.id);
        const platform=game.profile.engine==='Roblox'?'Roblox':['Unity Web','Browser','three.js'].includes(game.profile.engine)?'Web':undefined;
        try{fillDetails(p.id,{title:current.title||p.name,platform:current.platform||platform})}
        catch{done(p,undefined,'Project imported. Could not save game details.');return}
      }
      if(agent==='director'&&director){
        done(p,undefined,undefined,importDetailsSpec(p,game,director.provider.id,director.model));return;
      }
      if(agent==='imported'){
        try{
          const adapter=await call('choose_adapter',{projectId:p.id,remove:false,acp});
          if(!adapter){done(p);return}
        }catch(e){done(p,undefined,'Project imported. Agent registration failed. '+String(e));return}
      }
      done(p,agent?onboard(game,agent):undefined);
    }catch(e){setError(String(e));setBusy(false)}
  }
  return <dialog className="inspector" ref={ref} onCancel={e=>{e.preventDefault();if(!busy)close()}}>
    <div className="inspector-body brief-form import-form">
      <button className="deck-x" disabled={busy} onClick={close} aria-label="Close import">×</button>
      <div className="sheet-head"><Portrait role="import" size={46}/><div><small>Existing game</small><h2>Import project</h2></div></div>
      <p>Open a local folder in place. The scan runs locally and leaves the original files untouched.</p>
      <label>Project root<div className="pick-row"><input disabled={busy} value={path} placeholder={folderExample} onChange={e=>{setGame(undefined);setPath(e.target.value)}} onKeyDown={e=>{if(e.key==='Enter')void inspect(path)}}/>
        <button className="deck-btn" disabled={busy} onClick={browse}>Browse</button></div></label>
      {game&&<>
        <div className="import-stats"><strong>{game.profile.engine==='Auto'?'Unknown engine':game.profile.engine}</strong><span>{game.entries.length}{game.truncated?'+':''} files</span><span>{game.profile.checks.length} checks</span><span>{game.git?'Git root':'No Git root'}</span></div>
        <div className="markers">{game.profile.markers.slice(0,8).map(m=><code key={m}>{m}</code>)}</div>
        {existing?<p>Already added as {existing.name}. Open the existing workspace.</p>:<label>Project name<input value={name} maxLength={80} onChange={e=>setName(e.target.value)}/></label>}
        <label>Import agent<select value={agent} onChange={e=>setAgent(e.target.value)}>
          {director&&<option value="director">Director · Fill game details with {director.provider.name}</option>}
          <option value="">Local scan only</option>
          {agents.filter(a=>a.installed&&a.id!=='imported').map(a=><option key={a.id} value={a.id}>{a.name}</option>)}<option value="imported">Bring a local ACP agent…</option>
        </select></label>
        {agent==='imported'&&<><p>Choose a trusted local executable after import. It runs with your local permissions when launched. Cancel to keep the local map.</p><label>Startup<select onChange={e=>setAcp(e.target.value==='acp')}><option value="">Direct stdio</option><option value="acp">Pass acp argument</option></select></label></>}
        {!agent&&<p>Open in Director to polish gameplay, add a level or run a playtest. Agents start only when you send a request.</p>}
        {agent==='director'?<p>The Director will use {director?.provider.name} for one read-only project review. Project context goes to that provider. Your edits take priority.</p>:agent&&<p>Review the agent brief before launching. The brief requests a read-only audit.</p>}
      </>}
      {error&&<div className="deck-error">{error}</div>}
      <div className="deck-actions"><button className="deck-btn" disabled={busy} onClick={close}>Cancel</button>
        <button className="launch" disabled={busy||!path.trim()||!!game&&!existing&&!name.trim()} onClick={()=>game?save():inspect(path)}>{busy?'Working…':!game?'Scan folder':agent==='director'?'Import & fill details':agent?'Open & review brief':'Open in Director'}</button>
      </div>
    </div>
  </dialog>
}
