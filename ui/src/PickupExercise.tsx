import {useEffect,useRef,useState} from 'react';
import {pickupDefault,pickupScenario,runPickupWorkers,simulatePickup,type PickupScenario} from './pickupProtocol';
import {SaveJson} from './BlindReview';

export function PickupExercise(){
  const [run,setRun]=useState(()=>simulatePickup(pickupDefault));
  const [tick,seek]=useState(run.first?.tick??0);
  const [playing,play]=useState(false);
  const [error,warn]=useState('');
  const [mode,status]=useState<'preview'|'running'|'workers'>('preview');
  const active=useRef<AbortController|null>(null);
  useEffect(()=>()=>{active.current?.abort()},[]);
  const ticket=useRef(0);
  const {scenario:s,frames,events,first}=run;
  const frame=frames[tick];
  function go(t:number){play(false);seek(t)}
  function load(scenario:PickupScenario){
    ticket.current++;
    active.current?.abort();status('preview');
    const next=simulatePickup(scenario);
    warn('');setRun(next);go(next.first?.tick??next.frames.length-1);
  }
  async function isolate(){
    ticket.current++;
    active.current?.abort();
    const controller=new AbortController();
    active.current=controller;
    warn('');play(false);status('running');
    try{
      const next=await runPickupWorkers(s,()=>new Worker(new URL('./pickupClient.worker.ts',import.meta.url),
        {type:'module'}),controller.signal);
      if(controller.signal.aborted)return;
      setRun(next);go(next.first?.tick??next.frames.length-1);status('workers');
    }catch{
      if(controller.signal.aborted)return;
      status('preview');warn('Isolated clients could not finish. Showing the protocol preview.');
    }
  }
  async function open(file?:File){
    if(!file)return;
    const id=++ticket.current;
    try{
      if(file.size>4096)throw Error('Choose a pickup scenario under 4 KiB.');
      const data=await file.text();
      if(ticket.current===id)load(pickupScenario(JSON.parse(data)));
    }catch{if(ticket.current===id)warn('Choose a valid pickup-v1 scenario under 4 KiB.')}
  }
  useEffect(()=>{
    if(!playing)return;
    let id=0;
    const start=performance.now();
    function step(now:number){
      const at=Math.floor(Math.max(0,now-start)*15/1000);
      seek(Math.min(at,frames.length-1));
      if(at>=frames.length-1)play(false);
      else id=requestAnimationFrame(step);
    }
    id=requestAnimationFrame(step);
    return ()=>cancelAnimationFrame(id);
  },[playing,frames]);
  return <>
    <strong>Reconnect · local protocol simulation</strong>
    <p>One host and two simulated clients share one pickup. B reconnects with its inventory intact. A dropped receipt makes the host resend the pickup. No sockets, servers or game processes are opened.</p>
    <div className="pt-row">
      <button className="deck-btn" disabled={mode==='running'} onClick={isolate}>Run two isolated clients</button>
      <output aria-live="polite">{mode==='workers'?'Bundled sample · two worker clients finished':
        mode==='running'?'Running local workers · preview shown':'Bundled sample · in-memory preview'}</output>
    </div>
    <div className="pt-columns">
      <label>One-way latency · {s.lagMs} ms ({run.lag} ticks at 60 Hz)
        <input type="range" min={1} max={500} value={s.lagMs} onChange={e=>load({...s,lagMs:+e.target.value})}/>
      </label>
      <label>B offline · {s.offlineTicks} ticks
        <input type="range" min={1} max={180} value={s.offlineTicks} onChange={e=>load({...s,offlineTicks:+e.target.value})}/>
      </label>
    </div>
    <div className="pt-row">
      <label className="pt-row"><input type="checkbox" checked={s.loseReceipt}
        onChange={e=>load({...s,loseReceipt:e.target.checked})}/>Drop B’s first receipt</label>
      <label className="pt-row"><input type="checkbox" checked={s.deduplicate}
        onChange={e=>load({...s,deduplicate:e.target.checked})}/>Ignore already applied pickup IDs</label>
    </div>
    <div className="pt-row">
      {first?<button className="deck-btn" onClick={()=>go(first.tick)}>First divergence · tick {first.tick} · B has {first.b}, host has {first.host}</button>:
        <output>All settled snapshots match</output>}
      <button className="deck-btn" onClick={()=>{
        if(playing)play(false);
        else{seek(0);play(true)}
      }}>{playing?'Pause':'Replay at ¼ speed'}</button>
      <button className="deck-btn" onClick={()=>load(pickupDefault)}>Reset scenario</button>
    </div>
    <div className="pt-row"><strong>Tick {tick}</strong>
      <input type="range" aria-label="Protocol simulation tick" min={0} max={frames.length-1} value={tick}
        onChange={e=>go(+e.target.value)}/>
      <small>{!frame.online?'B offline':frame.checked?'Settled snapshot':'In transit'}</small>
    </div>
    <div className="pt-peers">{['Host','Client A','Client B'].map((name,i)=>
      <div key={name} className="pt-sample"><strong>{name}</strong><output>{[frame.host,frame.a,frame.b][i]} pickups</output></div>
    )}</div>
    <div className="pt-packets">{events.map((event,i)=>
      <button key={i} className="deck-btn" aria-pressed={event.tick===tick} onClick={()=>go(event.tick)}>
        <b>{event.tick}</b>{event.message}
      </button>)}</div>
    <div className="pt-row">
      <SaveJson data={s} label="Save scenario" name="pickup-reconnect"/>
      <label>Open saved scenario<input type="file" accept=".json,application/json"
        onChange={e=>{open(e.target.files?.[0]);e.target.value=''}}/></label>
    </div>
    {error&&<p role="alert">{error}</p>}
  </>;
}
