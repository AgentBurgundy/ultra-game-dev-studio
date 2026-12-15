import {useEffect,useRef,useState} from 'react';
import {accessDefaults,accessTests,blindOrder,chosenSource,type Choice} from './playtestMetrics';
import {accessKey,accessSelection} from './qaAccess';
import {getDetails} from './design';
import type {Draft} from './game';

export function SaveJson({data,label,name}:{data:unknown;label:string;name:string}){
  function save(){
    const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
    const a=document.createElement('a');
    a.href=url;a.download=name+'.json';a.click();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
  return <button className="deck-btn" onClick={save}>{label}</button>;
}

type Side={source:string;build:string;minutes:string;cost:string;edits:string;clip?:File};
const fresh=():Side[]=>['Studio','Direct session'].map(source=>({source,build:'',minutes:'',cost:'',edits:''}));
const fields={build:'Build ID',minutes:'Minutes',cost:'Known USD',edits:'Manual fixes'};
const display=(s:string)=>s||'Unknown';

export function BlindReview(){
  const [sides,change]=useState(fresh);
  const [brief,setBrief]=useState('');
  const [order,draw]=useState<ReturnType<typeof blindOrder>>();
  const [choice,lock]=useState<Choice>();
  const [reason,explain]=useState('');
  const [watched,watch]=useState([false,false]);
  const [problem,setProblem]=useState('');
  const urls=useRef<string[]>([]);
  function release(){urls.current.forEach(url=>URL.revokeObjectURL(url));urls.current=[]}
  useEffect(()=>release,[]);
  function update(i:number,patch:Partial<Side>){
    change(versions=>versions.map((s,n)=>i===n?{...s,...patch}:s));
  }
  function start(){
    if(!sides.every(s=>s.clip))return;
    release();
    urls.current=sides.map(s=>URL.createObjectURL(s.clip!));
    draw(blindOrder());watch([false,false]);lock(undefined);setProblem('');explain('');
  }
  function reset(){release();draw(undefined);change(fresh());setBrief('');lock(undefined)}
  if(!order)return <>
    <p>Coordinator setup · Use the same brief, model, effort, assets and budget. Choose recordings of the same task without names, overlays or other identifying marks. Start the blind round before handing over the screen.</p>
    <label>Pair ID or brief<input value={brief} maxLength={120} onChange={e=>setBrief(e.target.value)} placeholder="Last train · timing, attempt 1"/></label>
    <div className="pt-columns">{sides.map((s,i)=><fieldset key={s.source}>
      <legend>{s.source}</legend>
      <label>Local video<input type="file" accept="video/*" onChange={e=>update(i,{clip:e.target.files?.[0]})}/></label>
      <div className="pt-columns">{(Object.keys(fields) as (keyof typeof fields)[]).map(k=>
        <label key={k}>{fields[k]}<input placeholder={k==='build'?'Version':'Unknown'} type={k==='build'?'text':'number'} min={0} step={k==='edits'?1:'any'} maxLength={90}
          value={s[k]} onChange={e=>update(i,{[k]:e.target.value})}/></label>)}</div>
    </fieldset>)}</div>
    <button className="launch" disabled={!sides.every(s=>s.clip&&s.clip.size&&[s.minutes,s.cost,s.edits].every(v=>v===''||Number.isFinite(+v)&&+v>=0)&&Number.isInteger(+s.edits))}
      onClick={start}>Randomize A / B</button>
  </>;
  const winner=choice&&chosenSource(order,choice);
  const result=order.map((n,i)=>{
    const {clip,...info}=sides[n];
    return {side:i?'B':'A',...info,recording:clip?.name};
  });
  return <>
    <p>Visual preference only · Play both recordings. Which version would you keep? Videos cannot tell us how the controls feel.</p>
    <div className="pt-columns">{order.map((n,i)=><div key={i}>
      <strong>Version {i?'B':'A'}</strong>
      <video controls playsInline preload="metadata" src={urls.current[n]} onPlaying={()=>watch(w=>w.map((seen,j)=>seen||j===i))}
        onError={()=>setProblem('Unable to play a recording. Start over with supported video files.')}/>
    </div>)}</div>
    {problem&&<p role="alert">{problem}</p>}
    {choice?<><strong>Locked · {choice} {winner!=null?'— '+sides[winner].source:''}</strong>
      <div className="pt-columns">{result.map(s=><div key={s.side}>
        <strong>{s.side} · {s.source}</strong>
        <p>{s.build||s.recording} · {display(s.minutes)} min · {display(s.cost)} USD · {display(s.edits)} manual fixes</p>
      </div>)}</div>
      <p>{brief} {reason}</p>
      <SaveJson name="blind-review" label="Save decision" data={{brief,mode:'visual only',result,choice,reason}}/>
    </>:<>
      <label>Which moment made the difference?<input value={reason} maxLength={500} onChange={e=>explain(e.target.value)}/></label>
      <div className="pt-row"><strong>Lock and reveal</strong>{(['A','B','Tie','Neither'] as const).map(value=>
        <button className="deck-btn" key={value} disabled={!!problem||!watched.every(Boolean)} onClick={()=>lock(value)}>{value}</button>)}</div>
    </>}
    <button className="deck-btn" onClick={reset}>Start over</button>
  </>;
}

export function AccessibilityCases({projectId,runId,draft}:{projectId:number;runId:string;draft:(d:Draft)=>void}){
  const key=accessKey(projectId);
  const brief=getDetails(projectId).planning?.access??'';
  const required=accessDefaults(brief);
  const [choices,pick]=useState<string[]>(()=>accessSelection(projectId));
  const [answers,record]=useState<Record<string,string>>({});
  const [error,warn]=useState('');
  useEffect(()=>record({}),[runId]);
  const selected=accessTests.filter(([name])=>required.includes(name)||choices.includes(name));
  function toggle(name:string){
    const next=choices.includes(name)?choices.filter(n=>n!==name):[...choices,name];
    pick(next);
    try{localStorage.setItem(key,JSON.stringify(next));warn('')}catch{warn('Storage unavailable. Choices will reset on close.')}
  }
  return <>
    <p>Selected checks repeat on each gameplay playtest for this project. Your observations apply only to this run. {brief&&'Saved brief · '+brief}</p>
    {error&&<p role="alert">{error}</p>}
    {accessTests.map(([name,test])=>{
      const active=required.includes(name)||choices.includes(name);
      return <div className="pt-case" key={name}>
        <label><input type="checkbox" checked={active} disabled={required.includes(name)} onChange={()=>toggle(name)}/>{name}</label>
        {active&&<><span>{test}</span><select aria-label={name+' observation'} value={answers[name]??'Untested'} onChange={e=>record({...answers,[name]:e.target.value})}>
          <option>Untested</option><option>Observed</option><option>Issue found</option></select></>}
      </div>;
    })}
    <button className="deck-btn" disabled={!selected.length} onClick={()=>draft({role:'review',scope:'',
      goal:'Independently test these accessibility checks on the current playable build. Prior reviewer notes are context only. Report unobserved cases separately.\n'+
        selected.map(([name,test])=>name+' ('+(answers[name]??'Untested')+') — '+test).join('\n')})}>Draft accessibility playtest</button>
  </>;
}
