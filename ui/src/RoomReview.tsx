import {useState} from 'react';
import {roomReview,type PlayerTarget} from './firstPlayable';
import type {Job} from './specialists';

export function RoomReview({job,player,disabled,decide,change,inspect}:{
  job:Job;player:PlayerTarget;disabled:boolean;
  decide:(choice:'play'|'creator'|'playtest')=>Promise<string>;
  change:(action:()=>Promise<string>)=>Promise<void>;
  inspect?:(id:number)=>void;
}){
  const [opened,setOpened]=useState(false);
  const [checked,setChecked]=useState(false);
  const facts=roomReview(job,player);
  return <section className="prepare-assets" aria-label="First playable">
    <b>Try the first room · {facts.verdict}</b>
    <p>{facts.inputs||'Move using the on-screen controls.'} {facts.loop||'Try both outcomes of the main choice.'} {facts.retry||'Fail once, retry and check control returns.'}</p>
    <small>Production is on hold. Temporary art is expected.</small>
    <div className="report-actions">
      <button type="button" className="launch" disabled={disabled}
        onClick={()=>void change(async()=>{const message=await decide('play');setOpened(true);return message})}>Play now</button>
      {inspect&&<button type="button" className="deck-btn" onClick={()=>inspect(job.id)}>Playtest #{job.id}</button>}
    </div>
    {facts.failed?<p>Use Edit &amp; retry on the room or its playtest to resolve the issue first.</p>:<>
      {!facts.automatic&&opened&&<label><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/>
        I controlled the player, tried both choices and regained control after retrying.</label>}
      {!facts.automatic&&!opened&&<p>Play the room to confirm what the automated check couldn’t verify.</p>}
      <button type="button" className="deck-btn" disabled={disabled||!facts.automatic&&!checked}
        onClick={()=>void change(()=>decide(facts.automatic?'playtest':'creator'))}>Approve room and start production</button>
    </>}
  </section>;
}
