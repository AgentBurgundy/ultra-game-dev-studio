import {useLayoutEffect,useRef,useState} from 'react';
import {Portrait} from '../pixel';
import type {Spec} from '../specialists';
import {useWorkerApprovals} from '../WorkerApprovals';
import {baseRole,mine,roleTitle} from './board.ts';
import {isStarting,launchRun,linkedJob,requestedProvider,runOptions,runReference,runSpec} from './run.ts';
import type {Session,Ticket} from './types';
import './batch.css';

type Props={session:Session;check:(t:Ticket)=>Promise<void>;close:()=>void};
type Row={task:Ticket;name:string;role:string;problem?:string;ready?:{spec:Spec;provider:string;ref:string;warning:string}};
type Progress={job?:number;error?:string};
const reason=(error:unknown)=>error instanceof Error?error.message:String(error);

// Freeze the prompts and routing shown at review time. Later changes require
// a new preview and an explicit selection, even if the claim still exists.
function preview(s:Session):Row[]{
  return s.space.tasks.filter(t=>t.stage==='claimed'&&mine(t,s.actor,s.device)&&!linkedJob(s,t))
    .map(task=>{
      const role=baseRole(s.space,task.role);
      const info={task,role,name:roleTitle(s.space,task.role)};
      try{
        if(isStarting(s,task))throw Error('A worker is already starting.');
        const ref=runReference(s,task);
        const spec=runSpec(s,task,undefined,ref);
        const options=runOptions(s,role,requestedProvider(s,task));
        const provider=options.providers.find(p=>p.id===spec.agent)?.name??spec.agent;
        return {...info,ready:{spec,provider,ref,warning:options.warning}};
      }catch(error){return {...info,problem:reason(error)}}
    });
}

export function Batch(props:Props){
  const {project,space,actor,device,repo}=props.session;
  return <BatchPreview key={JSON.stringify([project.id,space.id,actor,device,repo])} {...props}/>;
}

function BatchPreview(props:Props){
  const {session,close}=props;
  const approvals=useWorkerApprovals();
  const [rows,setRows]=useState(()=>preview(session));
  const [chosen,select]=useState<string[]>([]);
  const [results,setResults]=useState<Record<string,Progress>>({});
  const [current,setCurrent]=useState('');
  const latest=useRef<Props|null>(props);
  const starting=useRef(false);
  useLayoutEffect(()=>{
    latest.current=props;
    return ()=>{latest.current=null};
  },[props]);

  const available=rows.filter(r=>r.ready&&!results[r.task.id]);
  const count=chosen.filter(id=>!results[id]).length;
  const started=Object.values(results).filter(r=>r.job!==undefined).length;
  const failed=Object.keys(results).length-started;
  const busy=!!current||session.busy;
  function refresh(){
    setRows(preview(session));
    select([]);
    setResults({});
  }

  async function start(){
    if(starting.current||busy||!chosen.length||!session.writable)return;
    starting.current=true;
    try{
      // Await only dispatch so disjoint workers can run in parallel. Closing
      // this preview cancels outstanding checks and skips remaining launches.
      for(const {task,ready} of available){
        if(!latest.current)break;
        if(!ready||!chosen.includes(task.id))continue;
        const {spec,ref}=ready;
        const {session:s,check}=latest.current;
        setCurrent(task.id);
        try{
          const job=await launchRun(s,task,undefined,ref,spec,async()=>{
            if(!latest.current)throw Error('Preview closed.');
            await check(task);
            const live=latest.current?.session;
            const ticket=live?.space.tasks.find(t=>t.id===task.id);
            if(!live||!ticket||ticket.claim!==task.claim||linkedJob(live,ticket)||
              JSON.stringify(runSpec(live,ticket,undefined,ref))!==JSON.stringify(spec))
              throw Error('Assignment or provider changed. Refresh the preview.');
          });
          setResults(old=>({...old,[task.id]:{job:job.id}}));
        }catch(error){setResults(old=>({...old,[task.id]:{error:reason(error)}}))}
      }
    }finally{
      starting.current=false;
      setCurrent('');
      select([]);
    }
  }

  return <section className="ct-batch" aria-label="Review local workers">
    <p>Each selected provider receives its brief and can inspect this checkout. Workers can run in parallel and use provider credits. Review each result before sharing it.</p>
    {approvals?.enabled&&approvals.buildId==null&&<p role="alert">Project auto-approval is on. Check worker permissions before starting.</p>}
    <div className="ct-batch-tools">
      <strong>{count} selected · {available.length} ready</strong>
      {available.length>0&&<button className="ct-btn" type="button" disabled={busy} onClick={()=>select(
        count===available.length?[]:available.map(r=>r.task.id)
      )}>{count===available.length?'Clear selection':'Select all ready'}</button>}
      <button className="ct-btn" type="button" disabled={busy} onClick={refresh}>Refresh preview</button>
    </div>
    {!rows.length&&<p className="ct-batch-empty">Claim a ready assignment on this computer. Open a previous assignment individually to retry it.</p>}
    {rows.map(({task,role,name,problem,ready})=>{
      const id=task.id,progress=results[id],selected=chosen.includes(id);
      return <div className="ct-batch-card" key={id} data-selected={selected&&!progress}>
        <label className="ct-batch-label">
          <input type="checkbox" checked={selected&&!progress} disabled={busy||!!progress||!ready}
            onChange={e=>select(e.target.checked?[...chosen,id]:chosen.filter(x=>x!==id))}/>
          <Portrait role={role} size={34}/>
          <span><strong>{task.title}</strong><small>{name}</small></span>
        </label>
        {ready&&<>
          <div className="ct-batch-route">{ready.provider} · {ready.spec.model||'Provider default'} · {ready.spec.effort} effort · {ready.spec.engine}</div>
          <code>{ready.spec.scope||'Playtest · Read only except for new captures'}</code>
          {ready.warning&&<small>{ready.warning}</small>}
          <details>
            <summary>Preview worker prompt</summary>
            <pre tabIndex={0}>{ready.spec.prompt}</pre>
          </details>
        </>}
        {problem&&<p className="ct-batch-problem">{problem}</p>}
        {current===id&&!progress&&<p role="status">Verifying claim and starting worker…</p>}
        {progress?.error&&<p role="alert">Could not start. {progress.error}</p>}
        {progress?.job!==undefined&&<p role="status">Started task #{progress.job}</p>}
      </div>;
    })}
    <div className="ct-batch-tools ct-batch-actions">
      <small role="status">{started||failed?started+' started · '+failed+' failed':current?'Starting workers…':'Uses local team model settings'}</small>
      <button className="ct-btn" type="button" onClick={close} disabled={!!current}>{started?'Done':'Back'}</button>
      {!!available.length&&<button type="button" className="ct-btn ct-primary" disabled={busy||!session.writable||!chosen.length}
        onClick={()=>void start()}>{current?'Starting…':'Run selected'+(chosen.length?' ('+chosen.length+')':'')}</button>}
    </div>
  </section>;
}
