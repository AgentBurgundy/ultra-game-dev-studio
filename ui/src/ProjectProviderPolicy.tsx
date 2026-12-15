import {useEffect,useState} from 'react';
import {call} from './game';
import {projectAccess,updateProjectAccess,type Provider,type ProviderPolicy} from './modelRouting';
import {builtinNames} from './providerSetup';
import './project-provider-policy.css';

// Ignore slow reads that were issued before a save or an endpoint change.
const tickets=new Map<number,number>();
function next(id:number){
  const ticket=(tickets.get(id)??0)+1;
  tickets.set(id,ticket);
  return ticket;
}
async function load(id:number){
  const ticket=next(id);
  try{
    const saved=await call<ProviderPolicy>('project_provider_policy',{projectId:id});
    if(tickets.get(id)===ticket)updateProjectAccess(id,saved);
  }catch(e){
    // Keep the preview restrictive and explain how to retry. Never let a
    // stale failed request undo a later successful save.
    if(tickets.get(id)===ticket)updateProjectAccess(id,{allowed:[],endpoint:null,configured:null,loadError:String(e)});
  }
}
export function useProjectProviderPolicy(id:number|null,endpoint?:string){
  useEffect(()=>{
    if(id&&id>0)void load(id);
  },[id,endpoint]);
}

type Mode='any'|'local'|'list';
function mode(policy:ProviderPolicy):Mode{
  return policy.allowed===null?'any':policy.allowed.length===1&&policy.allowed[0]==='ollama'?'local':'list';
}
export function ProjectProviderPolicy({id,providers}:{id:number;providers:Provider[]}){
  const policy=projectAccess(id);
  const [draft,edit]=useState<{mode:Mode;allowed:string[]}>();
  const [busy,working]=useState(false);
  const [error,fail]=useState('');
  async function refresh(){
    fail('');working(true);
    try{await load(id);edit(undefined)}
    catch(e){fail(String(e))}
    finally{working(false)}
  }
  if(!policy||policy.loadError)return <p>{policy?.loadError?'Couldn’t check access. '+policy.loadError:'Checking project access…'}
    <button className="deck-btn" disabled={busy} onClick={refresh}>Reload access</button></p>;
  const current=draft?.mode??mode(policy);
  const selected=draft?.allowed??policy.allowed??providers.filter(p=>p.connected).map(p=>p.id);
  const allowed=current==='any'?null:current==='local'?['ollama']:selected;
  const server=policy.configured;
  const endpoint=allowed?.includes('ollama')?server:null;
  const changed=policy.allowed?.includes('ollama')&&server!==policy.endpoint;
  const valid=!allowed?.includes('ollama')||!!server;
  const dirty=JSON.stringify(allowed)!==JSON.stringify(policy.allowed)||endpoint!==policy.endpoint;
  const status=policy.allowed===null?'Any provider':policy.allowed.length===0?'All blocked':
    mode(policy)==='local'?'Ollama only':policy.allowed.length+' approved';
  async function save(){
    const ticket=next(id);
    working(true);fail('');
    try{
      const saved=await call<ProviderPolicy>('set_project_provider_policy',{projectId:id,allowed,endpoint});
      if(tickets.get(id)===ticket){updateProjectAccess(id,saved);edit(undefined)}
    }catch(e){fail(String(e))}
    finally{working(false)}
  }
  return <details className="project-provider">
    <summary>Project access <span>{changed?'Address changed':status}</span></summary>
    <p>Applies to future project prompts, including Director, retries, game pieces and Test lab. Active turns keep running.</p>
    <label>Allowed providers
      <select value={current} disabled={busy} onChange={e=>edit({mode:e.target.value as Mode,allowed:selected})}>
        <option value="any">Any provider</option>
        <option value="local">Ollama only</option>
        <option value="list">Choose providers</option>
      </select>
    </label>
    {current==='list'&&Object.entries(builtinNames).map(([key,name])=><label key={key} className="access-row">
      <input type="checkbox" disabled={busy} checked={selected.includes(key)} onChange={e=>edit({mode:'list',
        allowed:e.target.checked?[...selected,key]:selected.filter(a=>a!==key)})}/>
      {name}{!providers.some(p=>p.id===key&&p.connected)&&<small>Offline</small>}
    </label>)}
    {allowed?.includes('ollama')&&<>
      <p>Approve this exact server. Changing the address pauses Ollama requests until you approve again.</p>
      {changed&&<p role="alert">Previously approved · {policy.endpoint}</p>}
      <code>{server||'Configure an Ollama server in AI providers first.'}</code>
      <p>For local work, use a trusted local server and local models. Studio can’t control forwarding by servers, tools or adapters.</p>
    </>}
    {allowed?.length===0&&<p>No providers selected. All project prompts will be blocked.</p>}
    {error&&<p role="alert">{error}</p>}
    <div>
      <button className="deck-btn" disabled={!dirty||!valid||busy} onClick={save}>{busy?'Checking…':endpoint?'Approve & save':'Save access'}</button>
      <button className="deck-btn" disabled={busy} onClick={refresh}>Reload</button>
    </div>
  </details>;
}
