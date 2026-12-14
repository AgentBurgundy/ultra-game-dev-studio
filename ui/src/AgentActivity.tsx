import {useRef,useState} from 'react';
import {activity,clock,eventState,eventText,filename,type ActivityFile} from './activity';
import {isActive,roleOf,type Job} from './specialists';
import {jobLabel,taskTitle} from './workflow';
import {Portrait} from './pixel';
import {builtinNames} from './providerSetup';
import {Icon,ICONS} from './kit';
import {CopyText} from './CopyText';
import {FileContent} from './DirectorAssets';
import {modelStatus} from './modelRouting';
import {NativeChecks} from './QualityReview';
import './activity.css';

const name=(job:Job)=>roleOf(job.spec.role).name;
const defaultJob=(jobs:Job[])=>jobs.find(j=>j.approvals.length)||jobs[0];
type PickJob={running:Job[];selected?:number;choose:(id:number)=>void};

// Keep this outside the transcript so it stays visible when reading older turns.
export function ActivityStrip({running,selected,choose}:PickJob){
  const job=running.find(j=>j.id===selected)||defaultJob(running);
  if(!job)return null;
  const a=activity(job);
  return <button className="activity-strip" data-attention={a.waiting||a.quiet} onClick={()=>choose(job.id)}
    aria-label={'Show activity for '+name(job)+' task '+job.id}>
    <Portrait role={job.spec.role} size={27}/>
    <span className="activity-short"><b>{name(job)} <small>· {a.elapsed}</small></b>
      <span>{a.quiet?'No new updates · ':''}{a.summary}</span></span>
    <time title={clock(a.last)}>{a.recency}</time>
    <strong>{running.length>1?running.length+' active':'Activity'}<Icon d="M9 6l6 6-6 6" size={14}/></strong>
  </button>;
}

export function ActivityPane({running,selected,choose,rows}:PickJob&{rows:Job[]}){
  const selectedJob=rows.find(j=>j.id===selected);
  const job=selectedJob||defaultJob(running)||rows.find(j=>j.progress?.updated);
  if(!job)return <div className="details-scroll activity-empty">When an agent starts, its progress notes, tool activity and recent files will appear here.</div>;
  return <div className="details-scroll activity-pane">
    {running.length>0&&(running.length>1||!isActive(job))&&<div className="activity-agents" aria-label="Active agents">
      {running.map(j=>{
        const a=activity(j);
        return <button key={j.id} title={a.summary} onClick={()=>choose(j.id)} aria-pressed={j.id===job.id}>
          <Portrait role={j.spec.role} size={25}/><span><b>{name(j)} · #{j.id}</b><small>{a.summary}</small></span>
          <time data-attention={a.waiting||a.quiet}>{a.waiting?'Approval':a.recency}</time>
        </button>;
      })}
    </div>}
    <ActivityDetails key={job.id} job={job}/>
  </div>;
}

export function ActivityDetails({job}:{job:Job}){
  const active=isActive(job);
  const a=activity(job);
  const p=job.progress;
  const model=modelStatus(job);
  const files=p?.files||[];
  const events=p?.events.slice().reverse()||[];
  const [all,setAll]=useState(false);
  const [more,setMore]=useState(false);
  const [expanded,setExpanded]=useState(false);
  const [preview,setPreview]=useState<ActivityFile>();
  const dialog=useRef<HTMLDialogElement>(null);
  const title=taskTitle(job);
  const state=active?(a.waiting?'Approval needed':a.quiet?'Quiet':job.status==='starting'?'Starting':'Live'):jobLabel(job);
  return <section className="agent-activity" aria-label={'Task '+job.id+' activity'}>
    <div className="activity-lead" data-attention={active&&(a.waiting||a.quiet)}>
      <header><Portrait role={job.spec.role} size={34}/>
        <div><strong>{name(job)} · #{job.id}</strong><small>{builtinNames[job.spec.agent]||job.spec.agent} · {model.model}</small></div>
        <em>{state}</em>
      </header>
      <p className="activity-summary">{active&&(!a.newNote||a.waiting)?a.summary:title}</p>
      {active&&a.quiet&&<p>No recent updates. The task is still open and will keep running.</p>}
      <div className="activity-times"><span title={'Started '+clock(job.started)}>{a.elapsed} elapsed</span>
        <time title={clock(active?a.last:job.ended||a.last)}>{active?'Last update · '+a.recency:clock(job.ended||a.last)}</time></div>
    </div>
    <NativeChecks job={job}/>
    {active&&title&&<details className="activity-goal"><summary>Assignment</summary><p>{job.spec.goal}</p></details>}
    {a.note&&<div>
      <h4>Agent update {p?.note_at?<time>{clock(p.note_at)}</time>:null}</h4>
      <p className="activity-note">{a.note.length>310&&!expanded?'…'+a.note.slice(-310):a.note}</p>
      {a.note.length>310&&<button className="activity-link" onClick={()=>setExpanded(!expanded)}>{expanded?'Show less':'Show full update'}</button>}
    </div>}
    {!!files.length&&<div>
      <h4>Recent files <small>{files.length}{p?.partial?' +':''}</small></h4>
      <p className="activity-scope">{job.tree?'Changes in the separate worktree':'Changes in the assigned folders'}</p>
      <ul className="activity-files">{files.slice(0,more?files.length:4).map(file=>{
        const canPreview=!job.tree&&['Image','GLB','Audio','Shader','Script','Stylesheet','Web'].includes(file.kind);
        const info=<><span><b>{filename(file.path)}</b><small>{file.path.includes('/')?file.path.slice(0,file.path.lastIndexOf('/')):'Project root'}</small></span>
          <time>{clock(file.modified)}</time></>;
        return <li key={file.path} title={file.path}>{canPreview?
          <button onClick={()=>{setPreview(file);dialog.current?.showModal()}} aria-label={'Preview '+file.path}>{info}<Icon d="M9 6l6 6-6 6" size={13}/></button>:
          <div>{info}<CopyText value={file.path} label="Copy path"/></div>}</li>;
      })}</ul>
      {files.length>4&&<button className="activity-link" onClick={()=>setMore(!more)}>{more?'Show fewer files':'Show '+(files.length-4)+' more files'}</button>}
    </div>}
    {p?.partial&&<p className="activity-scope">Showing a limited scan of recent changes.</p>}
    {!!events.length&&<div>
      <h4>Recent actions</h4>
      <ol className="activity-timeline">{events.slice(0,all?events.length:6).map((event,i)=>
        <li key={events.length-i} data-state={event.state}>
          <time>{clock(event.at)}</time><span title={event.path||undefined}>{eventText(event)}
            {eventState[event.state]&&<small>{eventState[event.state]}</small>}</span>
        </li>)}</ol>
      {events.length>6&&<button className="activity-link" onClick={()=>setAll(!all)}>{all?'Show fewer actions':'Show '+(events.length-6)+' earlier actions'}</button>}
    </div>}
    {active&&!events.length&&!a.note&&!files.length&&<p className="activity-scope">Waiting for the first agent update or file change.</p>}
    <dialog className="asset-dialog" ref={dialog} onClose={()=>setPreview(undefined)} aria-label="Recent file preview">
      {preview&&<div className="file-view"><header><strong>{filename(preview.path)}</strong>
        <button className="deck-btn" onClick={()=>dialog.current?.close()}>Close</button></header>
        <FileContent id={job.spec.project_id} selected={{...preview,links:[]}} rig={job.spec.role==='rigging'}/>
        <footer><span>{preview.path}</span><CopyText value={preview.path} label="Copy path"/></footer>
      </div>}
    </dialog>
  </section>;
}
