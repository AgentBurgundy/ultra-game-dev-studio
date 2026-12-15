import {useEffect,useState} from 'react';
import {call} from './game';
import './godot-pilot.css';

type Status={
  installed:boolean;empty:boolean;scene:string|null;preset:string|null;output:string|null;message:string;
  result:{jump:number;landing:number;cleared:boolean}|null;
};
type Action='status'|'create'|'play'|'replay'|'export'|'export_replay';
export function GodotPilot({projectId,ask}:{projectId:number;ask?:(text:string)=>void}){
  const [status,show]=useState<Status>();
  const [error,fail]=useState('');
  const [busy,work]=useState<Action>();
  const [preset,select]=useState('');
  const [verified,trust]=useState(false);
  const [previous,remember]=useState<number>();
  const [duration,setDuration]=useState(48);
  async function run(action:Action){
    if(busy)return;
    work(action);fail('');
    try{
      const next=await call<Status>('godot_pilot',{projectId,action,preset:preset.trim()||null});
      if(status?.result)remember(status.result.landing-status.result.jump);
      if(!preset||action==='create')select(next.preset||'');
      show(next);
    }catch(e){fail(String(e))}
    finally{work(undefined)}
  }
  useEffect(()=>{void run('status')},[projectId]);
  const ready=!!status?.installed&&!!status?.scene&&verified&&!busy;
  const result=status?.result;
  return <section className="godot-pilot">
    <header><strong>Godot 4 · Experimental</strong>
      <button type="button" className="deck-btn" disabled={!!busy} onClick={()=>void run('status')}>Recheck</button>
    </header>
    {status&&<>
      <small>{status.installed?'Editor found':'Add godot4 or godot to PATH, or set ULTRA_GODOT to your editor executable and restart Studio.'}</small>
      {status.empty?<><p>Try Signal Run in this empty folder. Jump over three gates with Space and press Space to retry.</p>
        <button className="deck-btn" disabled={!!busy} onClick={()=>void run('create')}>Create jump game</button></>:
        status.scene&&<>
          <code>{status.scene}</code>
          <label className="godot-trust"><input type="checkbox" checked={verified} disabled={!!busy} onChange={e=>trust(e.target.checked)}/>
            I trust this project to run game code and export scripts.</label>
          <div><button className="deck-btn" disabled={!ready} onClick={()=>void run('play')}>Play scene</button>
            <button className="deck-btn" disabled={!ready} onClick={()=>void run('replay')}>Replay jump</button></div>
          {status.preset?<><label>Desktop export preset
            <input value={preset} disabled={!!busy} maxLength={100} onChange={e=>select(e.target.value)}/></label>
            <small>Requires matching export templates. Each export creates a separate Builds/Godot folder. Export &amp; replay runs the new player.</small>
            <div><button className="deck-btn" disabled={!ready||!preset.trim()} onClick={()=>void run('export')}>Export</button>
              <button className="deck-btn" disabled={!ready||!preset.trim()} onClick={()=>void run('export_replay')}>Export &amp; replay</button></div>
          </>:<small>For export, save a Windows or Linux desktop preset in Godot on the matching host.</small>}
          <details><summary>Compare jump timing</summary>
            <p>Signal Run replays the same input on tick 40. Change AIR_TICKS in Main.gd, then replay the exported player. Other games need the same replay protocol.</p>
            {ask&&<><label>Target air time · {duration} ticks
              <input type="range" min="32" max="60" value={duration} onChange={e=>setDuration(Number(e.target.value))}/></label>
              <button className="deck-btn" disabled={!!busy} onClick={()=>ask('In the Signal Run Godot project, change AIR_TICKS in Main.gd to '+duration+'. Keep the input replay and gate positions unchanged. Verify jump timing without changing export settings.')}>Draft timing change</button></>}
          </details>
        </>}
    </>}
    {error?<small role="alert">{error}</small>:<div role="status">{busy?busy==='status'?'Checking setup…':'Working…':status?.message}
      {!busy&&result&&<strong>Air time · {result.landing-result.jump} ticks{previous!==undefined?' · previously '+previous:''}</strong>}
      {!busy&&status?.output&&<code>{status.output}</code>}
    </div>}
  </section>;
}
