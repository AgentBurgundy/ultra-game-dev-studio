import {useEffect,useRef,useState} from 'react';
import {clamp,comparisonClock,type Alignment} from './compareMotion';

export default function Replay(){
  const [clips,setClips]=useState(['','']);
  const [durations,measure]=useState([0,0]);
  const [contacts,mark]=useState([0,0]);
  const [mode,align]=useState<Alignment>('elapsed');
  const [fps,rate]=useState(30);
  const [playing,setPlaying]=useState(false);
  const [hold,setHold]=useState(true);
  const [problem,fail]=useState('');
  const urls=useRef(new Set<string>());
  const videos=useRef<(HTMLVideoElement|null)[]>([]);
  const progress=useRef(0),slider=useRef<HTMLInputElement>(null);
  const times=useRef<(HTMLOutputElement|null)[]>([]);
  const timing=comparisonClock(mode,durations,contacts);
  const ready=durations.every(d=>d>0);
  useEffect(()=>()=>{urls.current.forEach(v=>URL.revokeObjectURL(v))},[]);
  function select(i:number,file?:File){
    if(!file)return;
    setPlaying(false);fail('');progress.current=0;
    if(clips[i]){URL.revokeObjectURL(clips[i]);urls.current.delete(clips[i])}
    const url=URL.createObjectURL(file);
    urls.current.add(url);
    setClips(prev=>prev.map((v,j)=>j===i?url:v));
    measure(prev=>prev.map((v,j)=>j===i?0:v));
    mark(prev=>prev.map((v,j)=>j===i?0:v));
  }
  function seek(p:number,clock=timing){
    setPlaying(false);
    progress.current=clamp(p);
    if(slider.current)slider.current.value=String(progress.current);
    videos.current.forEach((video,i)=>{
      if(!video||!durations[i])return;
      video.pause();
      video.currentTime=clock.time(i,progress.current);
    });
  }
  function step(n:number){
    // Respect a manual seek on either native player before stepping the pair.
    let start=progress.current;
    if(!playing){
      const changed=videos.current.findIndex((v,i)=>v&&Math.abs(v.currentTime-timing.time(i,start))>.001);
      if(changed>=0)start=timing.progress(changed,videos.current[changed]!.currentTime);
    }
    seek(start+n/(fps*timing.duration));
  }
  useEffect(()=>{
    if(!playing||!ready)return;
    const start=performance.now(),first=progress.current;
    let frame=0;
    const draw=(now:number)=>{
      const elapsed=first+Math.max(0,now-start)/(timing.duration*1000);
      progress.current=hold?clamp(elapsed):elapsed%1;
      if(slider.current)slider.current.value=String(progress.current);
      videos.current.forEach((v,i)=>{
        if(!v)return;
        const time=timing.time(i,progress.current);
        if(time>=durations[i]||time<=0){
          if(!v.paused)v.pause();
          if(Math.abs(v.currentTime-time)>.001&&!v.seeking)v.currentTime=time;
          return;
        }
        v.playbackRate=mode==='phase'?Math.max(.0625,durations[i]/timing.duration):1;
        if(Math.abs(v.currentTime-time)>1/fps&&!v.seeking)v.currentTime=time;
        if(v.paused)void v.play().catch(e=>{if(e.name!=='AbortError'){setPlaying(false);fail('Unable to play this recording.')}})
      });
      if(progress.current<1)frame=requestAnimationFrame(draw);else seek(1);
    };
    frame=requestAnimationFrame(draw);
    return ()=>{cancelAnimationFrame(frame);videos.current.forEach(v=>{if(v){v.pause();v.playbackRate=1}})};
  },[playing,ready,mode,durations,contacts,fps,hold]);
  return <section className="glass">
    <header><strong>Compare recordings</strong><button disabled={!ready} className="deck-btn" onClick={()=>{seek(0);setPlaying(true)}}>Replay both</button></header>
    <div className="clips">{clips.map((src,i)=><div key={i}>
      <label>{i?'After':'Before'}<input type="file" accept="video/*" onChange={e=>select(i,e.target.files?.[0])}/></label>
      {src&&<video key={src} controls={!playing} muted ref={v=>{videos.current[i]=v}} src={src}
        onTimeUpdate={e=>{const out=times.current[i];if(out)out.value=e.currentTarget.currentTime.toFixed(3)+' s'}}
        onError={()=>{setPlaying(false);fail('Choose a local recording supported by this browser.')}}
        onLoadedMetadata={e=>{const d=e.currentTarget.duration;
          if(!Number.isFinite(d))fail('This recording has no seekable duration.');
          else measure(prev=>prev.map((n,j)=>i===j?d:n))}}/>}
      {src&&<button type="button" className="deck-btn" disabled={playing||!durations[i]}
        onClick={()=>mark(prev=>prev.map((m,j)=>i===j?videos.current[i]?.currentTime??0:m))}>
        Mark contact · {contacts[i].toFixed(3)} s</button>}
      {src&&<output style={{marginLeft:8,font:'12px var(--mono)'}} aria-live="off" ref={out=>{times.current[i]=out}}/>}
    </div>)}</div>
    {ready&&<div className="game-actions">
      <select aria-label="Align recordings" disabled={playing} value={mode} onChange={e=>{
        const next=e.target.value as Alignment,clock=comparisonClock(next,durations,contacts);
        align(next);seek(next==='contact'?clock.sync/clock.duration:progress.current,clock);
      }}>
        <option value="elapsed">Elapsed time</option><option value="contact">Align contacts</option><option value="phase">Match phase</option>
      </select>
      {mode==='contact'&&<button className="deck-btn" onClick={()=>seek(timing.sync/timing.duration)}>Go to contact</button>}
      <button className="deck-btn" onClick={()=>{
        if(playing){seek(progress.current);return}
        if(progress.current>=1)seek(0);
        setPlaying(true);
      }}>{playing?'Pause both':'Play both'}</button>
      <label><input type="checkbox" checked={hold} onChange={e=>setHold(e.target.checked)}/>Hold at end</label>
      <select aria-label="Recording frame rate" disabled={playing} value={fps} onChange={e=>rate(+e.target.value)}>
        {[24,25,30,48,50,60,120].map(n=><option key={n} value={n}>{n} fps</option>)}
      </select>
      {[-1,1].map(n=><button key={n} className="deck-btn" onClick={()=>step(n)}>{n===-1?'−':'+'}1 frame</button>)}
      <input ref={slider} aria-label="Linked recordings" type="range" min={0} max={1} step="any" defaultValue={0} onInput={e=>seek(+e.currentTarget.value)}/>
    </div>}
    <p>{problem||'Choose a common frame rate. Mark the same moment on each recording, then choose Align contacts. Recordings stay in this view.'}</p>
  </section>
}
