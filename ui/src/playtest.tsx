import {useEffect,useRef,useState} from 'react';
import {call,type GameIndex,type Draft,type Check} from './game';
import {platform} from './platform';
import {StudioBridge} from './studioBridge';
import {EngineControls} from './EngineControls';
import {allowsCheck,type Policy} from './enginePolicy';

function Replay(){
 const [clips,setClips]=useState(['','']);
 const a=useRef<HTMLVideoElement>(null),b=useRef<HTMLVideoElement>(null);
 const [problem,setProblem]=useState('');
 const urls=useRef(new Set<string>());
 useEffect(()=>()=>{urls.current.forEach(v=>URL.revokeObjectURL(v))},[]);
 function select(i:number,file?:File){
   if(!file)return;
   const copy=clips.slice();if(copy[i]){URL.revokeObjectURL(copy[i]);urls.current.delete(copy[i])}
   copy[i]=URL.createObjectURL(file);urls.current.add(copy[i]);setClips(copy);setProblem('');
 }
 async function play(){
   const list=[a.current,b.current].filter((e):e is HTMLVideoElement=>!!e?.src);
   try{for(const v of list)v.currentTime=0;await Promise.all(list.map(v=>v.play()))}
   catch{setProblem('Use a recording that this browser supports.')}
 }
 return <section className="glass"><header><strong>Compare recordings</strong><button disabled={!clips.every(Boolean)} className="deck-btn" onClick={play}>Replay both</button></header>
  <div className="clips">{clips.map((src,i)=><div key={i}>
    <label>{i?'After':'Before'}<input type="file" accept="video/*" onChange={e=>select(i,e.target.files?.[0])}/></label>
    {src&&<video controls muted ref={i?b:a} src={src} onTimeUpdate={i?undefined:()=>{if(a.current&&b.current&&!a.current.paused&&!b.current.paused&&Math.abs(a.current.currentTime-b.current.currentTime)>.25)b.current.currentTime=a.current.currentTime}}/>}
  </div>)}</div><p>{problem||'Choose matching local clips. Recordings stay in this view.'}</p>
 </section>
}

export function Playtests({game,checks,projectId,draft,refresh,storeRun}:{game:GameIndex;checks:Check[];projectId:number;draft:(d:Draft)=>void;refresh:()=>void;storeRun:(r:Check)=>void}){
 const available=game.profile.checks;
 const [mode,setMode]=useState<Policy>();
 const [preferred,setCheck]=useState('');
 const check=available.includes(preferred)?preferred:available[0]??'';
 const allowed=allowsCheck(check,mode);
 const [seed,setSeed]=useState('42');
 const [selected,setSelected]=useState(0);
 const [busy,setBusy]=useState(false);
 const [problem,setProblem]=useState('');
 const last=checks[selected];
 const baseline=last&&checks.slice(selected+1).find(c=>c.check===last.check&&c.seed===last.seed);
 async function run(){
   setBusy(true);setProblem('');
   try{
     const record=await call<Check>('run_check',{projectId,check,seed:Number(seed)});
     storeRun(record);setSelected(0);
   }catch(e){setProblem(String(e))}finally{setBusy(false)}
 }
 const evidence=last?JSON.stringify({run:last,baseline:baseline??null}):'';
 return <div className="game-page"><div className="game-width">
   <div className="game-heading"><div><small>{game.profile.engine} / Verification</small><h1>Playtests</h1></div><button className="deck-btn" disabled={busy} onClick={refresh}>Rescan</button></div>
   <EngineControls projectId={projectId} engine={game.profile.engine} draft={draft} onMode={setMode}/>
   <section className="glass"><header><strong>Project checks</strong><small>Original project folder</small></header>
    <div className="game-actions">
     <label>Runner<select value={check} onChange={e=>setCheck(e.target.value)} disabled={busy||!available.length}>
      {!available.length&&<option value="">No runner found</option>}{available.map(c=><option key={c} disabled={!allowsCheck(c,mode)}>{c}</option>)}
     </select></label>
     <label>Seed<input type="number" min="0" max="4294967295" value={seed} onChange={e=>setSeed(e.target.value)} disabled={busy}/></label>
     <button className="launch" disabled={busy||!allowed||!available.includes(check)||!/^\d+$/.test(seed)||Number(seed)>4294967295} onClick={run}>{busy?'Running…':'Run check'}</button>
     <button className="deck-btn" onClick={()=>draft({role:'code',goal:'Create a deterministic game smoke test in ugds.smoke.mjs. Use a real game subsystem. Read UGDS_SEED, check success and reset paths, exit nonzero on assertion failure and print a final line UGDS_METRICS followed by a space and a flat JSON object of numeric measurements. Avoid external services. Document what is simulated.',scope:'ugds.smoke.mjs'})}>Assign smoke test</button>
    </div>
    {mode==='headless'&&available.some(c=>!allowsCheck(c,mode))&&<p>Headless only disables {available.filter(c=>!allowsCheck(c,mode)).join(' and ')}. Choose Automatic or Manual in Engine control to run these checks.</p>}
    <p>Only run trusted projects. Checks can execute project code and produce build files. The runner passes UGDS_SEED. The game must consume it for repeatability.</p>
    {problem&&<p className="deck-error">{problem}</p>}
   </section>
   {game.profile.engine==='Roblox'&&platform==='windows'&&(mode==='auto'||mode==='manual')&&<StudioBridge projectId={projectId}/>}
   <div className="game-grid">
    <section className="glass"><header><strong>Evidence</strong><small>{last?.revision??'No runs'}</small></header>
    {last?<div className="asset-detail">
      <strong className={last.status==='Passed'?'pass':'failed-text'}>{last.status} · {last.check}</strong>
      <p>{last.detail} · {last.ms} ms · Seed {last.seed}</p>
      {Object.keys(last.metrics).length>0?<table><thead><tr><th>Measurement</th><th>Prior</th><th>Current</th></tr></thead><tbody>
        {Object.entries(last.metrics).map(([k,v])=><tr key={k}><td>{k}</td><td>{baseline?.metrics[k]??'—'}</td><td>{v}</td></tr>)}
      </tbody></table>:<p>No gameplay metrics reported. This verdict covers the selected check only.</p>}
      {baseline&&<p>Prior run · {baseline.revision} · {new Date(baseline.at*1000).toLocaleString()}</p>}
      <button className="deck-btn" onClick={()=>draft({role:'orchestrator',goal:'Use the following check results as data. Propose a focused improvement and a measurable follow-up test. Avoid guessing about player enjoyment.\n'+evidence.slice(0,3200),scope:''})}>Send evidence to Director</button>
    </div>:<p>Run a check to capture timing, revision and reported measurements. Only runs of the same check and seed are compared.</p>}
    </section>
    <section className="glass"><header><strong>Run history</strong><small>{checks.length} saved</small></header>
     <div className="file-stack">{checks.map((c,i)=><button key={i} className={i===selected?'focus':''} onClick={()=>setSelected(i)}><small className={c.status==='Passed'?'pass':'failed-text'}>{c.status}</small><span>{c.check}</span><small>{new Date(c.at*1000).toLocaleTimeString()}</small></button>)}
     {!checks.length&&<p>No checks recorded for this project.</p>}</div>
    </section>
   </div>
   <Replay/>
 </div></div>
}
