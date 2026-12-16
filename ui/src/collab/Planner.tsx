import {useEffect,useState} from 'react';
import {finalReport} from '../briefContext.ts';
import {routingEvent} from '../modelRouting.ts';
import {isActive,type Job} from '../specialists.ts';
import {useWorkerApprovals} from '../WorkerApprovals';
import {baseRole,fixedScope,roleTitle} from './board.ts';
import {availableRoles,checkSuggestions,checkpointExample,planFor,planningSpec,readSuggestions,withoutSuggestion} from './planner.ts';
import {RunOptions} from './Run.tsx';
import {runOptions,type PickWorker} from './run.ts';
import type {Session,Suggestion,Workspace} from './types';
import './planner.css';

type Props={session:Session;initialGoal?:string;add:(items:Suggestion[])=>Promise<void>;close:()=>void};
const message=(e:unknown)=>e instanceof Error?e.message:String(e);
const count=(n:number)=>n+' assignment'+(n===1?'':'s');

function Assignment({space,item,index,earlier,edit,remove}:{
  space:Workspace;item:Suggestion;index:number;earlier:Suggestion[];edit:(patch:Partial<Suggestion>)=>void;remove:()=>void;
}){
  const fixed=(role:string)=>fixedScope(baseRole(space,role));
  const roles=availableRoles(space);
  return <article className="ct-plan-item" aria-label={'Assignment '+(index+1)}>
    <div className="ct-plan-line">
      <span className="ct-plan-number">{index+1}</span>
      <input aria-label={'Assignment '+(index+1)+' title'} maxLength={90} value={item.title} onChange={e=>edit({title:e.target.value})}/>
      <button type="button" className="ct-btn" onClick={remove} aria-label={'Remove assignment '+(index+1)}>Remove</button>
    </div>
    <div className="ct-plan-fields">
      <label>Specialist
        <select value={item.role} onChange={e=>{
          const role=e.target.value;
          edit({role,scope:fixed(role)??(fixed(item.role)===undefined?item.scope:'')});
        }}>
          {!roles.some(r=>r.id===item.role)&&<option value={item.role} disabled>Unavailable specialist</option>}
          {roles.map(r=><option key={r.id} value={r.id}>{r.name}{r.id!==r.base?' · Shared':''}</option>)}
        </select>
      </label>
      {fixed(item.role)===''?<p>Read-only playtest</p>:
        <label>File scope<input value={item.scope} maxLength={480} readOnly={fixed(item.role)!==undefined}
          placeholder="Project files or folders, separated by commas" onChange={e=>edit({scope:e.target.value})}/></label>}
    </div>
    <label>Deliverable<textarea rows={3} maxLength={3000} value={item.goal} onChange={e=>edit({goal:e.target.value})}/></label>
    <label>How to verify<textarea rows={2} maxLength={600} value={item.acceptance} onChange={e=>edit({acceptance:e.target.value})}/></label>
    {!!earlier.length&&<details className="ct-plan-deps">
      <summary>{item.depends.length?'Wait for '+earlier.flatMap((r,n)=>item.depends.includes(r.id)?['#'+(n+1)+' '+roleTitle(space,r.role)]:[]).join(', '):'No prerequisites · Add dependencies'}</summary>
      {earlier.map((r,n)=><label key={r.id}>
        <input type="checkbox" checked={item.depends.includes(r.id)}
          onChange={e=>edit({depends:e.target.checked?[...item.depends,r.id]:item.depends.filter(v=>v!==r.id)})}/>
        #{n+1} {r.title||roleTitle(space,r.role)}
      </label>)}
    </details>}
  </article>;
}

export function Planner(props:Props){
  const {project,space,actor,device,repo}=props.session;
  return <TeamPlanner key={JSON.stringify([project.id,space.id,actor,device,repo])} {...props}/>;
}

function TeamPlanner({session:s,add,close,initialGoal}:Props){
  const {space,jobs,index,project}=s;
  const history=jobs.rows.filter(j=>planFor(j,project.id,space));
  const active=history.find(isActive);
  const previous=history.find(j=>j.status==='review');
  const [watching,watch]=useState<Job|undefined>(active);
  const current=history.find(j=>j.id===watching?.id)??watching;
  const [goal,setGoal]=useState(initialGoal??'');
  const [pick,select]=useState<PickWorker>();
  const [,recheck]=useState(0);
  const [draft,setDraft]=useState<Suggestion[]>([]);
  const [issue,fail]=useState('');
  const [rejected,showRejected]=useState<Job>();
  const [pending,busy]=useState(false);
  const approvals=useWorkerApprovals();
  const options=runOptions(s,'orchestrator',pick);
  const locked=pending||s.busy||!s.writable;
  useEffect(()=>{
    const update=()=>recheck(n=>n+1);
    window.addEventListener(routingEvent,update);
    return ()=>window.removeEventListener(routingEvent,update);
  },[]);
  // The board can still be loading when this panel reopens after a restart.
  useEffect(()=>{
    if(active&&!watching&&!draft.length&&!pending)watch(active);
  },[active?.id,watching?.id,draft.length,pending]);

  function review(job:Job){
    try{
      setDraft(readSuggestions(job,project.id,space));
      fail('');showRejected(undefined);
    }catch(e){fail(message(e));showRejected(job)}
  }
  useEffect(()=>{
    if(!current||isActive(current))return;
    watch(undefined);
    if(current.status==='review')review(current);
    else{
      fail('Director task #'+current.id+' ended · '+current.status+'. No assignments were added.');
      showRejected(current);
    }
  },[current?.id,current?.status]);

  let prompt='',problem='';
  if(goal.trim()&&!draft.length&&!current){
    try{prompt=planningSpec(space,index,project.id,goal,options).prompt}
    catch(e){problem=message(e)}
  }
  async function generate(){
    if(locked||active||current||!prompt)return;
    busy(true);fail('');showRejected(undefined);
    try{
      const route=runOptions(s,'orchestrator',pick);
      if(route.error)throw Error(route.error);
      if(route.agent!==options.agent||route.model!==options.model||route.effort!==options.effort)
        throw Error('The Director settings changed. Review the provider before trying again.');
      watch(await jobs.launch(planningSpec(space,index,project.id,goal,route)));
    }catch(e){fail(message(e))}finally{busy(false)}
  }
  async function submit(){
    if(locked)return;
    busy(true);fail('');
    try{await add(checkSuggestions(draft,space))}
    catch(e){fail(message(e))}finally{busy(false)}
  }
  const update=(items:Suggestion[])=>{
    fail('');showRejected(undefined);setDraft(items);
  };
  return <div className="ct-plan">
    <div className="ct-plan-line">
      <h3>{draft.length?'Review '+count(draft.length):'Plan with Director'}</h3>
      <button className="ct-btn" type="button" disabled={pending} onClick={close}>{draft.length?'Discard draft':'Close'}</button>
    </div>
    {draft.length?<fieldset className="ct-plan-list" disabled={pending}>
      <p>Check the roles, paths and handoffs. Add prerequisites for work that must wait. Removing a step passes its prerequisites to the next dependent assignments.</p>
      {draft.map((item,i)=><Assignment key={item.id} item={item} index={i} space={space} earlier={draft.slice(0,i)}
        edit={patch=>update(draft.map(r=>r===item?{...r,...patch}:r))}
        remove={()=>update(withoutSuggestion(draft,item.id))}/>)}
      <p>{s.fleet?'Every paired machine will see these assignments.':s.repo?'These assignments will appear in the private GitHub history of '+s.repo+'.':'These assignments stay on your local board.'} No workers will start.</p>
      <div className="ct-plan-line">
        <button className="ct-btn" type="button" onClick={()=>update([])}>Back to planning</button>
        <button className="ct-btn ct-primary" type="button" disabled={locked} onClick={submit}>
          {pending?'Saving…':s.repo?'Share '+count(draft.length):'Add '+count(draft.length)}
        </button>
      </div>
    </fieldset>:current?<div className="ct-plan-progress">
      <strong>{current.spec.goal}</strong>
      <p role="status">{current.approvals?.length?'Review the pending request on this computer.':current.activity||'The Director is drafting assignments…'}</p>
      <div className="ct-plan-line">
        <button className="ct-btn" type="button" onClick={()=>s.inspect(current.id)}>Task #{current.id} · View activity</button>
        <button className="ct-btn" type="button" onClick={()=>void jobs.command('cancel_job',current.id)}>Stop planning</button>
      </div>
      <small>You can close this panel and return to the proposal. No specialists start automatically.</small>
      {jobs.error&&<p role="alert">{jobs.error}</p>}
    </div>:<>
      <label>What should the team change?
        <textarea rows={3} maxLength={3000} value={goal} disabled={pending} onChange={e=>setGoal(e.target.value)}
          placeholder="Give jumps a more forgiving landing window and show when the next jump is ready."/>
      </label>
      <RunOptions session={s} options={options} disabled={pending} onChange={select}/>
      <p>One planning request uses your provider and may incur charges. Director can inspect local files and receives the shared brief, specialist directory and open assignment summaries. Review the proposal before sharing.</p>
      {approvals?.enabled&&approvals.buildId==null&&<p role="alert">Project auto-approval is on. Check worker permissions before starting.</p>}
      {prompt&&<details><summary>Preview Director prompt</summary><pre>{prompt}</pre></details>}
      {problem&&<p role="alert">{problem}</p>}
      <div className="ct-plan-line">
        <button className="ct-btn" type="button" disabled={locked} onClick={()=>update(checkpointExample(space,index))}>Try checkpoint example</button>
        {previous&&<button className="ct-btn" type="button" disabled={locked} onClick={()=>review(previous)}>Review last proposal</button>}
        <button className="ct-btn ct-primary" type="button" onClick={generate} disabled={locked||!!options.error||!prompt||!!active}>
          {pending?'Starting…':'Generate plan'}
        </button>
      </div>
    </>}
    {issue&&<p role="alert">{issue}</p>}
    {rejected&&<details><summary>Director reply · #{rejected.id}</summary><pre>{finalReport(rejected)||rejected.activity}</pre></details>}
  </div>;
}
