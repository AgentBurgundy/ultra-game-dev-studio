import {QualityReview} from './QualityReview';
import {customIdentity} from './customAgents.ts';
import {BuildCheckpoint} from './BuildCheckpoint';
import {buildRoute} from './buildRoute';
import {RoutineApproval,WorkerApprovalButton} from './WorkerApprovals';
import {layoutIssue,planEngine,recoveryDraft} from './buildReadiness';
import {finalReport} from './briefContext';
import {reviewFacts} from './quality';
import {providedPrefix} from './attachments';
import {conceptLabel} from './conceptArt';
import {useCallback,useId,useRef,useState} from 'react';
import {Icon,ICONS,short} from './kit';
import {modelStatus,roleKey} from './modelRouting';
import {CopyText} from './CopyText';
import {fixRequest,polishRequest} from './iteration';
import {sharedDesign} from './planEdits';
import {PlanChange} from './PlanChanges';
import {roomSlot,roomTask} from './firstPlayable';
import {RoomReview} from './RoomReview';
import {selectBaseline} from './qaBaseline';
import {Picture} from './DirectorAssets';
import {call} from './game';
import {Portrait} from './pixel';
import {isActive,roleOf,type Job} from './specialists';
import type {Builds} from './useBuilds';
import {blockedReason,jobLabel,stepName,taskSummary,findLinks,finished,taskTitle,interruptedRig,rigFiles,primaryRigs,timedOut} from './workflow';
import {Markdown} from './markdown';
import {PermCard} from './panels';
import {activity,jobWarning} from './activity';
import {hudModule,nativeHudRevision,type ModuleEdit} from './hudRecovery';
import {unrealSourceWork,unrealHandoff} from './unrealDelivery';
import {ActivityDetails} from './AgentActivity';
import './production.css';
import './build-progress.css';

type Patch={patch:string;tree:string;applied:boolean};
export function ChangeReview({job,refresh}:{job:Job;refresh:()=>void}){
 const [view,setView]=useState<Patch>();
 const [busy,setBusy]=useState(false);
 const [err,setErr]=useState('');
 async function review(change:boolean){
   if(busy)return;
   setBusy(true);setErr('');
   try{
     const result=await call<Patch>('review_changes',{projectId:job.spec.project_id,id:job.id,expected:change?view?.patch:null,reverse:change&&!!view?.applied});
     setView(result);if(change)refresh();
   }catch(e){setErr(String(e));setView(undefined)}finally{setBusy(false)}
 }
 return <div className="asset-detail">
   <small>Detached worktree · {view?.applied??job.applied?'Applied':'Kept separate'}</small>
   <code>{job.tree}</code>
   {!job.ended?null:<button className="deck-btn" disabled={busy} onClick={()=>review(false)}>Review source changes</button>}
   {err&&<p className="deck-error">{err}</p>}
   {view&&<><pre className="patch-view">{view.patch||'No source changes.'}</pre>
     {view.patch&&<button className="launch" disabled={busy} onClick={()=>review(true)}>{view.applied?'Reverse this patch':'Apply patch to project'}</button>}</>}
 </div>
}

export function ConceptReview({job,builds}:{job:Job;builds:Builds}){
 const run=builds.get(job);
 const [comment,setComment]=useState('');
 const [subject,setSubject]=useState('');
 const [error,setError]=useState('');
 const [zoom,setZoom]=useState('');
 const dialog=useRef<HTMLDialogElement>(null);
 const busy=run.deciding||run.changing||!!builds.active;
 const items=builds.steps(job,run);
 const hud=items.find(t=>t.scope==='Art/UI/plan-'+job.id);
 const offerHud=items.some(t=>t.role==='interface')&&items.some(t=>t.role==='model-3d');
 const decide=(feedback?:string)=>{
   setError('');
   void builds.decide(job,feedback).catch(e=>setError(String(e)));
 };
 return <section className="concept-review" aria-label="Review concept art">
   <header><Portrait role="concept" size={32}/><div><strong>Review concept art</strong>
     <small>{taskTitle(job)} · {run.references.length} {run.references.length===1?'image':'images'} · Version {(run.revision||0)+1}</small></div></header>
   {run.feedback&&<p>Requested changes · {run.feedback}</p>}
   <div className="concept-sheets" key={run.fingerprint}>
     {run.references.map(path=><button type="button" key={path} title={'Enlarge '+path} onClick={()=>{setZoom(path);dialog.current?.showModal()}}>
       <Picture id={run.project} path={path}/>
       <span>{conceptLabel(path)}</span>
     </button>)}
   </div>
   <p>Select an image to enlarge it. Approve the set to start production.</p>
   {run.references.length>1&&<label className="concept-target">Feedback for
     <select value={subject} disabled={busy} onChange={e=>setSubject(e.target.value)}>
       <option value="">Entire set</option>
       {run.references.map(path=><option key={path} value={path}>{conceptLabel(path)}</option>)}
     </select>
   </label>}
   {offerHud&&<label className="hud-option"><input type="checkbox" checked={!!hud} disabled={busy} onChange={e=>builds.setHud(job,e.target.checked)}/>Add a Pixel artist for HUD icons only</label>}
   <textarea aria-label="Concept feedback" placeholder="What should the artist change?" rows={2} maxLength={1800} value={comment} onChange={e=>setComment(e.target.value)}/>
   <footer>
     <button className="deck-btn" disabled={busy||!comment.trim()} onClick={()=>decide(subject&&run.references.includes(subject)?'Change only '+subject.split('/').pop()+'. '+comment:comment)}>Request changes</button>
     <button className="launch" disabled={busy||!!comment.trim()} onClick={()=>decide()}>Approve &amp; continue</button>
   </footer>
   {error&&<p role="alert">{error}</p>}
   <dialog ref={dialog} className="asset-dialog" onClose={()=>setZoom('')}>
     {zoom&&<div><header><strong>{zoom}</strong><button className="deck-btn" onClick={()=>dialog.current?.close()}>Close</button></header>
       <Picture id={run.project} path={zoom}/></div>}
   </dialog>
 </section>;
}

type PlanProps={job:Job;builds:Builds;inChat?:boolean;prepare?:(text:string)=>void;showFrames?:(task:number,plan:number)=>void;inspect?:(id:number)=>void};

export function DirectorPlan(props:PlanProps){
 // A new plan can reuse the same slot numbers. Keep open rows and drafts local to this plan.
 return <PlanCard key={props.job.id} {...props}/>;
}

function PlanCard({job,builds,inChat=false,prepare,showFrames,inspect}:PlanProps){
 const {board}=builds;
 const run=builds.get(job);
 const planning=isActive(job);
 const items=job.status==='review'?builds.steps(job,run):[];
 const layout=items.length?layoutIssue(planEngine(job,items,builds.index?.profile.engine||'Auto'),items):undefined;
 const recovery=layout&&prepare?recoveryDraft(job,localStorage.getItem('engine-'+run.project)||'Auto'):undefined;
 const sent=run.linked?run.links:findLinks(job,items,board.rows,run.links);
 const reviewing=run.review==='pending';
 const tasks=items.map(item=>{
   const t=board.rows.find(j=>j.id===sent[item.slot]);
   if(t&&item.customAgentId)item.customAgentName=customIdentity(t.spec.prompt)?.name??item.customAgentName;
   if(t&&run.missing?.[t.id])return {...t,status:'failed'};
   return t&&item.role==='concept'&&run.review?{...t,status:'review',approvals:[],reply:'Reference art saved.'}:t;
 });
 const running=planning?[job]:tasks.filter((j):j is Job=>!!j&&isActive(j));
 const live=running[0];
 const pending=running.some(j=>j.approvals.length);
 const completed=tasks.map((t,i)=>finished(t)&&!(reviewing&&items[i].role==='concept'));
 const rows=items.map((item,i)=>{
   const t=tasks[i];
   const artDecision=item.role==='concept'&&run.review;
   const waiting=item.dependsOn.filter(n=>items[n-1]&&!completed[n-1]);
   const reason=t?.status==='review'&&!completed[i]?blockedReason(t):'';
   const missing=t&&run.missing?.[t.id];
   const label=artDecision?(reviewing?'Review art':'Approved'):!t?(run.stopped?'Stopped':run.planOnly?'Planned':waiting.length||reviewing?'Waiting':'Queued'):
     missing?'Missing output':jobLabel(t);
   const problem=missing||reason||(t&&['failed','interrupted'].includes(t.status)?t.activity:'');
   const kind=t?.approvals.length||artDecision&&reviewing?'approval':t&&isActive(t)?'live':completed[i]?'done':
     t&&!run.stopped&&!artDecision?'attention':'queued';
   return {item,i,waiting,label,problem,reason,kind};
 });
 const done=completed.filter(Boolean).length;
 const activeRows=rows.filter(r=>r.kind==='live');
 const problems=rows.filter(r=>r.kind==='attention');
 const complete=!reviewing&&!!items.length&&done===items.length&&!run.issue&&!run.active&&!run.stopped&&!run.changing;
 const room=items[0]?.slot===roomSlot;
 const roomReport=room&&!run.active&&!run.stopped&&run.firstPlayable?.reviewId?tasks.find(t=>t?.id===run.firstPlayable?.reviewId):undefined;
 const route=!roomReport&&!run.planOnly&&!run.stopped&&!complete&&!run.changing?buildRoute(rows,planEngine(job,items,builds.index?.profile.engine||'Auto'),run.entry):undefined;
 const interrupted=tasks.find((t,i)=>interruptedRig(t,items[i]));
 const saved=interrupted&&builds.index?
   unrealSourceWork(interrupted.spec.engine,interrupted.spec.role,interrupted.spec.scope)?
     unrealHandoff(interrupted.spec.scope,builds.index.entries):rigFiles(builds.index,interrupted.spec.scope):[];
 const rigs=primaryRigs(saved);
 const canResume=interrupted&&!run.active&&!live&&!reviewing&&!run.stopped;
 const rigIssue=canResume&&(!run.issue||run.issue.includes(interrupted.activity))?
   (timedOut(interrupted)?'An earlier Studio build timed out this task. The Rigger can now run without a time limit.':'The Rigger was interrupted before the handoff.')+
   (saved.length?' Continue to check the saved files and finish the handoff.':' Continue to check for partial work and resume rigging.'):'';
 const issue=rigIssue||run.issue||(!complete&&layout)||(!planning&&!items.length?(job.status==='review'?'The Director returned an incomplete plan. No tasks were started.':job.activity):'');
 const [err,setErr]=useState('');
 const [notice,setNotice]=useState('');
 const [editing,setEditing]=useState<{slot:number;text:string;grant?:ModuleEdit}>();
 // Keep unsent wording when switching rows, never carry a scope grant across edits.
 const [drafts,setDrafts]=useState<Partial<Record<number,string>>>({});
 const [extraAssets,setExtraAssets]=useState<Record<number,string>>({});
 const [saving,setSaving]=useState(false);
 const [showTasks,setShowTasks]=useState<boolean>();
 const [full,setFull]=useState(false);
 const card=useRef<HTMLElement>(null);
 const listId=useId();
 const [opened,setOpened]=useState<Record<number,boolean>>({});
 const [lastJump,setLastJump]=useState<number>();
 // Place the whole editor before the first paint, including any permission
 // above the text field. A deferred scroll can move a control mid-click.
 const focusEditor=useCallback((form:HTMLFormElement|null)=>{
   const field=form?.querySelector('textarea');
   if(!form||!field)return;
   field.focus({preventScroll:true});
   form.scrollIntoView({block:'center'});
   field.scrollIntoView({block:'nearest'});
 },[]);
 function focusStep(slot:number,selector='.step-toggle',ifUnfocused=false){
   requestAnimationFrame(()=>{
     if(ifUnfocused&&document.activeElement!==document.body)return;
     const target=card.current?.querySelector<HTMLElement>('.build-step[data-slot="'+slot+'"] '+selector);
     if(!target)return;
     target.focus({preventScroll:true});
     target.scrollIntoView({block:'center'});
   });
 }
 function visit(slot:number){
   setShowTasks(true);
   setOpened(prev=>({...prev,[slot]:true}));
   setLastJump(slot);
   focusStep(slot);
 }
 function discard(slot:number){
   setDrafts(notes=>({...notes,[slot]:undefined}));
   setEditing(undefined);setErr('');
   focusStep(slot,'.edit-step');
 }
 function jumpLink(targets:typeof rows,kind:'attention'|'active'){
   if(!targets.length)return null;
   const next=targets[(targets.findIndex(r=>r.item.slot===lastJump)+1)%targets.length];
   const label=kind==='attention'?(targets.length===1?'Review issue':targets.length+' issues'):targets.length+' active';
   const title='Go to step '+(next.i+1)+' · '+stepName(next.item)+' · '+next.label;
   return <button type="button" className="build-jump" data-kind={kind} title={title} aria-label={label+'. '+title}
     onClick={()=>visit(next.item.slot)}>
     <Icon d={kind==='attention'?ICONS.warn:'M4 12h4l3-7 4 14 2-7h3'} size={14}/>{label}
     <Icon d="M9 6l6 6-6 6" size={12}/>
   </button>;
 }
 const expanded=showTasks??(!inChat||!complete);
 const busy=saving||run.changing||run.deciding;
 const otherBuild=[builds.active,builds.pending].some(b=>b&&b.id!==job.id);
 const canEdit=!layout&&!otherBuild&&!run.testOnly&&job.spec.agent!=='imported'&&
   [builds.active,builds.pending,builds.lastBuild].some(b=>b?.id===job.id);
 const preparations=canEdit&&!run.active&&!editing?tasks.flatMap((t,i)=>{
   if(t?.status!=='review'||t.spec.engine!=='Unreal'||t.spec.role!=='code'||!rows[i].reason)return [];
   const slot=items[i].slot;
   const offer=builds.preparationOffer(job,slot,t.id);
   return offer?[{slot,id:t.id,scope:offer.scope,required:offer.required}]:[];
 }):[];
 const canStop=run.active||live||reviewing||(!run.planOnly&&!run.stopped&&!complete&&!run.complete&&items.length>0);
 async function change(action:()=>Promise<string>,changedSlot?:number){
   if(busy)return;
   setSaving(true);setErr('');setNotice('');
   try{
     setNotice(await action());
     if(changedSlot!==undefined)setDrafts(notes=>({...notes,[changedSlot]:undefined}));
     if(changedSlot===undefined||changedSlot===editing?.slot){
       setEditing(undefined);
       if(changedSlot!==undefined)focusStep(changedSlot,'.edit-step',true);
     }
   }
   catch(e){setErr(e instanceof Error?e.message:String(e))}
   finally{setSaving(false)}
 }
 const last=tasks[tasks.length-1];
 const verdict=complete&&last?.spec.role==='review'?jobLabel(last):undefined;
 const report=last?finalReport(last):'';
 const brief=report.split('\n').find(line=>verdict==='Needs fixes'&&/^[#*\s-]*FAIL\b/i.test(line))||report.split('\n')[0];
 const facts=verdict&&last?reviewFacts(last.reply,last):undefined;
 const comparison=verdict&&last?selectBaseline(board.rows.filter(j=>j.id<last.id),last.spec.project_id,last.spec.engine,run.baselineId):undefined;
 const {beats,slice}=sharedDesign(job,run);
 const summary=facts?.pass&&facts.nativeIssue?facts.nativeIssue.check+(facts.nativeIssue.status==='Failed'?' failed.':' was skipped.')+' Studio could not confirm the Playtester’s pass.':
   facts?.pass&&verdict==='Untested'?'The Playtester reported a pass. Studio could not verify the required evidence.':brief.length>300?brief.slice(0,300)+'…':brief;
 const state=run.changing?(run.stopped?'Cancelling build…':'Updating tasks…'):builds.packaging?.(run)?'Packaging and verifying Unreal player…':builds.preparingUnity?.(run)?'Preparing Unity project…':reviewing?'Review concept art':pending?'Needs approval':run.stopped?'Stopped':planning?'Planning':issue?'Paused':complete?(verdict??'Team finished'):run.active?(running.length>1?running.length+' specialists active':live?stepName(items[tasks.indexOf(live)])+' working':'Checking files'):run.planOnly?'Plan ready':'Ready to continue';
 return <section ref={card} className="build-card" data-verdict={verdict} data-plan={job.id} aria-label="Director progress">
   <div className="build-head">
     <div><small className={pending||issue||roomReport||verdict==='Needs fixes'||verdict==='Untested'?'attention':run.active||planning?'pulse':''} role="status">{roomReport?'Review the first playable':state}</small>
       <strong>{taskTitle(job)}</strong><small className="model-caption">{job.spec.agent} · {modelStatus(job).model} · {job.spec.engine}</small></div>
     {canStop&&<button className="deck-btn stop-build" title="Stop this build and keep files already written" onClick={()=>void change(()=>builds.stop(run))} disabled={busy}>Cancel build</button>}
   </div>
   {notice&&<p className="build-note" role="status">{notice}</p>}
   {(run.active||planning)&&!run.stopped&&<RoutineApproval/>}
   {run.fileUndoIssue&&<p className="build-note">{run.fileUndoIssue}</p>}
   {run.fileUndo&&<BuildCheckpoint key={run.fileUndo.stamp} snapshot={run.fileUndo} projectId={job.spec.project_id} planId={job.id}
     disabled={!!(busy||live||builds.active||otherBuild)} refresh={()=>void board.refresh()}/>}
   {roomReport&&run.firstPlayable?.player?<RoomReview key={roomReport.id} job={roomReport} player={run.firstPlayable.player}
     disabled={!!busy||!canEdit} change={change} inspect={inspect} decide={choice=>builds.decideRoom(job,roomReport.id,choice)}/>:
     room&&!run.stopped&&<p className="build-note">First playable · Build one room with temporary art and check control, choice and retry. Production waits for your approval.</p>}
   {!!run.planningEdits?.length&&<div className="build-note" role="status"><b>Changes saved for this plan</b>
     {run.planningEdits.map((edit,i)=><div key={i}>{edit.revise}</div>)}
   </div>}
   {run.editInbox?.map((pending,i)=><PlanChange key={run.editVersion+'-'+i} pending={pending}
     items={items} disabled={!!busy||!canEdit} resolve={slots=>void change(()=>builds.resolveEdit(job,pending,slots))}/>)}
   {!!run.exclusions?.length&&<p className="build-note">Excluded from this build · {run.exclusions.join(', ')}</p>}
   {!!run.editInputs?.length&&<p className="build-note">Added references · {run.editInputs.map(s=>s.split('/').pop()).join(', ')}</p>}
    {planning&&run.planOnly&&<button className="deck-btn" disabled={busy} onClick={async()=>{
     try{await builds.startWhenReady(job);setNotice('The team will start when the plan is ready.')}
     catch(e){setErr(String(e))}
   }}>Build when ready</button>}
   {running.length>1&&running.some(j=>!j.approvals.length)&&<p className="build-note" role="status">Working now · {running.filter(j=>!j.approvals.length).map(j=>stepName(items[tasks.indexOf(j)])).join(', ')}</p>}
   {planning&&(inChat?<p className="build-note">{activity(job).summary}</p>:<ActivityDetails job={job}/>)}
   {!!items.length&&(beats.length>0||slice.playtest)&&<details className="play-direction">
     <summary>What to playtest{!!run.mechanics?.length&&<span>Revision {run.mechanics.length}</span>}{run.baselineId&&<span>Compare with #{run.baselineId}</span>}</summary>
     {slice.moment&&<p>{slice.moment}</p>}
     {beats.length>0&&<ol>{beats.map((beat,i)=><li key={i}><b>{beat.trigger}</b>
       <div>{beat.response}</div><small>{beat.check}</small></li>)}</ol>}
     {slice.playtest&&<p><b>Try it</b> {slice.playtest}</p>}
   </details>}
   {board.error&&live&&<p className="build-issue">{board.error}</p>}
   {route&&<div className="build-note qa-build-route" aria-label="Path to a playable build">
     <b>Before Play</b>
     <div>{route.steps.map((i,n)=><span key={i}>
       {n>0&&' → '}
       <button className="deck-btn" type="button" onClick={()=>{
         const slot=items[i].slot;
         visit(slot);
         if(route.repair&&canEdit&&!busy)requestAnimationFrame(()=>{
           card.current?.querySelector<HTMLButtonElement>('.build-step[data-slot="'+slot+'"] .edit-step')?.click();
         });
       }}>{stepName(items[i])}{n>0?' · '+rows[i].label:''}</button>
     </span>)}</div>
     <small>{short(route.reason,220)}</small>
   </div>}
   {!!items.length&&<div className="build-overview">
     <div className="step-meter" role="progressbar" aria-label="Finished assignments" aria-valuenow={done} aria-valuemin={0} aria-valuemax={items.length}
       aria-valuetext={done+' of '+items.length+' tasks finished'}>
       {rows.map(({item,i,kind,label})=><i key={item.slot} className={kind} title={(i+1)+'. '+stepName(item)+' · '+label}/>)}
     </div>
     <div className="build-controls">
       <button type="button" className="team-toggle" aria-expanded={expanded} aria-controls={listId} onClick={()=>setShowTasks(!expanded)}>
         <span>{expanded?'Hide assignments':'Show assignments'}</span>
         <span>{run.planOnly?items.length+' planned':done+' / '+items.length+' finished'}</span>
       </button>
       {jumpLink(activeRows,'active')}
       {jumpLink(problems,'attention')}
     </div>
   </div>}
   <div id={listId} hidden={!expanded}>
   {expanded&&items.map((item,i)=>{
     const t=tasks[i];
     const planned=builds.route(roleKey(item),run.agent?{agent:run.agent,model:run.model??null}:job.spec);
     const model=t?modelStatus(t):null;
     const checking=t&&run.rigChecks?.[t.id];
     const delivery=t&&run.deliveries?.[t.id];
     const {waiting,label,problem,reason,kind}=rows[i];
     const open=!!opened[item.slot];
     const rowId=listId+'-'+item.slot;
     const editable=canEdit&&item.role!=='concept'&&(!t?.tree||t.applied);
     const draft=editable&&editing?.slot===item.slot?editing:undefined;
     const feedback=run.revisions?.[item.slot];
     const handoff=reason&&t&&builds.index&&unrealSourceWork(t.spec.engine,item.role,item.scope)?
       unrealHandoff(item.scope,builds.index.entries):[];
     const hud=reason&&t?.spec.engine==='Unreal'&&item.role==='interface'&&item.scope.split(',').some(p=>/^Source[\\/]/i.test(p.trim()));
     const moduleFile=hud&&t&&draft?hudModule(item,t,builds.index):undefined;
     const staleGrant=draft?.grant&&(draft.grant.job!==t?.id||draft.grant.path!==moduleFile);
     const saveOnly=reviewing||!!run.planOnly;
     const needsFeedback=saveOnly||!t;
     const editLabel=draft&&open?'Editing':draft||drafts[item.slot]!==undefined?'Resume edit':t&&!saveOnly?'Edit & retry':'Edit task';
     const applyLabel=saveOnly?'Save changes':!run.active?(t?'Retry & resume':'Save & resume'):!t?'Update task':isActive(t)?'Stop & retry':'Retry task';
     const name=stepName(item);
     const summary=taskSummary(item);
     const modelLine=t?'Task #'+t.id+' · '+t.spec.agent+' · '+model!.label+' '+model!.model+
       (model!.requested!==model!.model?' · Requested '+model!.requested:'')+' · Effort '+t.spec.effort:
       'Planned · '+planned.agent+' · '+(planned.blocked?'Selection unavailable':planned.model||'Provider default');
     return <div key={item.slot}>
       <div className="build-step" data-slot={item.slot} data-kind={kind}>
         <div className="step-row">
           <button type="button" className="step-toggle" aria-expanded={open} aria-controls={rowId}
             onClick={()=>setOpened(prev=>({...prev,[item.slot]:!open}))}>
             <Portrait role={item.role} size={28}/>
             <span className="step-copy"><b>{i+1}. {name}{item.scope.startsWith('Art/UI/')?' · HUD only':item.role==='textures'&&items.some(t=>t.role==='model-3d')?' · Effects':''}</b>
               <small>{checking&&t&&isActive(t)?'Checking the saved rigs from task #'+checking+'.':summary}</small>
               {!t&&planned.blocked&&<small className="step-problem">{planned.reason}</small>}
               {t&&isActive(t)&&!t.approvals.length&&<small className="step-update">{activity(t).summary}</small>}
               {open&&delivery?.result&&<small className="step-update">Output · {delivery.result}{delivery.path&&' · '+delivery.path}{delivery.check&&' · '+delivery.check}</small>}
               {problem&&!open&&<small className="step-problem">{short(problem,160)}</small>}
               {feedback&&!open&&<small className="step-update">Updated · {short(feedback,120)}</small>}
               {!t&&waiting.length>0&&!run.stopped&&!run.planOnly&&<small className="needs-steps">Waiting for {waiting.length>3?waiting.length+' tasks':waiting.map(n=>stepName(items[n-1])).join(', ')}</small>}
             </span>
             <em className="step-state" data-state={label}>
               {kind==='attention'||kind==='approval'?<Icon d={kind==='approval'?ICONS.shield:ICONS.warn} size={13}/>:
                 kind==='done'&&<Icon d={label==='Needs fixes'||label==='Untested'?ICONS.warn:ICONS.check} size={13}/>}
               {label}
             </em>
             <Icon d={open?'M6 15l6-6 6 6':'M6 9l6 6 6-6'} size={15}/>
           </button>
           {editable&&<button type="button" className="deck-btn edit-step" disabled={busy} aria-label={editLabel+' · '+name+' · Step '+(i+1)}
             onClick={e=>{
               if(draft&&open){
                 focusEditor(e.currentTarget.closest('.build-step')?.querySelector('form')??null);
                 return;
               }
               setShowTasks(true);
               setOpened(prev=>({...prev,[item.slot]:true}));
               if(!draft){
                 if(editing)setDrafts(notes=>({...notes,[editing.slot]:editing.text!==(run.revisions?.[editing.slot]||'')?editing.text:undefined}));
                 setEditing({slot:item.slot,text:drafts[item.slot]??feedback??''});
               }
               setErr('');setNotice('');
             }}>{editLabel}</button>}
         </div>
         <div className="step-info" hidden={!open} id={rowId}>
           {draft&&open?<form ref={focusEditor} className="step-feedback" onSubmit={e=>{
             e.preventDefault();
             if(busy||needsFeedback&&!draft.text.trim())return;
             if(!staleGrant)void change(()=>builds.revise(job,item.slot,draft.text.trim(),draft.grant,undefined,!!feedback),item.slot);
           }} onKeyDown={e=>{
             if(e.nativeEvent.isComposing)return;
             if(e.key==='Escape'){e.preventDefault();e.stopPropagation();if(!busy)discard(item.slot)}
             if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)&&e.target instanceof HTMLTextAreaElement){
               e.preventDefault();e.stopPropagation();if(!busy)e.currentTarget.requestSubmit();
             }
           }}>
             {reason&&<div className="retry-context">
               <b>Blocked on task #{t!.id}</b>
               <p>{short(reason,550)}</p>
               {item.scope&&<small>Assigned files and folders · {item.scope}</small>}
               {!!handoff.length&&<p>Found {handoff.length} source or tool files. Retry checks this work in place. Integration handles shared imports and playback.</p>}
               {hud&&<div className="hud-options">
                 <button className="deck-btn use-native-hud" type="button" disabled={busy}
                   onClick={()=>setEditing({...draft,text:nativeHudRevision,grant:undefined})}>Use native HUD</button>
                 <small>Fill in a retry that keeps the existing HUD. Integration will need to rebuild and run the latest tests.</small>
               </div>}
               {moduleFile&&<label className="module-edit">
                 <input type="checkbox" checked={!!draft.grant&&!staleGrant} disabled={busy}
                   onChange={e=>setEditing({...draft,grant:e.target.checked?{job:t!.id,path:moduleFile}:undefined})}/>
                 <span>Allow UI dependency edits for this retry only<code>{moduleFile}</code></span>
               </label>}
             </div>}
             <label>Changes for {stepName(item)}
               <textarea rows={3} maxLength={2000} disabled={busy} value={draft.text}
                 placeholder={needsFeedback?'What should the specialist do differently?':'Describe changes or leave blank to retry the same task.'}
                 onChange={e=>setEditing({...draft,text:e.target.value})}/>
             </label>
             {feedback&&<small>These are the current instructions. Keep each constraint you still want or edit its line to replace it.</small>}
             <small>{saveOnly?reviewing?'Work waits for concept approval.':'Changes take effect when you run the plan.':
               t?(isActive(t)?'Studio stops this attempt. ':'')+'Dependent tasks rerun with the new result. Existing files stay in place.':
               'This updates the assignment before it starts.'}</small>
             {staleGrant&&<p role="alert">The task or module file changed. Discard this edit and reopen the assignment.</p>}
             {err&&<p role="alert">{err}</p>}
             <footer>
               <button type="button" className="deck-btn discard-revision" disabled={busy} onClick={()=>discard(item.slot)}>Discard</button>
               <button type="submit" className="launch apply-revision" title={applyLabel+' (Ctrl or ⌘ + Enter)'} disabled={busy||!!staleGrant||needsFeedback&&!draft.text.trim()}>{applyLabel}</button>
             </footer>
           </form>:feedback&&<p className="step-revision"><b>Requested changes</b> {feedback}</p>}
           {open&&<>
             {problem&&!(reason&&draft)&&<p className="build-issue">{problem}</p>}
             {!!waiting.length&&!run.stopped&&<div className="step-dependencies">Waiting for
               {waiting.map(n=><button type="button" key={n} onClick={()=>visit(items[n-1].slot)}>
                 {n}. {stepName(items[n-1])}<Icon d="M9 6h9v9M18 6L6 18" size={12}/>
               </button>)}
             </div>}
             {t&&!inspect&&isActive(t)&&<ActivityDetails key={t.id} job={t}/>}
             {item.goal!==summary&&(item.goal.length>280?
               <details className="assignment-brief"><summary>Assignment details</summary><Markdown text={item.goal}/></details>:
               <Markdown text={item.goal}/>)}
             {t?.spec.prompt&&<details className="assignment-brief"><summary>Agent instructions</summary>
               <CopyText value={t.spec.prompt} label="Copy brief"/><pre>{t.spec.prompt}</pre>
             </details>}
             {t&&!isActive(t)&&t.reply&&<details className="assignment-brief" key={t.id}>
               <summary>Specialist report</summary>
               <CopyText value={t.reply} label="Copy report"/>
               <div className="step-report"><Markdown text={t.reply}/></div>
             </details>}
             {(t?.spec.scope||item.scope)&&!(reason&&draft)&&<small className="step-scope">Assigned files and folders · {t?.spec.scope||item.scope}</small>}
           </>}
           <small className="model-caption">{modelLine}</small>
           {!t&&<small>{planned.reason} · Change in Team models</small>}
           {t?.auto_review&&<small>Claude Auto review · Change in Team models</small>}
           {t?.warnings.map(w=><p key={w}>{jobWarning(w)}</p>)}
           {open&&<div className="step-actions">
             {t&&inspect&&(isActive(t)||!!t.progress?.updated)&&<button className="deck-btn" onClick={()=>inspect(t.id)}>{isActive(t)?'View live activity':'View activity'}</button>}
             {item.role!=='concept'&&!item.prepareAssets&&!roomTask(item.slot)&&!finished(t)&&!run.complete&&!draft&&<button className="deck-btn remove-step" disabled={busy}
               onClick={()=>void change(()=>builds.remove(job,item.slot),item.slot)}>{t&&isActive(t)?'Stop and remove task':'Remove task'}</button>}
           </div>}
         </div>
       </div>
       {item.role==='concept'&&run.review==='approved'&&run.references.map(path=><details className="sheet-preview" key={path}><summary>{path}</summary><Picture id={run.project} path={path}/></details>)}
     </div>
   })}
   </div>
   {reviewing&&!inChat&&<ConceptReview job={job} builds={builds}/>}
   {pending&&<WorkerApprovalButton/>}
   {running.filter(j=>j.approvals.length).map(j=><fieldset className="build-permissions" key={j.id} disabled={busy}>
     <p className="build-note">{customIdentity(j.spec.prompt)?.name??roleOf(j.spec.role).name} needs permission</p>
     {j.approvals.map(perm=><PermCard key={perm.requestId} perm={perm} onRespond={(requestId,optionId)=>board.command('answer_job',j.id,{requestId,optionId})}/>)}
   </fieldset>)}
   {job.spec.inputs?.some(p=>p.startsWith(providedPrefix))&&<p className="build-note">Using your concept art</p>}
   {run.entry&&<p className="build-note">{verdict==='Untested'?'Unverified build':/\.(?:uproject|umap|unity)$/i.test(run.entry)?'Project source':'Game found'} · <code>{run.entry}</code></p>}
   {run.recovered&&<p className="build-note">Recovered plan #{job.id} with {items.length} assignments. Continue to start the team.</p>}
   {err&&(!editing||!opened[editing.slot]||!expanded||!canEdit)?<p className="build-issue" role="alert">{err}</p>:
     issue&&issue!==err&&<p className="build-issue" role="alert">{issue}</p>}
   {preparations.map(({slot,id,scope,required})=><div key={slot} className="prepare-assets">
     <b>Need imported assets for Gameplay #{id}?</b>
     <p>Add one Integration task to run the import tools. Studio checks required files and sizes against the reported loads before retrying Gameplay.</p>
     <small>Write access for this step</small><code>{scope}</code>
     {!!required.length&&<><small>Required by Gameplay</small>{required.map(path=><code key={path}>{path}</code>)}</>}
     <label>{required.length?'Additional files (optional)':'Required meshes, rigs and streams'} · one path per line
       <textarea rows={3} maxLength={12000} style={{width:'100%'}} placeholder={'Content/Hero/Mesh.uasset\nContent/Hero/Walk.motion'}
         value={extraAssets[id]??''} onChange={e=>setExtraAssets({...extraAssets,[id]:e.target.value})}/></label>
     <button type="button" className="launch" disabled={busy||!required.length&&!extraAssets[id]?.trim()} onClick={()=>void change(()=>builds.prepareAssets(job,slot,id,extraAssets[id]))}>Prepare assets &amp; retry</button>
   </div>)}
   {canResume&&!!saved.length&&<p className="build-note">Found on disk · {[...rigs,...saved.filter(f=>!/\.glb$/i.test(f))].slice(0,6).map(f=>f.split('/').pop()).join(', ')||saved.length+' files'}</p>}
   {complete&&last&&<div className="build-outcome">
     <div className="build-summary">
       <div className="report-tools"><b>{verdict?'Playtest':'Team report'} #{last.id}</b>
         {report&&<CopyText value={report} label="Copy report"/>}
       </div>
       <Markdown text={report?(full?report:summary):'No report text received.'}/>
     </div>
     {verdict&&<QualityReview key={last.id} job={last} prepare={prepare} previous={comparison}/>}
     <div className="report-actions">
       {summary!==report&&<button className="deck-btn" aria-expanded={full} onClick={()=>setFull(!full)}>{full?'Summary':'Full report'}</button>}
       {verdict&&showFrames&&<button className="deck-btn" onClick={()=>showFrames(last.id,job.id)}>Screenshots</button>}
       {verdict==='QA passed'&&prepare&&<button className="deck-btn" disabled={!!builds.active||!!builds.pending}
         onClick={()=>prepare(polishRequest(last.id))}>Draft polish pass</button>}
       {verdict&&prepare&&<button className="deck-btn" disabled={!!builds.active||!!builds.pending}
         onClick={()=>prepare(verdict==='Needs fixes'?fixRequest(last.id):'Playtest the latest build again using playtest #'+last.id+'. Check progression, failure and retry. '+(facts?.motion?'Check the animation in motion. ':'')+(facts?.art?'Review the 3D models and art in gameplay. ':'')+'Capture fresh evidence for '+(facts?.missing.join(', ')||'regressions')+'.')}>
         {verdict==='Needs fixes'?'Draft fixes':'Draft retest'}</button>}
     </div>
   </div>}
   {recovery&&prepare&&!run.active&&!live&&!reviewing&&!complete&&
     <button className="deck-btn" disabled={busy||!!builds.active||!!builds.pending} onClick={()=>prepare(recovery.text)}>{recovery.label}</button>}
   {!roomReport&&!layout&&!run.active&&!live&&!reviewing&&!complete&&!!items.length&&job.spec.agent!=='imported'&&!run.testOnly&&
     <button className="deck-btn resume-build" disabled={busy||!!builds.active} onClick={()=>{try{setErr('');setNotice('');builds.begin(job)}catch(e){setErr(String(e))}}}>{preparations.length?'Retry without preparing assets':canResume&&saved.length?'Verify rigs and continue':done||run.issue||run.stopped||run.recovered?'Continue build':'Run plan'}</button>}
 </section>;
}
