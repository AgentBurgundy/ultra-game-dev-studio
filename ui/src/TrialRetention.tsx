import {useEffect,useState} from 'react';
import {call} from './game';
import type {Project} from './types';
import './trial-retention.css';

type Usage={project:number;trials:number;files:number;bytes:number};
const size=(bytes:number)=>bytes>=1048576?(bytes/1048576).toFixed(1)+' MiB':bytes>=1024?Math.ceil(bytes/1024)+' KiB':bytes+' B';

export function TrialRetention({projects,cleanup,setCleanup,busy}:{
  projects:Project[];cleanup:boolean;setCleanup:(value:boolean)=>void;busy:boolean;
}){
  const [usage,setUsage]=useState<Usage[]>();
  const [error,setError]=useState('');
  const [retry,refresh]=useState(0);
  useEffect(()=>{
    let live=true;
    setError('');setUsage(undefined);
    call<Usage[]>('trial_storage',{ids:projects.map(p=>p.id)})
      .then(rows=>{if(live)setUsage(rows)})
      .catch(e=>{if(live)setError(String(e))});
    return ()=>{live=false};
  },[projects,retry]);
  const rows=usage?.filter(row=>row.trials);
  return <section className="trial-retention">
    <strong>Test lab copies</strong>
    {error?<p role="alert">Couldn’t check storage. Copies will stay in Studio’s Trials folder. {error}
      <button disabled={busy} className="deck-btn" onClick={()=>refresh(n=>n+1)}>Retry check</button></p>:
      !rows?<p role="status">Checking storage… Copies stay on disk unless you select cleanup.</p>:
      rows.length===0?<p>No comparison files found.</p>:<>
        <ul>{rows.map(row=><li key={row.project}>{projects.find(p=>p.id===row.project)?.name} · {row.trials} {row.trials===1?'comparison':'comparisons'} · {row.files} {row.files===1?'file':'files'} · {size(row.bytes)}</li>)}</ul>
        <label><input type="checkbox" disabled={busy} checked={cleanup} onChange={e=>setCleanup(e.target.checked)}/>
          Delete these copies permanently ({size(rows.reduce((sum,row)=>sum+row.bytes,0))})</label>
        <p>Unchecked copies stay in Studio’s Trials folder after removal. Reimporting a game won’t restore comparison history.</p>
      </>}
  </section>;
}
