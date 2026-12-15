import {useEffect,useMemo,useRef,useState} from 'react';
import {call,type GameIndex} from './game';
import {Icon,ICONS} from './kit';
import {managedEngine,type Policy} from './enginePolicy';
import './engine-readiness.css';

type Check={label:string;state:'ok'|'warning'|'missing'|'info';detail:string;confirmation?:string;override_path?:string};
type Props={projectId:number|null;engine:string;index:GameIndex|null;preparing:boolean;mode?:Policy};
const priorities={missing:0,warning:1,info:2,ok:3};
const labels={missing:'Missing',warning:'Review',info:'Info',ok:'Found'};

export function EngineReadiness(props:Props){
  const {engine,projectId}=props;
  if(engine==='Godot')return projectId?null:<p className="readiness-hint">Choose a folder to try the experimental Godot 4 desktop pilot.</p>;
  if(!managedEngine(engine)&&engine!=='three.js')return <p className="readiness-hint">
    {engine==='Browser'?'Choose Unity or three.js above to check web build tools.':
      'Choose an engine to check its setup, or leave Auto to detect it from project files.'}
  </p>;
  if(typeof window==='undefined'||window.__TAURI__?.preview)return <p className="readiness-hint">Open Ultra Studio on desktop to check {engine} tools on this computer.</p>;
  // Discard the previous project's results as soon as the target changes.
  return <Checklist key={projectId+'-'+engine} {...props}/>;
}

function Checklist({projectId,engine,index,preparing,mode}:Props){
  const [rows,setRows]=useState<Check[]>([]);
  const [expanded,expand]=useState(false);
  const [busy,setBusy]=useState(true);
  const [version,recheck]=useState(0);
  const [issue,fail]=useState('');
  const [opening,setOpening]=useState(false);
  const [guideError,setGuideError]=useState('');
  const [applying,setApplying]=useState('');
  const [feedback,setFeedback]=useState('');
  const openedGuide=useRef(false);
  // A fresh index can arrive for every playtest capture. Probe again only when
  // project markers change or setup finishes, not for individual frames.
  const revision=useMemo(()=>index&&JSON.stringify([
    index.profile.markers,index.entries.filter(e=>/^(?:[^/]+\.(?:uproject|rbxlx?|project\.json)|ProjectSettings\/(?:ProjectVersion\.txt|ProjectSettings\.asset)|Packages\/manifest\.json)$/i.test(e.path))
      .map(e=>[e.path,e.bytes,e.modified]),
  ]),[index]);

  useEffect(()=>{
    let live=true;
    setBusy(true);fail('');
    if(preparing)return;
    const timer=window.setTimeout(async()=>{
      try{
        const checks=await call<Check[]>('engine_prerequisites',{engine,projectId,interactive:true});
        if(!checks?.length)throw Error('No checks were returned. Try again.');
        if(live)setRows([...checks].sort((a,b)=>priorities[a.state]-priorities[b.state]));
      }catch(e){if(live){setRows([]);fail(String(e))}}
      finally{if(live)setBusy(false)}
    },180);
    return ()=>{live=false;window.clearTimeout(timer)};
  },[projectId,engine,revision,version,preparing,mode]);

  useEffect(()=>{
    function returned(){
      if(!openedGuide.current)return;
      openedGuide.current=false;
      recheck(n=>n+1);
    }
    window.addEventListener('focus',returned);
    return ()=>window.removeEventListener('focus',returned);
  },[]);

  async function guide(){
    openedGuide.current=true;
    setOpening(true);setGuideError('');
    try{await call('engine_guide',{engine})}
    catch(e){openedGuide.current=false;setGuideError(String(e))}
    finally{setOpening(false)}
  }
  async function apply(check:Check){
    if(!projectId||!check.confirmation||applying||busy)return;
    const ticket=crypto.randomUUID();
    setApplying(ticket);setFeedback('');setGuideError('');
    try{
      const params={projectId,confirmation:check.confirmation};
      if(check.override_path){
        await call('unreal_confirm_source',params);
        setFeedback('Confirmed for this project until Studio exits. The project file is unchanged.');
      }else{
        await call('repair_unity_project',{...params,ticket});
        setFeedback('Unity repair applied. Continue the paused build when ready.');
      }
      recheck(n=>n+1);
    }catch(e){setGuideError(String(e))}
    finally{setApplying('')}
  }
  const missing=rows.filter(r=>r.state==='missing').length;
  const warnings=rows.filter(r=>r.state==='warning').length;
  const found=rows.filter(r=>r.state==='ok').length;
  const state=preparing||busy?'checking':issue?'error':missing?'missing':warnings?'warning':found?'ok':'info';
  const summary=preparing?'Preparing…':busy?'Checking…':issue?'Check failed':
    missing?missing+' missing':warnings?warnings+' to review':found?found+' found':'Details';
  const first=rows[0];
  const attention=state==='missing'||state==='warning';
  const shown=expanded?rows:attention?[first]:[];
  return <section className="engine-readiness" data-engine={engine} data-state={state} aria-label={engine+' prerequisites'}>
    <button type="button" className="readiness-summary" aria-expanded={expanded} disabled={busy||!!issue}
      onClick={()=>expand(!expanded)}>
      <strong>{engine} setup</strong><span role="status">{summary}</span>
      <Icon d={expanded?'M6 15l6-6 6 6':'M6 9l6 6 6-6'} size={14}/>
    </button>
    {issue&&<p role="alert">{issue}</p>}
    {!busy&&!!shown.length&&<ul>
      {shown.map(item=><li key={item.label} data-state={item.state}>
        <div><strong>{item.label}</strong><span>{labels[item.state]}</span></div>
        {item.detail&&<p>{item.detail}</p>}
        {item.override_path&&<p>{item.override_path}</p>}
        {item.confirmation&&projectId!=null&&<button type="button" className="deck-btn" disabled={!!applying}
          onClick={()=>void apply(item)}>{item.override_path?'Use for this session':'Apply listed repairs'}</button>}
      </li>)}
    </ul>}
    {!expanded&&attention&&rows.length>1&&<button type="button" className="readiness-more" onClick={()=>expand(true)}>
      Show all {rows.length} checks
    </button>}
    {(expanded||attention||issue)&&<div className="readiness-actions">
      <button type="button" className="deck-btn engine-guide" disabled={opening} onClick={()=>void guide()}
        title={'Open the official '+engine+' setup guide in your browser'}>
        Setup guide<Icon d="M7 17L17 7M7 7h10v10" size={13}/>
      </button>
      <button type="button" className="deck-btn engine-recheck" disabled={busy||!!applying} onClick={()=>{setFeedback('');setGuideError('');recheck(n=>n+1)}}>
        <Icon d={ICONS.refresh} size={13}/>Recheck
      </button>
    </div>}
    {applying&&<div className="readiness-actions" role="status">Applying…
      {engine.startsWith('Unity')&&<button type="button" className="deck-btn" onClick={()=>void call('prepare_unity_project',
        {projectId,ticket:applying,cancel:true}).catch(e=>setGuideError(String(e)))}>Stop repair</button>}
    </div>}
    {feedback&&<p role="status">{feedback}</p>}
    {guideError&&<p role="alert">{guideError}</p>}
  </section>;
}
