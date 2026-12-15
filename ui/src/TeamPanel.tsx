import {useEffect,useState} from 'react';
import {call} from './game';
import {Icon,ICONS} from './kit';
import type {Project} from './types';
import {importBrief,projectBrief,savedEngine,teamId,type Checkout,type TeamBrief} from './team';
import {BriefPreview,CheckoutSummary,readBrief} from './TeamScan';
import {TeamCredits,TeamPacket} from './TeamPacket';

type Session={project:Project;busy:boolean;run:(f:()=>Promise<void>)=>Promise<void>};
type Props=Session&{moved:(p:Project)=>void;clear:()=>void;refresh?:()=>void};
const pages=['Direction','Review','Reservations','Credits','Relocate'] as const;
export function TeamPanel(props:Props){
  const {project,busy,run,clear}=props;
  const [data,scan]=useState<Checkout>();
  const [failure,fail]=useState('');
  const [page,show]=useState<typeof pages[number]>('Direction');
  const [serial,recheck]=useState(0);
  const [note,notify]=useState('');
  useEffect(()=>{
    let live=true;scan(undefined);fail('');
    call<Checkout>('team_checkout',{path:project.path}).then(result=>{
      if(live)scan(result);
    }).catch(e=>{if(live){show('Relocate');fail(String(e))}});
    return ()=>{live=false};
  },[project.path,serial]);
  const refresh=()=>{clear();recheck(x=>x+1);props.refresh?.()};
  return <div className="team-panel">
    <div className="team-flex"><strong>{project.name}</strong>
      <button className="deck-btn" disabled={busy} onClick={()=>{notify('');refresh()}}><Icon d={ICONS.refresh}/>Rescan</button></div>
    {failure?<p className="team-warning">{failure}</p>:!data?<p role="status">Checking local files…</p>:<CheckoutSummary checkout={data}/>}
    <div className="team-tabs" role="group" aria-label="Team tools">{pages.map(p=>
      <button key={p} aria-pressed={p===page} disabled={busy||!data&&p!=='Relocate'} onClick={()=>{clear();notify('');show(p)}}>{p}</button>)}</div>
    {note&&<p role="status" className="github-note">{note}</p>}
    {page==='Relocate'&&<Relocate {...props}/>}
    {data&&<>
      <div hidden={page!=='Direction'}><Direction {...props} checkout={data} complete={message=>{notify(message);refresh()}}/></div>
      <div hidden={page!=='Review'}><TeamPacket project={project} busy={busy} run={run} checkout={data}/></div>
      <div hidden={page!=='Reservations'}><Reservations {...props} assets={data.assets}/></div>
      <div hidden={page!=='Credits'}><TeamCredits project={project} busy={busy} run={run} checkout={data}/></div>
    </>}
  </div>;
}
function Direction({project,checkout,run,busy,complete}:Session&{checkout:Checkout;complete:(s:string)=>void}){
  const [preview,setPreview]=useState<TeamBrief>();
  const [consent,setConsent]=useState(false);
  const received=readBrief(checkout.brief);
  const identity=teamId(project.id);
  const mismatch=!!received&&!!identity&&identity!==received.id;
  function prepare(){
    return run(async()=>{
      const engine=checkout.roots.find(r=>!r.folder)?.engine||'Auto';
      setPreview(projectBrief(project.id,identity||received?.id||crypto.randomUUID(),engine));
    });
  }
  function write(){
    if(!preview)return;
    return run(async()=>{
      await call('team_manifest',{projectId:project.id,expected:checkout.brief,text:JSON.stringify(preview,null,2)+'\n'});
      localStorage.setItem('team-id-'+project.id,preview.id);
      complete('Saved StudioBrief.json in your game. Review the file before sharing it through Git.');
    });
  }
  if(mismatch||checkout.brief!==null&&!received)return <p className="team-warning">StudioBrief.json {mismatch?'belongs to a different project':'has an unsupported format'}. Review the file outside Studio before making changes.</p>;
  return <section className="team-card">
    {received&&!preview&&<>
      <BriefPreview project={project} brief={received} checkout={checkout}/>
      <label className="inline-option"><input type="checkbox" disabled={busy} checked={consent} onChange={e=>setConsent(e.target.checked)}/>I reviewed these choices and want to apply them locally.</label>
      <button className="deck-btn" disabled={!consent||busy} onClick={()=>run(async()=>{
        importBrief(project.id,received,checkout.assets);complete('Applied the reviewed project direction. No jobs started.');
      })}>Apply shared brief</button>
    </>}
    {!preview?<><strong>Share approved direction</strong>
      <p>Preview your design, pinned rules, selected constraints and reference paths. Private notes, chats, providers and permissions stay local.</p>
      <button className="deck-btn" disabled={busy} onClick={prepare}>Preview export</button></>:
      <><strong>Review before saving</strong><p>Only the following data will be written. Check the text for personal details.</p>
        <pre>{JSON.stringify(preview,null,2)}</pre>
        <div className="team-flex"><button className="deck-btn" disabled={busy} onClick={()=>setPreview(undefined)}>Back</button>
          <button className="launch" disabled={busy} onClick={write}>{received?'Replace':'Save'} StudioBrief.json</button></div></>}
  </section>;
}
function Relocate({project,busy,run,moved}:Props){
  const [next,select]=useState<{path:string;data:Checkout}>();
  const [confirmed,confirm]=useState('');
  const identity=teamId(project.id),engine=savedEngine(project.id);
  const candidate=readBrief(next?.data.brief);
  const engines=next?.data.roots.filter(r=>!r.folder).map(r=>r.engine)??[];
  const mismatch=identity&&identity!==candidate?.id;
  const roots=(path:string)=>path.replace(/[\\/]+$/,'').split(/[\\/]/).pop();
  const wrongName=!identity&&next&&roots(next.path)!==roots(project.path);
  const wrongEngine=engine!=='Auto'&&engine!=='Browser'&&!engines.includes(engine);
  return <section className="team-card">
    <strong>Locate moved folder</strong>
    <p>Reconnect a missing game while keeping your brief, assignments and history. Stop tasks and disconnect the project’s chats first.</p>
    <code>{project.path}</code>
    <button className="deck-btn" disabled={busy} onClick={()=>run(async()=>{
      const path=await call<string|null>('pick_project_folder',{});
      if(path){select(undefined);confirm('');select({path,data:await call<Checkout>('team_checkout',{path})})}
    })}>Choose new folder</button>
    {next&&<>
      <strong>Proposed location</strong><code>{next.path}</code>
      <p>Saved engine · {engine}<br/>Found · {engines.join(', ')||'Unknown engine'}</p>
      {mismatch||wrongEngine||wrongName?<p className="team-warning">The {mismatch?'project ID':wrongName?'original folder name':'saved engine'} does not match.</p>:
        <>
          <p className={identity?'github-note':'team-warning'}>{identity?'The project IDs match.':'No saved ID. The folder name matches, but Studio cannot verify identity. Check the files yourself before reconnecting.'}</p>
          <label>Type {project.name} to confirm this trusted folder
            <input disabled={busy} value={confirmed} onChange={e=>confirm(e.target.value)}/></label>
          <button className="launch" disabled={busy||confirmed!==project.name} onClick={()=>run(async()=>{
            moved(await call<Project>('team_move',{projectId:project.id,previous:project.path,path:next.path,engine,identity}));
          })}>Reconnect this project</button>
        </>}
    </>}
  </section>;
}
type Lease={board:string;mine:boolean;lease?:{owner:string;path:string;task:string;expires:number}};
function Reservations({project,busy,run,assets}:Session&{assets:string[]}){
  const [state,set]=useState<Lease>();
  const [asset,select]=useState('');
  const [owner,name]=useState('');
  const [task,describe]=useState('');
  const [minutes,duration]=useState(60);
  const [checked,check]=useState(false);
  useEffect(()=>{
    let active=true;
    call<Lease|null>('team_reservation',{projectId:project.id,request:{action:'status',path:'',owner:'',task:'',minutes:0}})
      .then(r=>{if(active&&r)set(old=>old??r)}).catch(()=>{});
    return ()=>{active=false};
  },[project.id]);
  function send(action:string,path=asset){
    return run(async()=>{
      if(action!=='choose')check(false);
      const result=await call<Lease|null>('team_reservation',{projectId:project.id,request:{action,path,owner,task,minutes}});
      if(result){set(result);check(action!=='choose');if(action==='choose')select('')}
    });
  }
  return <section className="team-card">
    <strong>Reserve a binary asset</strong>
    <p>Choose the same dedicated shared folder as your team. Checks create a lock file. A reservation records the path, public name, task and expiry there.</p>
    <p>For this session Director checks exact output paths before dispatch. A teammate’s active reservation pauses that assignment. Continue build rechecks after release or expiry.</p>
    <p>Reservations are advisory. Folder-wide tasks, other editors and offline writers can still change files. Use a shared filesystem with locking. Release before quitting or wait for expiry.</p>
    {state&&<code>{state.board}</code>}
    <button className="deck-btn" disabled={busy} onClick={()=>send('choose')}>{state?'Change shared folder':'Choose shared folder'}</button>
    {state&&<>
      <label>Project asset<select disabled={busy} value={asset} onChange={e=>{select(e.target.value);check(false);if(e.target.value)void send('check',e.target.value)}}>
        <option value="">Select an asset</option>{assets.map(p=><option key={p}>{p}</option>)}</select></label>
      {asset&&<button className="deck-btn" disabled={busy} onClick={()=>send('check')}>Check availability</button>}
      {checked&&asset&&(state.lease?<><p role="status"><b>{state.lease.owner}</b> · {state.lease.task}<br/>Until {new Date(state.lease.expires*1000).toLocaleString()}</p>
        {state.mine&&<button className="deck-btn" disabled={busy} onClick={()=>send('release')}>Release reservation</button>}</>:
        <><label>Public name<input value={owner} disabled={busy} maxLength={60} onChange={e=>name(e.target.value)}/></label>
          <label>Task<input value={task} disabled={busy} maxLength={140} onChange={e=>describe(e.target.value)}/></label>
          <label>Duration<select value={minutes} disabled={busy} onChange={e=>duration(+e.target.value)}>
            <option value={15}>15 minutes</option><option value={60}>1 hour</option><option value={240}>4 hours</option></select></label>
          <button className="launch" disabled={busy||!owner.trim()||!task.trim()} onClick={()=>send('reserve')}>Reserve file</button></>)}
    </>}
  </section>;
}
