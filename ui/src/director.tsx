import {QualityReview} from './QualityReview';
import {layoutIssue,planEngine,recoveryDraft} from './buildReadiness';
import {reviewFacts} from './quality';
import {providedPrefix} from './attachments';
import {conceptLabel} from './conceptArt';
import {useRef,useState} from 'react';
import {modelStatus,roleKey} from './modelRouting';
import {CopyText} from './CopyText';
import {fixRequest} from './iteration';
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

export function DirectorPlan({job,builds,inChat=false,prepare,showFrames,inspect}:{job:Job;builds:Builds;inChat?:boolean;prepare?:(text:string)=>void;showFrames?:(task:number,plan:number)=>void;inspect?:(id:number)=>void}){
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
   if(t&&run.missing?.[t.id])return {...t,status:'failed'};
   return t&&item.role==='concept'&&run.review?{...t,status:'review',approvals:[],reply:'Reference art saved.'}:t;
 });
 const running=planning?[job]:tasks.filter((j):j is Job=>!!j&&isActive(j));
 const live=running[0];
 const pending=running.some(j=>j.approvals.length);
 const done=tasks.filter(finished).length;
 const complete=!reviewing&&!!items.length&&done===items.length&&!run.issue&&!run.active&&!run.stopped&&!run.changing;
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
 const [editing,setEditing]=useState<{plan:number;slot:number;text:string;grant?:ModuleEdit}>();
 const [saving,setSaving]=useState(false);
 const [showTasks,setShowTasks]=useState<boolean>();
 const [full,setFull]=useState(false);
 const expanded=showTasks??(!inChat||!complete);
 const busy=saving||run.changing||run.deciding;
 const otherBuild=[builds.active,builds.pending].some(b=>b&&b.id!==job.id);
 const canEdit=!layout&&!otherBuild&&!run.testOnly&&job.spec.agent!=='imported'&&
   [builds.active,builds.pending,builds.lastBuild].some(b=>b?.id===job.id);
 const preparations=canEdit&&!run.active&&!editing?tasks.flatMap((t,i)=>{
   if(t?.status!=='review'||t.spec.engine!=='Unreal'||t.spec.role!=='code'||!blockedReason(t))return [];
   const slot=items[i].slot;
   const offer=builds.preparationOffer(job,slot,t.id);
   return offer?[{slot,id:t.id,scope:offer.scope}]:[];
 }):[];
 const canStop=run.active||live||reviewing||(!run.planOnly&&!run.stopped&&!complete&&!run.complete&&items.length>0);
 async function change(action:()=>Promise<string>){
   if(busy)return;
   setSaving(true);setErr('');setNotice('');
   try{setNotice(await action());setEditing(undefined)}
   catch(e){setErr(e instanceof Error?e.message:String(e))}
   finally{setSaving(false)}
 }
 const last=tasks[tasks.length-1];
 const verdict=complete&&last?.spec.role==='review'?jobLabel(last):undefined;
 const report=last?.reply?.trim()||'';
 const brief=report.split('\n').find(line=>verdict==='Needs fixes'&&/^[#*\s-]*FAIL\b/i.test(line))||report.split('\n')[0];
 const facts=verdict&&last?reviewFacts(report,last):undefined;
 const summary=facts?.pass&&facts.nativeIssue?facts.nativeIssue.check+(facts.nativeIssue.status==='Failed'?' failed.':' was skipped.')+' Studio could not confirm the Playtester’s pass.':
   facts?.pass&&verdict==='Untested'?'The Playtester reported a pass. Studio could not verify the required evidence.':brief.length>300?brief.slice(0,300)+'…':brief;
 const state=run.changing?(run.stopped?'Cancelling build…':'Updating tasks…'):reviewing?'Review concept art':pending?'Needs approval':run.stopped?'Stopped':planning?'Planning':issue?'Paused':complete?(verdict??'Team finished'):run.active?(running.length>1?running.length+' specialists active':live?stepName(items[tasks.indexOf(live)])+' working':'Checking files'):run.planOnly?'Plan ready':'Ready to continue';
 return <section className="build-card" data-verdict={verdict} data-plan={job.id} aria-label="Director progress">
   <div className="build-head">
     <div><small className={pending||issue||verdict==='Needs fixes'||verdict==='Untested'?'attention':run.active||planning?'pulse':''} role="status">{state}</small>
       <strong>{taskTitle(job)}</strong><small className="model-caption">{job.spec.agent} · {modelStatus(job).model} · {job.spec.engine}</small></div>
     {canStop&&<button className="deck-btn stop-build" title="Stop this build and keep files already written" onClick={()=>void change(()=>builds.stop(run))} disabled={busy}>Cancel build</button>}
   </div>
   {notice&&<p className="build-note" role="status">{notice}</p>}
   {!!run.planningEdits?.length&&<div className="build-note" role="status"><b>Changes saved for this plan</b>
     {run.planningEdits.map((edit,i)=><div key={i}>{edit.revise}</div>)}
   </div>}
   {planning&&run.planOnly&&<button className="deck-btn" disabled={busy} onClick={()=>{
     try{builds.startWhenReady(job);setNotice('The team will start when the plan is ready.')}
     catch(e){setErr(String(e))}
   }}>Build when ready</button>}
   {running.length>1&&running.some(j=>!j.approvals.length)&&<p className="build-note" role="status">Working now · {running.filter(j=>!j.approvals.length).map(j=>stepName(items[tasks.indexOf(j)])).join(', ')}</p>}
   {planning?(inChat?<p className="build-note">{activity(job).summary}</p>:<ActivityDetails job={job}/>):
     !!items.length&&<div className="step-meter" aria-label={done+' of '+items.length+' tasks finished'}>{tasks.map((t,i)=><i key={i} className={finished(t)?'done':t&&isActive(t)?'live':''}/>)}</div>}
   {board.error&&live&&<p className="build-issue">{board.error}</p>}
   {!!items.length&&<button className="team-toggle" aria-expanded={expanded} onClick={()=>setShowTasks(!expanded)}>
     <span>{expanded?'Hide assignments':'Show assignments'}</span>
     <span>{run.planOnly?items.length+' planned':done+' of '+items.length+' tasks finished'}</span>
   </button>}
   {expanded&&items.map((item,i)=>{
     const t=tasks[i];
     const planned=builds.route(roleKey(item),run.agent?{agent:run.agent,model:run.model??null}:job.spec);
     const model=t?modelStatus(t):null;
     const checking=t&&run.rigChecks?.[t.id];
     const waiting=item.dependsOn.filter(n=>!finished(tasks[n-1]));
     const editable=canEdit&&item.role!=='concept'&&(!t?.tree||t.applied);
     const draft=editable&&editing?.plan===job.id&&editing.slot===item.slot?editing:undefined;
     const feedback=run.revisions?.[item.slot];
     const reason=t?.status==='review'?blockedReason(t):'';
     const handoff=reason&&t&&builds.index&&unrealSourceWork(t.spec.engine,item.role,item.scope)?
       unrealHandoff(item.scope,builds.index.entries):[];
     const hud=reason&&t?.spec.engine==='Unreal'&&item.role==='interface'&&item.scope.split(',').some(p=>/^Source[\\/]/i.test(p.trim()));
     const moduleFile=hud&&t&&draft?hudModule(item,t,builds.index):undefined;
     const staleGrant=draft?.grant&&(draft.grant.job!==t?.id||draft.grant.path!==moduleFile);
     const saveOnly=reviewing||!!run.planOnly;
     const needsFeedback=saveOnly||!t;
     const editLabel=t&&!saveOnly?'Edit & retry':'Edit task';
     const applyLabel=saveOnly?'Save changes':!run.active?(t?'Retry & resume':'Save & resume'):!t?'Update task':isActive(t)?'Stop & retry':'Retry task';
     const label=item.role==='concept'&&run.review?(reviewing?'Review art':'Approved'):!t?(run.stopped?'Stopped':run.planOnly?'Planned':waiting.length||reviewing?'Waiting':'Queued'):
       run.missing?.[t.id]?'Missing output':jobLabel(t);
     return <div key={item.slot}>
       <details className="build-step" data-slot={item.slot}>
         <summary><Portrait role={item.role} size={30}/>
           <span><b>{i+1}. {stepName(item)}{item.scope.startsWith('Art/UI/')?' · HUD only':item.role==='textures'&&items.some(t=>t.role==='model-3d')?' · Effects':''}</b><small>{checking&&t&&isActive(t)?'Checking saved rigs from task #'+checking+' and finishing the handoff.':taskSummary(item)}</small>
            <small className="model-caption" title={t?'Requested '+model!.requested:planned.reason}>{t?model!.label:'Planned'} · {t?t.spec.agent:planned.agent} · {t?model!.model:planned.blocked?'Selection unavailable':planned.model||'Provider default'}</small>
            {t&&isActive(t)&&<small className="step-update">{activity(t).summary}</small>}
             {reason&&<small className="step-update">{reason.slice(0,250)}</small>}
            {feedback&&<small className="step-update">Updated · {feedback.slice(0,180)}</small>}
            {!t&&waiting.length>0&&!run.stopped&&!run.planOnly&&<small className="needs-steps">Waiting for {waiting.length>3?waiting.length+' tasks':waiting.map(n=>stepName(items[n-1])).join(', ')}</small>}</span>
           <span className="step-state"><em data-state={label}>{label}</em>
             {editable&&<button type="button" className="deck-btn edit-step" disabled={busy} aria-label={editLabel+' · '+stepName(item)+' · Step '+(i+1)}
               onClick={e=>{
                 e.preventDefault();
                 const details=e.currentTarget.closest('details')!;
                 details.open=true;
                 if(draft)details.querySelector('textarea')?.focus();
                 else setEditing({plan:job.id,slot:item.slot,text:feedback||''});
                 setErr('');setNotice('');
               }}>{editLabel}</button>}
           </span>
         </summary>
         <div className="step-info">
           {draft?<form className="step-feedback" onSubmit={e=>{
             e.preventDefault();
             if(needsFeedback&&!draft.text.trim())return;
             if(!staleGrant)void change(()=>builds.revise(job,item.slot,draft.text.trim(),draft.grant));
           }} onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();if(!busy)setEditing(undefined)}}}>
             {reason&&<div className="retry-context">
               <b>Blocked on task #{t!.id}</b>
               <p>{reason.slice(0,550)}</p>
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
               <textarea autoFocus rows={3} maxLength={2000} disabled={busy} value={draft.text}
                 placeholder={needsFeedback?'What should the specialist do differently?':'Describe changes or leave blank to retry the same task.'}
                 onChange={e=>setEditing({...draft,text:e.target.value})}/>
             </label>
             <small>{saveOnly?reviewing?'Work waits for concept approval.':'Changes take effect when you run the plan.':
               t?(isActive(t)?'Studio stops this attempt. ':'')+'Dependent tasks rerun with the new result. Existing files stay in place.':
               'This updates the assignment before it starts.'}</small>
             {staleGrant&&<p role="alert">The task or module file changed. Discard this edit and reopen the assignment.</p>}
             {err&&<p role="alert">{err}</p>}
             <footer>
               <button type="button" className="deck-btn discard-revision" disabled={busy} onClick={()=>setEditing(undefined)}>Discard</button>
               <button type="submit" className="launch apply-revision" disabled={busy||!!staleGrant||needsFeedback&&!draft.text.trim()}>{applyLabel}</button>
             </footer>
           </form>:feedback&&<p className="step-revision"><b>Requested changes</b> {feedback}</p>}
           {t&&inspect&&(isActive(t)||!!t.progress?.updated)&&<button className="deck-btn" onClick={()=>inspect(t.id)}>{isActive(t)?'View live activity':'View activity'}</button>}
           {t&&!inspect&&isActive(t)&&<ActivityDetails key={t.id} job={t}/>}
           <Markdown text={item.goal}/>
           {t?.spec.prompt&&<details className="assignment-brief"><summary>Agent instructions</summary>
             <CopyText value={t.spec.prompt} label="Copy brief"/><pre>{t.spec.prompt}</pre>
           </details>}
           {t&&run.missing?.[t.id]&&<p className="build-issue">{run.missing[t.id]}</p>}
           {item.role!=='concept'&&!item.prepareAssets&&!finished(t)&&!run.complete&&!draft&&<button className="deck-btn remove-step" disabled={busy}
             onClick={()=>void change(()=>builds.remove(job,item.slot))}>{t&&isActive(t)?'Stop and remove task':'Remove task'}</button>}
           {(item.scope||waiting.length>0)&&<small>{t?.spec.scope||item.scope}{waiting.length?' · Waiting for '+waiting.map(n=>stepName(items[n-1])).join(', '):''}</small>}
           {t?<small>Task #{t.id} · Requested {model!.requested} · {model!.label} {model!.model} · Effort {t.spec.effort}</small>:<small>{planned.reason} · Change in Team models</small>}
           {t?.auto_review&&<small>Claude Auto review · Change in Team models</small>}
           {t?.warnings.map(w=><p key={w}>{jobWarning(w)}</p>)}
           {t&&!isActive(t)&&t.reply&&<div className="step-report"><Markdown text={t.reply}/></div>}
         </div>
       </details>
       {item.role==='concept'&&run.review==='approved'&&run.references.map(path=><details className="sheet-preview" key={path}><summary>{path}</summary><Picture id={run.project} path={path}/></details>)}
     </div>
   })}
   {reviewing&&!inChat&&<ConceptReview job={job} builds={builds}/>}
   {running.filter(j=>j.approvals.length).map(j=><fieldset className="build-permissions" key={j.id} disabled={busy}>
     <p className="build-note">{roleOf(j.spec.role).name} needs permission</p>
     {j.approvals.map(perm=><PermCard key={perm.requestId} perm={perm} onRespond={(requestId,optionId)=>board.command('answer_job',j.id,{requestId,optionId})}/>)}
   </fieldset>)}
   {job.spec.inputs?.some(p=>p.startsWith(providedPrefix))&&<p className="build-note">Using your concept art</p>}
   {run.entry&&<p className="build-note">{verdict==='Untested'?'Unverified build':/\.(?:uproject|umap|unity)$/i.test(run.entry)?'Project source':'Game found'} · <code>{run.entry}</code></p>}
   {run.recovered&&<p className="build-note">Recovered plan #{job.id} with {items.length} assignments. Continue to start the team.</p>}
   {err&&(!editing||!expanded||!canEdit)?<p className="build-issue" role="alert">{err}</p>:
     issue&&issue!==err&&<p className="build-issue" role="alert">{issue}</p>}
   {preparations.map(({slot,id,scope})=><div key={slot} className="prepare-assets">
     <b>Need imported assets for Gameplay #{id}?</b>
     <p>Add one Integration task to run the import tools and save the runtime files. Studio checks the reported files before retrying Gameplay.</p>
     <small>Write access for this step</small><code>{scope}</code>
     <button type="button" className="launch" disabled={busy} onClick={()=>void change(()=>builds.prepareAssets(job,slot,id))}>Prepare assets &amp; retry</button>
   </div>)}
   {canResume&&!!saved.length&&<p className="build-note">Found on disk · {[...rigs,...saved.filter(f=>!/\.glb$/i.test(f))].slice(0,6).map(f=>f.split('/').pop()).join(', ')||saved.length+' files'}</p>}
   {complete&&last&&<div className="build-outcome">
     <div className="build-summary">
       <div className="report-tools"><b>{verdict?'Playtest':'Team report'} #{last.id}</b>
         {report&&<CopyText value={report} label="Copy report"/>}
       </div>
       <Markdown text={report?(full?report:summary):'No report text received.'}/>
     </div>
     {verdict&&<QualityReview key={last.id} job={last} prepare={prepare} previous={board.rows.find(j=>j.spec.project_id===last.spec.project_id&&j.id<last.id&&j.spec.role==='review'&&j.status==='review')}/>}
     <div className="report-actions">
       {summary!==report&&<button className="deck-btn" aria-expanded={full} onClick={()=>setFull(!full)}>{full?'Summary':'Full report'}</button>}
       {verdict&&showFrames&&<button className="deck-btn" onClick={()=>showFrames(last.id,job.id)}>Screenshots</button>}
       {verdict&&prepare&&<button className="deck-btn" disabled={!!builds.active||!!builds.pending}
         onClick={()=>prepare(verdict==='Needs fixes'?fixRequest(last.id):'Playtest the latest build again. Check progression, failure and retry. '+(facts?.motion?'Check the animation in motion. ':'')+(facts?.art?'Review the 3D models and art in gameplay. ':'')+'Capture fresh evidence for '+(facts?.missing.join(', ')||'regressions')+'.')}>
         {verdict==='Needs fixes'?'Draft fixes':'Draft retest'}</button>}
     </div>
   </div>}
   {recovery&&prepare&&!run.active&&!live&&!reviewing&&!complete&&
     <button className="deck-btn" disabled={busy||!!builds.active||!!builds.pending} onClick={()=>prepare(recovery.text)}>{recovery.label}</button>}
   {!layout&&!run.active&&!live&&!reviewing&&!complete&&!!items.length&&job.spec.agent!=='imported'&&!run.testOnly&&
     <button className="deck-btn resume-build" disabled={busy||!!builds.active} onClick={()=>{try{setErr('');setNotice('');builds.begin(job)}catch(e){setErr(String(e))}}}>{preparations.length?'Retry without preparing assets':canResume&&saved.length?'Verify rigs and continue':done||run.issue||run.stopped||run.recovered?'Continue build':'Run plan'}</button>}
 </section>;
}
