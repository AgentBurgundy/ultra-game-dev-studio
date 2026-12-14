import {useEffect,useState} from 'react';
import {call} from './game';
import './unreal.css';

type Status={project:string;version:string;editor?:string;active?:number;connection?:{
  verified:boolean;browser:boolean;engine:string;playing:boolean|null;level?:string;version:string;port:number;tools:string[];toolsets:string[]}};
export function UnrealTools({projectId,ask}:{projectId:number;ask?:(s:string)=>void}){
  const [state,set]=useState<Status>();
  const [port,change]=useState('8000'),[error,fail]=useState(''),[busy,work]=useState(false);
  const [filter,search]=useState('');
  useEffect(()=>{
    let live=true;
    call<Status>('unreal_status',{projectId,action:'status',port:8000}).then(r=>{
      if(live){set(r);change(String(r.active??8000))}
    }).catch(e=>{if(live)fail(String(e))});
    return ()=>{live=false};
  },[projectId]);
  async function run(action:string){
    work(true);fail('');
    try{set(await call<Status>('unreal_status',{projectId,action,port:action==='disconnect'?8000:Number(port)}))}
    catch(e){fail(String(e));set(s=>s&&{...s,connection:undefined})}
    finally{work(false)}
  }
  const catalog=state?.connection?.port===Number(port)?state.connection:undefined;
  const names=catalog?[...catalog.toolsets,...catalog.tools]:[];
  return <details className="ue-tools">
    <summary>Unreal {state?.version}　·　{state?.active?'MCP enabled on '+state.active:'Editor tools'}</summary>
    <div>
      {state&&<><b>{state.project}</b>
        <small title={state.editor}>{state.editor?'Matching editor located':'Editor executable not found. For custom installs set ULTRA_UNREAL_EDITOR and restart Studio.'}</small></>}
      <small>Open this project in Unreal Editor. Enable Unreal MCP and the toolsets you need. In 5.8 check Auto Start Server. In 5.9 it defaults to on.</small>
      <label>127.0.0.1 <input aria-label="Unreal MCP port" type="number" value={port} min="1024" max="65535" onChange={e=>change(e.target.value)}/> /mcp</label>
      <button className="deck-btn" disabled={!state||busy||!Number.isInteger(+port)||+port<1024||+port>65535} onClick={()=>run('probe')}>{busy?'Checking editor…':'Check tools'}</button>
      {catalog&&<>
        <b>UE {catalog.engine} {catalog.playing===true?'· Playing in Editor':catalog.playing===false?'· Idle':''}</b>
        {catalog.level&&<small>Active level · {catalog.level}</small>}
        <small>{catalog.browser?'Project browser open. Load this game and check again.':catalog.verified?'Project folder matched.':'The editor did not provide its folder. Verify this port belongs to '+state?.project+' before enabling.'}</small>
        <b>{catalog.tools.length} tools · {catalog.toolsets.length} named toolsets</b>
        <input type="search" aria-label="Search Unreal tools" placeholder="Filter editor tools" value={filter} onChange={e=>search(e.target.value)}/>
        <div className="ue-catalog">{names.filter(s=>s.toLowerCase().includes(filter.toLowerCase())).map((s,i)=><code key={i}>{s}</code>)}</div>
        {!catalog.browser&&state?.active!==catalog.port&&<>
          <small>Allow new project writers with HTTP MCP support to edit this local project this session. Isolated checkouts and read-only agents use files.</small>
          <button className="launch" disabled={busy} onClick={()=>run('connect')}>Enable for this project</button>
        </>}
      </>}
      {state?.active&&<><button className="deck-btn" disabled={busy} onClick={()=>run('disconnect')}>Disable for new sessions</button>
        <small>Existing sessions keep their connection until they end. Studio checks the editor again for each new writer.</small></>}
      {error&&<small role="alert">{error}</small>}
      {ask&&<button className="deck-btn" onClick={()=>ask('Build and package this Unreal project for the current desktop platform. Preserve the existing levels. Use the matching engine, run the Project automation tests, verify the cooked package and capture the actual playable level. Report the build path and anything untested. Do not publish.')}>Draft native build and QA</button>}
    </div>
  </details>;
}
