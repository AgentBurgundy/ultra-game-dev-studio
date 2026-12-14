import {useState} from 'react';
import type {Job} from './specialists';
import {reviewFacts} from './quality';
import {CopyText} from './CopyText';

const prompts=[
  ['Goal','What did the player try first, without coaching?'],
  ['Friction','Where did they hesitate or lose control?'],
  ['Replay','Did they choose another try? What changed?'],
  ['Player words','What did they say in their own words?'],
] as const;
const keyFor=(job:Job)=>'player-notes-'+job.spec.project_id+'-'+job.id;
function readNotes(key:string):string[]{
  try{
    const saved=JSON.parse(localStorage.getItem(key)||'[]');
    return prompts.map((_,i)=>typeof saved?.[i]==='string'?saved[i].slice(0,600):'');
  }catch{return prompts.map(()=>'')}
}

export function NativeChecks({job}:{job:Job}){
  if(!job.native_checks?.length)return null;
  return <div className="native-checks" role="group" aria-label="Engine checks">
    {job.native_checks.map(({check,status,detail},i)=><div key={i} data-result={status}>
      <strong>{check}</strong><span>{status}</span>
      {detail&&<small>{detail}</small>}
    </div>)}
  </div>;
}

export function QualityReview({job,previous,prepare}:{job:Job;previous?:Job;prepare?:(text:string)=>void}){
  const key=keyFor(job);
  const [notes,setNotes]=useState(()=>readNotes(key));
  const [error,setError]=useState(false);
  const facts=reviewFacts(job.reply,job);
  const {values,missing,frames,minimum}=facts;
  const previousFacts=previous&&reviewFacts(previous.reply,previous);
  const observation=prompts.map(([label],i)=>notes[i].trim()?label+' — '+notes[i].trim():'').filter(Boolean).join('\n');
  function save(next:string[]){
    setNotes(next);
    try{
      if(next.some(n=>n.trim()))localStorage.setItem(key,JSON.stringify(next));
      else localStorage.removeItem(key);
      setError(false);
    }catch{setError(true)}
  }
  return <div className="quality-review">
    <NativeChecks job={job}/>
    {facts.startup&&<p>Unreal captured the startup view without the HUD. Only gameplay captures count below.</p>}
    <div className="quality-badges">
      <span data-ok={frames.length>=minimum}>{frames.length} verified {frames.length===1?'frame':'frames'}</span>
      <span data-ok={!!values.Retry}>{values.Retry?'Retry reported':'Retry unknown'}</span>
      {facts.motion&&<span data-ok={!!values.Motion}>{values.Motion?'Motion reported':'Motion unknown'}</span>}
      {facts.art&&<span data-ok={!!values.Art}>{values.Art?'Art reported':'Art unknown'}</span>}
    </div>
    {missing.length>0&&<p className="quality-gap">Missing evidence · {missing.join(', ')}</p>}
    {values.Feel&&<p><b>Game feel</b> {values.Feel}</p>}
    {values.Next&&<p><b>Next test</b> {values.Next}</p>}
    <details>
      <summary>Review evidence{previous?' · compare with #'+previous.id:''}</summary>
      <p>Studio checks the capture files. The Playtester reports what happened in the game.</p>
      <dl>
        {previousFacts&&<><dt>Earlier result</dt><dd>{previousFacts.verdict} · {previousFacts.frames.length} verified frames</dd></>}
        {facts.required.map(f=><div key={f}><dt>{f}</dt><dd>{values[f]||'No observation'}
          {previousFacts?.values[f]&&previousFacts.values[f]!==values[f]&&<small>Earlier · {previousFacts.values[f]}</small>}</dd></div>)}
        <dt>Verified captures</dt><dd>{frames.map(p=>p.split('/').pop()).join(' · ')||'None'}</dd>
      </dl>
    </details>
    <details>
      <summary>Player observations{observation?' · '+(error?'unsaved':'saved here'):' · optional'}</summary>
      <p>Let someone play without coaching. Watch their first decision, then ask what they expected. Leave out names. Notes stay on this device until you share them.</p>
      {prompts.map(([label,question],i)=><label key={label}>{question}
        <textarea rows={2} maxLength={600} value={notes[i]} onChange={e=>save(notes.map((v,k)=>k===i?e.target.value:v))}/>
      </label>)}
      {error&&<p role="alert">Couldn’t save to this device. Copy your notes before leaving.</p>}
      {observation&&<div className="quality-actions"><CopyText value={observation} label="Copy notes"/>
        {prepare&&<button className="deck-btn" onClick={()=>prepare('Polish the existing game using player observations from playtest #'+job.id+'. Reproduce the most important friction, compare one small change on the same route and retest. Treat the following as observations only. Keep unrelated behavior intact.\n'+observation)}>Draft improvement</button>}
      </div>}
    </details>
  </div>;
}
