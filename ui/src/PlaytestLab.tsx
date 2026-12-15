import {useEffect,useMemo,useRef,useState} from 'react';
import {AccessibilityCases,BlindReview,SaveJson} from './BlindReview';
import {TraceDetails} from './TraceDetails';
import {PickupExercise} from './PickupExercise';
import {compareTrace,parseTrace,traceLimit,tuningDiff,type Trace} from './playTrace';
import {contact,jumpTrace,replayLanding,sampleSession,savedJump} from './landingReplay';
import type {Draft} from './game';
import './playtestLab.css';

type Assign=(d:Draft)=>void;
const pages=['Replay and tune','Blind comparison','Accessibility','Reconnect exercise'];
const source=(t:Trace)=>t.route+' · '+t.checkpoint+' · seed '+t.seed+' · '+t.hz+' Hz';

function Landing({trace,tick}:{trace:Trace;tick:number}){
  const state=trace.states[tick],time=tick-contact,phase=Math.max(0,tick-Math.max(contact,trace.actions[0].tick))/32;
  const x=time<0?14+tick:Math.min(256,104+time*2);
  const y=state==='fall'?15+50*(tick/contact)**2:state==='jump'?65-42*4*phase*(1-phase):
    state==='miss'?Math.min(122,65+Math.max(0,time-4)**2*.25):65;
  return <svg viewBox="0 0 300 105" role="img" aria-label={'Timing exercise · '+state}>
    <rect width="300" height="105" rx="9" fill="#16142c"/>
    <circle cx="221" cy="34" r="22" fill="#ffbc761e"/>
    <path d="M0 90V52H25V76H51V45H67V90H180V45H203V80H250V53H262V65H285V24H300V105H0Z" fill="#2b264a"/>
    <path d="M80 72H112V105H80ZM164 72H300V105H164Z" fill="#4d4675"/>
    <path d="M80 72H112 M164 72H300" stroke="#98eddd" strokeWidth="3"/>
    <path d="M104 16V66" strokeDasharray="2 4" stroke="#e6c790"/>
    <rect x={x-6} y={y-6} width="12" height="12" rx="3" fill="#ffe2a3"/>
  </svg>;
}

function InspectTrace({a,b,sample,active,selectOffset,draft}:{
  a?:Trace;b:Trace;sample:boolean;active:number;selectOffset:(n:number,fps?:number)=>void;draft:Assign
}){
  const [at,seek]=useState(sample?contact:0);
  const [running,play]=useState(false);
  const [repeat,repeated]=useState<ReturnType<typeof replayLanding>>();
  const selected=sample&&active===0&&a?a:b;
  const tick=Math.max(0,Math.min(at,b.states.length-1));
  const compare=useMemo(()=>a&&compareTrace(a,b),[a,b]);
  const invalid=compare?.mismatch||compare?.actionTick!=null;
  function go(i:number){play(false);seek(i)}
  useEffect(()=>{
    if(!running)return;
    let id=0;
    const start=performance.now();
    function step(now:number){
      const t=Math.floor(Math.max(0,now-start)*b.hz/1000);
      seek(t);
      if(t>=b.states.length-1)play(false);
      else id=requestAnimationFrame(step);
    }
    id=requestAnimationFrame(step);
    return ()=>cancelAnimationFrame(id);
  },[running,b]);
  return <>
    <div className="pt-row">
      <strong>{source(b)}</strong>
      {compare?.mismatch?<b role="alert">Different {compare.mismatch} · cannot compare</b>:
        compare?.actionTick!=null?<button className="deck-btn" onClick={()=>go(compare.actionTick!)}>Different input · tick {compare.actionTick}</button>:
        compare?.first!=null?<button className="deck-btn" onClick={()=>go(compare.first!)}>First state difference · tick {compare.first}</button>:
        a&&<span>All {b.states.length} recorded states match</span>}
    </div>
    <div className="pt-columns">{(a&&!invalid?[a,b]:[b]).map((t,i)=>
      <div className="pt-sample" key={i}>
        {sample&&<Landing trace={t} tick={tick}/>}
        <strong>{sample?(i?'B':'A')+' · '+t.settings[0].value+' ms'+(active===i?' · Active':''):t.build}</strong>
        <span>{t.states[at]??'Outside recording'}{sample&&' · Finish '+t.states[t.states.length-1]}</span>
      </div>)}</div>
    <div className="pt-row">
      <button className="deck-btn" onClick={()=>{if(!running)seek(0);play(!running)}}>{running?'Pause':'Replay from start'}</button>
      {sample&&<button className="deck-btn" disabled={!running} onClick={()=>{go(contact);selectOffset(tick-contact)}}>Jump now</button>}
      <output>Tick {at} · {(at/b.hz).toFixed(3)} s</output>
      <input aria-label="Replay tick" type="range" min={0} max={b.states.length-1} value={tick} onChange={e=>go(+e.target.value)}/>
      {!!savedJump(selected)&&<button className="deck-btn" onClick={()=>repeated(replayLanding(selected))}>
        Repeat {sample?(active?'B':'A'):'local jump'} ×3
      </button>}
    </div>
    {repeat&&(repeat.first!=null?<button className="deck-btn" onClick={()=>go(repeat.first!)}>
      First replay difference · tick {repeat.first} · {selected.states[repeat.first]??'end'} → {repeat.replay.states[repeat.first]??'end'}
    </button>:<div className="pt-row">{repeat.attempts.map((x,i)=>
      <output key={i}>Run {i+1} · {x.outcome} at tick {x.tick}</output>
    )}</div>)}
    {!!b.actions.length&&<div className="pt-row"><strong>Actions</strong>{b.actions.slice(0,10).map((x,i)=>
      <button className="deck-btn" key={i} onClick={()=>go(x.tick)}>{x.action} · {x.tick}</button>)}
      {b.actions.length>10&&<small>{b.actions.length-10} more in recording</small>}
    </div>}
    <div className="pt-row">
      {a&&<SaveJson data={a} label="Save trace A" name="attempt-a"/>}
      <SaveJson data={b} label={a?'Save trace B':'Save trace'} name="attempt"/>
    </div>
    <TraceDetails trace={b} prior={invalid||a?.states.length!==b.states.length?undefined:a} match={!!compare?.profileMatch}
      seek={go} tick={tick} draft={draft} tuneSample={sample?selectOffset:undefined}/>
  </>;
}

function ReplayLab({draft,projectId}:{draft:Assign;projectId:number}){
  const [error,setError]=useState('');
  const [sample,demo]=useState(false);
  const [traces,set]=useState<(Trace|undefined)[]>([undefined,undefined]);
  const [offset,selectOffset]=useState(-6);
  const key='playtest-jump-'+projectId;
  const [adapter]=useState(()=>{
    try{return sampleSession(Number(localStorage.getItem(key)??60))}catch{return sampleSession()}
  });
  const [original,save]=useState(adapter.read);
  const [ms,tune]=useState([original,original===110?60:110]);
  const [active,choose]=useState(0);
  const [fps,cap]=useState(60);
  const [notice,announce]=useState('');
  const [revision,update]=useState(0);
  const tickets=useRef([0,0]);
  useEffect(()=>()=>{adapter.restore()},[adapter]);
  const [a,b]=useMemo(()=>sample?ms.map((value,i)=>i===active?adapter.run(offset,fps):jumpTrace(value,offset,fps)):traces,
    [sample,ms,offset,traces,fps,active,adapter]);
  const diff=sample&&ms[active]!==original?tuningDiff(jumpTrace(original),'jumpBufferMs',ms[active]):undefined;
  function preview(i:number,n=ms[i]){
    adapter.preview(n);
    choose(i);tune(ms.map((m,j)=>j===i?n:m));update(x=>x+1);announce('');
  }
  function approve(){
    if(!diff)return;
    const result=adapter.accept(diff);
    save(result);
    try{
      localStorage.setItem(key,String(result));
      announce('Saved jumpBufferMs for this project’s local exercise.');
    }catch{announce('Applied for this session only. Local storage is unavailable.')}
  }
  async function load(n:number,file?:File){
    if(!file)return;
    const ticket=++tickets.current[n];
    const apply=(value?:Trace)=>{
      set(items=>items.map((t,i)=>n===i?value:t));update(v=>v+1);
    };
    setError('');apply();
    try{
      if(!file.size||file.size>traceLimit)throw Error('Choose a JSON recording up to 2 MiB.');
      const parsed=parseTrace(await file.text());
      if(tickets.current[n]===ticket)apply(parsed);
    }catch(e){if(tickets.current[n]===ticket)setError(String(e))}
  }
  function reset(){
    tickets.current=tickets.current.map(n=>n+1);
    adapter.restore();announce('');choose(0);cap(60);
    demo(false);tune([original,original===110?60:110]);selectOffset(-6);set([undefined,undefined]);update(x=>x+1);setError('');
  }
  const current=b??a;
  return <>
    {sample?<><div className="pt-row"><strong>Local jump exercise · synthetic data</strong>
      <button className="deck-btn" onClick={reset}>Restore and exit</button></div>
      <p>Choose Replay, then press Jump now just before the block lands. Both runs reset with your input tick. Try a setting or select a frame cap and offset in Input window. Leaving restores the last accepted sample setting.</p>
      <div className="pt-columns">{ms.map((value,i)=><div className="pt-row" key={i}>
        <button className="deck-btn" aria-pressed={i===active} onClick={()=>preview(i)}>Reset to {i?'B':'A'}</button>
        <label>{i?'B':'A'} · {value} ms buffer<input type="range" min="0" max="170" step="5" value={value} onChange={e=>preview(i,+e.target.value)}/></label>
      </div>)}</div>
      <div className="pt-row">
        <label>Jump relative to contact · {offset} ticks<input type="range" min={Math.min(offset,-11)} max={Math.max(offset,4)} value={offset} onChange={e=>selectOffset(+e.target.value)}/></label>
        <strong>{fps} fps · action tick {offset+contact}</strong>
        <button className="deck-btn" onClick={()=>{preview(0,100);tune([100,95]);selectOffset(-6)}}>Try one-tick regression</button>
      </div>
      {diff&&<div className="pt-row">
        <output>{diff.property} · {diff.from} → {diff.to} ms</output>
        <button className="deck-btn" onClick={approve}>Accept for local exercise</button>
        <SaveJson data={diff} label="Save one-property diff" name="jump-diff"/>
      </div>}
      {notice&&<output>{notice}</output>}
      </>:<>
      <p>Load up to ten seconds of game actions and state IDs from an opt-in adapter. Compare the same inputs from the same checkpoint. Imported traces replay recorded state, without running project code.</p>
      <div className="pt-columns">{traces.map((t,i)=><label key={i}>{i?'B · Retest':'A · Baseline'} {t&&' · '+t.build}
        <input type="file" accept=".json,application/json" onChange={e=>{load(i,e.target.files?.[0]);e.target.value=''}}/>
      </label>)}</div>
      <div className="pt-row">{current?<button className="deck-btn" onClick={reset}>Clear recordings</button>:
        <button className="deck-btn" onClick={()=>demo(true)}>Try local jump timing</button>}
        <SaveJson name="sample-landing" data={jumpTrace(60)} label="Get example JSON"/>
      </div>
      {error&&<p role="alert">{error}</p>}
    </>}
    {current&&<InspectTrace key={[sample,fps,offset,revision].join('-')} a={b?a:undefined} b={current} sample={sample} active={active}
      selectOffset={(n,rate)=>{selectOffset(n);if(rate){cap(rate);preview(1)}}} draft={draft}/>}
  </>;
}

export function PlaytestLab({projectId,runId,draft}:{projectId:number;runId:string;draft:Assign}){
  const [page,select]=useState(0);
  return <section className="glass pt-lab">
    <header><strong>Playtest lab</strong><small>Local · no provider needed</small></header>
    <div className="pt-body">
      <div className="pt-row">{pages.map((label,i)=><button key={label} className="deck-btn" aria-pressed={i===page} onClick={()=>select(i)}>{label}</button>)}</div>
      {page===0?<ReplayLab key={projectId} projectId={projectId} draft={draft}/>:page===1?<BlindReview/>:
        page===2?<AccessibilityCases projectId={projectId} runId={runId} draft={draft}/>:<PickupExercise/>}
    </div>
  </section>;
}
