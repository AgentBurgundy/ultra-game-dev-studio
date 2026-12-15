import {useCallback,useEffect,useRef,useState} from 'react';
import type {AgentStatus,Project} from './types';
import {call,onboard,type GameIndex,type Draft} from './game';
import {folderKey,folderExample} from './platform';
import {Portrait} from './pixel';
import {fillDetails,getDetails} from './design';
import {importDetailsSpec} from './detailJobs';
import type {Spec} from './specialists';
import {GitHub} from './GitHub';
import {CheckoutSummary,BriefPreview,readBrief} from './TeamScan';
import {importBrief,selectedProfile,type Checkout} from './team';
import {saveEngine} from './planning';
import {Icon,ICONS} from './kit';

type Props={
  agents:AgentStatus[];projects:Project[];director?:{provider:AgentStatus;model:string|null};
  done:(p:Project,draft?:Draft,issue?:string,profile?:Spec)=>void;close:()=>void;
  github?:boolean;project?:Project|null;refresh?:()=>void;
};
export function ImportGame({agents,projects,director,done,close,github=false,project,refresh}:Props){
  const ref=useRef<HTMLDialogElement>(null);
  const folderInput=useRef<HTMLInputElement>(null);
  const [remote,setRemote]=useState(github);
  const [cloned,setCloned]=useState('');
  const [path,setPath]=useState('');
  const [name,setName]=useState('');
  const [game,setGame]=useState<GameIndex>();
  const [checkout,setCheckout]=useState<Checkout>();
  const [teamError,setTeamError]=useState('');
  const [useBrief,acceptBrief]=useState(false);
  const [engine,confirmEngine]=useState('');
  const [parentFolder,setParentFolder]=useState('');
  const roots=checkout?.roots.filter(r=>!r.folder)??[];
  const nested=checkout?.roots.filter(r=>r.folder)??[];
  const mixed=roots.length>1;
  const brief=readBrief(checkout?.brief);
  const [choice,setAgent]=useState<string>();
  const [acp,setAcp]=useState(false);
  const [busy,setBusy]=useState(false);
  const [activity,setActivity]=useState('');
  const pending=useRef(false);
  const [error,setError]=useState('');
  const existing=projects.find(p=>folderKey(p.path)===folderKey(path.trim()));
  const agent=choice??(director&&!existing&&!checkout?.brief&&!mixed&&!nested.length&&!checkout?.missing.length&&!checkout?.pointers.length&&!checkout?.conflicts.length?'director':'');
  useEffect(()=>{
    ref.current?.showModal();
    if(!github)folderInput.current?.focus();
  },[]);
  useEffect(()=>{
    if(game)ref.current?.querySelector<HTMLElement>('.import-stats')?.focus({preventScroll:true});
  },[game]);
  const run=useCallback(async (action:()=>Promise<void>)=>{
    if(pending.current)return;
    pending.current=true;setBusy(true);setError('');
    try{await action()}
    catch(e){setError(String(e))}
    finally{pending.current=false;setBusy(false);setActivity('')}
  },[]);
  async function inspect(folder:string,parent=''){
    if(!folder.trim())return;
    setActivity('Scanning folder…');setGame(undefined);setPath(folder);
    setParentFolder(parent);setCheckout(undefined);setTeamError('');acceptBrief(false);confirmEngine('');
    const result=await call<GameIndex>('inspect_game',{path:folder.trim()});
    if(!window.__TAURI__?.preview){
      try{setCheckout(await call<Checkout>('team_checkout',{path:folder.trim()}))}
      catch(e){setTeamError('Could not check for nested games or a shared brief. '+String(e))}
    }
    setGame(result);setName(folder.trim().split(/[\\/]/).filter(Boolean).pop()?.slice(0,80)||'');
  }
  async function browse(){
    setActivity('Choosing folder…');
    const chosen=await call<string|null>('pick_project_folder',{});
    if(chosen){setCloned('');await inspect(chosen)}
  }
  async function save(){
    if(!game||busy||mixed&&!engine)return;
    if(agent==='director'&&!director){setError('Reconnect the Director or select Local scan only.');return}
    await run(async()=>{
      setActivity(existing?'Opening project…':'Importing project…');
      const p=existing??await call<Project>('create_project',{name:name.trim(),path:path.trim(),createFolder:false});
      if(!existing){
        const current=getDetails(p.id);
        const platform=game.profile.engine==='Roblox'?'Roblox':['Unity Web','Browser','three.js'].includes(game.profile.engine)?'Web':undefined;
        try{fillDetails(p.id,{title:current.title||p.name,platform:current.platform||platform})}
        catch{done(p,undefined,'Project imported. Could not save game details.');return}
      }
      try{
        if(useBrief&&brief&&checkout)importBrief(p.id,brief,checkout.assets,engine||undefined);
        else if(engine)saveEngine(p.id,engine);
      }catch(e){done(p,undefined,'Opened the folder. Review the team brief in GitHub. '+String(e));return}
      const selected={...game,profile:selectedProfile(p.id,game.profile)};
      if(agent==='director'&&director){
        done(p,undefined,undefined,importDetailsSpec(p,selected,director.provider.id,director.model));return;
      }
      if(agent==='imported'){
        try{
          const adapter=await call('choose_adapter',{projectId:p.id,remove:false,acp});
          if(!adapter){done(p);return}
        }catch(e){done(p,undefined,'Project imported. Agent registration failed. '+String(e));return}
      }
      done(p,agent?onboard(selected,agent):undefined);
    });
  }
  function dismiss(){if(!pending.current)close()}
  function show(next:boolean){
    if(pending.current||next===remote)return;
    setRemote(next);setError('');
    if(!next)window.requestAnimationFrame(()=>folderInput.current?.focus());
  }
  return <dialog className="inspector import-dialog" aria-labelledby="import-title" ref={ref} onCancel={e=>{e.preventDefault();dismiss()}}>
    <div className="inspector-body brief-form import-form">
      <button className="deck-x" disabled={busy} onClick={dismiss} aria-label="Close import"><Icon d={ICONS.x} size={17}/></button>
      <div className="sheet-head"><Portrait role="import" size={44}/><div><small>{remote?'Source control':'Existing game'}</small><h2 id="import-title">{remote?'GitHub repositories':game?'Review project':'Import project'}</h2></div></div>
      <div className="import-source" role="group" aria-label="Project source">
        <button data-source="local" disabled={busy} aria-pressed={!remote} onClick={()=>show(false)}><Icon d={ICONS.folder}/>Local folder</button>
        <button data-source="github" disabled={busy} aria-pressed={remote} onClick={()=>show(true)}><Icon d="M6 7v10M6 7a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5M6 22a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5M18 7a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5M18 7c0 7-12 3-12 10"/>GitHub</button>
      </div>
      {remote?<GitHub project={project} moved={done} refresh={refresh} busy={busy} run={run} close={dismiss} error={error} clearError={()=>setError('')}
        cloned={async(folder,repo)=>{
          setRemote(false);setCloned(repo);setAgent('');setAcp(false);
          await inspect(folder);
        }}/>:<>
      {cloned?<p role="status" className="github-cloned"><Icon d={ICONS.check}/>Cloned {cloned}. Review the local scan before opening the project.</p>:
        !game&&<p>Choose the game’s root folder. Studio scans it locally and leaves your files in place.</p>}
      <div>
        <label htmlFor="import-root">Project root</label>
        <div className="pick-row"><input id="import-root" ref={folderInput} autoComplete="off" spellCheck={false} disabled={busy} value={path} placeholder={folderExample}
          onChange={e=>{setCloned('');setGame(undefined);setError('');setPath(e.target.value)}}
          onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing&&!game)void run(()=>inspect(path))}}/>
          <button className="deck-btn" disabled={busy} onClick={()=>run(browse)}><Icon d={ICONS.folder}/>Browse</button>
        </div>
      </div>
      {game&&<>
        <div className="import-scan">
          <div className="import-stats" role="status" tabIndex={-1}><strong>{game.profile.engine==='Auto'?'Unknown engine':game.profile.engine}</strong><span>{game.entries.length.toLocaleString()}{game.truncated?'+':''} {game.entries.length===1&&!game.truncated?'file':'files'}</span><span>{game.profile.checks.length} {game.profile.checks.length===1?'check':'checks'}</span><span>{game.git?'Git root':'No Git root'}</span></div>
          {game.profile.engine==='Auto'&&<p>Check that you selected the project root. You can choose an engine in Game details after import.</p>}
          {!!game.profile.markers.length&&<details><summary>Detected project files</summary>
            <div className="markers">{game.profile.markers.map(m=><code key={m}>{m}</code>)}</div>
          </details>}
        </div>
        {teamError&&<p role="alert">{teamError}</p>}
        {parentFolder&&<button className="deck-btn" disabled={busy} onClick={()=>run(()=>inspect(parentFolder))}>Back to repository folder</button>}
        {!!nested.length&&<div className="team-card">
          <strong>Games inside this folder</strong>
          <p>Choose a game to rescan its working directory. No files will change.</p>
          <div className="team-scroll">{nested.map(r=><button className="team-root" key={r.folder+r.engine} disabled={busy}
            onClick={()=>run(()=>inspect(path.trim().replace(/[\\/]+$/,'')+(path.includes('\\')?'\\':'/')+(path.includes('\\')?r.folder.replace(/\//g,'\\'):r.folder),parentFolder||path))}>
              <b>{r.folder} · {r.engine}</b><code>{r.marker}</code></button>)}</div>
        </div>}
        {mixed&&<div className="team-card">
          <strong>Several engines share this folder</strong>
          <p>Choose the game to work on. Keep other engine files as migration sources. Separate folders give the clearest scope.</p>
          {roots.map(r=><label key={r.engine} className="inline-option"><input type="radio" name="import-engine" checked={engine===r.engine}
            disabled={busy} onChange={()=>confirmEngine(r.engine)}/>{r.engine} · {r.marker}</label>)}
        </div>}
        {checkout&&<CheckoutSummary checkout={checkout}/>}
        {checkout?.brief&&(brief?<div className="team-card">
          <BriefPreview brief={brief} project={existing} checkout={checkout}/>
          <label className="inline-option"><input type="checkbox" disabled={busy} checked={useBrief} onChange={e=>acceptBrief(e.target.checked)}/>
            Apply this team brief{mixed?' with my engine choice':''} when opening</label>
        </div>:<p role="alert">StudioBrief.json is invalid. It will be ignored.</p>)}
        {existing?<p>Already added as <strong>{existing.name}</strong>. Studio will reopen that workspace.</p>:<label>Project name<input disabled={busy} value={name} maxLength={80} onChange={e=>setName(e.target.value)}/></label>}
        <label>Import agent<select disabled={busy} value={agent} onChange={e=>setAgent(e.target.value)}>
          {director&&<option value="director">Director · Fill game details with {director.provider.name}</option>}
          <option value="">Local scan only</option>
          {agents.filter(a=>a.installed&&a.id!=='imported').map(a=><option key={a.id} value={a.id}>{a.name}</option>)}<option value="imported">Bring a local ACP agent…</option>
        </select></label>
        {agent==='imported'&&<><p>Choose a trusted local executable after import. It runs with your local permissions when launched. Cancel to keep the local map.</p><label>Startup<select disabled={busy} value={acp?'acp':''} onChange={e=>setAcp(e.target.value==='acp')}><option value="">Direct stdio</option><option value="acp">Pass acp argument</option></select></label></>}
        {!agent&&<p>Open in Director. Agents start only when you send a request.</p>}
        {agent==='director'?<p>The Director will use {director?.provider.name} for one read-only project review. Project context goes to that provider. Your edits take priority.</p>:agent&&<p>Review the agent brief before launching. The brief requests a read-only audit.</p>}
      </>}
      {error&&<div className="deck-error" role="alert">{error}</div>}
      <div className="deck-actions"><button className="deck-btn" disabled={busy} onClick={dismiss}>Cancel</button>
        <button className="launch" aria-live="polite" disabled={busy||!path.trim()||!!game&&(mixed&&!engine||!existing&&!name.trim())} onClick={()=>game?save():run(()=>inspect(path))}>{busy?activity||'Working…':!game?'Scan folder':agent==='director'?'Import & fill details':agent?'Open & review brief':'Open in Director'}</button>
      </div>
      </>}
    </div>
  </dialog>
}
