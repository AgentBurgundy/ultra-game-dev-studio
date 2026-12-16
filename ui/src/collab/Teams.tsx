import {useEffect,useRef,useState,type ReactNode} from 'react';
import {Icon,ICONS} from '../kit';
import {Portrait} from '../pixel';
import {isActive} from '../specialists';
import {Assignment,Editor,workerBusy} from './Assignment';
import {Direction} from './Direction';
import {launchEvent,linkedJob} from './run.ts';
import {Batch} from './Batch';
import {Planner} from './Planner.tsx';
import {Cloud} from './Cloud';
import {InviteButton} from './Invite';
import {useQuickJoin} from './QuickJoin';
import type {Invites} from './IncomingInvite';
import {Routes} from './Routes';
import {canTake,candidates,currentStatus,destination,machineName,online,routedElsewhere,slots} from './machinePolicy.ts';
import {addItems,baseRole,blocked,claim,mine,roleTitle} from './board.ts';
import {useWorkspace,errorText,type Desktop} from './workspace';
import type {Session,Ticket} from './types';
import './teams.css';

const lanes=[['open','To do'],['claimed','In progress'],['review','In review'],['done','Accepted']] as const;
const tabs=['Assignments','Brief & agents','Activity','Cloud sync'] as const;
type Tab=typeof tabs[number];
type Overlay={view:'new'|'plan'|'batch'|'routes'}|{view:'work'|'edit';id:string};
const cloudIcon='M6 18a4 4 0 0 1-1-7.9A7 7 0 0 1 18.5 9a4.5 4.5 0 0 1-.5 9z';
function Dialog({title,wide,close,children}:{title:string;wide:boolean;close:()=>void;children:ReactNode}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const el=ref.current!;el.showModal();return ()=>el.close()},[]);
  return <dialog className={'ct-dialog'+(wide?' ct-wide':'')} aria-labelledby="ct-title" ref={ref}
    onCancel={e=>{e.preventDefault();close()}}>
    <header><h2 id="ct-title">{title}</h2>
      <button className="ct-btn ct-close" aria-label="Close panel" onClick={close}><Icon d={ICONS.x}/></button></header>
    <div className="ct-body">{children}</div>
  </dialog>
}
function Card({s,t,open}:{s:Session;t:Ticket;open:()=>void}){
  const job=linkedJob(s,t),reason=t.stage==='open'?blocked(s.space,t):'';
  const stage=reason?'Waiting':t.stage==='open'?(routedElsewhere(s.fleet,t)?'Routed':t.target?'For this PC':'Ready'):t.stage==='claimed'?
    (job?(job.approvals?.length?'Approval needed':isActive(job)?'Running':job.status==='review'?'Report ready':job.status):
      mine(t,s.actor,s.device)?'Yours':currentStatus(s.fleet,t)||'Claimed'):t.stage==='review'?'Needs review':'Accepted';
  return <button type="button" className="ct-ticket" onClick={open}>
    <span className="ct-card-top"><Portrait role={baseRole(s.space,t.role)} size={28}/><span>{roleTitle(s.space,t.role)}</span></span>
    <strong>{t.title}</strong>
    {t.scope&&<code title={t.scope}>{t.scope}</code>}
    {t.target&&<span className="ct-target">{destination(s.fleet,t)}</span>}
    {reason&&<span className="ct-reason">{reason}</span>}
    <span className="ct-card-bottom"><span className={'ct-stage'+(reason?' ct-wait':'')}>{stage}</span>
      {t.owner&&<span>{machineName(s.fleet,t.owner)}</span>}</span>
  </button>
}
function Board({s,show}:{s:Session;show:(o:Overlay)=>void}){
  const [error,fail]=useState('');
  const tasks=s.space.tasks;
  const ready=tasks.filter(t=>t.stage==='open'&&canTake(s.fleet,t)&&!blocked(s.space,t));
  const incoming=ready.filter(t=>t.target);
  const routable=s.fleet&&candidates(s.space).length>0;
  const runnable=tasks.filter(t=>t.stage==='claimed'&&mine(t,s.actor,s.device)&&!linkedJob(s,t)&&!workerBusy(s,t));
  const locked=!s.writable||s.busy;
  const accepted=tasks.filter(t=>t.stage==='done').length;
  const start=<div className="ct-actions">
    <button type="button" className="ct-btn" disabled={locked} onClick={()=>show({view:'new'})}><Icon d={ICONS.plus} size={15}/>New assignment</button>
    <button type="button" className="ct-btn ct-primary" disabled={locked} onClick={()=>show({view:'plan'})}><Icon d={ICONS.spark} size={16}/>Plan with Director</button>
  </div>;
  if(!tasks.length)return <div className="ct-empty">
    <div className="ct-example" aria-hidden="true">
      {['code','animation','review'].map(r=><div key={r}><Portrait role={r} size={58}/></div>)}
    </div>
    <h2>What should your team build?</h2>
    <p>Give Director a goal. Review the assignments, run specialists in parallel and pass their work to the next AI developer.</p>
    {start}
    <div className="ct-steps"><span>1 &nbsp; Set file scopes</span><span>2 &nbsp; Claim work</span><span>3 &nbsp; Review handoffs</span></div>
  </div>;
  async function take(){
    fail('');
    try{
      await s.change('Claimed available assignments',space=>{
        for(const t of space.tasks)if(t.stage==='open'&&(!incoming.length||t.target)&&canTake(s.fleet,t)&&!blocked(space,t))
          claim(space,t,s.actor,s.device,s.fleet?.key);
      });
    }catch(e){fail(errorText(e))}
  }
  return <>
    <div className="ct-bar">
      <div className="ct-summary"><b>{accepted} of {tasks.length} accepted</b><progress max={tasks.length} value={accepted} aria-label="Accepted assignments"/></div>
      {start}
    </div>
    <div className="ct-actionbar">
      <p>{incoming.length?incoming.length+(incoming.length===1?' assignment is':' assignments are')+' ready for this computer. Claim ready takes only the work routed here.':
        runnable.length?'Review your claimed assignments and start their AI workers together.':ready.length?
        'Claim individual assignments or take all available work with separate file scopes.':accepted===tasks.length?
        'All handoffs accepted. Verify the integrated game in Playtests.':'Open an assignment to check progress, share a handoff or request changes.'}</p>
      <div className="ct-actions">
        {routable&&<button className="ct-btn" disabled={locked} onClick={()=>show({view:'routes'})}>Distribute ready</button>}
        {!!ready.length&&<button className="ct-btn" disabled={locked} onClick={()=>void take()}>Claim ready</button>}
        {!!runnable.length&&<button className="ct-btn ct-primary" disabled={locked} onClick={()=>show({view:'batch'})}>Run ready</button>}
      </div>
    </div>
    {error&&<p role="alert">{error}</p>}
    <div className="ct-lanes">{lanes.map(([stage,title])=>{
      const group=tasks.filter(t=>t.stage===stage);
      return <section key={stage} data-stage={stage} className="ct-lane">
        <h3><i/>{title}<span>{group.length}</span></h3>
        {group.map(t=><Card s={s} t={t} key={t.id} open={()=>show({view:'work',id:t.id})}/>)}
        {!group.length&&<small className="ct-quiet">{stage==='open'?'No pending work':stage==='claimed'?'No claims yet':stage==='review'?'No handoffs waiting':'No accepted work yet'}</small>}
      </section>
    })}</div>
  </>
}

export default function Teams({initialGoal,invitation,onJoin,...desktop}:Desktop&{initialGoal?:string;invitation?:Invites;onJoin?:()=>void}){
  const [tab,select]=useState<Tab>('Assignments');
  const [suggested,setSuggested]=useState(initialGoal);
  const [overlay,show]=useState<Overlay|undefined>(initialGoal?{view:'plan'}:undefined);
  const cloud=useWorkspace(desktop,!overlay&&(tab==='Assignments'||tab==='Activity'));
  const [,tick]=useState(0);
  useEffect(()=>{
    const flush=()=>tick(v=>v+1);
    window.addEventListener(launchEvent,flush);return ()=>window.removeEventListener(launchEvent,flush);
  },[]);
  const {session:s,busy,error,stale}=cloud;
  const join=useQuickJoin(cloud,invitation,()=>{select('Cloud sync');onJoin?.()});
  // A paid workspace can expire while an assignment editor is open. Never
  // transfer a shared draft or launch confirmation onto the local board.
  const previousRepo=useRef<string>();
  useEffect(()=>{
    if(previousRepo.current&&previousRepo.current!==s?.repo){show(undefined);setSuggested('')}
    previousRepo.current=s?.repo;
  },[s?.repo]);
  const close=()=>{if(!busy){show(undefined);setSuggested('')}};
  const reload=()=>{if(!busy){close();void cloud.refresh()}};
  const title=<h1>Cloud &amp; Teams</h1>;
  if(!s)return <div className="ct-shell"><div className="ct-wrap">{title}
    {error?<><p role="alert">{error}</p><div className="ct-actions">
      <button className="ct-btn" disabled={busy} onClick={reload}>Try again</button>
      {cloud.linked&&<button className="ct-btn" disabled={busy} onClick={cloud.disconnect}>Disconnect and open local board</button>}</div></>:
      <p role="status">Opening team board…</p>}</div></div>;
  const space=s.space;
  const freeSlots=s.fleet?.machines.reduce((n,m)=>n+slots(s.space,m),0)??0;
  const current=overlay&&'id' in overlay?space.tasks.find(t=>t.id===overlay.id):undefined;
  const panel=overlay?.view;
  const problem=<>{error&&<p role="alert">{error}</p>}{stale&&<div className="ct-notice" role="alert">{stale} <button className="ct-btn" onClick={reload} disabled={busy}>Reload board</button></div>}</>;
  return <div className="ct-shell">
    <div className="ct-wrap">
      <header className="ct-head">
        <div>{title}<p>{space.name} · {space.engine} {s.repo&&space.name!==s.project.name?' · Local game '+s.project.name:''}</p></div>
        <div className="ct-actions">
          {busy&&<small role="status">Syncing…</small>}
          {join.button}
          {s.fleet?.owner&&tab!=='Cloud sync'&&<InviteButton state={cloud} compact/>}
          {tab!=='Cloud sync'&&<button className="ct-btn ct-sync" onClick={()=>select('Cloud sync')} title={s.repo||'Set up Ultra Teams or GitHub'}>
            <Icon d={cloudIcon}/>{s.fleet?<span>{s.fleet.machines.filter(m=>online(m)).length} online · {freeSlots} free {freeSlots===1?'slot':'slots'}</span>:s.repo?<span>{s.repo}</span>:'Connect cloud'}</button>}
          <button aria-label="Refresh board" title="Refresh board" className="ct-btn" onClick={reload} disabled={busy}><Icon d={ICONS.refresh}/></button>
        </div>
      </header>
      <div className="ct-tabs" role="group" aria-label="Collaboration tools">
        {tabs.map(name=><button key={name} aria-pressed={name===tab} onClick={()=>select(name)}>{name}</button>)}
      </div>
      <div className="ct-content" key={s.repo}>
        {problem}
        {join.panel}
        {cloud.planNotice&&<p role="status" className="ct-notice">{cloud.planNotice} Your local board is open.</p>}
        <small className="ct-location">{s.fleet?'Ultra Teams · '+machineName(s.fleet,s.actor)+' · '+(s.fleet.owner?'Owner':'Member')+' · Shared board':s.repo?
          (window.__TAURI__?.preview?'Demo repository · ':'Private GitHub · ')+s.actor+(s.writable?' · Board edits are shared in repository history':' · Read only'):
          window.__TAURI__?.preview?'On this computer · Boards stay local until you share them':
          tab==='Cloud sync'?'Local board · Your game files and AI accounts stay on this computer.':
          'Local board · Copy a trusted invite and click Join team. Your game files stay here and workers stay paused.'}</small>
        {tab==='Assignments'?<Board s={s} show={show}/>:tab==='Brief & agents'?<Direction session={s}/>:tab==='Cloud sync'?
          <Cloud state={cloud} back={()=>select('Assignments')}/>:<ul className="ct-events">{space.events.map((e,i)=>
          <li key={i}><b>{machineName(s.fleet,e.actor)}</b><span>{e.text}</span><small>{new Date(e.at).toLocaleString()}</small></li>)}
          {!space.events.length&&<li>Assignments, reviews and shared decisions will appear here.</li>}</ul>}
      </div>
    </div>
    {overlay&&(!previousRepo.current||previousRepo.current===s.repo)&&<Dialog key={panel} wide={panel==='batch'||panel==='plan'||panel==='routes'} close={close}
      title={panel==='routes'?'Distribute ready work':panel==='plan'?'Team planning':panel==='batch'?'Run ready assignments':panel==='new'?'New assignment':panel==='edit'?'Edit assignment':current?.title||'Assignment'}>
      {problem}
      {s.repo&&<small className="ct-location">Shared board · {s.fleet?'AWS · '+machineName(s.fleet,s.actor):s.repo+' · '+s.actor}</small>}
      {panel==='routes'&&s.fleet?<Routes s={s} close={close}/>:panel==='plan'?<Planner session={s} initialGoal={suggested} close={close} add={async items=>{
        await s.change('Added '+items.length+' assignments',copy=>addItems(copy,items));show(undefined);setSuggested('');
      }}/>:panel==='batch'?<Batch session={s} check={cloud.check} close={close}/>:
        panel==='work'&&current?<Assignment session={s} task={current} close={close} check={()=>cloud.check(current)}
          edit={()=>show({view:'edit',id:current.id})}/>:<Editor session={s} task={current} close={()=>show(undefined)}/>}
    </Dialog>}
  </div>
}
