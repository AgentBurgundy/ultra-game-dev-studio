import {useState} from 'react';
import {ROLES} from './specialists';
import {chooseModel,optionId,readRouting,writeRouting,type Provider,type Selection} from './modelRouting';
import {Portrait} from './pixel';
import {WorkerApprovalButton,useWorkerApprovals} from './WorkerApprovals';

const roles=[...ROLES.filter(r=>r.id!=='import'),{id:'integration',name:'Integration engineer'}];
export function TeamModels({id,providers,director,connect}:{id:number;providers:Provider[];director:Selection;connect?:()=>void}){
  const [policy,setPolicy]=useState(()=>readRouting(id));
  const [error,setError]=useState('');
  const [focus,setFocus]=useState('all');
  const workers=useWorkerApprovals();
  function change(key:string,value:string){
    const next={...policy};
    if(value)next[key]=value;else delete next[key];
    try{writeRouting(id,next);setPolicy(next);setError('')}catch{setError('Could not save model settings.')}
  }
  function picker(key:string,label:string){
    const value=policy[key]||(key==='team'?(director.agent==='ollama'?'director':'best'):'');
    const options=providers.flatMap(p=>[null,...p.models].map(model=>({id:optionId(p.id,model),name:p.name+' · '+(model||'Provider default')})));
    return <select aria-label={label+' model'} value={value} onChange={e=>change(key,e.target.value)}>
      {key!=='team'&&<option value="">Use team setting</option>}
      <option value="best">Best available</option>
      <option value="director">Follow Director</option>
      {value&&!['best','director'].includes(value)&&!options.some(o=>o.id===value)&&<option value={value}>Saved choice unavailable</option>}
      {options.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}
    </select>;
  }
  return <div className="details-scroll model-settings">
    <label>Team default{picker('team','Team default')}</label>
    {director.agent==='ollama'&&<p>New assignments follow Ollama by default. Best available and saved overrides can send project context to other providers.</p>}
    {workers&&<div className="worker-policy" data-enabled={workers.enabled}>
      <strong>Worker permissions</strong>
      <p>{workers.enabled?'Pending and new worker tool requests are approved until you turn this off or quit Studio.':'Auto-approve tool requests from all AI workers on this project.'}</p>
      <WorkerApprovalButton/>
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
    <p>Without a clear choice, the team follows the Director. Ranking uses connected providers and models seen in this project from signed-in providers.</p>
    <strong>{providers.filter(p=>p.connected).map(p=>p.name).join(' · ')||'Waiting for model lists'}</strong>
    {connect&&<button className="deck-btn" onClick={connect}>Manage AI providers</button>}
    <p>Model changes apply to the next assignments, including waiting tasks. Director chat keeps its own selector.</p>
    {error&&<p role="alert">{error}</p>}
    <div><button className="deck-btn" aria-pressed={focus==='all'} onClick={()=>setFocus('all')}>All roles</button>
      <button className="deck-btn" aria-pressed={focus==='custom'} onClick={()=>setFocus('custom')}>Overrides ({roles.filter(r=>policy[r.id]).length})</button></div>
    {roles.filter(r=>focus==='all'||policy[r.id]).map(r=>{
      const picked=chooseModel(r.id,policy,providers,director);
      const provider=providers.find(p=>p.id===picked.agent);
      const name=r.id==='orchestrator'?'Director planning':r.name;
      return <div key={r.id} className="model-role">
        <label><span><Portrait role={r.id==='integration'?'code':r.id} size={24}/>{name}</span>{picker(r.id,name)}</label>
        {!picked.blocked&&<strong>{provider?.name||picked.agent} · {picked.model||'Provider default'}</strong>}
        <small>{picked.reason}</small>
      </div>;
    })}
  </div>;
}
