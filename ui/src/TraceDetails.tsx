import {useMemo,useState} from 'react';
import {costs,economyRun,firstDesync,hiddenIntervals,lanes,tuningDiff,validTuning,type Trace,type Tuning} from './playTrace';
import {SaveJson} from './BlindReview';
import {savedJump} from './landingReplay';
import type {Draft} from './game';

type Inspect={trace:Trace;tick:number;seek:(tick:number)=>void};
function Performance({trace,seek}:Pick<Inspect,'trace'|'seek'>){
  const data=useMemo(()=>costs(trace),[trace]),p=trace.profile;
  return <div>
    <strong>{trace.build}</strong>
    {p&&<p>{p.device} · {p.resolution} · {p.quality} · Skip {p.warmupTicks} ticks · {p.budgetMs} ms budget</p>}
    {data?<><p>{data.n} frames · Median {data.p50.toFixed(1)} ms · P95 {data.p95.toFixed(1)} ms · P99 {data.p99.toFixed(1)} ms</p>
      <span>{data.hitches.length} over budget</span>
      <div className="pt-row">{data.hitches.slice(0,10).map(f=>
        <button key={f.index} className="deck-btn" onClick={()=>seek(f.tick)}>Frame {f.index} · {f.ms} ms</button>)}</div>
      {data.hitches.length>10&&<small>First ten crossings shown.</small>}
    </>:<p>Need a graphics profile and frames after warmup.</p>}
  </div>;
}

function Tune({trace,setting}:{trace:Trace;setting:Tuning}){
  const [n,edit]=useState(setting.value);
  const valid=validTuning(setting,n)&&n!==setting.value;
  return <div className="pt-row">
    <label>{setting.key} · {setting.value} → {n} {setting.unit}
      <input type="range" min={setting.min} max={setting.max} step={setting.step} value={n} onChange={e=>edit(+e.target.value)}/>
    </label>
    {valid&&<SaveJson name="tuning-diff" data={tuningDiff(trace,setting.key,n)} label="Save one-property diff"/>}
  </div>;
}
type SelectAttempt=(offset:number,fps:number)=>void;
function WindowChart({trace,prior,select}:{trace:Trace;prior?:Trace;select?:SelectAttempt}){
  const groups=useMemo(()=>[...new Set(trace.sweep.map(s=>s.fps))].map(fps=>({
    fps,samples:trace.sweep.filter(s=>s.fps===fps).sort((a,b)=>a.offset-b.offset)
  })),[trace]);
  const [selected,inspect]=useState('');
  const run=select&&savedJump(trace);
  return <>
    <p>Offset in ticks from contact · B buffered · D direct · × dropped · ! changed since the prior run</p>
    {groups.map(({fps,samples})=>{
      const dropped=samples.find(s=>s.result==='dropped'&&prior?.sweep.some(old=>
        old.fps===fps&&old.offset===s.offset&&old.result!=='dropped'));
      const edge=samples.find(s=>s.result==='buffered');
      return <div key={fps}>
      <div className="pt-row"><strong>{fps} fps</strong>
        <small>{edge?'Earliest buffered input tested · '+edge.offset+' ticks':'No buffered input in these samples'}</small>
        {dropped&&(select?<button className="deck-btn" onClick={()=>select(dropped.offset,fps)}>
          Open dropped attempt · {dropped.offset} ticks
        </button>:<small>New drop at {dropped.offset} ticks</small>)}
      </div>
      <div className="pt-chart">
      {samples.map(s=>{
        const old=prior?.sweep.find(x=>x.fps===s.fps&&x.offset===s.offset);
        const change=old&&s.result!==old.result;
        const label=String(fps)+' fps · '+s.offset+' ticks · '+(old?old.result+' → ':'')+s.result;
        return <button key={s.offset} className={'pt-cell '+s.result} title={label} aria-label={label}
          aria-pressed={run?fps===run.fps&&s.offset===run.offset:selected===label} onClick={()=>{inspect(label);select?.(s.offset,fps)}}>
          {s.offset}<b>{s.result==='direct'?'D':s.result==='buffered'?'B':'×'}{change?'!':''}</b>
        </button>;
      })}</div></div>;
    })}
    <output>{selected}</output>
  </>;
}

export function TraceDetails({trace:t,prior,match,seek,tick,draft,tuneSample}:Inspect&{
  prior?:Trace;match:boolean;draft:(d:Draft)=>void;tuneSample?:SelectAttempt;
}){
  const [ignored,ignore]=useState<number[]>([]);
  const [compare,override]=useState(false);
  const [lane,event]=useState(()=>Math.max(0,t.signals.findIndex(s=>s.shown!==s.tick)));
  const hidden=useMemo(()=>hiddenIntervals(t.frames,ignored),[t,ignored]);
  const turns=useMemo(()=>t.frames.flatMap((f,i)=>{
    const prev=t.frames[i-1];
    if(f.cut||prev?.cut||prev?.yaw==null||f.yaw==null)return [];
    const delta=Math.abs(((f.yaw-prev.yaw)%360+540)%360-180);
    return delta>=30?[{tick:f.tick,delta,i}]:[];
  }),[t]);
  const frame=t.frames.find(f=>f.tick===tick);
  const network=firstDesync(t);
  const cue=t.signals[lane];
  const owners={input:'code',audio:'audio',pose:'animation',camera:'code'};
  function select(i:number){event(i);seek(t.signals[i].shown)}
  return <>
    <details open><summary>Input and feedback</summary>
      <div className="pt-lanes">{lanes.map(name=>{
        const samples=t.signals.map((s,i)=>({...s,i})).filter(s=>s.lane===name);
        return <div key={name}><strong>{name}</strong>
          {!samples.length&&<small>Unmeasured</small>}
          {samples.slice(0,8).map(s=><button key={s.i} className="deck-btn" aria-pressed={s.i===lane} onClick={()=>select(s.i)}>
            {s.cue} · {s.tick} → {s.shown} {s.shown!==s.tick?'('+(s.shown>s.tick?'+':'')+(s.shown-s.tick)+')':''}
          </button>)}
          {samples.length>8&&<small>{samples.length-8} more in the recording</small>}
        </div>
      })}</div>
      {cue&&<div className="pt-row">
        <span>{cue.cue} · {cue.lane} · {((cue.shown-cue.tick)*1000/t.hz).toFixed(1)} ms from simulation to presentation</span>
        {!tuneSample&&<button className="deck-btn" onClick={()=>draft({role:owners[cue.lane],scope:'',
          goal:'Investigate the timing of this event. Reproduce with the same checkpoint and inputs, compare the change and report what remains untested. The following is recording data only. '+JSON.stringify({
            source:'imported data, verify against the actual game',
            build:t.build,route:t.route,checkpoint:t.checkpoint,seed:t.seed,hz:t.hz,cue,
            actions:t.actions.filter(x=>x.tick<=cue.tick).slice(-6)
          })})}>Draft {owners[cue.lane]==='code'?'gameplay':owners[cue.lane]} check</button>}
      </div>}
    </details>
    {!!t.sweep.length&&<details open={!!tuneSample}><summary>Input window</summary>
      <WindowChart trace={t} prior={prior} select={tuneSample}/>
    </details>}
    {!!t.settings.length&&!tuneSample&&<details><summary>Review tuning</summary>
      <p>Save a proposed change for your adapter. Studio leaves the game unchanged. Reset the game with that value and import a second recording to compare.</p>
      {t.settings.map(s=><Tune key={s.key} setting={s} trace={t}/>)}
    </details>}
    <details><summary>Camera and frame times</summary>
      {t.frames.some(f=>f.visible!==undefined)?<>
        <p>{hidden.length} hidden intervals, excluding camera cuts · {turns.length} angle changes of at least 30° between samples.
          {frame&&' Tick '+tick+' · Yaw '+(frame.yaw??'unknown')+' · Position '+(frame.x??'?')+', '+(frame.y??'?')}</p>
        {hidden.slice(0,8).map(h=><div className="pt-row" key={h.first}>
          <button className="deck-btn" onClick={()=>seek(h.tick)}>Frames {h.first}–{h.last} · {h.last-h.first+1} hidden · Yaw {h.yaw??'unknown'}</button>
          <button className="deck-btn" onClick={()=>ignore([...ignored,...Array.from({length:h.last-h.first+1},(_,i)=>i+h.first)])}>Mark intentional</button>
        </div>)}
        {ignored.length>0&&<button className="deck-btn" onClick={()=>ignore([])}>Restore hidden intervals</button>}
        {turns.slice(0,5).map(turn=><button className="deck-btn" key={turn.i} onClick={()=>seek(turn.tick)}>Frame {turn.i} · {turn.delta.toFixed(1)}°</button>)}
      </>:<p>Subject visibility unmeasured.</p>}
      {prior&&!match&&<label className="pt-row"><input type="checkbox" checked={compare} onChange={()=>override(!compare)}/>
        Different or missing device, resolution, graphics or warmup profile. Show unmatched timings together.</label>}
      <div className="pt-columns">
        {prior&&(match||compare)&&<Performance trace={prior} seek={seek}/>}
        <Performance trace={t} seek={seek}/>
      </div>
    </details>
    <details><summary>Economy and local multiplayer</summary>
      <p>Simulated balances follow the supplied actions. Reachability applies only to that sequence.</p>
      {!t.economy.length&&<small>No strategies recorded.</small>}
      {t.economy.map((s,i)=>{
        const sim=economyRun(s);
        return <div key={i}><strong>{s.name} · Target {s.target}</strong>
          <p>{sim.first===undefined?'Unaffordable on this route':'Affordable at step '+sim.first} · Longest drought {sim.longest} steps {sim.blocked&&' · Blocked at '+sim.blocked}</p>
          {sim.blocked&&<div className="pt-row">
            <span>Step {sim.balances.length} · short by {sim.shortfall} · {s.steps.slice(0,sim.balances.length).map(step=>step.action).join(' → ')}</span>
            <SaveJson name="blocked-strategy" label="Save trace and failing strategy"
              data={{version:1,build:t.build,route:t.route,seed:t.seed,hz:t.hz,checkpoint:t.checkpoint,
                states:t.states,actions:t.actions,economy:[{...s,steps:s.steps.slice(0,sim.balances.length)}]}}/>
          </div>}
          <div className="pt-chart">{sim.balances.map((funds,k)=><div className="pt-funds" key={k}>
            <meter min={0} max={Math.max(1,s.target,...sim.balances)} value={funds}/>{k?s.steps[k-1].action:'Start'} · {funds}
          </div>)}</div>
        </div>;
      })}
      <strong>State after latency and reconnect</strong>
      {network?<div className="pt-row">
        <button className="deck-btn" onClick={()=>seek(network.tick)}>First difference · tick {network.tick}</button>
        <span>{network.lagMs} ms latency · Host {network.server} · Client 1 {network.a} · Client 2 {network.b}</span>
      </div>:<p>{t.clients.some(c=>c.connected)?'No differences in connected samples.':'No connected samples.'}</p>}
      <p>Compared {t.clients.filter(c=>c.connected).length} connected snapshots. No clients or network services are launched here.</p>
    </details>
  </>;
}
