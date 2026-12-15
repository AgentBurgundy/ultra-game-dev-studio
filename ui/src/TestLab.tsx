import {lazy,Suspense,useEffect,useMemo,useRef,useState} from 'react';
import {activity,duration} from './activity';
import {checkFiles,readFiles} from './attachments';
import type {useBoard} from './deck';
import {call,type GameIndex} from './game';
import {ICONS,Icon,usd} from './kit';
import {modelIssue} from './modelQuality';
import {digestOf,sourceIssue,trialModelIssue} from './trialModel';
import {staleReview} from './trials';
import {modelStatus,providers,type Provider} from './modelRouting';
import {PermCard} from './panels';
import {Glyph} from './PixelBrand';
import {isActive,roleOf,type Job} from './specialists';
import {choiceValues,type AgentStatus,type ConnectInfo,type Project} from './types';
import {accepts,choiceValid,defaults,kinds,needsModel,output,receipt,saveTrial,sides,tests,trialHistory,trialJob,trialSpec,
  type Choice,type Kind,type Side,type Trial} from './trials';
import './test-lab.css';

const Viewer=lazy(()=>import('./TrialViewer').then(m=>({default:m.TrialViewer})));
type Board=ReturnType<typeof useBoard>;
type Props={project:Project|null;board:Board;game:GameIndex|null;agents:AgentStatus[];catalogs:Record<string,ConnectInfo>;
  director:string;setup:()=>void;openProject:()=>void;create:()=>void;refresh:()=>void};
type Pair=Record<Side,Choice>;
type Result={digest?:number[];data?:ArrayBuffer;url?:string;info?:string;issue?:string};
const size=(bytes:number)=>bytes>=1048576?(bytes/1048576).toFixed(1)+' MB':Math.ceil(bytes/1024)+' KB';
const date=(ms:number)=>new Date(ms).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
const stamp=(side:Side)=><span className="trial-letter" data-side={side}>{side}</span>;
const errorText=(e:unknown)=>e instanceof Error?e.message:String(e);
function ratingSummary(t:Trial,s:Side){
  const scores=t[s].ratings?.filter(n=>n>=1&&n<=5)??[];
  return scores.length===tests[t.kind].criteria.length?
    (scores.reduce((sum,n)=>sum+n,0)/scores.length).toFixed(1)+' / 5':scores.length+' of '+tests[t.kind].criteria.length+' rated';
}
const view=(a?:ArrayBuffer,b?:ArrayBuffer)=><Suspense fallback={<div className="previewloading">Opening comparison…</div>}>
  <Viewer left={a} right={b}/></Suspense>;

function effortOptions(info?:ConnectInfo){
  const field=info?.settings?.find(s=>['thinkingEffort','effort','reasoning_effort','thought_level'].includes(s.id));
  return choiceValues(field?.options);
}

function LanePicker({side,value,change,choices,catalogs}:{
  side:Side;value:Choice;change:(c:Choice)=>void;choices:Provider[];catalogs:Props['catalogs'];
}){
  const provider=choices.find(p=>p.id===value.agent);
  const levels=effortOptions(catalogs[value.agent]);
  return <div className="lab-picker" data-side={side}>
    <div>{stamp(side)}<strong>{provider?.name||'Choose a provider'}</strong>
      <small>{provider?.models.length?provider.models.length+(provider.models.length===1?' model':' models'):provider?'Provider default':'Setup needed'}</small></div>
    <div className="lab-inputs">
      <label>Provider<select aria-label={'Provider '+side} value={value.agent} disabled={!choices.length} onChange={e=>{
        const p=choices.find(v=>v.id===e.target.value);
        if(p)change({...value,agent:p.id,model:p.models.find(m=>m===p.current)??p.models[0]??null});
      }}>
        {!provider&&<option disabled value={value.agent}>Unavailable</option>}
        {choices.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
      </select></label>
      <label>Model<select aria-label={'Model '+side} disabled={!provider?.models.length&&!value.model} value={value.model??''} title={value.model||'Provider default'} onChange={e=>change({...value,model:e.target.value||null})}>
        <option value="">Provider default</option>
        {value.model&&!provider?.models.includes(value.model)&&<option disabled value={value.model}>{value.model} (unavailable)</option>}
        {provider?.models.map(m=><option key={m}>{m}</option>)}
      </select></label>
    </div>
    {!!levels.length&&<label className="lab-effort">Reasoning effort<select aria-label={'Reasoning effort '+side} value={value.effort}
      onChange={e=>change({...value,effort:e.target.value})}>{levels.map(l=><option key={l}>{l}</option>)}</select></label>}
  </div>;
}

async function snapshot(t:Trial){
  const data=await call<ArrayBuffer>('read_trial',{projectId:t.project,id:t.id,side:'A',source:true});
  if(!t.sourceDigest||(await digestOf(data)).join()!==t.sourceDigest.join())throw Error('The saved input changed. Choose the source again.');
  return data;
}

function useResult(t:Trial,side:Side,job:Job|undefined){
  const lane=t[side];
  const status=job?.status??lane.receipt?.status;
  const shouldRead=status==='review'||(!status&&!!lane.job&&!lane.error);
  const [value,set]=useState<Result>({});
  useEffect(()=>{
    if(!shouldRead){set({});return}
    let closed=false,url='';
    async function load(){
      const data=await call<ArrayBuffer>('read_trial',{projectId:t.project,id:t.id,side});
      if(closed)return;
      const digest=await digestOf(data);
      if(closed)return;
      if(!needsModel(t.kind)&&t.sourceDigest&&digest.join()===t.sourceDigest.join())throw Error('This result is an unchanged copy of the source.');
      if(t.kind==='concept'){
        if(data.byteLength<24||new DataView(data).getUint32(0)!==0x89504e47)throw Error('Expected a PNG image.');
        const image=new Image();
        url=URL.createObjectURL(new Blob([data],{type:'image/png'}));
        image.src=url;
        await image.decode();
        if(!closed)set({url,data,digest,info:image.naturalWidth+' × '+image.naturalHeight+' · '+size(data.byteLength)});
      }else{
        const issue=t.kind==='animation'||t.kind==='rig'
          ?await trialModelIssue(await snapshot(t),data,t.kind):modelIssue(data,tests[t.kind].role);
        if(closed)return;
        // A valid static mesh can still explain why a rig or motion failed.
        if(issue&&(!needsModel(t.kind)||modelIssue(data,'model-3d')))throw Error(issue);
        set({data,digest,issue,info:size(data.byteLength)+' · '+(issue?'Preview only':t.kind==='animation'?'Weighted motion verified':t.kind==='rig'?'Skin and deformation verified':'Mesh verified')});
      }
    }
    void load().catch(e=>{if(!closed)set({issue:errorText(e)})});
    return ()=>{closed=true;if(url)URL.revokeObjectURL(url)};
  },[t.id,side,shouldRead]);
  return value;
}

function Lane({side,t,job,result,board,busy,update,importResult,follow}:{
  side:Side;t:Trial;job?:Job;result:Result;board:Board;busy:boolean;update:(p:Partial<Trial>)=>void;
  importResult:()=>void;follow:(kind:Kind,source:string)=>void;
}){
  const lane=t[side],active=!!job&&isActive(job);
  const stats=job&&!active?receipt(job):lane.receipt;
  const model=job?modelStatus(job):stats;
  const issue=lane.error||result.issue;
  const stale=staleReview(t,side,result.digest);
  const valid=!!result.data&&!issue&&!stale;
  const status=active?activity(job).summary:valid?'Ready to compare':stale?'Needs fresh review':issue?'Needs attention':
    stats?.status==='review'||lane.job&&!stats?'Checking output…':stats?.status||'Starting…';
  const picked=t.pick===side&&valid;
  const changedModel=lane.model&&model?.label==='Session'&&model.model!==lane.model;
  const next=t.kind==='rig'?'animation':t.kind==='character'||t.kind==='model'?'rig':undefined;
  return <section className="trial-lane" data-side={side} data-picked={picked} aria-label={'Result '+side}>
    <div className="lab-lane-title">{stamp(side)}<div><strong>{lane.agent} · {model?.model||lane.model||'Provider default'}</strong>
      <small>{model?.label||'Requested'} · {lane.effort} effort{job?' · #'+job.id:''}</small></div>
      {active&&<button className="deck-btn" onClick={()=>void board.command('cancel_job',job.id)}>Stop {side}</button>}
    </div>
    <div className="lab-facts"><span>{active?activity(job).elapsed:stats?duration(stats.seconds):'—'}</span>
      <span>{stats?.cost!=null?usd(stats.cost)+' est.':stats?.cost===null?'Unpriced':active?'Cost pending':'No cost data'}</span>
      <span>{stats?.tokens!=null?stats.tokens.toLocaleString()+' tokens':'— tokens'}</span></div>
    <div className="lab-state" role="status" data-ready={valid} data-error={!!issue}>
      {valid&&<Icon d={ICONS.check}/>}{issue&&<Icon d={ICONS.warn}/>}{status}{result.info?' · '+result.info:''}</div>
    {issue&&<p className="lab-problem">{issue}</p>}
    {stale&&<div className="lab-problem" role="alert">The file changed or its earlier review has no fingerprint. Past scores do not apply.
      {!issue&&<button type="button" className="deck-btn" disabled={busy} onClick={()=>update({
        [side]:{...lane,ratings:undefined,reviewed:undefined},
        pick:t.pick===side||t.pick==='tie'?undefined:t.pick
      })}>Start fresh review</button>}
    </div>}
    {changedModel&&<p className="lab-problem">Requested {lane.model}. The session reported {model?.model}.</p>}
    {job?.approvals.map(p=><PermCard key={p.requestId} perm={p} onRespond={(requestId,optionId)=>void board.command('answer_job',job.id,{requestId,optionId})}/>)}
    {job?.warnings?.length?valid?<details className="lab-report lab-warning"><summary>{job.warnings.length} provider {job.warnings.length===1?'warning':'warnings'}</summary>
      {job.warnings.map((w,i)=><p key={i} className="lab-problem">{w}</p>)}</details>:
      job.warnings.map((w,i)=><p key={i} className="lab-problem">{w}</p>):null}
    <div className="lab-line">
      <button className="deck-btn pick-trial" aria-pressed={picked} disabled={(!valid&&!picked)||busy}
        title={picked?'Clear this selection':'Select a winner before importing'} onClick={()=>update(picked?{pick:undefined}:{pick:side,[side]:{...lane,reviewed:result.digest}})}>{picked?'Winner · '+side:'Choose '+side}</button>
      {picked&&valid&&!lane.imported&&<button className="launch import-trial" disabled={busy} onClick={importResult}>Import to game</button>}
      {lane.imported&&next&&<button className="deck-btn" disabled={busy} onClick={()=>follow(next,lane.imported!)}>{next==='rig'?'Test rigging':'Test animation'}</button>}
      {(stats||job?.reply)&&<details className="lab-report"><summary>Agent report</summary><pre>{job?.reply||stats?.report||job?.activity}</pre></details>}
    </div>
    {lane.imported&&<small className="trial-path" role="status">{lane.imported}</small>}
  </section>;
}

function Scorecard({t,update,enabled,busy}:{t:Trial;update:(p:Partial<Trial>)=>void;enabled:(s:Side)=>boolean;busy:boolean}){
  return <section className="lab-card lab-score" tabIndex={-1} aria-label="Your scorecard">
    <div className="lab-line"><strong>Your scorecard</strong><small>1 = poor · 5 = excellent</small>
      <button className="deck-btn" disabled={busy||(t.pick!=='tie'&&(!enabled('A')||!enabled('B')))} aria-pressed={t.pick==='tie'} onClick={()=>update({pick:t.pick==='tie'?undefined:'tie'})}>Call it a tie</button></div>
    <div className="lab-pair">{sides.map(s=><div key={s} data-side={s}>
      <div className="lab-grade">{stamp(s)}<strong>{t[s].agent}</strong><output>{ratingSummary(t,s)}</output></div>
      {tests[t.kind].criteria.map((label,i)=><div className="lab-rate" role="group" aria-label={s+' '+label} key={i}><span>{label}</span>
        {[1,2,3,4,5].map(n=><button key={n} disabled={!enabled(s)} aria-label={s+' '+label+' '+n} aria-pressed={t[s].ratings?.[i]===n}
          onClick={()=>{const ratings=[...t[s].ratings??[0,0,0]];ratings[i]=ratings[i]===n?0:n;update({[s]:{...t[s],ratings}})}}>{n}</button>)}
      </div>)}
    </div>)}</div>
    <label>Comparison notes<textarea aria-label="Comparison notes" rows={2} maxLength={1500} value={t.notes??''} placeholder="What worked? What would you change in the next test?"
      onChange={e=>update({notes:e.target.value})}/></label>
  </section>;
}

function Comparison({t,board,busy,update,importResult,follow}:{t:Trial;board:Board;busy:boolean;
  update:(p:Partial<Trial>)=>void;importResult:(side:Side,expected:number[])=>void;follow:(kind:Kind,source:string)=>void}){
  const jobs={A:trialJob(t,'A',board.trials),B:trialJob(t,'B',board.trials)};
  const results={A:useResult(t,'A',jobs.A),B:useResult(t,'B',jobs.B)};
  const stale=(s:Side)=>staleReview(t,s,results[s].digest);
  function rate(patch:Partial<Trial>){
    for(const s of sides)if(patch[s]||patch.pick==='tie'){
      patch[s]={...(patch[s]??t[s]),reviewed:results[s].digest};
    }
    update(patch);
  }
  return <>
    <details className="lab-summary"><summary><Glyph name={tests[t.kind].glyph}/>{tests[t.kind].name}<span>{t.brief}</span></summary>
      <p>{t.brief}</p><small>{date(t.created)} · {t.source||'No source file'} · {output(t.kind)}</small>
      <details><summary>Shared agent prompt</summary><pre>{trialSpec(t,'A').prompt}</pre></details>
    </details>
    <div className="lab-pair lab-top">{sides.map(s=><Lane key={s} side={s} t={t} job={jobs[s]} result={results[s]} board={board} busy={busy}
      update={update} importResult={()=>importResult(s,t[s].reviewed!)} follow={follow}/>)}</div>
    {results.A.digest&&results.A.digest.join()===results.B.digest?.join()&&<p className="lab-problem">Both agents returned identical files.</p>}
    {t.kind==='concept'?<div className="lab-pair lab-art">{sides.map(s=><div key={s}>{stamp(s)}{results[s].url?
      <img src={results[s].url} alt={'Concept '+s}/>:<span>Awaiting image {s}</span>}</div>)}</div>:view(results.A.data,results.B.data)}
    <Scorecard t={t.pick==='tie'&&sides.some(stale)?{...t,pick:undefined}:t} update={rate} busy={busy}
      enabled={s=>!busy&&!!results[s].data&&!results[s].issue&&!stale(s)}/>
  </>;
}

function FileComparison(){
  const [files,setFiles]=useState<Partial<Record<Side,{name:string;bytes?:ArrayBuffer;error?:string}>>>({});
  const [dragging,drag]=useState<Side>();
  const versions=useRef({A:0,B:0});
  async function preview(side:Side,file:File){
    const id=++versions.current[side];
    const show=(value:{bytes?:ArrayBuffer;error?:string})=>{
      if(versions.current[side]===id)setFiles(old=>({...old,[side]:{name:file.name,...value}}));
    };
    show({});
    try{
      if(!/\.glb$/i.test(file.name)||!file.size||file.size>32*1024*1024)throw Error('Choose a GLB up to 32 MB.');
      show({bytes:await file.arrayBuffer()});
    }catch(e){show({error:errorText(e)})}
  }
  return <>
    <p className="lab-sub">Drop one GLB on each side or drop both files together. Up to 32 MB each. Files stay on this device.</p>
    <div className="lab-pair">{sides.map(s=><label className="lab-file" key={s} data-side={s} data-dragging={dragging===s}
      onDragOver={e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();e.dataTransfer.dropEffect='copy';drag(s)}}}
      onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node|null))drag(undefined)}}
      onDrop={e=>{
        e.preventDefault();drag(undefined);
        const list=e.dataTransfer.files;
        if(list.length===2){void preview('A',list[0]);void preview('B',list[1])}
        else if(list.length===1)void preview(s,list[0]);
        else if(list.length>2){
          versions.current[s]++;
          setFiles(old=>({...old,[s]:{name:'',error:'Drop one or two files.'}}));
        }
      }}>{stamp(s)}
      <span role={files[s]?.error?'alert':'status'} title={files[s]?.name}>{files[s]?.error||files[s]?.name||'Drop a GLB file'}</span><b>Browse</b>
      <input type="file" aria-label={'Local model '+s} accept=".glb" onChange={e=>{
        const file=e.target.files?.[0];if(file)void preview(s,file);e.target.value='';
      }}/></label>)}</div>
    {view(files.A?.bytes,files.B?.bytes)}
  </>;
}

export default function TestLab({project,board,game,agents,catalogs,director,setup,refresh,openProject,create}:Props){
  const pid=project?.id;
  const [version,redraw]=useState(0);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState('');
  const [selected,select]=useState('');
  const [reread,checkAgain]=useState(0);
  const [filesOnly,setFilesOnly]=useState(false);
  const [kind,setKind]=useState<Kind>('model');
  const [brief,setBrief]=useState<string>(tests.model.examples[0][1]);
  const [source,setSource]=useState('');
  const [upload,setUpload]=useState<File>();
  const [prior,setPrior]=useState<Trial>();
  const [overrides,override]=useState<Partial<Pair>>({});
  const root=useRef<HTMLDivElement>(null);
  const drafts=useRef<Partial<Record<Kind,string>>>({});
  const [replaced,replace]=useState('');
  function jump(selector:string){
    const section=root.current?.querySelector<HTMLElement>(selector);
    section?.focus({preventScroll:true});section?.scrollIntoView({block:'start'});
  }
  const test=tests[kind];
  const choices=providers(agents,catalogs,[...board.trials,...board.rows],director).sort((a,b)=>Number(b.connected)-Number(a.connected));
  const pair={...defaults(choices,kind),...overrides};
  for(const s of sides){
    const p=pair[s],levels=effortOptions(catalogs[p.agent]);
    if(levels.length&&!levels.includes(p.effort))pair[s]={...p,effort:levels[0]};
  }
  const history=useMemo(()=>{
    try{return {items:pid?trialHistory(pid):[]}}
    catch(e){return {items:[],error:errorText(e)}}
  },[pid,version,board.trials]);
  const current=history.items.find(t=>t.id===selected);
  const options=Array.from(new Set([...(game?.entries.map(f=>f.path)??[]),
    ...history.items.flatMap(t=>sides.map(s=>t[s].imported||''))].filter(p=>accepts(kind,p)))).sort();
  const required=needsModel(kind);
  const same=pair.A.agent===pair.B.agent&&pair.A.model===pair.B.model&&pair.A.effort===pair.B.effort;
  const blocked=!project?'Choose a game to track usage and results.':history.error?'Check comparison history before running.':
    !choices.length?'Connect a provider to start a test.':!sides.every(s=>choiceValid(choices,pair[s]))?'Choose available providers and models.':
    !brief.trim()?'Write a shared brief.':required&&!source&&!upload&&!prior?'Choose a '+(kind==='animation'?'rigged ':'')+'GLB for both agents.':'';
  const resetSource=()=>{setSource('');setUpload(undefined);setPrior(undefined)};
  function open(id='',local=false){
    select(id);setFilesOnly(local);setError('');
    root.current?.scrollTo(0,0);
  }
  function startDraft(next:Kind,reference='',switched=false){
    if(switched)drafts.current[kind]=brief;
    else drafts.current={};
    replace('');
    resetSource();setSource(reference);setKind(next);setBrief(drafts.current[next]??tests[next].examples[0][1]);
    override(old=>Object.fromEntries(Object.entries(old).map(([s,v])=>[s,{...v,effort:roleOf(tests[next].role).effort}])));
    open();
  }
  function rematch(t:Trial){
    startDraft(t.kind);
    setBrief(t.brief);
    override({A:t.A,B:t.B});
    if(t.file)setPrior(t);
  }
  function update(id:string,patch:Partial<Trial>){
    if(!pid)return;
    try{
      const stored=trialHistory(pid).find(t=>t.id===id);
      if(!stored)throw Error('This comparison is no longer in local history.');
      // A worker can finish while notes or scores are being edited.
      for(const s of sides)if(patch[s])patch[s]={...stored[s],...patch[s]};
      saveTrial({...stored,...patch});
      redraw(n=>n+1);
    }catch(e){setError('Could not save this comparison. '+errorText(e))}
  }
  async function run(){
    if(!pid||blocked||busy)return;
    setBusy('Preparing inputs…');setError('');
    try{
      const id=crypto.randomUUID();
      const files=upload?await readFiles([upload]):[];
      const prepared=await call<{source?:string;digest?:number[]}>('prepare_trial',{projectId:pid,id,kind,
        source:source||undefined,upload:files[0],previous:prior?.id});
      const lane=({agent,model,effort}:Choice)=>({agent,model,effort});
      const t:Trial={project:pid,id,kind,brief:brief.trim(),created:Date.now(),source:source||upload?.name||prior?.source,
        file:prepared.source,sourceDigest:prepared.digest,A:lane(pair.A),B:lane(pair.B)};
      if(kind==='animation'||kind==='rig'){
        const issue=sourceIssue(await snapshot(t),kind);
        if(issue)throw Error('Source GLB · '+issue+' Neither agent was started.');
      }
      saveTrial(t);
      redraw(n=>n+1);open(id);setBusy('Starting both agents…');
      await Promise.all(sides.map(async side=>{
        try{
          const job=await board.launch(trialSpec(t,side),false,false,{id,side});
          update(id,{[side]:{...t[side],job:job.id}});
        }catch(e){update(id,{[side]:{...t[side],error:errorText(e)}})}
      }));
    }catch(e){setError(errorText(e))}
    finally{setBusy('')}
  }
  async function importResult(t:Trial,s:Side,expected:number[]){
    if(busy||t.pick!==s||t[s].imported||!expected||expected.length!==32||staleReview(t,s,expected))return;
    setBusy('Importing '+s+'…');setError('');
    try{
      const imported=await call<string>('import_trial',{projectId:t.project,id:t.id,side:s,expected});
      update(t.id,{[s]:{...t[s],imported}});
      refresh();
    }catch(e){setError(errorText(e));checkAgain(n=>n+1)}
    finally{setBusy('')}
  }
  const problem=error||history.error||board.error;
  useEffect(()=>{if(problem&&!filesOnly)root.current?.querySelector('.lab-alert')?.scrollIntoView({block:'nearest'})},[problem,filesOnly]);
  return <div className="test-lab" ref={root}><div className="lab-content">
    <header className="lab-head">
      <div className="lab-brand"><Glyph name="lab" size={26}/><h1>Test lab</h1>
        {!!history.items.length&&!filesOnly&&<button className="lab-shortcut" disabled={!!busy} onClick={()=>{
          if(current)open();
          requestAnimationFrame(()=>jump('.trial-history'));
        }}>History <b>{history.items.length}</b></button>}
      </div>
      {current?<div className="lab-line">
        <button className="lab-shortcut" onClick={()=>jump('.lab-score')}>Scorecard ↓</button>
        <button className="deck-btn" disabled={!!busy} onClick={()=>rematch(current)}><Icon d={ICONS.refresh}/>Set up rematch</button>
        <button className="launch new-trial" disabled={!!busy} onClick={()=>startDraft('model')}><Icon d={ICONS.plus}/>New comparison</button>
      </div>:<div className="lab-switch">
        <button aria-pressed={!filesOnly} disabled={!!busy} onClick={()=>open()}>AI comparison</button>
        <button aria-pressed={filesOnly} disabled={!!busy} onClick={()=>open('',true)}>Compare files</button>
      </div>}
    </header>
    {problem&&!filesOnly&&<div className="lab-problem lab-alert" role="alert"><Icon d={ICONS.warn} size={18}/><span>{problem}</span>
      {!!error&&<button className="iconbtn" aria-label="Dismiss error" onClick={()=>setError('')}><Icon d={ICONS.x}/></button>}</div>}
    {!!busy&&<div role="status" className="lab-sub">{busy}</div>}
    {filesOnly?<FileComparison/>:current?<Comparison key={current.id+'-'+reread} t={current} board={board} busy={!!busy}
      update={patch=>update(current.id,patch)} importResult={(s,hash)=>void importResult(current,s,hash)} follow={startDraft}/>:<>
      <p className="lab-sub">Compare two agents on one brief. Score the results side by side and import your favorite.</p>
      {!project&&<div className="lab-line lab-card"><strong>Choose a game for AI tests</strong>
        <button className="launch" onClick={create}>Choose folder</button>
        <button className="deck-btn" onClick={openProject}>Import game</button></div>}
      <section className="lab-card">
        <div className="lab-fields">
          <label>Test type<select aria-label="Test type" value={kind} disabled={!!busy} onChange={e=>startDraft(e.target.value as Kind,'',true)}>
            {kinds.map(k=><option key={k} value={k}>{tests[k].name}</option>)}
          </select></label>
          <label>{required?kind==='rig'?'Source model':'Rigged model':'Reference image · optional'}
            <select aria-label="Source asset" value={source||((upload||prior)?'@copy':'')} disabled={!!busy} title={source||upload?.name||prior?.source} onChange={e=>{resetSource();setSource(e.target.value);setError('')}}>
              <option value="">{required?'Choose a project GLB':'No reference'}</option>
              {(upload||prior)&&<option value="@copy" disabled>{upload?.name||prior?.source} · {prior?'Saved input':'Local copy'}</option>}
              {options.map(path=><option key={path} value={path}>{path}</option>)}
            </select>
          </label>
          <label className="deck-btn lab-browse" title="Choose a file up to 8 MB"><Icon d={ICONS.folder}/>Browse
            <input type="file" aria-label="Upload shared source" disabled={!!busy} accept={required?'.glb':'.png,.jpg,.jpeg'} onChange={e=>{
              const f=e.target.files?.[0];e.target.value='';if(!f)return;
              try{checkFiles([f]);if(!accepts(kind,f.name))throw Error('Select a compatible source file.');
                resetSource();setUpload(f);setError('');
              }catch(ex){setError(errorText(ex))}
            }}/>
          </label>
        </div>
        <div className="lab-examples"><strong>Shared brief</strong><span>Examples</span>{test.examples.map(([name,value])=>
          <button key={name} aria-pressed={brief===value} disabled={!!busy} onClick={()=>{
            if(!test.examples.some(([,example])=>example===brief))replace(brief);
            setBrief(value);
          }}>{name}</button>)}
          {!!replaced&&<button disabled={!!busy} onClick={()=>{setBrief(replaced);replace('')}}>Restore my brief</button>}
        </div>
        <textarea aria-label="Shared brief" rows={4} maxLength={3500} disabled={!!busy} value={brief} placeholder="Describe the result both agents should deliver." onChange={e=>{replace('');setBrief(e.target.value)}}/>
        <div className="lab-rubric"><Glyph name={test.glyph} size={16}/><b>{output(kind)}</b>{test.criteria.map(c=><span key={c}>{c}</span>)}
          {brief.length>3000&&<small>{brief.length}/3500</small>}</div>
      </section>
      <div className="lab-section"><h2>Agents</h2><button className="deck-btn" onClick={setup}>Manage providers</button></div>
      <div className="lab-pair">{sides.map(s=><LanePicker key={s} side={s} value={pair[s]} choices={choices} catalogs={catalogs}
        change={next=>override({...overrides,[s]:next})}/>)}</div>
      <div className="lab-run" data-blocked={!!blocked}><div id="lab-run-info">
        <strong>{blocked||(same?'Same configuration · test consistency across two runs':'Two parallel assignments · project budget applies')}</strong>
        <p>Both agents receive the same brief and source. Each works in a separate folder.</p>
      </div>
        <button className="launch run-trial" aria-describedby="lab-run-info" disabled={!!blocked||!!busy} onClick={()=>void run()}><Icon d={ICONS.send}/>{busy||'Run comparison'}</button>
      </div>
    </>}
    {!!history.items.length&&!filesOnly&&!current&&<section className="trial-history" tabIndex={-1} aria-label="Recent comparisons"><h2>Recent comparisons</h2>
      {history.items.map(t=>{
        const running=sides.some(s=>{const j=trialJob(t,s,board.trials);return j&&isActive(j)});
        return <button key={t.id} disabled={!!busy} onClick={()=>open(t.id)}><Glyph name={tests[t.kind].glyph}/>
          <span><strong>{tests[t.kind].name} · {t.brief}</strong><small>{t.A.agent} / {t.A.model||'Default'} &nbsp; vs &nbsp; {t.B.agent} / {t.B.model||'Default'}</small></span>
          <b>{running?'In progress':t.pick==='tie'?'Tie':t.pick?'Winner '+t.pick:'Review'}</b><time>{date(t.created)}</time></button>;
      })}
    </section>}
  </div></div>;
}
