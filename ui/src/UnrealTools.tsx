import {useState} from 'react';
import {call} from './game';
import {editorBlockReason} from './enginePolicy';
import './unreal.css';

type Status={project:string;version:string;editor?:string;active?:number;connection?:{
  verified:boolean;browser:boolean;engine:string;playing:boolean|null;level?:string;version:string;port:number;tools:string[];toolsets:string[]}};
type Props={projectId:number;automatic:boolean;disabled:boolean;onBusy:(value:boolean)=>void};
export function UnrealTools({projectId,automatic,disabled,onBusy}:Props){
  const [state,set]=useState<Status>();
  const [port,change]=useState('8000'),[error,fail]=useState(''),[busy,work]=useState(false);
  const [filter,search]=useState('');
  async function run(action:'status'|'probe'|'connect'|'disconnect'){
    if(busy||disabled)return;
    onBusy(true);work(true);fail('');
    try{
      const next=await call<Status>('unreal_status',{projectId,action,port:action==='disconnect'||action==='status'?8000:Number(port)});
      set(next);
      if(action==='status'||action==='disconnect')change(String(next.active??8000));
    }
    catch(e){fail(String(e));set(s=>s&&{...s,connection:undefined})}
    finally{work(false);onBusy(false)}
  }
  const catalog=state?.connection?.port===Number(port)?state.connection:undefined;
  const blocked=catalog&&editorBlockReason(catalog);
  const names=catalog?[...catalog.toolsets,...catalog.tools]:[];
  return <details className="ue-tools" onToggle={e=>{if(e.currentTarget.open&&!state)void run('status')}}>
    <summary>{state?.active?'Preferred MCP port · '+state.active:'Connect an open editor'}</summary>
    <div>
      {state&&<><b>{state.project}{state.version?' · UE '+state.version:''}</b>
        <small title={state.editor}>{state.editor?'Matching editor located':'Editor executable not found. For custom installs set ULTRA_UNREAL_EDITOR and restart Studio.'}</small></>}
      <small>{automatic?'Optional. Choose a custom port for your own editor.':'Open this project in Unreal Editor with Unreal MCP and the required toolsets enabled.'}</small>
      <label>127.0.0.1 <input aria-label="Unreal MCP port" type="number" value={port} min="1024" max="65535" disabled={disabled||busy||!state} onChange={e=>{change(e.target.value);fail('')}}/> /mcp</label>
      <button className="deck-btn" disabled={disabled||busy||!Number.isInteger(+port)||+port<1024||+port>65535} onClick={()=>run(state?'probe':'status')}>{busy?'Checking editor…':state?'Check tools':'Check project'}</button>
      {catalog&&<>
        <b>UE {catalog.engine} {catalog.playing===true?'· Playing in Editor':catalog.playing===false?'· Idle':''}</b>
        {catalog.level&&<small>Active level · {catalog.level}</small>}
        <small>{blocked||'Project folder matched.'}</small>
        <b>{catalog.tools.length} tools · {catalog.toolsets.length} named toolsets</b>
        <input type="search" aria-label="Search Unreal tools" placeholder="Filter editor tools" value={filter} onChange={e=>search(e.target.value)}/>
        <div className="ue-catalog">{names.filter(s=>s.toLowerCase().includes(filter.toLowerCase())).map((s,i)=><code key={i}>{s}</code>)}</div>
        {!blocked&&state?.active!==catalog.port&&<>
          <small>Allow new project writers with HTTP MCP support to edit this local project this session. Isolated checkouts and read-only agents use files.</small>
          <button className="launch" disabled={disabled||busy} onClick={()=>run('connect')}>Enable for this project</button>
        </>}
      </>}
      {state?.active&&<><button className="deck-btn" disabled={disabled||busy} onClick={()=>run('disconnect')}>{automatic?'Return to automatic discovery':'Disable for new sessions'}</button>
        <small>Existing sessions keep their connection until they end. Studio checks the editor again for each new writer.</small></>}
      {error&&<small role="alert">{error}</small>}
    </div>
  </details>;
}
