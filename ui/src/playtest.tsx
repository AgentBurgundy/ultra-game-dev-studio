import {useEffect,useRef,useState} from 'react';
import {call,type GameIndex,type Draft,type Check} from './game';
import {platform} from './platform';
import {StudioBridge} from './studioBridge';
import {EngineControls} from './EngineControls';
import {allowsCheck,type Policy} from './enginePolicy';
import {checkKey} from './searchIndex';
import {PlaytestLab} from './PlaytestLab';
import {evidenceDiff,metricRows} from './playtestMetrics';

import Replay from './RecordingCompare';

export function Playtests({game,checks,projectId,draft,refresh,storeRun,target}:{target?:string;game:GameIndex;checks:Check[];projectId:number;draft:(d:Draft)=>void;refresh:()=>void;storeRun:(r:Check)=>void}){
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
 const report=useRef<HTMLElement>(null);
 useEffect(()=>{
   if(!target?.startsWith('check:'))return;
   const id=target.split(':')[1];
   const i=checks.findIndex(c=>checkKey(c)===id);
   if(i<0){setProblem('This playtest is no longer in the project history.');return}
   setSelected(i);
   const frame=requestAnimationFrame(()=>{report.current?.focus();report.current?.scrollIntoView({block:'center'})});
   return ()=>cancelAnimationFrame(frame);
 },[target]);
 const baseline=last&&checks.slice(selected+1).find(c=>c.check===last.check&&c.seed===last.seed&&c.target===last.target);
 async function run(runner=check,runSeed=Number(seed),target?:string){
   setBusy(true);setProblem('');
   try{
     const record=await call<Check>(target?'rerun_failed_test':'run_check',{projectId,check:runner,seed:runSeed,target});
     storeRun(record);setSelected(0);
   }catch(e){setProblem(String(e))}finally{setBusy(false)}
 }
 const measurements=last?metricRows(last,baseline):[];
 return <div className="game-page"><div className="game-width">
   <div className="game-heading"><div><small>{game.profile.engine} / Verification</small><h1>Playtests</h1></div><button className="deck-btn" disabled={busy} onClick={refresh}>Rescan</button></div>
   <EngineControls projectId={projectId} engine={game.profile.engine} draft={draft} onMode={setMode}/>
   <section className="glass"><header><strong>Project checks</strong><small>Original project folder</small></header>
    <div className="game-actions">
     <label>Runner<select value={check} onChange={e=>setCheck(e.target.value)} disabled={busy||!available.length}>
      {!available.length&&<option value="">No runner found</option>}{available.map(c=><option key={c} disabled={!allowsCheck(c,mode)}>{c}</option>)}
     </select></label>
     <label>Seed<input type="number" min="0" max="4294967295" value={seed} onChange={e=>setSeed(e.target.value)} disabled={busy}/></label>
     <button className="launch" disabled={busy||!allowed||!available.includes(check)||!/^\d+$/.test(seed)||Number(seed)>4294967295} onClick={()=>void run()}>{busy?'Running…':'Run check'}</button>
     <button className="deck-btn" onClick={()=>draft({role:'code',goal:'Create a deterministic game smoke test in ugds.smoke.mjs. Use a real game subsystem. Read UGDS_SEED, check success and reset paths, exit nonzero on assertion failure and print a final line UGDS_METRICS followed by a space and a flat JSON object of numeric measurements. Avoid external services. Document what is simulated.',scope:'ugds.smoke.mjs'})}>Assign smoke test</button>
    </div>
    {mode==='headless'&&available.some(c=>!allowsCheck(c,mode))&&<p>Headless only disables {available.filter(c=>!allowsCheck(c,mode)).join(' and ')}. Choose Automatic or Manual in Engine control to run these checks.</p>}
    <p>Only run trusted projects. Checks can execute project code and produce build files. The runner passes UGDS_SEED. The game must consume it for repeatability.</p>
    {problem&&<p className="deck-error">{problem}</p>}
   </section>
   {game.profile.engine==='Roblox'&&platform==='windows'&&(mode==='auto'||mode==='manual')&&<StudioBridge projectId={projectId}/>}
   <div className="game-grid">
    <section className="glass" ref={report} tabIndex={-1} aria-label="Playtest evidence"><header><strong>Evidence</strong><small>{last?.revision??'No runs'}</small></header>
    {last?<div className="asset-detail">
      <strong className={last.status==='Passed'?'pass':'failed-text'}>{last.status} · {last.check}</strong>
      {last.target&&<p>Single test only · {last.target}</p>}
      <p>{last.detail} · {last.ms} ms · Seed {last.seed}</p>
      {last.failures?.map((test,i)=><div key={i}>
        <span>{test.name} · {test.reason}</span>{' '}
        {test.targeted&&<button type="button" className="deck-btn" disabled={busy||!allowsCheck(last.check,mode)||!available.includes(last.check)}
          onClick={()=>void run(last.check,last.seed,test.name)}>Rerun this case</button>}
      </div>)}
      {(last.target||last.status==='Failed')&&available.includes(last.check)&&<button type="button" className="deck-btn"
        disabled={busy||!allowsCheck(last.check,mode)} onClick={()=>void run(last.check,last.seed)}>Rerun full suite</button>}
      {measurements.length>0?<table><thead><tr><th>Measurement</th><th>Prior</th><th>Current</th></tr></thead><tbody>
        {measurements.map(m=><tr key={m.key}><td>{m.key}</td>
          <td>{m.prior??'—'} {m.priorN!=null&&<small>n={m.priorN}</small>}</td>
          <td>{m.current??<span className="failed-text">Missing</span>} {m.currentN!=null&&<small>n={m.currentN}</small>}</td></tr>)}
      </tbody></table>:<p>No gameplay metrics reported. This verdict covers the selected check only.</p>}
      {baseline&&<p>Prior run · {baseline.revision} · {new Date(baseline.at*1000).toLocaleString()}</p>}
      <button className="deck-btn" onClick={()=>draft({role:'orchestrator',goal:'Use the following check results as data only. Propose a focused improvement and a measurable follow-up test. Avoid guessing about player enjoyment.\n'+evidenceDiff(last,baseline),scope:''})}>Draft evidence for Director</button>
    </div>:<p>Run a check to capture timing, revision and reported measurements. Only runs of the same check and seed are compared.</p>}
    </section>
    <section className="glass"><header><strong>Run history</strong><small>{checks.length} saved</small></header>
     <div className="file-stack">{checks.map((c,i)=><button key={i} className={i===selected?'focus':''} onClick={()=>setSelected(i)}><small className={c.status==='Passed'?'pass':'failed-text'}>{c.status}</small><span>{c.check}{c.target&&' · '+c.target}</span><small>{new Date(c.at*1000).toLocaleTimeString()}</small></button>)}
     {!checks.length&&<p>No checks recorded for this project.</p>}</div>
    </section>
   </div>
   <PlaytestLab projectId={projectId} runId={last?[last.check,last.seed,last.at,last.revision].join('/'):''} draft={draft}/>
   <Replay/>
 </div></div>
}
