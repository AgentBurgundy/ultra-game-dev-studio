import {useState} from 'react';
import {call} from '../game';
import {isActive} from '../specialists';
import {Portrait} from '../pixel';
import {finalReport} from '../briefContext.ts';
import {addItems,baseRole,blocked,claim,decide,fixedScope,handoff,mine,note,roles,roleTitle,ticket,validateWork} from './board.ts';
import {isStarting,linkedJob} from './run.ts';
import {Run} from './Run.tsx';
import type {Session,Ticket,Work,Workspace} from './types';
import {errorText} from './workspace';
import {canTake,clearRoute,destination,machineName} from './machinePolicy.ts';

type Props={session:Session;close:()=>void};
function item(w:Work){
  const {title,goal,scope,role,acceptance,depends}=w;
  return {title,goal,scope,role,acceptance,depends};
}
export function Editor({session:s,task,close}:Props&{task?:Ticket}){
  const [w,set]=useState<Work>(task?item(task):{title:'',role:'code',scope:'',goal:'',acceptance:'',depends:[]});
  const [error,fail]=useState('');
  const update=(patch:Partial<Work>)=>set(old=>({...old,...patch}));
  const list=s.space.tasks.slice(0,task?s.space.tasks.indexOf(task):undefined);
  const preset=fixedScope(baseRole(s.space,w.role));
  async function save(){
    try{
      const work=validateWork(w,s.space);
      await s.change((task?'Updated ':'Added ')+work.title,space=>{
        if(task){
          const t=ticket(space,task.id);
          if(t.stage!=='open')throw Error('Only available work can be edited.');
          Object.assign(t,work,{updated:Date.now()});
        }else addItems(space,[{...work,id:crypto.randomUUID()}]);
      });
      close();
    }catch(e){fail(errorText(e))}
  }
  return <form className="ct-editor" onSubmit={e=>{e.preventDefault();void save()}}>
    <label>Assignment name<input required autoFocus value={w.title} maxLength={90} onChange={e=>update({title:e.target.value})} placeholder="Tune the landing animation"/></label>
    <label>AI specialist<select value={w.role} onChange={e=>{
      const role=e.target.value;
      update({role,scope:fixedScope(baseRole(s.space,role))??(preset===undefined?w.scope:'')});
    }}>
      {roles.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}
      {s.space.templates.length>0&&<optgroup label="Team specialists">{s.space.templates.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>}
    </select></label>
    <label>What should change?<textarea required rows={3} maxLength={3000} value={w.goal} onChange={e=>update({goal:e.target.value})}/></label>
    {preset===''?<p>Playtesters review the game without an edit scope.</p>:
    <label>Files or folders the worker may edit<input required maxLength={480} readOnly={preset!==undefined} value={w.scope} onChange={e=>update({scope:e.target.value})} placeholder="src/player, tests/player"/></label>}
    <label>How will the team verify it?<textarea required rows={2} maxLength={600} value={w.acceptance}
      placeholder="Compare the same drop at normal speed and quarter speed." onChange={e=>update({acceptance:e.target.value})}/></label>
    {list.length>0&&<fieldset><legend>Wait for accepted handoffs</legend>
      {list.map(d=><label key={d.id} className="ct-choice"><input type="checkbox" checked={w.depends.includes(d.id)}
        onChange={e=>update({depends:e.target.checked?[...w.depends,d.id]:w.depends.filter(n=>n!==d.id)})}/>{d.title}</label>)}</fieldset>}
    {error&&<p role="alert">{error}</p>}
    <div className="ct-actions"><button type="button" className="ct-btn" onClick={close}>Cancel</button>
      <button className="ct-btn ct-primary" disabled={s.busy||!s.writable}>{task?'Save changes':s.repo?'Share assignment':'Add assignment'}</button></div>
  </form>
}

export function workerBusy(s:Session,t:Ticket){
  const job=linkedJob(s,t);
  return isStarting(s,t)||!!job&&isActive(job);
}
export function Assignment({session:s,task:t,close,edit,check}:Props&{task:Ticket;edit:()=>void;check:()=>Promise<void>}){
  const [error,fail]=useState(''),[text,write]=useState(''),[feedback,enter]=useState('');
  const [report,setReport]=useState(''),[sha,setSha]=useState(''),[pending,wait]=useState(false);
  const [mode,confirm]=useState<'release'|'remove'|'submit'|'accept'|''>('');
  const job=linkedJob(s,t),owned=mine(t,s.actor,s.device);
  const locked=s.busy||!s.writable||pending,active=workerBusy(s,t);
  const reason=blocked(s.space,t),assigned=t.stage==='claimed',review=t.stage==='review';
  const needed=s.space.tasks.some(x=>x.depends.includes(t.id));
  async function save(action:string,f:(row:Ticket,copy:Workspace)=>void,exit=false){
    fail('');
    try{
      await s.change(action+' · '+t.title,copy=>f(ticket(copy,t.id),copy));
      confirm('');write('');enter('');
      if(exit)close();
    }catch(e){fail(errorText(e))}
  }
  async function currentCommit(){
    wait(true);fail('');
    try{
      const r=await call<{head:string|null}>('cloud_team_revision',{projectId:s.project.id,commits:[]});
      if(!r.head)throw Error('Open the repository root with an existing commit to reference HEAD.');
      setSha(r.head);
    }catch(e){fail(errorText(e))}finally{wait(false)}
  }
  return <div className="ct-detail">
    <div className="ct-person"><Portrait role={baseRole(s.space,t.role)} size={38}/><div>
      <strong>{roleTitle(s.space,t.role)}</strong><small>{t.owner?(owned?'Your assignment':machineName(s.fleet,t.owner)+(t.owner===s.actor?' on another device':'')):'Unclaimed'}</small>
    </div></div>
    <div className="ct-spec"><p>{t.goal}</p><small>Verification</small><p>{t.acceptance}</p>
      <small>File scope</small><code>{t.scope||'Read only'}</code></div>
    {t.depends.length>0&&<div className="ct-deps"><h4>Upstream handoffs</h4>{t.depends.map(key=>{
      const d=ticket(s.space,key);
      return <details key={key}><summary>{d.stage==='done'?'Accepted':'Waiting'} · {d.title}</summary>
        <p>{d.result||'No handoff yet.'}</p>{d.revision&&<code>{d.revision}</code>}</details>})}</div>}
    {t.result&&<div className="ct-spec"><small>{review||t.stage==='done'?'Handoff':'Previous handoff'} · {t.owner}</small>
      <p>{t.result}</p>{t.revision&&<code>{t.revision}</code>}</div>}
    {t.target&&<p className="ct-notice">Routed to {destination(s.fleet,t)}{t.stage==='open'&&!canTake(s.fleet,t)?' · Claim on that machine with its provider enabled, or clear the route to reassign.':''}</p>}
    {t.stage==='open'&&<>
      {reason&&<p className="ct-notice">{reason}</p>}
      <div className="ct-actions">
        <button disabled={locked||!!reason||!canTake(s.fleet,t)} className="ct-btn ct-primary" onClick={()=>void save('Claimed',(row,copy)=>claim(copy,row,s.actor,s.device,s.fleet?.key))}>Claim assignment</button>
        {t.target&&<button disabled={locked} className="ct-btn" onClick={()=>void save('Cleared destination',clearRoute)}>Clear route</button>}
        <button disabled={locked} className="ct-btn" onClick={edit}>Edit</button>
        {!needed&&<button className="ct-btn" disabled={locked} onClick={()=>confirm('remove')}>Remove…</button>}
      </div>
      {mode==='remove'&&<button className="ct-btn ct-danger" disabled={locked} onClick={()=>void save('Removed',(row,copy)=>{copy.tasks=copy.tasks.filter(x=>x.id!==row.id)},true)}>Confirm removal</button>}
    </>}
    {assigned&&owned&&<Run session={s} task={t} check={check}/>}
    {assigned&&<>
      {!owned&&<p>Claimed on a different computer. Use a note to coordinate the handoff.</p>}
      <div className="ct-actions">
        {owned&&<button className="ct-btn ct-primary" disabled={locked||active} onClick={()=>confirm('submit')}>Prepare handoff</button>}
        <button className="ct-btn" disabled={locked||active} onClick={()=>confirm('release')}>{owned?'Release claim…':'Recover claim…'}</button>
      </div>
      {mode==='release'&&<div className="ct-spec"><p>Confirm the previous worker has stopped. Releasing the claim lets someone else edit the same files. It cannot stop a remote computer.</p>
        <button disabled={locked||active} className="ct-btn ct-danger" onClick={()=>void save('Released claim',row=>{
          note(row,s.actor,'Released the claim held by '+row.owner+'.');Object.assign(row,{stage:'open',owner:'',device:'',claim:''});
        },true)}>Confirm release</button></div>}
      {mode==='submit'&&owned&&<div className="ct-editor">
        <label>What changed, what passed and what still needs work?<textarea rows={5} maxLength={3000} value={report} onChange={e=>setReport(e.target.value)}/></label>
        {job?.reply&&<button className="ct-btn" disabled={locked||active} onClick={()=>setReport(finalReport(job).slice(0,3000))}>Use worker report as draft</button>}
        <label>Git commit (optional)<input placeholder="Full 40-character SHA" value={sha} maxLength={40} onChange={e=>setSha(e.target.value.trim())}/></label>
        <button className="ct-btn" disabled={locked} onClick={()=>void currentCommit()}>Use local HEAD</button>
        <small>Commit and share source changes separately. A linked commit must be present before a dependent worker can start.</small>
        <p className="ct-notice">Only this handoff and revision are shared. Remove private details and check the findings before submitting.</p>
        <button className="ct-btn ct-primary" disabled={active||locked||!report.trim()||!!sha&&!/^[a-f0-9]{40}$/i.test(sha)}
          onClick={()=>void save('Submitted for review',row=>handoff(row,s.actor,s.device,report,sha.toLowerCase()),true)}>Submit for review</button>
      </div>}
    </>}
    {review&&<div className="ct-editor">
      <label>Review notes<textarea rows={2} value={feedback} maxLength={1500} onChange={e=>enter(e.target.value)} placeholder="Describe any changes needed before acceptance."/></label>
      <div className="ct-actions"><button className="ct-btn" disabled={locked||!feedback.trim()} onClick={()=>void save('Requested changes',row=>decide(row,s.actor,false,feedback),true)}>Request changes</button>
        <button className="ct-btn ct-primary" disabled={locked} onClick={()=>confirm('accept')}>Accept handoff…</button></div>
      {mode==='accept'&&<div className="ct-spec"><p>Accept this revision and unlock dependent tasks? This records your decision. No work starts automatically.</p>
        <button className="ct-btn ct-primary" disabled={locked} onClick={()=>void save('Accepted',row=>decide(row,s.actor,true,feedback),true)}>Confirm acceptance</button></div>}
    </div>}
    <h4>Team notes · {t.notes.length}</h4>
    {t.notes.map((n,i)=><div key={i}><small>{n.by} · {new Date(n.at).toLocaleString()}</small><p>{n.text}</p></div>)}
    {s.writable&&<><textarea rows={2} aria-label="Team note" placeholder="Add context for teammates and the next worker…" value={text}
      maxLength={1500} onChange={e=>write(e.target.value)}/>
      <button className="ct-btn" disabled={locked||!text.trim()} onClick={()=>void save('Added note',row=>note(row,s.actor,text))}>Add note</button></>}
    {error&&<p role="alert">{error}</p>}
  </div>
}
