import {useState} from 'react';
import {call} from './game';
import './player-smoke.css';

type Report={build_id:string;map:string;pawn:string;action:string;moved_cm:number;reset_cm:number};
const cm=(value:number)=>Number(value.toFixed(2))+' cm';

// Only this button starts the selected package. Never launch during a focus
// rescan, a background playtest, or after the selected archive changes.
export function PlayerSmoke({projectId,archive}:{projectId:number;archive:string}){
  return <ControlCheck key={projectId+'/'+archive} projectId={projectId} archive={archive}/>;
}
function ControlCheck({projectId,archive}:{projectId:number;archive:string}){
  const [busy,setBusy]=useState(false);
  const [result,show]=useState<Report>();
  const [error,warn]=useState('');
  async function run(){
    if(busy)return;
    setBusy(true);show(undefined);warn('');
    try{show(await call<Report>('smoke_unreal',{projectId,archive}))}
    catch(e){warn(String(e).replace(/^Error: /,''))}
    finally{setBusy(false)}
  }
  return <section className="player-smoke" aria-label="Packaged player controls">
    <button className="deck-btn" onClick={run} disabled={busy}
      title={'Run '+archive+' locally for up to 90 seconds. Requires a Development package with StudioSmoke.'}>
      {busy?'Checking controls…':'Run player check'}
    </button>
    <div role="status">
      {busy?<p>Checking the package, movement and restart…</p>:
       error?<p className="smoke-missing">{error}</p>:
       result?<details>
        <summary>Last run · Controls passed</summary>
        <p title={result.build_id}>Package {result.build_id.slice(0,10)} reported</p>
        <p>{result.map} · {result.pawn}</p>
        <p>{result.action} moved {cm(result.moved_cm)}. Restart finished {cm(result.reset_cm)} from spawn.</p>
       </details>:<p>Launches the package to check movement and restart.</p>}
    </div>
  </section>;
}
