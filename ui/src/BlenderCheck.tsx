import {useEffect,useState} from 'react';
import {call} from './game';
import {Icon,ICONS} from './kit';

type Status={installed:boolean;version:string|null;path:string|null;probing_disabled:boolean};
export function BlenderCheck(){
  const [status,setStatus]=useState<Status>();
  const [problem,fail]=useState('');
  const [refresh,scan]=useState(0);
  const [expanded,setExpanded]=useState(false);
  const preview=typeof window==='undefined'||window.__TAURI__?.preview;
  useEffect(()=>{
    if(preview)return;
    let current=true;
    setStatus(undefined);fail('');
    call<Status>('blender_status',{}).then(info=>{if(current)setStatus(info)},()=>{if(current)fail('Check failed')});
    return ()=>{current=false};
  },[refresh,preview]);
  const off=preview||status?.probing_disabled;
  const label=off?'Blender checks off':problem?'Blender check failed':!status?'Checking Blender…':
    status.version?'Blender '+status.version:status.installed?'Blender unverified':'Blender not found';
  return <div className="blender-check" data-found={!!status?.version}>
    <button className="deck-btn" title={status?.path||label} aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
      <i/>{label}<Icon d={expanded?'M6 15l6-6 6 6':'M6 9l6 6 6-6'} size={12}/>
    </button>
    {expanded&&<div className="blender-detail">
      {off?'Desktop tool checks are disabled here.':<>
        {status?.path&&<code>{status.path}</code>}
        <p>{status?.version?'3D specialists can use this installation in background mode.':
          status?.installed?'Studio found Blender but could not verify its version. Check that it runs.':
          'Install Blender or add its executable folder to PATH and restart Studio. You can still preview models here.'}</p>
        <button className="deck-btn" disabled={!status&&!problem} onClick={()=>scan(refresh+1)}>Recheck</button>
        {!status?.version&&<button className="deck-btn" onClick={()=>call('engine_guide',{engine:'Blender'}).catch(()=>fail('Unavailable'))}>Get Blender ↗</button>}
      </>}
    </div>}
  </div>;
}
