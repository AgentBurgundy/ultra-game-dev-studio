import {trialEngine,recordResults,type TrialRef} from './trials';
import {Banner,type Branding} from './branding';
import {agentInput,noProseEnabled} from './noProse';
import {direction,getDetails,parseReply,saveDetails} from './design';
import {applyJobDetails} from './detailJobs';
import {saveEngine,buildEngine} from './planning';
import type {Builds} from './useBuilds';
import {jobLabel,taskTitle,testContext} from './workflow';
import {call,type GameIndex} from './game';
import {DirectorPlan,ChangeReview} from './director';
import {ActivityDetails} from './AgentActivity';
import {jobWarning} from './activity';
import {NativeChecks,QualityReview} from './QualityReview';
import {withAccessChecks} from './qaAccess';
import type {Draft} from './game';
import {useEffect, useRef, useState, type CSSProperties} from 'react';
import {Icon, ICONS, usd} from './kit';
import {Markdown} from './markdown';
import {PermCard} from './panels';
import {WorkerApprovalButton} from './WorkerApprovals';
import {CustomAgents,useCustomAgents} from './CustomAgents.tsx';
import {customBrief,customIdentity} from './customAgents.ts';
import {withCustomRoster} from './customPlanning.ts';
import {Portrait} from './pixel';
import {cinematicIds} from './cinematicRoles';
import {ROLES, ENGINES, advisory, suggest, compileBrief, roleOf, isActive, type Profile, type Job, type Spec} from './specialists';
import {choiceValues} from './types';
import type {AgentStatus, ConnectInfo, Project} from './types';
import './deck.css';
import {teamPlanning,teamWorker} from './collab/jobs.ts';

const invoke=(cmd:string,args:object)=>window.__TAURI__.core.invoke(cmd,args);
const tone=(c:string)=>({'--tone':c} as CSSProperties);
const empty:Profile={engine:'Auto',markers:[],checks:[]};
import {builtinNames,isServer} from './providerSetup';
const nameOf=(id:string)=>id==='imported'?'Imported ACP':builtinNames[id]??id;
const when=(n:number)=>new Date(n*1000).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
const arrow='M6 12h12m-5-5 5 5-5 5';
const settings='M4 7h10m4 0h2M4 17h2m4 0h10M14 4v6h4V4zM6 14v6h4v-6z';
const send='M4 4l17 8-17 8 3-8-3-8zm3 8h14';

export function useBoard(pid:number|null, onDone:()=>void) {
 const [jobs,setJobs]=useState<Job[]>([]);
 const [error,setError]=useState('');
 const [profile,setProfile]=useState<Profile>(empty);
 const seq=useRef(0);
 const done=useRef(onDone);
 done.current=onDone;
 const prev=useRef<Job[]>([]);
 const activeProject=useRef(pid);
 activeProject.current=pid;
 const refresh=async()=>{
   if(!pid)return;
   if(activeProject.current!==pid)return invoke('list_jobs',{projectId:pid}) as Promise<Job[]>;
   const ticket=++seq.current;
   try{
     const list:Job[]=await invoke('list_jobs',{projectId:pid});
     if(ticket!==seq.current)return list;
     if(prev.current.some(j=>isActive(j)&&list.some(n=>n.id===j.id&&!isActive(n))))done.current();
     prev.current=list;
     setJobs(list);return list;
   }catch(e){if(ticket===seq.current)setError(String(e));}
 };
 useEffect(()=>{
   setProfile(empty);setJobs([]);setError('');prev.current=[];
   let open=true;
   if(pid)invoke('project_profile',{projectId:pid}).then((p:Profile)=>{if(open)setProfile(p)}).catch((e:unknown)=>{if(open)setError(String(e))});
   void refresh();
   return ()=>{open=false;seq.current++};
 },[pid]);
 const rows=jobs.filter(j=>j.spec.project_id===pid);
 const profileJob=rows.find(j=>j.status==='review'&&!teamPlanning(j)&&(j.spec.role==='orchestrator'||j.spec.role==='import'));
 useEffect(()=>{
   if(!pid||!profileJob)return;
   try{applyJobDetails(pid,profileJob)}catch{setError('Could not save the game details. Check local storage.')}
 },[pid,profileJob?.id]);
 const running=rows.filter(isActive);
 useEffect(()=>{
   if(!running.length)return;
   const handle=setTimeout(refresh,550);
   return ()=>clearTimeout(handle);
 },[jobs,pid,error]);
 const launch=async(spec:Spec,isolate=false,autoReview=false,trial?:TrialRef,buildId?:number,buildSlot?:number)=>{
    if(!trial&&spec.role==='review'&&spec.qa?.access===undefined)
      spec=withAccessChecks(spec,getDetails(spec.project_id).planning?.access);
    const budget=Number(localStorage.getItem('budget-'+spec.project_id)||0);
    if(!Number.isFinite(budget)||budget<0)throw Error('Fix the specialist spend limit in Game brief before launching a worker.');
    const conservative=budget>0&&localStorage.getItem('budget-queue-'+spec.project_id)==='on';
    const job:Job=await invoke('start_job',{spec,isolate,budget,autoReview,trial,buildId,buildSlot,conservative});
    if(activeProject.current!==pid)return job;
    ++seq.current;
    setJobs(old=>{const list=[job,...old.filter(x=>x.id!==job.id)];prev.current=list;return list;});
    setError('');
    return job;
 };
 const start=async(spec:Spec,isolate=false)=>(await launch(spec,isolate)).id;
 async function command(cmd:'cancel_job'|'answer_job',id:number,other:object={}){
   try{
     if(cmd==='cancel_job')await invoke('cancel_job',{projectId:pid,id});
     else await invoke('answer_job',{projectId:pid,id,...other});
     await refresh();
   }catch(e){if(activeProject.current===pid){setError(String(e));void refresh();}}
 }
 // Test results belong to the lab. The Director, game map and standard
 // job retry controls must never treat them as project assignments.
 const gameJob=(j:Job)=>j.spec.engine!==trialEngine;
 const trials=rows.filter(j=>!gameJob(j));
 useEffect(()=>{
   if(pid)try{recordResults(pid,trials)}catch{setError('Could not save the test results locally.')}
 },[pid,jobs]);
 return {rows:rows.filter(gameJob),running:running.filter(gameJob),allRunning:running,trials,profile,launch,start,command,error,setError,
   refresh:async()=>(await refresh())?.filter(gameJob)};
}

type Props={builds:Builds;art:Branding;incoming?:Draft;consumed:()=>void;git:boolean;refresh:()=>void;openImport:()=>void;project:Project|null;idea?:number;agents:AgentStatus[];board:ReturnType<typeof useBoard>;open:()=>void;models:Record<string,ConnectInfo>};
type Sheet={kind:'task';draft:Draft}|{kind:'result';id:number}|{kind:'brief'};

const disciplines:Record<string,string[]>={
 'Design':['orchestrator','world','economy','interface','narrative'],
 'Engineering':['code','netcode','import','performance','review','cinematic-engineering'],
 'Art & audio':['model-3d','character-3d','environment-3d','materials','audio','textures','shaders','post-process','concept','branding'],
 'Animation':['rigging','animation','technical-art','cinematic-animation'],
 'Cinematics':cinematicIds,
};
const searchWords=(s:string)=>s.toLowerCase().split(/[\s&_\-]+/).filter(Boolean);
const jobName=(j:Job)=>customIdentity(j.spec.prompt)?.name??roleOf(j.spec.role).name;
function Roster({project,running,compose}:{project:Project|null;running:Job[];compose:(draft:Draft)=>void}){
 const [group,setGroup]=useState('All roles');
 const custom=useCustomAgents(project?.id??0);
 const [query,search]=useState('');
 const input=useRef<HTMLInputElement>(null);
 const first=useRef<HTMLButtonElement>(null);
 const terms=searchWords(query);
 const cards=[
   ...custom.map(a=>({id:a.id,base:roleOf(a.role),name:a.name,hint:a.description,enabled:a.enabled})),
   ...ROLES.map(base=>({id:base.id,base,name:base.name,hint:base.hint,enabled:undefined})),
 ];
 const matches=cards.filter(r=>{
   if(group==='Custom'&&r.enabled===undefined)return false;
   if(disciplines[group]&&!disciplines[group].includes(r.base.id))return false;
   const text=searchWords([r.base.id,r.base.name,r.name,r.hint].join(' '));
   return terms.every(term=>text.some(word=>word.includes(term)));
 });
 function reset(){
   search('');input.current?.focus();
 }
 function draft(r:typeof cards[number]){
   compose({role:r.id,goal:r.id==='branding'?r.base.example:'',scope:r.base.id==='branding'?'Branding':''});
 }
 return <section className="roster" aria-label="Agent roster">
   <div className="section-head">
     <h2>Agent roster</h2>
     <span className="small-count" role="status" aria-label="Matching roles">{matches.length}</span>
     <span className="roster-hint">{project?'Select a specialist to draft a task':'Add a project to assign tasks'}</span>
     <div className="roster-search">
       <Icon d="M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6" size={16}/>
       <input ref={input} aria-label="Search roles and skills" placeholder="Search roles and skills" autoComplete="off" maxLength={160}
         value={query} onChange={e=>search(e.target.value)} onKeyDown={e=>{
           if(e.nativeEvent.isComposing)return;
           if(e.key==='Escape'&&query){e.preventDefault();e.stopPropagation();reset()}
           if(e.key==='ArrowDown'&&first.current){e.preventDefault();first.current.focus()}
           if(e.key==='Enter'&&matches.length===1&&!e.repeat){e.preventDefault();draft(matches[0])}
         }}/>
       {query&&<button type="button" aria-label="Clear search" onClick={reset}><Icon d={ICONS.x}/></button>}
     </div>
     {project&&<CustomAgents key={project.id} projectId={project.id} draft={a=>compose({role:a.id,goal:'',scope:''})}/>}
   </div>
   <div className="roster-groups" role="group" aria-label="Filter by discipline">
     {['All roles',...Object.keys(disciplines),...(custom.length||group==='Custom'?['Custom']:[])].map(name=><button key={name}
       aria-pressed={group===name} onClick={()=>setGroup(name)}>{name}</button>)}
   </div>
   <div className="party">
     {matches.map((r,i)=>{
       const active=running.filter(j=>(customIdentity(j.spec.prompt)?.id??j.spec.role)===r.id).length;
       return <button className={'class-card'+(active?' deployed':'')} key={r.id} style={tone(r.base.color)}
         data-role={r.id} ref={i===0?first:null} onClick={()=>draft(r)}>
         <span className="portrait-well"><Portrait role={r.base.id} size={32}/></span>
         <span className="class-copy"><strong>{r.name}</strong><small title={r.hint}>{r.hint}</small>
           {r.enabled!==undefined&&<span className="custom-role">{r.base.name} · {r.enabled?'Director enabled':'Manual only'}</span>}
           {active>0&&<span className="role-active">{active} active</span>}
         </span>
         <span className="card-plus"><Icon d={ICONS.plus} size={16}/></span>
       </button>
     })}
   </div>
   {!matches.length&&<div className="roster-empty">
     <strong>No matching roles</strong>
     <button className="deck-btn" onClick={()=>{setGroup('All roles');reset()}}>Show all roles</button>
   </div>}
 </section>;
}

export function Deck({builds,art,incoming,consumed,git,refresh,openImport,project,idea=0,agents,board,open,models,target}:Props&{target?:string}){
 const {rows,running,profile,command}=board;
 const [sheet,setSheet]=useState<Sheet|null>(null);
 useEffect(()=>{if(incoming){setSheet({kind:'task',draft:incoming});consumed()}},[incoming]);
 const [budget,setBudget]=useState(()=>localStorage.getItem('budget-'+project?.id)??'');
 const [conservative,setConservative]=useState(()=>localStorage.getItem('budget-queue-'+project?.id)==='on');
 const invalidBudget=Number(budget)<0||!Number.isFinite(Number(budget));
 const [filter,setFilter]=useState('All');
 const tasks=useRef<HTMLHeadingElement>(null);
 const [rawNotes,setNotes]=useState(()=>localStorage.getItem('direction-'+project?.id)??'');
 const [engine,setEngine]=useState(()=>localStorage.getItem('engine-'+project?.id)??'Auto');
 const details=getDetails(project?.id??idea);
 const notes=direction(details);
 const actual=buildEngine(engine,details.planning,profile.engine);
 const artReview=builds.pending&&Object.values(builds.get(builds.pending).links);
 const label=(j:Job)=>builds.missingOutput(j.id)?'Missing output':jobLabel(j,j.spec.role==='concept'&&artReview?.includes(j.id));
 function pill(j:Job){
   const text=label(j);
   const tone=/Approval|Review|Untested/.test(text)?'waiting':/Blocked|Invalid|Missing|Needs fixes/.test(text)?'failed':j.status;
   return <span className={'run-state '+tone}>{text}</span>;
 }
 const visible=rows.filter(j=>filter==='All'||(filter==='Active'?isActive(j):['Complete','Report ready','Plan ready','QA passed','Needs fixes','Untested'].includes(label(j))));
 const selected=sheet?.kind==='result'?rows.find(j=>j.id===sheet.id):null;
 const planning=selected?.spec.role==='orchestrator'&&!teamPlanning(selected);
 const [starting,setStarting]=useState(false);
 function close(){
   if(starting)return;
   if(sheet?.kind==='brief'){
     setBudget(localStorage.getItem('budget-'+project?.id)??'');
     setConservative(localStorage.getItem('budget-queue-'+project?.id)==='on');
     setNotes(localStorage.getItem('direction-'+project?.id)??'');
     setEngine(localStorage.getItem('engine-'+project?.id)??'Auto');
   }
   setSheet(null);board.setError('');
 }
 const dialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{
   if(sheet&&!dialog.current?.open)dialog.current?.showModal();
   if(!sheet&&dialog.current?.open)dialog.current?.close();
   if(sheet)dialog.current?.scrollTo(0,0);
 },[sheet]);
 function compose(draft:Draft={role:'auto',goal:'',scope:''}){
   if(!project){open();return;}
   board.setError('');setSheet({kind:'task',draft});
 }
 function inspect(id:number){setSheet({kind:'result',id});}
 const requested=useRef<string>();
 useEffect(()=>{
   if(!target?.startsWith('task:')||target===requested.current)return;
   const id=Number(target.split(':')[1]);
   if(!rows.some(j=>j.id===id&&j.spec.project_id===project?.id))return;
   requested.current=target;
   inspect(id);
 },[project?.id,rows,target]);
 const waiting=running.find(j=>j.approvals.length>0);
 const warning=board.error&&<button className="deck-error" onClick={()=>{board.setError('');void board.refresh()}}>{board.error} ×</button>;
 return <div className="deck">
  <div className="deck-inner">
   <div className="panorama"><Banner art={art} deck/><div className="deck-copy">
     <div className="deck-kicker"><span className="lamp"/>{project?(actual==='Auto'?'Workspace ready':actual+' workspace'):'Local workspace'}</div>
     <h1 title={project?.name}>{details.title||project?.name||'Command deck'}</h1>
     <div className="hero-buttons">
      <button className="launch" onClick={()=>compose()}><Icon d={ICONS.plus} size={17}/>{project?'New task':'Add a project'}</button>
      {!project&&<button className="deck-btn" onClick={openImport}>Import game</button>}
      {project&&<button className="deck-btn" onClick={()=>{setNotes(details.notes??'');setSheet({kind:'brief'})}}><Icon d={settings}/>Game brief</button>}
      {!!rows.length&&<button className="deck-btn" onClick={()=>{
        tasks.current?.focus({preventScroll:true});tasks.current?.scrollIntoView({block:'start'});
      }}>Tasks · {rows.length}<Icon d="M12 4v16m-6-6 6 6 6-6"/></button>}
     </div>
   </div></div>
   {!sheet&&warning}
   {waiting&&<button className="approval-banner" onClick={()=>inspect(waiting.id)}>{jobName(waiting)} needs your approval <Icon d={arrow}/></button>}
   <Roster project={project} running={running} compose={compose}/>
   <div className="section-head task-heading"><h2 ref={tasks} tabIndex={-1}>Tasks</h2><span className="small-count">{rows.length}</span>
     <div className="deck-filters">{['All','Active','Finished'].map(f=><button key={f} onClick={()=>setFilter(f)} className={filter===f?'chosen':''}>{f}</button>)}</div>
   </div>
   <div className="runs">
     {!visible.length&&<div className="no-runs">
      <span className="empty-sigil"><Icon d="M3 7l9-5 9 5-9 5-9-5zm0 5 9 5 9-5M3 17l9 5 9-5" size={22}/></span>
      <div><strong>{filter==='All'?'Your team is on standby':filter==='Active'?'No active tasks':'No results waiting'}</strong>
      <p>{filter==='All'?'Give the Director a goal to break it into playable steps.':'Launch a task or view your full history.'}</p></div>
      {filter==='All'?<button className="deck-btn" onClick={()=>compose({role:'orchestrator',goal:'',scope:''})}>Plan a feature <Icon d={arrow}/></button>:<button className="deck-btn" onClick={()=>setFilter('All')}>View all</button>}
     </div>}
     {visible.map(j=><button key={j.id} className="run-row" onClick={()=>inspect(j.id)}>
       <Portrait role={j.spec.role} size={30}/><span className="run-copy"><strong>{taskTitle(j)}</strong>
       <small>{jobName(j)} · {nameOf(j.spec.agent)} · {when(j.started)}</small></span>
       {pill(j)}<Icon d={arrow}/></button>)}
   </div>
  </div>
  <dialog className="inspector" ref={dialog} onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===dialog.current)close()}}>
    <div className="inspector-body">
     <button type="button" className="deck-x" aria-label="Close" onClick={close} disabled={starting}><Icon d={ICONS.x} size={18}/></button>
     {sheet?.kind==='brief'&&<div className="brief-form">
       <h2>Game brief</h2><p>Saved locally for {project?.name}. Included in every new task for this project.</p>
       <label>Engine<EngineSelect value={engine} change={setEngine} profile={profile}/></label>
       {direction({...details,notes:''})&&<p style={{whiteSpace:'pre-wrap'}}>{direction({...details,notes:''})}</p>}
       <label>Creative notes and constraints<textarea rows={7} maxLength={1800} placeholder="Core loop, target devices, art direction, frame budget, design rules…" value={rawNotes} onChange={e=>setNotes(e.target.value)}/></label>
       <label>Specialist spend limit in USD<input type="number" min="0" step="any" value={budget} aria-invalid={invalidBudget}
         onChange={e=>setBudget(e.target.value)} placeholder="No limit"/></label>
       {invalidBudget&&<p role="alert">Use a positive amount or clear the field.</p>}
       <p>Studio pauses new launches when project estimates reach the limit, a usage report is missing or a price is unknown. Running work can exceed the limit. Leave blank or use zero to disable.</p>
       <label className="budget-queue"><input type="checkbox" disabled={!(Number(budget)>0)} checked={Number(budget)>0&&conservative}
         onChange={e=>setConservative(e.target.checked)}/>Queue build workers one at a time at 80% of the limit</label>
       <p>With the queue on, build assignments wait for active workers to finish. Retry standalone tasks and trials manually. Check Usage and cost for pending work.</p>
       <p>Detected files and folders</p><div className="markers">{profile.markers.length?profile.markers.map(f=><code key={f}>{f}</code>):'No known project markers yet'}</div>
       <div className="deck-actions"><button className="launch" disabled={invalidBudget} onClick={()=>{
         localStorage.setItem('budget-'+project?.id,budget);
         localStorage.setItem('budget-queue-'+project?.id,Number(budget)>0&&conservative?'on':'off');
         saveDetails(project!.id,{...getDetails(project!.id),notes:rawNotes});saveEngine(project!.id,engine);close()
       }}>Save brief</button></div>
     </div>}
     {sheet?.kind==='task'&&project&&<LaunchForm git={git} initial={sheet.draft} {...{project,agents,profile,notes,models,rows,starting}} engine={actual}
       launch={async (s,isolate)=>{if(starting)return;setStarting(true);try{
         if(s.role==='review'){
           if(running.some(j=>!advisory(j.spec.role)))throw Error('Gameplay work is still running. The Director checks the files before starting QA.');
           const index=await call<GameIndex>('inspect_game',{path:project.path});
           if(!index.entries.length&&!index.profile.markers.length)throw Error('No game files found for this review.');
           const files=testContext(project.path,index,[],s.engine);
           s={...s,prompt:s.prompt+'\n'+files};
         }
         const id=await board.start(s,isolate);setFilter('All');inspect(id);
       }catch(e){board.setError(String(e))}finally{setStarting(false)}}}/>}
     {selected&&<div className="result">
       <div className="sheet-head"><Portrait role={selected.spec.role}/><div><small>{nameOf(selected.spec.agent)} · Task #{selected.id}</small><h2>{jobName(selected)}</h2></div></div>
       {!planning&&<><div className="job-meta">{pill(selected)} <span>{selected.approvals.length?'Waiting for your decision':isActive(selected)?'Working on the assignment':selected.status==='review'?'Agent report below':selected.activity}</span></div>
       <h3>{taskTitle(selected)}</h3></>}
       {selected.warnings.map(w=><p className="advisory" key={w}>{jobWarning(w)}</p>)}
       {!planning&&!!selected.approvals.length&&<WorkerApprovalButton/>}
       {!planning&&selected.approvals.map(p=><PermCard key={p.requestId} perm={p} onRespond={(requestId,optionId)=>void command('answer_job',selected.id,{requestId,optionId})}/>)}
       {!planning&&isActive(selected)&&<button className="stop" onClick={()=>void command('cancel_job',selected.id)}>Stop task</button>}
       {selected.tree&&<ChangeReview key={'patch'+selected.id} job={selected} refresh={()=>{void board.refresh();refresh()}}/>}
       {planning?<DirectorPlan key={selected.id} job={selected} builds={builds}/>:isActive(selected)?
        <ActivityDetails key={selected.id} job={selected}/>:<>
         {selected.spec.role==='review'&&selected.status==='review'?<QualityReview key={selected.id} job={selected}/>:<NativeChecks job={selected}/>}
         {selected.reply&&<div className="deck-reply">{selected.spec.role==='review'&&<b>Playtester report</b>}<Markdown text={selected.spec.role==='import'?parseReply(selected.reply).text:selected.reply}/></div>}
         {!!selected.progress?.updated&&<details><summary>Activity history</summary><ActivityDetails key={selected.id} job={selected}/></details>}
       </>}
       {selected.outcome&&<p>{selected.outcome.model} · {selected.outcome.missing_usage?'Usage unavailable':<>
         {selected.outcome.input_tokens.toLocaleString()} in / {selected.outcome.output_tokens.toLocaleString()} out · {selected.outcome.cost_usd===null?'Unpriced':usd(selected.outcome.cost_usd)+' est.'}
       </>}</p>}
       <details><summary>Sent prompt</summary><pre>{selected.spec.prompt}</pre></details>
       {teamWorker(selected)&&<p>Return to Cloud &amp; Teams to coordinate this work.</p>}
       {!planning&&!teamWorker(selected)&&!isActive(selected)&&<div className="deck-actions">
         <button className="deck-btn" onClick={()=>compose({...selected.spec,role:customIdentity(selected.spec.prompt)?.id??selected.spec.role})}>Run again…</button>
         {selected.spec.role==='import'&&selected.reply&&<button className="deck-btn" onClick={()=>compose({role:'orchestrator',goal:'Create an implementation plan using this onboarding report as evidence. Verify assumptions first.\n'+selected.reply.slice(0,3100),scope:''})}>Plan from report</button>}
         {selected.reply&&!builds.active&&<button className="launch" onClick={()=>compose({role:selected.spec.role==='review'?'code':'review',goal:'Check this assignment and the previous handoff.\n'+selected.spec.goal.slice(0,500)+'\n\nHandoff\n'+selected.reply.slice(-1250),scope:'',engine:selected.spec.engine})}>{selected.spec.role==='review'?'Assign fixes':'Request QA'}<Icon d={arrow}/></button>}
       </div>}
     </div>}
     {sheet&&warning}
    </div>
  </dialog>
 </div>;
}
function EngineSelect({value,change,profile}:{value:string;change:(s:string)=>void;profile:Profile}){
 return <select value={value} onChange={e=>change(e.target.value)}>{Array.from(new Set([...ENGINES,value])).map(n=><option key={n} value={n}>{n==='Auto'&&profile.engine!=='Auto'?'Auto · '+profile.engine:n}</option>)}</select>
}
function LaunchForm({git,initial,project,agents,profile,notes,models,rows,engine,launch,starting}:{
 initial:Draft;project:Project;agents:AgentStatus[];profile:Profile;notes:string;models:Props['models'];rows:Job[];engine:string;git:boolean;launch:(s:Spec,isolate:boolean)=>void;starting:boolean
}){
 const [isolate,setIsolate]=useState(false);
 const [goal,setGoal]=useState(initial.goal);
 const [role,setRole]=useState(initial.role);
 const profiles=useCustomAgents(project.id);
 const custom=profiles.find(a=>a.id===role);
 const missing=role.startsWith('custom-')&&!custom;
 const specialist=roleOf(custom?.role??(role==='auto'?suggest(goal):role));
 const [target,setTarget]=useState(initial.engine??engine);
 const [scope,setScope]=useState(initial.scope);
 const installed=agents.filter(a=>a.installed&&a.auth!=='signed out'&&(!isServer(a.id)||a.auth==='configured'));
 const last=localStorage.getItem('worker-'+project.id+'-'+specialist.id);
 const [pick,setPick]=useState(initial.agent??'');
 const agent=pick||(installed.some(a=>a.id===last)?last:installed[0]?.id) || '';
 const [level,setLevel]=useState(initial.effort??'');
 const [model,setModel]=useState(initial.model??'');
 const [override,setOverride]=useState<string|null>(null);
 const [advanced,setAdvanced]=useState(false);
 const provider=models[agent];
 const options=provider?.models??(isServer(agent)?[]:rows.find(j=>j.spec.agent===agent&&j.models.length)?.models??[]);
 const selectedModel=options.includes(model)?model:'';
 const effortField=provider?.settings?.find(s=>['thinkingEffort','effort','reasoning_effort','thought_level'].includes(s.id));
 const choices=choiceValues(effortField?.options);
 const preferred=level||specialist.effort;
 const effort=choices.length&&!choices.includes(preferred)?(choices.find(v=>v===effortField?.currentValue)??choices[0]):preferred;
 const writable=!advisory(specialist.id);
 const area=specialist.id==='branding'?'Branding':specialist.id==='concept'?'Art/References':writable?scope.trim():'';
 const actual=target==='Auto'?profile.engine:target;
 let auto=compileBrief(specialist.id,actual,profile,notes,agentInput(goal,noProseEnabled(project.id)),area);
 let problem='';
 if(missing){auto='';problem='This custom agent is no longer on the roster. Choose another specialist.'}
 if(custom)auto=customBrief(custom)+'\n\n'+auto;
 if(specialist.id==='orchestrator'){
   try{auto=withCustomRoster(auto,project.id)}
   catch(e){problem=e instanceof Error?e.message:String(e)}
 }
 const prompt=override??auto;
 const valid=!problem&&!!goal.trim()&&!!prompt.trim()&&installed.some(a=>a.id===agent)&&!starting;
 const submit=()=>{
    if(!valid)return;
    localStorage.setItem('worker-'+project.id+'-'+specialist.id,agent);
    launch({project_id:project.id,role:specialist.id,agent,model:selectedModel||null,effort,scope:area,engine:actual,goal:goal.trim(),prompt},git&&writable&&isolate);
 };
 return <div className="brief-form" style={tone(specialist.color)}>
    <div className="sheet-head"><Portrait role={specialist.id} size={48}/><div><small>{project.name} / New task</small><h2>{missing?'Unavailable agent':custom?.name??specialist.name}</h2></div></div>
    {custom&&<p>{specialist.name} · {custom.description}</p>}
    {problem&&<p className="advisory" role="alert">{problem}</p>}
    <label>Assignment<textarea autoFocus rows={3} maxLength={4000} placeholder={specialist.example} value={goal} onKeyDown={e=>{if(e.ctrlKey&&e.key==='Enter')submit()}} onChange={e=>{setGoal(e.target.value);setOverride(null)}}/></label>
    {!goal&&<button className="example" onClick={()=>setGoal(specialist.example)}>Try an example <Icon d={arrow} size={13}/></button>}
    <div className="fields"><label>Specialist<select value={role} onChange={e=>{setRole(e.target.value);setLevel('');setModel('');setOverride(null)}}>
      <option value="auto">Auto · {roleOf(suggest(goal)).name}</option>
      {missing&&<option value={role} disabled>Unavailable agent</option>}
      {!!profiles.length&&<optgroup label="Custom agents">{profiles.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</optgroup>}
      {ROLES.map(r=><option value={r.id} key={r.id}>{r.name}</option>)}
    </select></label>
    <label>Run with<select value={agent} onChange={e=>{setPick(e.target.value);setModel('');setLevel('')}}>{!installed.length&&<option value="">Choose a provider</option>}{agents.map(a=><option key={a.id} value={a.id} disabled={!installed.includes(a)}>{a.name}{installed.includes(a)?'':' · needs setup'}</option>)}</select></label></div>
    {writable&&<label>File scope <small>Optional · comma-separated paths</small><input placeholder="e.g. src/player, tests/jump.ts" value={specialist.id==='branding'?area:scope} readOnly={specialist.id==='branding'||specialist.id==='concept'} maxLength={500} onChange={e=>{setScope(e.target.value);setOverride(null)}}/></label>}
    <p>{writable?(area?'Overlapping task assignments will be blocked.':'Without a scope, this task reserves the whole project for edits.'):'This role is instructed to inspect only.'} Scope is guidance for the CLI. Review tool requests before approving.</p>
    {git&&writable&&<label className="inline-option"><input type="checkbox" checked={isolate} onChange={e=>setIsolate(e.target.checked)}/>Use a detached Git worktree · clean baseline required</label>}
    <button className="advanced" onClick={()=>setAdvanced(!advanced)}><Icon d={settings}/>{actual==='Auto'?'Auto engine':actual} · {effort} effort · {selectedModel||'Default model'}<span>{advanced?'−':'+'}</span></button>
    {advanced&&<div className="fields">
     <label>Engine<EngineSelect profile={profile} value={target} change={s=>{setTarget(s);setOverride(null)}}/></label>
     <label>Effort<select value={effort} onChange={e=>setLevel(e.target.value)}>{(choices.length?choices:['low','medium','high']).map(l=><option key={l}>{l}</option>)}</select></label>
     <label className="model-option">Available model<select value={selectedModel} onChange={e=>setModel(e.target.value)}><option value="">Agent default</option>{options.map(m=><option key={m}>{m}</option>)}</select></label>
     {!options.length&&<p>Models appear after the first connection or task.</p>}
    </div>}
    <details><summary>Prompt preview <span>{prompt.length.toLocaleString()} chars</span></summary>
      <textarea rows={10} className="raw-prompt" value={prompt} onChange={e=>setOverride(e.target.value)} maxLength={Math.max(12000,auto.length)}/>
      {override!==null&&<button className="example" onClick={()=>setOverride(null)}>Restore automatic prompt</button>}
      <p>Updating your assignment, engine, scope or role regenerates this prompt.</p>
    </details>
    {!installed.length&&<p className="advisory">Open AI providers in the top bar to connect an agent.</p>}
    <div className="deck-actions"><small>One agent session</small><button className="launch" disabled={!valid} onClick={submit}><Icon d={send}/>{starting?'Launching…':'Launch agent'}</button></div>
 </div>
}
