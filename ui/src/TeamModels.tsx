import {useState} from 'react';
import {ROLES} from './specialists';
import {chooseModel,denyReason,optionId,projectAccess,readRouting,savedSelection,writeRouting,type Provider,type Selection} from './modelRouting';
import {ProjectProviderPolicy} from './ProjectProviderPolicy';
import {isServer} from './providerSetup';
import {Portrait} from './pixel';
import {RoutineApproval,WorkerApprovalButton,useWorkerApprovals} from './WorkerApprovals';
import {CustomAgents} from './CustomAgents.tsx';

const roles=[...ROLES.filter(r=>r.id!=='import'),{id:'integration',name:'Integration engineer'}];
export function TeamModels({id,providers,director,connect}:{id:number;providers:Provider[];director:Selection;connect?:()=>void}){
  const [policy,setPolicy]=useState(()=>readRouting(id));
  const [error,setError]=useState('');
  const [focus,setFocus]=useState('all');
  const workers=useWorkerApprovals();
  const access=projectAccess(id);
  const preview=roles.map(role=>({...role,picked:chooseModel(role.id,policy,providers,director,access)}));
  const issues=preview.filter(({picked})=>picked.blocked||picked.warning);
  const blocked=preview.filter(({picked})=>picked.blocked);
  function change(key:string,value:string){
    const next={...policy};
    if(value)next[key]=value;else delete next[key];
    try{writeRouting(id,next);setPolicy(next);setError('')}catch{setError('Could not save model settings.')}
  }
  function picker(key:string,label:string){
    const value=policy[key]||(key==='team'?(isServer(director.agent)?'director':'best'):'');
    const saved=savedSelection(value);
    const options=providers.flatMap(p=>[null,...p.models].map(model=>({id:optionId(p.id,model),denied:!!denyReason(p.id,access),
      name:p.name+' · '+(model||'Provider default')+(!p.connected?(model?' (cached)':' (offline)'):'')})));
    return <select aria-label={label+' model'} value={value} onChange={e=>change(key,e.target.value)}>
      {key!=='team'&&<option value="">Use team setting</option>}
      <option value="best">Best available</option>
      <option value="director">Follow Director</option>
      {value&&!['best','director'].includes(value)&&!options.some(o=>o.id===value)&&<option disabled value={value}>
        {saved?saved.agent+' · '+(saved.model||'Provider default'):'Saved choice'} (unavailable)</option>}
      {options.map(o=><option key={o.id} disabled={o.denied} value={o.id}>{o.name}{o.denied?' · Restricted':''}</option>)}
    </select>;
  }
  return <div className="details-scroll model-settings">
    {id>0&&<CustomAgents key={'agents-'+id} projectId={id}/>}
    {id>0&&<ProjectProviderPolicy key={id} id={id} providers={providers}/>}
    <label>Team default{picker('team','Team default')}</label>
    {isServer(director.agent)&&!access?.allowed&&<p>Best available and overrides can send project context to other providers. Use Project access to restrict this game.</p>}
    {!!blocked.length&&<p role="alert" className="route-issue">{blocked.length} unavailable · {blocked.map(r=>r.name).join(', ')}. Choose replacements before starting these roles.</p>}
    <div className="route-filters">
      <button className="deck-btn" aria-pressed={focus==='all'} onClick={()=>setFocus('all')}>All roles</button>
      <button className="deck-btn" aria-pressed={focus==='custom'} onClick={()=>setFocus('custom')}>Overrides ({roles.filter(r=>policy[r.id]).length})</button>
      <button className="deck-btn" aria-pressed={focus==='issues'} onClick={()=>setFocus('issues')}>Review ({issues.length})</button>
    </div>
    <details className="route-preview">
      <summary>Provider capabilities · {providers.filter(p=>p.connected).length} live</summary>
      {providers.map(p=><small key={p.id}><b>{p.name}</b> · {p.connected?'Live catalog':p.models.length?'Cached catalog':'Offline'}
        {p.connected&&<> · image input {p.imageInput===undefined?'unknown':p.imageInput?'supported':'unavailable'}
          {' · '}image generation {p.imageGeneration===undefined?'unknown':p.imageGeneration?'supported':'unavailable'}
          {p.studioTools&&' · Studio tools attached to Director only'}</>}</small>)}
      <small>Provider tools are unverified unless listed. Model names and rankings cannot confirm tools or project write access.</small>
    </details>
    {connect&&<button className="deck-btn" onClick={connect}>Manage AI providers</button>}
    {error&&<p role="alert">{error}</p>}
    {workers&&<div className="worker-policy" data-enabled={workers.enabled}>
      <strong>Worker permissions</strong>
      <RoutineApproval/>
      <p>{workers.routine?'Routine edits are on until you quit Studio. Commands, unclear requests and permanent access still need review.':
        workers.enabled?(workers.buildId?'One-time requests only, until build #'+workers.buildId+' stops.':'Pending and new worker tool requests are approved until you turn this off or quit Studio.'):'For broader access, review which worker tools to approve automatically.'}</p>
      <WorkerApprovalButton/>
      <button type="button" className="worker-approval-manage" onClick={workers.manage}>Projects &amp; permission history</button>
      {workers.error&&<p role="alert">{workers.error}</p>}
    </div>}
    <label>Claude permissions
      <select aria-label="Claude permissions" value={policy.claudeReview||'auto'} onChange={e=>change('claudeReview',e.target.value)}>
        <option value="auto">Auto review</option>
        <option value="manual">Manual</option>
      </select>
    </label>
    <p>Claude can review edits and commands in the background. Manual asks you to decide unless Auto-approve all is on. Studio requests Manual when Auto review is unavailable.</p>
    <p>Best available favors flagship models and a match for the assignment. It uses provider descriptions and model names. This is an estimate. Stronger models may cost more.</p>
    <p>Automatic ranking uses live catalogs. Cached choices must pass a new session check. Without a clear choice, the team follows the Director.</p>
    <p>Model changes apply to the next assignments, including waiting tasks. Director chat keeps its own selector.</p>
    {preview.filter(r=>focus==='all'||(focus==='custom'?policy[r.id]:r.picked.warning||r.picked.blocked))
      .sort((a,b)=>Number(!!b.picked.blocked)-Number(!!a.picked.blocked)).map(r=>{
      const picked=r.picked;
      const provider=providers.find(p=>p.id===picked.agent);
      const name=r.id==='orchestrator'?'Director planning':r.name;
      return <div key={r.id} className="model-role">
        <label><span><Portrait role={r.id==='integration'?'code':r.id} size={24}/>{name}</span>{picker(r.id,name)}</label>
        {!picked.blocked&&<strong>{provider?.name||picked.agent} · {picked.model||'Provider default'}</strong>}
        <small className={picked.blocked?'route-issue':''}>{picked.reason}</small>
        {picked.warning&&<small className="route-warning">{picked.warning}</small>}
      </div>;
    })}
  </div>;
}
