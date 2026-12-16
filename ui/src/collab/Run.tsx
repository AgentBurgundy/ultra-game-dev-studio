import {useEffect,useLayoutEffect,useReducer,useRef,useState} from 'react';
import {customAgentsChanged} from '../customAgents.ts';
import {denyReason,projectAccess,routingEvent} from '../modelRouting';
import {advisory,isActive,type Spec} from '../specialists';
import {useWorkerApprovals} from '../WorkerApprovals';
import {baseRole,mine,roleTitle} from './board.ts';
import {isStarting,launchEvent,launchRun,linkedJob,requestedProvider,runOptions,runReference,runSpec,
  type PickWorker,type RunOptionsData} from './run.ts';
import type {Session,Ticket} from './types.ts';
import './run.css';

type OptionsProps={
  session:Session;options:RunOptionsData;disabled:boolean;onChange:(pick:PickWorker)=>void;
};
export function RunOptions({session,options,disabled,onChange}:OptionsProps){
  const {agent,providers,model,effort,choices,error,warning}=options;
  const current=providers.find(p=>p.id===agent);
  const models=current?.models??[];
  return <div className="ct-run-options">
    <label>Provider<select value={agent} disabled={disabled||!providers.length}
      onChange={e=>onChange({agent:e.target.value,model:null})}>
      {!current&&<option value={agent} disabled>{agent?agent+' · unavailable':'Select provider'}</option>}
      {providers.map(p=>{
        const denied=denyReason(p.id,projectAccess(session.project.id));
        return <option key={p.id} value={p.id} disabled={!!denied}>{p.name}{denied?' · restricted':''}</option>;
      })}
    </select></label>
    <label>Model<select value={model??''} disabled={disabled||!current||(!model&&!models.length)}
      onChange={e=>onChange({agent,model:e.target.value||null})}>
      <option value="">Provider default</option>
      {model&&!models.includes(model)&&<option value={model} disabled>{model} · unavailable</option>}
      {models.map(m=><option key={m}>{m}</option>)}
    </select></label>
    <label>Effort<select value={effort} disabled={disabled||choices.length===1}
      onChange={e=>onChange({agent,model,effort:e.target.value})}>
      {choices.map(value=><option key={value}>{value}</option>)}
    </select></label>
    {error?<small role="alert">{error}</small>:warning?<small>{warning}</small>:null}
  </div>;
}

type Props={session:Session;task:Ticket;check:()=>Promise<void>};
export function Run(props:Props){
  const {task,session}=props;
  if(task.stage!=='claimed'||!mine(task,session.actor,session.device))return null;
  return <Worker key={[session.project.id,session.space.id,task.id,task.claim].join('/')} {...props}/>;
}

const message=(error:unknown)=>error instanceof Error?error.message:String(error);
function Worker({session,task,check}:Props){
  const {space,jobs}=session;
  const role=baseRole(space,task.role);
  const [pick,setPick]=useState<PickWorker|undefined>(()=>{
    try{return requestedProvider(session,task)}catch{return undefined}
  });
  const [preview,review]=useState<Spec>();
  const [ref]=useState(()=>{try{return runReference(session,task)}catch{return ''}});
  const [issue,report]=useState('');
  const [stopping,stop]=useState(false);
  const [,redraw]=useReducer((n:number)=>n+1,0);
  const latest=useRef<Spec>();
  const approvals=useWorkerApprovals();
  useEffect(()=>{
    const events=[routingEvent,customAgentsChanged,launchEvent,'storage'];
    events.forEach(type=>window.addEventListener(type,redraw));
    return ()=>events.forEach(type=>window.removeEventListener(type,redraw));
  },[]);
  const job=linkedJob(session,task);
  const active=job&&isActive(job);
  const starting=isStarting(session,task);
  const busy=session.busy||starting;
  const options=runOptions(session,role,pick);
  let spec:Spec|undefined,problem='';
  if(!active&&!options.error){
    try{
      if(!ref)throw Error('Enable local storage to track a worker for this assignment.');
      spec=runSpec(session,task,pick,ref);
    }catch(error){problem=message(error)}
  }
  const changed=preview&&JSON.stringify(preview)!==JSON.stringify(spec);
  // Closing the review or changing the selected provider while the remote
  // check is in flight must not dispatch the previously previewed task.
  useLayoutEffect(()=>{
    latest.current=changed?undefined:preview;
    return ()=>{latest.current=undefined};
  },[preview,changed]);
  async function start(){
    if(!preview||changed||busy||active)return;
    report('');
    try{
      await launchRun(session,task,pick,ref,preview,async()=>{
        await check();
        if(latest.current!==preview)throw Error('Review the current assignment before starting.');
      });
      review(undefined);
    }catch(e){report(message(e))}
  }
  return <section className="ct-run" aria-label="Local AI worker">
    <h4>{roleTitle(space,task.role)} <small>On this computer</small></h4>
    {job&&<div className="ct-run-status">
      <b>#{job.id} · {job.spec.agent} · {job.approvals.length?'Waiting for approval':job.status==='review'?'Report ready':job.status}</b>
      <small>{job.session_model||job.spec.model||'Provider default'} · {job.spec.effort} effort</small>
      {active&&job.activity&&<small>{job.activity.slice(0,160)}</small>}
      <div className="ct-run-buttons">
        <button type="button" className="ct-btn" onClick={()=>session.inspect(job.id)}>View activity</button>
        {active&&<button type="button" disabled={stopping} className="ct-btn"
          onClick={async()=>{stop(true);try{await jobs.command('cancel_job',job.id)}finally{stop(false)}}}>
          {stopping?'Stopping…':'Stop worker'}</button>}
      </div>
      {active&&jobs.error&&<small role="alert">{jobs.error}</small>}
    </div>}
    {!active&&<>
      <RunOptions session={session} options={options} disabled={busy} onChange={p=>{setPick(p);review(undefined);report('')}}/>
      {problem&&<small role="alert">{problem}</small>}
      {preview&&!changed?<div className="ct-run-preview">
        <b>{preview.engine} · {advisory(role)?'Inspect only, with game captures':'Edits in '+preview.scope}</b>
        <small>The provider can inspect your checkout and may charge for this run. Review the shared instructions. File scope guides the worker but cannot isolate its tools.</small>
        {approvals?.enabled&&approvals.buildId==null&&<small role="alert">Project auto-approval is on. Check worker permissions before starting.</small>}
        <details><summary>Worker prompt · {preview.prompt.length.toLocaleString()} characters</summary>
          <textarea readOnly rows={10} value={preview.prompt} aria-label="Team worker prompt"/>
        </details>
        <div className="ct-run-buttons">
          <button type="button" className="ct-btn" disabled={busy} onClick={()=>{review(undefined);report('')}}>Back</button>
          <button type="button" className="ct-btn ct-primary" disabled={busy} onClick={()=>void start()}>
            {starting?'Starting…':job?'Run again':'Start worker'}</button>
        </div>
      </div>:<>
        {changed&&<small role="alert">The assignment or configuration changed. Review the current prompt before starting.</small>}
        <button type="button" className="ct-btn" disabled={!spec||busy} onClick={()=>{review(spec);report('')}}>
          {starting?'Starting…':job?'Review retry':'Review AI assignment'}</button>
      </>}
    </>}
    {issue&&<small role="alert">{issue}</small>}
    {job&&<small>Worker output stays local until you share a handoff.</small>}
  </section>;
}
