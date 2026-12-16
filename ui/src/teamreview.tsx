import {useRef,useState} from 'react';
import {Portrait} from './pixel';

const roles = {
  world: ['Player experience','Trace the first 60 seconds. Find the biggest point of confusion or friction and propose one change the player will notice.'],
  code: ['Gameplay systems','Identify the smallest implementation, likely integration risks, and the behavior that must stay unchanged.'],
  review: ['Playtest','Design a repeatable test with starting state, input sequence, measurable pass criteria and one regression case.'],
};
type Role=keyof typeof roles;
type Member={id:string;name:string;model:string;status:string;ready:boolean};
type Props={team:Member[];project:string;engine:string;send:(id:string,text:string)=>void};
const initial:Record<string,Role>={claude:'world',codex:'code',mcode:'review',grok:'review',gemini:'world',deepseek:'code',ollama:'review',magnitude:'review'};

export function TeamReview({team,project,engine,send}:Props){
  const modal=useRef<HTMLDialogElement>(null);
  const [goal,setGoal]=useState('');
  const [assigned,setAssigned]=useState(initial);
  const reviewers=team.filter(m=>m.ready);
  const ready=reviewers.length>=2;
  function brief(id:string){
    const [label,rule]=roles[assigned[id]];
    return [
      'Read-only game review. Use only this message and existing chat context. Do not call tools, open files or edit the project.',
      engine!=='Auto'?'Engine: '+engine:'',
      label+'. '+rule,
      'Limit the answer to 150 words. Label assumptions. Do not invent measurements, file paths or playtest results.',
      'Player goal: '+goal.trim(),
    ].filter(Boolean).join('\n');
  }
  function launch(){
    if(!ready||!goal.trim())return;
    modal.current?.close();
    for(const member of reviewers)send(member.id,brief(member.id));
  }
  return <>
    <button className="team-trigger" onClick={()=>modal.current?.showModal()}>Team review</button>
    <dialog className="inspector" ref={modal}>
      <div className="inspector-body brief-form">
        <button className="deck-x" aria-label="Close review" onClick={()=>modal.current?.close()}>×</button>
        <h2>Team review</h2>
        <p>{project} · Each ready provider gets one prompt in its current session. The replies appear in separate chat tabs. This uses model credits.</p>
        <label>What should the player experience?
          <textarea rows={3} maxLength={2500} value={goal} onChange={e=>setGoal(e.target.value)}
            placeholder="A new player should hook a car and reach the yard in 90 seconds."/>
        </label>
        {team.map(m=><div key={m.id} className="review-member">
          <Portrait role={assigned[m.id]} size={34}/>
          <div><strong>{m.name}</strong><small title={m.model}>{m.ready?m.model:m.status}</small></div>
          <select aria-label={m.name+' role'} value={assigned[m.id]} onChange={e=>setAssigned({...assigned,[m.id]:e.target.value as Role})}>
            {Object.entries(roles).map(([id,[name]])=><option key={id} value={id}>{name}</option>)}
          </select>
        </div>)}
        <details><summary>Preview prompts</summary>{team.map(m=><div key={m.id}><strong>{m.name}</strong><pre>{brief(m.id)}</pre></div>)}</details>
        {!ready&&<p>Open at least two direct chats and finish any active turns first.</p>}
        <button className="launch" disabled={!ready||!goal.trim()} onClick={launch}>Run {reviewers.length} reviews</button>
      </div>
    </dialog>
  </>;
}
