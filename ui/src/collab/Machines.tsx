import {useEffect,useMemo,useState} from 'react';
import {CopyText} from '../CopyText';
import {call} from '../game';
import {Icon,tintFor} from '../kit';
import {awsEndpoint,awsIdentity,AwsPlanError,type Machine} from './aws.ts';
import {snapshot} from './board.ts';
import {InviteButton} from './Invite';
import {online,slots as availableSlots} from './machinePolicy.ts';
import type {Session} from './types';
import type {WorkspaceState} from './workspace';
import './machines.css';

type Props={state:WorkspaceState;back:()=>void};
const pc='M4 4h16a1 1 0 0 1 1 1v11H3V5a1 1 0 0 1 1-1z M12 16v4M8 20h8';
const message=(e:unknown)=>e instanceof Error?e.message:String(e);
const paidUntil=(seconds:number)=>new Date(seconds*1000).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
const boardId=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const handlerConflict='Another app or location handles these links. Paste the invitation in Studio instead.';

function OwnerKey(){
  const [key,setKey]=useState(''),[problem,fail]=useState('');
  useEffect(()=>{
    let current=true;
    awsIdentity().then(value=>{if(current)setKey(value)},()=>{if(current)fail('Couldn’t prepare the owner fingerprint. Reopen Studio and try again.')});
    return ()=>{current=false};
  },[]);
  return <div className="ct-spec">
    <div className="ct-pc-line"><b>Public owner fingerprint</b>{key&&<CopyText value={key} label="Copy fingerprint"/>}</div>
    {problem?<p role="alert">{problem}</p>:<code>{key||'Preparing this computer’s fingerprint…'}</code>}
    <small>Use this to register the owner’s copy of Studio. Its signing key stays on this computer.</small>
  </div>;
}

function DesktopLinks(){
  const [enabled,setEnabled]=useState<boolean>(),[busy,wait]=useState(false),[error,fail]=useState('');
  useEffect(()=>{
    let current=true;
    call<boolean>('team_links_enabled',{}).then(value=>{if(current)setEnabled(value)},()=>{
      if(current)fail('Couldn’t check your Windows link settings. Copy an invite and use Join team instead.');
    });
    return ()=>{current=false};
  },[]);
  async function enable(){
    if(busy||enabled!==false)return;
    wait(true);fail('');
    try{await call<void>('enable_team_links',{});setEnabled(true)}
    catch(e){fail(message(e)===handlerConflict?handlerConflict:'Windows couldn’t enable invite links. Try again or use Join team with a copied link.')}
    finally{wait(false)}
  }
  return <div className="ct-spec">
    <b>Open invite links in Studio</b>
    <small>Windows may keep a history of links you open. You can always copy an invite and click <b>Join team</b> without enabling this.</small>
    {enabled===false?<div><button type="button" className="ct-btn" disabled={busy} onClick={enable}>
      {busy?'Enabling…':'Enable invite links on Windows'}
    </button></div>:<small role="status">{enabled?'Invite links enabled on this computer.':!error&&'Checking Windows settings…'}</small>}
    {error&&<small role="alert">{error}</small>}
  </div>;
}

function LinkSettings(){
  const [open,setOpen]=useState(false);
  if(!/^Win/i.test(navigator.platform))return null;
  return <details onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>Windows invite links</summary>
    {open&&<DesktopLinks/>}
  </details>;
}

type Mode='create'|'manual';
function destination(value:string){
  try{return awsEndpoint(value.trim())}catch{return ''}
}
export function AwsSetup({state}:Props){
  const s=state.session!,previous=state.previousAws;
  const [mode,choose]=useState<Mode>(),[input,setInput]=useState(''),[board,setBoard]=useState('');
  const [owner,showOwner]=useState(false),[pending,wait]=useState(false),[error,fail]=useState('');
  const create=mode==='create',manual=mode==='manual',busy=s.busy||pending;
  const claimed=s.space.tasks.some(t=>t.stage==='claimed');
  const endpoint=destination(input),valid=boardId.test(board.trim());
  const preview=useMemo(()=>{
    if(!create)return;
    try{return {data:JSON.stringify(JSON.parse(snapshot(s.space)),null,2)}}
    catch(e){return {problem:message(e)}}
  },[create,s.space]);
  const ready=!busy&&!claimed&&!!endpoint&&(create ? !preview?.problem : valid);

  function select(next?:Mode){
    choose(next);fail('');setInput('');setBoard('');
  }
  async function connect(){
    if(busy||claimed||(mode&&!ready))return;
    wait(true);fail('');
    try{
      if(create)await state.awsCreate(endpoint);
      else if(manual)await state.awsReconnect(endpoint,board.trim());
      else if(previous)await state.awsReconnect(previous.endpoint,previous.board);
    }catch(e){
      fail(e instanceof AwsPlanError?'This workspace needs an active Ultra Teams plan. Check your setup link and subscription.':message(e));
    }finally{wait(false)}
  }

  return <section className="ct-block ct-pc" aria-label="Ultra Teams setup">
    <div className="ct-pc-line">
      <div className="ct-pc-heading"><span className="ct-pc-icon"><Icon d={pc} size={22}/></span>
        <div><h3>Ultra Teams</h3><small>Paid · Off</small></div>
      </div>
      <div className="ct-actions">
        {mode?<button type="button" className="ct-btn" disabled={busy} onClick={()=>select()}>Cancel</button>:<>
          {previous&&<button type="button" className="ct-btn ct-primary" disabled={busy||claimed} onClick={connect}>
            {pending?'Reconnecting…':'Reconnect'}
          </button>}
          <button type="button" className={previous?'ct-btn':'ct-btn ct-primary'} disabled={busy} onClick={()=>select('create')}>Start a team</button>
        </>}
      </div>
    </div>
    {claimed&&<p className="ct-notice">Release or submit your local assignments before connecting.</p>}
    {mode?<form className="ct-pc-pair ct-pc-grid" onSubmit={e=>{e.preventDefault();connect()}}>
      <div className="ct-editor">
        <label>{create?'Workspace setup link':'Server address'}
          <input value={input} autoFocus inputMode="url" spellCheck={false} autoComplete="off" disabled={busy}
            placeholder="https://…" onChange={e=>{setInput(e.target.value);fail('')}}/>
        </label>
        {input.trim()&&!endpoint&&<small role="alert">Use the full HTTPS setup link for your paid workspace. For an invite, click Join team above.</small>}
        {manual&&<label>Board ID<input value={board} spellCheck={false} autoComplete="off" disabled={busy}
          placeholder="Paste the board ID" onChange={e=>{setBoard(e.target.value);fail('')}}/></label>}
        {manual&&board&&!valid&&<small role="alert">Enter the full board ID, including hyphens.</small>}
        {create&&<small><b>Create team</b> shares this board with your workspace. Game files and logins stay here.</small>}
        {(error||preview?.problem)&&<p role="alert">{error||preview?.problem}</p>}
        <button type="submit" className="ct-btn ct-primary" disabled={!ready}>
          {pending?'Connecting…':create?'Create team':'Reconnect'}
        </button>
      </div>
      {create?<div className="ct-spec">
        <b>{s.space.name} · {s.space.engine}</b>
        <small>{s.space.tasks.length} {s.space.tasks.length===1?'assignment':'assignments'} · {s.space.templates.length} specialist templates · {s.space.brief?'Shared brief':'No brief'}</small>
        {preview?.data&&<details><summary>Preview the full board</summary><pre>{preview.data}</pre></details>}
      </div>:<p>Use the server address and board ID from <b>Connection details</b> on a connected computer. A new computer needs an invite.</p>}
    </form>:<>
      <p>Split assignments across computers. Each one uses its own AI subscriptions.</p>
      <small>Already invited? Copy the link and click <b>Join team</b> at the top of this page.</small>
      {error&&<p role="alert">{error}</p>}
    </>}
    <details className="ct-advanced">
      <summary>Advanced setup</summary>
      <div className="ct-editor">
        {!manual&&<button type="button" className="ct-btn" disabled={busy} onClick={()=>select('manual')}>Reconnect with board ID</button>}
        <details className="ct-owner-key" onToggle={e=>showOwner(e.currentTarget.open)}>
          <summary>Owner fingerprint</summary>
          {owner&&<OwnerKey/>}
        </details>
        <LinkSettings/>
      </div>
    </details>
  </section>;
}

const providerName=(s:Session,id:string)=>s.agents.find(a=>a.id===id)?.name||id;
function Sharing({state}:{state:WorkspaceState}){
  const s=state.session!,fleet=s.fleet!;
  const [slots,select]=useState(fleet.capacity);
  const [providers,pick]=useState(fleet.providers);
  const [notice,notify]=useState(''),[error,fail]=useState('');
  const missing=providers.filter(id=>!fleet.available.includes(id));
  const enabled=providers.filter(id=>fleet.available.includes(id));
  function reset(){notify('');fail('')}
  function save(){
    reset();
    try{
      state.setCapacity(slots,enabled);
      pick(enabled);
      notify(slots?'Saved. Your next status update will include these providers.':'Routing paused. Active workers can finish.');
    }catch(e){fail(message(e))}
  }
  return <article className="ct-block ct-pc-sharing">
    <h3>This computer</h3>
    <p>Choose which local providers teammates can request. You review each run here. Subscription logins stay on this machine.</p>
    <div className="ct-pc-providers" role="group" aria-label="Share provider availability">
      {fleet.available.map(id=><label key={id} className="ct-choice">
        <input type="checkbox" value={id} checked={providers.includes(id)} disabled={s.busy}
          onChange={e=>{pick(e.target.checked?[...providers,id]:providers.filter(p=>p!==id));reset()}}/>
        {providerName(s,id)}
      </label>)}
    </div>
    {!fleet.available.length&&<small>Connect a provider in AI providers and check project permissions in Team models.</small>}
    {!!missing.length&&<small>Unavailable here and skipped on save · {missing.join(', ')}</small>}
    <label>Concurrent workers to offer<select disabled={s.busy} value={slots} onChange={e=>{select(Number(e.target.value));reset()}}>
      <option value={0}>Paused</option>
      {Array.from({length:8},(_,i)=><option value={i+1} key={i}>{i+1} {i?'workers':'worker'}</option>)}
    </select></label>
    {slots>0&&!enabled.length&&<small>Choose at least one provider to offer this computer.</small>}
    <small>{!slots&&enabled.length?'Paused keeps your provider list private. Choose a worker count to receive assignments. ':
      'Slots help the team divide work. '}Teammates can see your capacity and which assignments are running or have reports.</small>
    <button type="button" className="ct-btn ct-primary" disabled={s.busy||slots>0&&!enabled.length} onClick={save}>Save availability</button>
    {notice&&<small role="status">{notice}</small>}{error&&<p role="alert">{error}</p>}
  </article>;
}

function MachineRow({state,m,now}:{state:WorkspaceState;m:Machine;now:number}){
  const s=state.session!,fleet=s.fleet!;
  const [confirm,ask]=useState(false),[error,fail]=useState(''),[revoking,wait]=useState(false);
  const here=m.key===fleet.key,live=online(m,now),busy=revoking||s.busy;
  const free=availableSlots(s.space,m,now);
  const status=!live?'Offline':!m.capacity||!m.providers.length?'Paused':!free?'Full':
    free+' of '+m.capacity+(m.capacity===1?' slot free':' slots free');
  const tasks=(ids:string[])=>ids.map(id=>s.space.tasks.find(t=>t.id===id)?.title||'Unknown assignment').join(' · ');
  async function revoke(){
    wait(true);fail('');
    try{await state.awsRevoke(m.key);ask(false)}catch(e){fail(message(e))}finally{wait(false)}
  }
  return <li className="ct-pc-row" data-here={here}>
    <div className="ct-pc-line">
      <div className="ct-pc-heading">
        <span className="ct-pc-icon"><Icon d={pc} size={20}/></span>
        <div><strong>{m.name}</strong><small>{[here?'This computer':'',m.owner?'Owner':'',m.login].filter(Boolean).join(' · ')}</small></div>
      </div>
      <b className="ct-pc-status" data-live={live}>{status}</b>
    </div>
    <div className="ct-pc-line">
      <div className="ct-pc-list">
        {live?m.providers.length?m.providers.map(id=><span key={id}><i style={{backgroundColor:tintFor(id)}}/>{providerName(s,id)}</span>):
          <small>No providers shared</small>:<small>{m.seen?'Last seen '+new Date(m.seen).toLocaleString():'Waiting for a status update'}</small>}
      </div>
      {fleet.owner&&!here&&!m.owner&&!confirm&&<button type="button" className="ct-btn" disabled={busy} onClick={()=>ask(true)}>Revoke…</button>}
    </div>
    {live&&!!m.running.length&&<p><b>Running</b> · {tasks(m.running)}</p>}
    {live&&!!m.reports.length&&<p><b>Report ready</b> · {tasks(m.reports)}</p>}
    {confirm&&<div className="ct-spec">
      <p>Revoke board access for {m.name}? Its local workers may keep running. Confirm they’ve stopped before recovering any claims.</p>
      <div className="ct-actions">
        <button type="button" className="ct-btn" disabled={busy} onClick={()=>{ask(false);fail('')}}>Cancel</button>
        <button type="button" className="ct-btn ct-danger" disabled={busy} onClick={revoke}>Confirm revocation</button>
      </div>
      {error&&<p role="alert">{error}</p>}
    </div>}
  </li>;
}

export function Machines({state,back}:Props){
  const s=state.session!,fleet=s.fleet!;
  const [now,tick]=useState(Date.now),[confirm,ask]=useState(false);
  useEffect(()=>{
    const timer=setInterval(()=>tick(Date.now()),10000);
    return ()=>clearInterval(timer);
  },[]);
  const all=[...fleet.machines].sort((a,b)=>Number(b.key===fleet.key)-Number(a.key===fleet.key));
  const live=all.filter(m=>online(m,now));
  const slots=live.reduce((sum,m)=>sum+availableSlots(s.space,m,now),0);
  const pending=s.space.tasks.some(t=>t.stage==='claimed'&&t.device===s.device);
  return <section className="ct-pc-grid ct-pc" aria-label="Team computers" key={fleet.endpoint+s.space.id+fleet.key}>
    <div className="ct-editor">
      <InviteButton state={state}/>
      <article className="ct-block ct-pc-roster">
        <div className="ct-pc-line"><h3>Team machines</h3><b>{live.length} online · {slots} free {slots===1?'slot':'slots'}</b></div>
        <p>Keep Cloud &amp; Teams open to share status. Machines appear offline after 90 seconds without an update.</p>
        {fleet.problem&&<p role="alert">{fleet.problem}</p>}
        <ul>{all.map(m=><MachineRow key={m.key} state={state} m={m} now={now}/>)}</ul>
        <div className="ct-actions"><button type="button" className="ct-btn" onClick={back}>View assignments</button></div>
      </article>
    </div>
    <aside className="ct-editor">
      <Sharing state={state}/>
      <article className="ct-block">
        <div className="ct-pc-line">
          <h3>Ultra Teams</h3>
          <span className="ct-pc-status" data-live="true">Active until {paidUntil(fleet.paidThrough)}</span>
        </div>
        <details><summary>Connection details</summary>
          <div className="ct-spec">
            <div className="ct-pc-line"><b>Server address</b><CopyText label="Copy address" value={fleet.endpoint}/></div>
            <code>{fleet.endpoint}</code>
            <div className="ct-pc-line"><b>Board ID</b><CopyText label="Copy board ID" value={s.space.id}/></div>
            <code>{s.space.id}</code>
            <small>Use these details to reconnect an existing machine. New machines need an invitation.</small>
            <LinkSettings/>
          </div>
        </details>
        <small>Share game files separately through source control.</small>
        {confirm?<div className="ct-spec">
          <p>Turn off sync and return to your local board? Your shared board stays online. This computer can reconnect without another invitation.</p>
          {pending&&<p className="ct-notice">Disconnecting keeps current claims and workers active.</p>}
          <div className="ct-actions">
            <button type="button" className="ct-btn" onClick={()=>ask(false)}>Cancel</button>
            <button type="button" className="ct-btn ct-danger" disabled={state.busy} onClick={()=>{state.disconnect();back()}}>Disconnect this device</button>
          </div>
        </div>:<button type="button" className="ct-btn" disabled={state.busy} onClick={()=>ask(true)}>Disconnect…</button>}
      </article>
    </aside>
  </section>;
}
