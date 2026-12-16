import {useState} from 'react';
import {CustomAgents,useCustomAgents} from '../CustomAgents.tsx';
import {fields,keys} from '../design';
import {chapters} from '../planning';
import {Icon,ICONS} from '../kit';
import {Portrait} from '../pixel';
import {roleOf} from '../specialists';
import type {TeamBrief} from '../team';
import type {Session} from './types';
import {changeDirection,previewDirection,same,synced,type Change,type Review} from './directionReview';
import './direction.css';

const constraints=chapters.flatMap(chapter=>chapter.questions);
const lines=(items:string[]|undefined)=>items?.join('\n');
const pins=(brief?:TeamBrief|null)=>lines(brief?.pins.map(d=>d.scope+' — '+d.rule));
const specialist=(id?:string)=>id?roleOf(id).name:undefined;

function comparison(r:Review):[string,string|undefined,string|undefined][]{
  if(r.kind==='agent')return [
    ['Name',r.local?.name,r.shared?.name],
    ['Base specialist',specialist(r.local?.role),specialist(r.shared?.role)],
    ['When to use',r.local?.description,r.shared?.description],
    ['Instructions',r.local?.prompt,r.shared?.prompt],
  ];
  const {local,shared}=r;
  const rows:ReturnType<typeof comparison>=[['Engine',local.engine,shared?.engine]];
  for(const key of keys)rows.push([fields[key][0],local.design[key],shared?.design[key]]);
  for(const q of constraints)rows.push([q.label,local.constraints[q.key],shared?.constraints[q.key]]);
  rows.push(['Pinned decisions',pins(local),pins(shared)],['Reference paths',lines(local.references),lines(shared?.references)]);
  return rows.filter(([,local,shared])=>local||shared);
}

const backArrow='M19 12H5m6 6-6-6 6-6';
const sheet='M5 3h9l5 5v13H5z M14 3v5h5 M9 12h6 M9 16h4';
const errorText=(error:unknown)=>error instanceof Error?error.message:String(error);

function Compare({session:s,review:r,close}:{session:Session;review:Review;close:(note?:string)=>void}){
  const [error,fail]=useState('');
  const [pending,setPending]=useState(false);
  const [removing,setRemoving]=useState(false);
  const busy=pending||s.busy;
  const differentGame=r.kind==='brief'&&r.shared&&r.local.id!==r.shared.id;
  const locked=r.kind==='agent'&&r.used>0;
  const matches=synced(r);
  const subject=r.kind==='brief'?'game brief':'specialist template';
  const name=r.kind==='brief'?'Game brief':(r.shared||r.local)?.name;
  const rows=comparison(r);
  const canWrite=!differentGame&&s.writable&&!locked;
  async function save(action:Change){
    if(busy)return;
    fail('');setPending(true);
    try{
      if(action==='apply'){
        changeDirection(s,r,action);
        s.refresh();
        close(r.kind==='brief'?'Applied the shared brief to this game.':'Saved locally. Enable Director assignment in Custom agents when ready.');
      }else{
        if(!canWrite)throw Error('This item cannot be changed on the board.');
        const text=(action==='remove'?'Removed ':r.shared?'Updated ':'Shared ')+subject+
          (r.kind==='agent'?' · '+(action==='remove'?r.shared:r.local)?.name:'');
        await s.change(text,copy=>changeDirection({...s,space:copy},r,action));
        close(text+'.');
      }
    }catch(e){fail(errorText(e))}finally{setPending(false)}
  }
  return <section className="ct-dir-card" aria-label="Review changes">
    <div className="ct-dir-line">
      <button type="button" className="ct-btn" disabled={busy} onClick={()=>close()}><Icon d={backArrow}/>Back</button>
      <h3>{name}</h3>
      <span className="ct-dir-state" data-match={matches}>{matches?'In sync':r.shared&&r.local?'Versions differ':r.shared?'Board only':'Local only'}</span>
    </div>
    {r.kind==='brief'?<>
      <p>Sharing replaces the board brief. Applying it keeps private notes and unlisted design fields, replaces reference selections and retires pins missing from the board. Images stay on disk.</p>
      {differentGame&&<p role="alert">These project IDs differ. Open the matching project to apply or share this brief.</p>}
      {r.engineConflict&&<p className="ct-dir-warning">This board uses {s.space.engine}. Check the engine in Game details before sharing your {r.local.engine} brief.</p>}
      {!!r.missing.length&&<p className="ct-dir-warning">Unavailable locally and skipped on apply · {r.missing.join(', ')}</p>}
    </>:<>
      <p>Review the entire prompt. Installation saves a manual agent for this game. Provider accounts, model choices and permissions stay local.</p>
      {r.local&&r.shared&&!matches&&<p className="ct-dir-warning">Installing replaces your local profile and turns off Director assignment.</p>}
      {locked&&<p className="ct-dir-warning">{r.used} {r.used===1?'task uses':'tasks use'} this template. Share a new agent to change its instructions.</p>}
    </>}
    <div className="ct-dir-compare">
      <div className="ct-dir-head"><strong>On this device</strong><strong>Team board</strong></div>
      {rows.map(([label,here,there])=><div className="ct-dir-pair" key={label} data-diff={here!==there}>
        <small>{label}</small>
        <div><em>On this device</em>{here||'—'}</div>
        <div><em>Team board</em>{there||'—'}</div>
      </div>)}
    </div>
    {canWrite&&s.repo&&(s.fleet?<p>These changes will be visible to every machine on the AWS board. Remove sensitive details before sharing.</p>:
      <p>Board changes go to the private GitHub branch in <b>{s.repo}</b>. History remains after removal. Check for sensitive text before sharing.</p>)}
    {error&&<p role="alert">{error}</p>}
    {removing?<div className="ct-dir-line">
      <p>Remove the {subject} from the board? Local copies stay intact.</p>
      <button type="button" className="ct-btn" disabled={busy} onClick={()=>setRemoving(false)}>Cancel</button>
      <button type="button" className="ct-btn ct-dir-danger" disabled={busy||!canWrite} onClick={()=>save('remove')}>Confirm removal</button>
    </div>:<div className="ct-dir-line">
      {r.shared&&canWrite&&<button type="button" className="ct-btn ct-dir-danger" disabled={busy} onClick={()=>setRemoving(true)}>
        <Icon d={ICONS.trash}/>Remove from board
      </button>}
      {r.local&&canWrite&&!matches&&<button type="button" className={'ct-btn'+(!r.shared?' ct-primary':'')} disabled={busy||r.kind==='brief'&&r.engineConflict} onClick={()=>save('share')}>
        {r.shared?'Replace on board':'Share on board'}
      </button>}
      {r.shared&&!differentGame&&(!matches||r.kind==='brief'&&!r.bound)&&<button type="button" className="ct-btn ct-primary" disabled={busy} onClick={()=>save('apply')}>
        {r.kind==='brief'?'Apply to this game':r.local?'Replace local profile':'Install locally'}
      </button>}
    </div>}
  </section>;
}

export function Direction({session:s}:{session:Session}){
  const local=useCustomAgents(s.project.id);
  const [review,show]=useState<Review>();
  const [notice,note]=useState('');
  const [error,fail]=useState('');
  const {brief,templates}=s.space;
  const roster=[...templates,...local.filter(a=>!templates.some(t=>t.id===a.id))];
  const open=(id?:string)=>{
    note('');fail('');
    try{show(previewDirection(s,id))}catch(e){fail(errorText(e))}
  };
  return <div className="ct-dir">
    {notice&&<div role="status"><Icon d={ICONS.check}/>{notice}</div>}
    {error&&<p role="alert">{error}</p>}
    {review?<Compare session={s} review={review} close={message=>{show(undefined);note(message||'')}}/>:
    <div className="ct-dir-grid">
      <section className="ct-dir-card" aria-label="Game brief">
        <div className="ct-dir-line"><Icon d={sheet} size={19}/><h3>Game brief</h3></div>
        {brief?<div className="ct-dir-summary">
          <strong>{brief.design.title||s.space.name}</strong>
          <small>{brief.engine} · {brief.pins.length} pinned · {brief.references.length} references</small>
          {brief.design.pitch&&<p>{brief.design.pitch}</p>}
          {brief.design.loop&&<p>{brief.design.loop}</p>}
        </div>:<p>Give specialists a common goal. Share this game’s design, playtest criteria, pinned decisions and reference paths. Private notes and conversations stay local.</p>}
        {(s.writable||brief)&&<button type="button" className="ct-btn" disabled={s.busy} onClick={()=>open()}>
          {brief?'Compare briefs':'Preview local brief'}
        </button>}
      </section>
      <section className="ct-dir-card" aria-label="Specialist templates">
        <div className="ct-dir-line"><Icon d={ICONS.spark} size={19}/><h3>Specialist templates</h3><CustomAgents projectId={s.project.id}/></div>
        <p>{roster.length?'Select a specialist to review the prompt and compare versions.':'Create a custom agent for this game, then share its prompt with the team. Teammates choose when to install it.'}</p>
        {!!roster.length&&<div className="ct-dir-roster">{roster.map(a=>{
          const here=local.find(x=>x.id===a.id),there=templates.find(x=>x.id===a.id);
          const match=here&&there&&same({...here,enabled:false},there);
          return <button type="button" key={a.id} className="ct-dir-agent" onClick={()=>open(a.id)} disabled={s.busy}>
            <Portrait role={a.role} size={34}/>
            <span><strong>{a.name}</strong><small>{roleOf(a.role).name}</small></span>
            <span className="ct-dir-state" data-match={!!match}>{match?'In sync':!here?'Board only':!there?'Local only':'Versions differ'}</span>
            <Icon d="M9 5l7 7-7 7"/>
          </button>;
        })}</div>}
      </section>
    </div>}
  </div>;
}
