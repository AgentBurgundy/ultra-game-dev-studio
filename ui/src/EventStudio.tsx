import {useEffect,useMemo,useRef,useState} from 'react';
import {call,type GameIndex} from './game';
import {ICONS,Icon} from './kit';
import {starterEffect,starterCue,parseEvent,effectLength,particlesAt,CueVoices,soundKey,
  type Curve,type Effect,type Emitter,type Cue,type SoundLayer} from './eventDesign';
import './event-studio.css';

type Props={
  kind:'effect'|'audio';name:string;content:string;projectId:number|null;game:GameIndex|null;
  onSave:(name:string,content:string)=>void;onCancel:()=>void;
};
function open({kind,content,name}:Props){
  const item=content?parseEvent(content,kind):kind==='effect'?starterEffect():starterCue();
  return {...item,name:name||item.name};
}
export default function EventStudio(props:Props){
  const [piece,set]=useState(()=>{
    try{return open(props)}catch{return null}
  });
  const [selected,select]=useState(0);
  const [error,fail]=useState('');
  if(!piece)return <div className="piece-return"><button className="deck-btn" onClick={props.onCancel}>← Game pieces</button>
    <span role="alert">Couldn’t read the saved settings. You can restore another version.</span></div>;
  const fx=piece.format==='studio-particles-v1';
  const layer=piece.layers[selected];
  const update=(value:Partial<Emitter|SoundLayer>)=>{
    if(piece.format==='studio-particles-v1'){
      set({...piece,layers:piece.layers.map((l,i)=>i===selected?{...l,...value}:l)});
    }else set({...piece,layers:piece.layers.map((l,i)=>i===selected?{...l,...value}:l)});
  };
  const save=()=>{
    try{
      const content=JSON.stringify({...piece,event:piece.event.trim(),name:piece.name.trim()},null,2);
      parseEvent(content,props.kind);
      props.onSave(piece.name.trim(),content);
    }catch(e){fail(String(e))}
  };
  return <section className="event-studio" data-kind={props.kind} onKeyDown={e=>{
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'&&!e.nativeEvent.isComposing){
      e.preventDefault();if(piece.name.trim()&&piece.event.trim())save();
    }
  }}>
    <header>
      <button className="deck-btn" onClick={props.onCancel}>← Game pieces</button>
      <h2>{fx?'VFX Studio':'Sound Studio'}</h2>
      <input aria-label="Piece name" value={piece.name} maxLength={80} placeholder="Piece name" onChange={e=>set({...piece,name:e.target.value})}/>
      <button className="launch" disabled={!piece.name.trim()||!piece.event.trim()} onClick={save}>Save version</button>
    </header>
    {error&&<div role="alert" className="piece-error">{error}</div>}
    <div className="event-body">
      <div className="event-stage">
        <div className="event-tools">
          <label>Game event<input value={piece.event} placeholder="Event name" maxLength={100} onChange={e=>set({...piece,event:e.target.value})}/></label>
          {piece.format==='studio-particles-v1'?<>
            <NumberBox title="Seed" value={piece.seed} min={0} max={999999} set={seed=>set({...piece,seed})}/>
            <NumberBox title="Trail sweep (ms)" value={piece.sweepMs} min={50} max={3000} set={sweepMs=>set({...piece,sweepMs})}/>
          </>:<>
            <NumberBox title="Voice limit" value={piece.voices} min={1} max={16} set={voices=>set({...piece,voices})}/>
            <NumberBox title="Hit interval (ms)" value={piece.spacingMs} min={30} max={2000} set={spacingMs=>set({...piece,spacingMs})}/>
          </>}
        </div>
        {piece.format==='studio-particles-v1'?<EffectPreview effect={piece}/>:
          <SoundPreview key={props.projectId} cue={piece} selected={selected} game={props.game} projectId={props.projectId} update={update}/>}
      </div>
      <aside>
        <div className="event-row"><h3>Layers</h3>
          <button className="deck-btn" disabled={piece.layers.length>=6} onClick={()=>{
            select(piece.layers.length);
            if(piece.format==='studio-particles-v1')set({...piece,layers:[...piece.layers,{...piece.layers[selected]}]});
            else set({...piece,layers:[...piece.layers,{...piece.layers[selected]}]});
          }}><Icon d={ICONS.plus}/>Duplicate</button></div>
        <div className="event-layers">{piece.layers.map((l,i)=><button key={i} aria-pressed={selected===i} onClick={()=>select(i)}>
          <i style={{background:'color'in l?l.color:'#6debd2'}}/>
          <b>{i+1} · {'mode'in l?l.mode:l.source==='file'?l.path.split('/').pop():l.source}</b>
          <span>{l.enabled?'+'+l.delayMs+' ms':'Off'}</span>
        </button>)}</div>
        <div className="event-row">
          <label><input type="checkbox" checked={layer.enabled} onChange={e=>update({enabled:e.target.checked})}/>Enabled</label>
          <button className="iconbtn" aria-label="Remove selected layer" disabled={piece.layers.length===1} onClick={()=>{
            select(Math.max(0,selected-1));
            if(piece.format==='studio-particles-v1')set({...piece,layers:piece.layers.filter((_,i)=>i!==selected)});
            else set({...piece,layers:piece.layers.filter((_,i)=>i!==selected)});
          }}><Icon d={ICONS.trash}/></button>
        </div>
        <Slider title="Delay" unit=" ms" max={2000} value={layer.delayMs} set={delayMs=>update({delayMs})}/>
        {'mode'in layer?<EmitterInspector layer={layer} update={update}/>:
          <SoundInspector layer={layer} game={props.game} update={update}/>}
      </aside>
    </div>
  </section>;
}

type Field={title:string;value:number;min?:number;max:number;set:(n:number)=>void};
function NumberBox({title,value,min=0,max,set}:Field){
  // Leave partial values alone while typing (e.g. the first digit of 120 ms).
  const [draft,type]=useState<string>();
  return <label>{title}<input type="number" value={draft??value} min={min} max={max} step={1}
    onFocus={e=>e.target.select()} onChange={e=>{
      const n=e.target.valueAsNumber;
      type(e.target.value);
      if(Number.isInteger(n)&&n>=min&&n<=max)set(n);
    }} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}
    onBlur={()=>{if(draft&&Number(draft)!==value)set(Math.min(max,Math.max(min,Math.round(Number(draft)))));type(undefined)}}/></label>;
}
function Slider({title,unit='',min=0,max,value,set}:Field&{unit?:string}){
  return <label className="event-slider">{title}<span>{value}{unit}</span>
    <input aria-label={title} type="range" min={min} max={max} value={value} onChange={e=>set(Number(e.target.value))}/>
  </label>;
}
function CurveEditor({name,curve,max,set}:{name:string;curve:Curve;max:number;set:(a:Curve)=>void}){
  return <fieldset><legend>{name}</legend>
    <svg viewBox="0 0 240 38" preserveAspectRatio="none" aria-hidden="true">
      <path d="M120 0v38M0 19h240" stroke="#464059" strokeDasharray="3 4"/>
      <polyline points={curve.map((n,i)=>(i*120)+','+(36-34*n/max)).join(' ')} fill="none" stroke="#b699ff" strokeWidth="2"/>
    </svg>
    <div className="event-tools">{['Birth','Middle','End'].map((label,i)=>
      <NumberBox key={label} title={label} value={curve[i]} max={max} set={n=>{const next:Curve=[...curve];next[i]=n;set(next)}}/>)}</div>
  </fieldset>;
}
function EmitterInspector({layer:l,update}:{layer:Emitter;update:(p:Partial<Emitter>)=>void}){
  return <>
    <div className="event-tools">
      <label>Emitter<select value={l.mode} onChange={e=>update({mode:e.target.value as Emitter['mode']})}><option value="burst">Burst</option><option value="trail">Trail</option></select></label>
      <label>Blend<select value={l.blend} onChange={e=>update({blend:e.target.value as Emitter['blend']})}><option value="lighter">Add</option><option value="source-over">Alpha</option></select></label>
      <label>Color<input type="color" value={l.color} onChange={e=>update({color:e.target.value})}/></label>
    </div>
    <Slider title="Particles" min={1} max={300} value={l.count} set={count=>update({count})}/>
    <Slider title="Lifetime" unit=" ms" min={50} max={4000} value={l.lifeMs} set={lifeMs=>update({lifeMs})}/>
    <Slider title="Spread" unit="°" max={360} value={l.spread} set={spread=>update({spread})}/>
    <Slider title="Speed" unit=" px/s" max={500} value={l.speed} set={speed=>update({speed})}/>
    <Slider title="Gravity" unit=" px/s²" min={-500} max={500} value={l.gravity} set={gravity=>update({gravity})}/>
    <CurveEditor name="Radius (px)" curve={l.size} max={48} set={size=>update({size})}/>
    <CurveEditor name="Opacity (%)" curve={l.opacity} max={100} set={opacity=>update({opacity})}/>
  </>;
}

function EffectPreview({effect}:{effect:Effect}){
  const canvas=useRef<HTMLCanvasElement>(null);
  const [time,seek]=useState(340),[playing,play]=useState(false),[rate,speed]=useState(1);
  const duration=effectLength(effect),ms=Math.min(duration,time);
  useEffect(()=>{
    if(!playing)return;
    let raf=0,previous=performance.now();
    const tick=(now:number)=>{
      const delta=(now-previous)*rate;previous=now;
      seek(n=>(n+delta)%duration);
      raf=requestAnimationFrame(tick);
    };
    raf=requestAnimationFrame(tick);
    return ()=>cancelAnimationFrame(raf);
  },[duration,playing,rate]);
  useEffect(()=>{
    const ctx=canvas.current!.getContext('2d')!;
    ctx.save();ctx.clearRect(0,0,1280,800);ctx.translate(640,400);ctx.scale(2,2);
    particlesAt(effect,ms).forEach((particles,i)=>{
      const l=effect.layers[i];
      ctx.globalCompositeOperation=l.blend;
      const glow=ctx.createRadialGradient(0,0,0,0,0,1);
      glow.addColorStop(0,l.color);glow.addColorStop(.35,l.color+'c0');glow.addColorStop(1,l.color+'00');
      ctx.fillStyle=glow;
      for(const p of particles){
        if(p.size<=0||p.alpha<=0)continue;
        ctx.save();ctx.translate(p.x,p.y);ctx.scale(p.size*2,p.size*2);
        ctx.globalAlpha=p.alpha;ctx.fillRect(-1,-1,2,2);ctx.restore();
      }
    });
    ctx.restore();
  },[effect,ms]);
  return <>
    <div className="event-screen"><canvas width="1280" height="800" aria-label="Particle preview" ref={canvas}/></div>
    <div className="event-transport">
      <button className="deck-btn" onClick={()=>play(!playing)}>{playing?'Pause':'Play'}</button>
      <button className="deck-btn" onClick={()=>{seek(0);play(true)}}>Replay</button>
      <select aria-label="Playback speed" value={rate} onChange={e=>speed(Number(e.target.value))}>
        {[.25,.5,1,2].map(n=><option key={n} value={n}>{n}×</option>)}
      </select>
      <input type="range" aria-label="Effect time" min={0} max={duration} value={ms} onChange={e=>{play(false);seek(Number(e.target.value))}}/>
      <output aria-live="off">{Math.round(ms)} / {duration} ms</output>
    </div>
  </>;
}

function SoundInspector({layer:l,game,update}:{layer:SoundLayer;game:GameIndex|null;update:(p:Partial<SoundLayer>)=>void}){
  const sources=game?.entries.filter(e=>e.kind==='Audio')??[];
  const missing=l.source==='file'&&!sources.some(s=>s.path===l.path);
  return <>
    <label>Source<select value={soundKey(l)} onChange={e=>{
      const id=e.target.value;
      const file=id.startsWith('file:');
      update({source:file?'file':id==='bell'?'bell':'drum',path:file?id.slice(5):'',
        startMs:0,endMs:file?100:id==='bell'?650:300});
    }}>
      <option value="drum">Synth · Drum</option><option value="bell">Synth · Bell</option>
      {missing&&<option value={soundKey(l)} disabled>Missing · {l.path}</option>}
      {sources.map(s=><option key={s.path} value={'file:'+s.path}>{s.path}</option>)}
    </select></label>
    {missing?<p role="alert">Source missing in this game. Select another sound.</p>:
      !sources.length&&<p>Open a project containing WAV, MP3 or OGG files to use recorded sounds.</p>}
    <Slider title="Volume" unit="%" max={100} value={l.level} set={level=>update({level})}/>
    <div className="event-tools">
      <NumberBox title="In (ms)" value={l.startMs} max={l.source==='file'?3599999:999} set={startMs=>update({startMs})}/>
      <NumberBox title="Out (ms)" value={l.endMs} min={1} max={l.source==='file'?3600000:1000} set={endMs=>update({endMs})}/>
    </div>
    {l.startMs>=l.endMs&&<p role="alert">Out must follow In.</p>}
    <label className="event-check"><input type="checkbox" checked={l.loop} onChange={e=>update({loop:e.target.checked})}/>Loop trimmed region</label>
    <p>Each trigger plays every enabled layer. At the limit, the oldest trigger stops. The saved cue references project files and leaves them unchanged.</p>
  </>;
}

function synth(audio:AudioBuffer,bell:boolean){
  const samples=audio.getChannelData(0);
  for(let i=0;i<samples.length;i++){
    const t=i/audio.sampleRate;
    const wave=bell?Math.sin(2*Math.PI*880*t)+.3*Math.sin(2*Math.PI*1320*t):
      Math.sin(2*Math.PI*(60*t+6*(1-Math.exp(-45*t))));
    samples[i]=.55*wave*Math.exp((bell?-8:-19)*t)*Math.min(1,t*600);
  }
  return audio;
}

function Waveform({buffer,layer:l,update}:{buffer:AudioBuffer;layer:SoundLayer;update:(p:Partial<SoundLayer>)=>void}){
  const ref=useRef<HTMLCanvasElement>(null);
  const length=Math.floor(buffer.duration*1000);
  useEffect(()=>{
    const canvas=ref.current!,ctx=canvas.getContext('2d')!;
    const samples=buffer.getChannelData(0);
    ctx.clearRect(0,0,canvas.width,canvas.height);
    const start=l.startMs/length*canvas.width,end=l.endMs/length*canvas.width;
    ctx.fillStyle='#7eefce13';ctx.fillRect(start,0,end-start,canvas.height);
    for(let x=0;x<canvas.width;x++){
      const begin=Math.floor(samples.length*x/canvas.width),stop=Math.ceil(samples.length*(x+1)/canvas.width);
      let peak=0;
      for(let i=begin;i<stop;i+=Math.ceil((stop-begin)/128))peak=Math.max(peak,Math.abs(samples[i]));
      const h=Math.max(2,peak*canvas.height);
      ctx.fillStyle=x>=start&&x<end?'#79e5c9':'#5a5374';ctx.fillRect(x,(canvas.height-h)/2,1,h);
    }
  },[buffer,l.startMs,l.endMs,length]);
  return <>
    <div className="event-screen"><canvas ref={ref} aria-label="Source waveform and trimmed interval" width="1050" height="320"/></div>
    <div className="event-row"><span>{length} ms · {buffer.numberOfChannels} ch · {buffer.sampleRate} Hz</span>
      <button className="deck-btn" onClick={()=>update({startMs:0,endMs:length})}>Use whole clip</button></div>
    <Slider title="Trim in" unit=" ms" max={length-1} value={l.startMs} set={startMs=>update({startMs})}/>
    <Slider title="Trim out" unit=" ms" min={1} max={length} value={l.endMs} set={endMs=>update({endMs})}/>
  </>;
}

function SoundPreview({cue,selected,game,projectId,update}:{
  cue:Cue;selected:number;game:GameIndex|null;projectId:number|null;update:(p:Partial<SoundLayer>)=>void;
}){
  const engine=useRef<{ctx:AudioContext;output:DynamicsCompressorNode}>();
  const cache=useRef(new Map<string,AudioBuffer>());
  const pool=useRef(new CueVoices());
  const generation=useRef(0),timer=useRef(0);
  const [status,show]=useState({active:0,hits:0}),[busy,loading]=useState(false),[error,fail]=useState('');
  const [source,display]=useState<AudioBuffer>();
  const current=cue.layers[selected],key=soundKey(current);
  // Draw built-in waves without opening an output device or reading a file.
  const preview=useMemo(()=>current.source==='file'||typeof AudioBuffer==='undefined'?undefined:
    synth(new AudioBuffer({length:48000,sampleRate:48000,numberOfChannels:1}),current.source==='bell'),[current.source]);
  function stop(){
    ++generation.current;
    window.clearTimeout(timer.current);
    pool.current.stop();
  }
  function reset(){
    stop();loading(false);show({active:0,hits:0});fail('');
  }
  useEffect(()=>{
    reset();
    const cacheKeys=cue.layers.map(soundKey);
    for(const k of cache.current.keys())if(!cacheKeys.includes(k))cache.current.delete(k);
  },[cue]);
  useEffect(()=>{
    // Editing and leaving must silence loops even if decoding finishes late.
    window.addEventListener('blur',reset);
    return ()=>{
      window.removeEventListener('blur',reset);
      stop();void engine.current?.ctx.close();engine.current=undefined;cache.current.clear();
    };
  },[]);
  useEffect(()=>{
    display(cache.current.get(key));
  },[key]);
  useEffect(()=>{
    if(!status.active)return;
    const id=window.setInterval(()=>{
      if(pool.current.count!==status.active)show(old=>({...old,active:pool.current.count}));
    },90);
    return ()=>window.clearInterval(id);
  },[status.active]);
  async function run(count:number){
    if(count!==1)reset();
    const ticket=++generation.current;
    window.clearTimeout(timer.current);loading(true);fail('');
    try{
      if(!engine.current){
        const ctx=new AudioContext();
        const output=ctx.createDynamicsCompressor();output.connect(ctx.destination);
        engine.current={ctx,output};
      }
      const {ctx,output}=engine.current;
      await ctx.resume();
      for(const l of count?cue.layers.filter(l=>l.enabled):[current]){
        if(ticket!==generation.current)return;
        const id=soundKey(l);
        if(l.source==='file'&&(!projectId||!game?.entries.some(s=>s.kind==='Audio'&&s.path===l.path)))
          throw Error('Source missing in this project. Choose another sound.');
        if(cache.current.has(id))continue;
        let buffer:AudioBuffer;
        if(l.source==='file'){
          const raw=await call<ArrayBuffer>('read_asset',{projectId,path:l.path});
          if(ticket!==generation.current)return;
          buffer=await ctx.decodeAudioData(raw);
        }else buffer=synth(ctx.createBuffer(1,ctx.sampleRate,ctx.sampleRate),l.source==='bell');
        if(ticket!==generation.current)return;
        if(buffer.duration<.001||buffer.duration>3600)throw Error('Choose a clip between 1 ms and 1 hour.');
        cache.current.set(id,buffer);
      }
      if(ticket!==generation.current)return;
      display(cache.current.get(key));
      let hits=0;
      const start=ctx.currentTime;
      function fire(){
        if(ticket!==generation.current)return;
        try{
          pool.current.trigger(ctx,output,cue,cache.current);
          hits++;
          show({active:pool.current.count,hits});
          if(hits<count)timer.current=window.setTimeout(fire,Math.max(0,hits*cue.spacingMs-(ctx.currentTime-start)*1000));
        }catch(e){reset();fail(String(e))}
      }
      if(count)fire();
    }catch(e){if(ticket===generation.current){reset();fail(String(e))}}
    finally{if(ticket===generation.current)loading(false)}
  }
  const wave=source&&cache.current.get(key)===source?source:preview;
  return <>
    <div className="event-row">
      <h3>{current.source==='file'?current.path.split('/').pop():current.source==='bell'?'Bell':'Drum'}</h3>
      <output aria-live="off">{status.active} / {cue.voices} voices · {status.hits} triggers</output>
    </div>
    {wave?<Waveform buffer={wave} layer={current} update={update}/>:
      <div className="event-screen"><button disabled={busy} className="deck-btn" onClick={()=>void run(0)}>{busy?'Loading…':'Load waveform'}</button></div>}
    {error&&<p role="alert">{error}</p>}
    <div className="event-transport">
      <button className="launch" disabled={busy} onClick={()=>void run(1)}>Trigger</button>
      <button className="deck-btn" disabled={busy} onClick={()=>void run(10)}>{status.hits?'Retry 10 hits':'Play 10 hits'}</button>
      <button className="deck-btn" onClick={reset}>Pause & silence</button>
    </div>
  </>;
}
