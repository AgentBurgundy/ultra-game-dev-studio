import {useEffect, useMemo, useRef, useState, type CSSProperties} from 'react';
import {CopyText} from './CopyText';
import {Icon,ICONS} from './kit';
import {looks,parsePost,sections,serializePost,type Look} from './postStudioData';
import {createPostRenderer} from './postStudioRender';
import {renderSample} from './postStudioScene';
import {call,type GameIndex} from './game';
import {frames,frameGroup} from './captures';
import {scopeImage,clipped,decodeCapture,type Capture,type Exposure} from './postScopes';
import './postStudio.css';

type Props={storageKey:string;initial?:string;projectId?:number|null;game?:GameIndex|null;onSavePiece:(name:string,content:string)=>void};

function openDraft(key:string,initial?:string){
  const original=initial===undefined?looks[0]:parsePost(initial);
  if(!original)return {look:looks[0],warning:'This piece has an invalid or unsupported preset. Showing Afterglow.'};
  try{
    const draft=JSON.parse(localStorage.getItem(key)||'null');
    if(draft?.initial===initial&&typeof draft?.text==='string'){
      const look=parsePost(draft.text);
      if(look)return {look};
    }
  }catch{ /* The saved piece is still available even if its local draft was lost. */ }
  return {look:original};
}

const icons={
  grade:'M12 3v18M12 4a8 8 0 1 0 0 16 8 8 0 1 0 0-16M16 6l-4 4M19 9l-7 7M19 15l-4 4',
  bloom:ICONS.spark,
  lens:'M4 12a8 8 0 1 0 16 0 8 8 0 1 0-16 0M8 12a4 4 0 1 0 8 0 4 4 0 1 0-8 0',
};
const label=(n:number,min:number)=>(min<0&&n>0?'+':'')+(min===-2?n.toFixed(2)+' EV':n+'%');

export function PostStudio({storageKey,initial,onSavePiece,projectId,game}:Props){
  const key='post-studio:'+storageKey;
  const [start]=useState(()=>openDraft(key,initial));
  const [look,setLook]=useState(start.look);
  const [warning,setWarning]=useState(start.warning);
  const [previewError,setPreviewError]=useState('');
  const [compare,setCompare]=useState(false);
  const [divider,setDivider]=useState(48);
  const [captures,setCaptures]=useState<Capture[]>([]);
  const [index,setIndex]=useState(0);
  const [overlay,showOverlay]=useState(false);
  const [scope,setScope]=useState<Exposure>();
  type Result=Exposure|'failed';
  const [results,setResults]=useState<Result[]>([]);
  const [ratio,setRatio]=useState(16/9);
  const mask=useRef<HTMLCanvasElement>(null);
  const projectCaptures=useMemo(()=>frames(game??null).reverse().filter(f=>/\.(png|jpe?g|webp)$/i.test(f.path)),[game]);
  const groups=[...new Set(projectCaptures.map(frameGroup))];
  const source=captures[index];
  const [imageError,setImageError]=useState('');
  const [ready,setReady]=useState(false);
  const [storageIssue,setStorageIssue]=useState(false);
  const original=useRef<HTMLCanvasElement>(null);
  const imageInput=useRef<HTMLInputElement>(null);
  const host=useRef<HTMLDivElement>(null);
  const thumbs=useRef<HTMLDivElement>(null);
  const renderer=useRef<ReturnType<typeof createPostRenderer>>();
  const scanner=useRef<ReturnType<typeof createPostRenderer>>();
  const thumbnails=useRef(new Map<Capture,HTMLCanvasElement>());
  const lastLook=useRef(look);
  lastLook.current=look;
  const preset=looks.find(l=>l.id===look.id)!;
  const serialized=serializePost(look);
  const update=(changes:Partial<Look['values']>)=>setLook(prev=>({...prev,values:{...prev.values,...changes}}));
  const v=look.values;
  const statusAt=(i:number)=>i===index&&scope?scope:results[i];
  const flagged=captures.map((_,i)=>i).filter(i=>{
    const result=statusAt(i);
    return result&&result!=='failed'&&clipped(result);
  });
  const customized=Object.keys(v).some(k=>v[k as keyof typeof v]!==preset.values[k as keyof typeof v]);

  useEffect(()=>{
    if(warning)return;
    try{
      localStorage.setItem(key,JSON.stringify({initial,text:serialized}));
      setStorageIssue(false);
    }catch{setStorageIssue(true)}
  },[key,initial,serialized,warning]);

  // Keep one visible context throughout a scrub, plus an offscreen context
  // for the sequence. Never replace the current preview with a scan frame.
  useEffect(()=>()=>{
    renderer.current?.dispose();renderer.current=undefined;
    scanner.current?.dispose();scanner.current=undefined;
  },[]);
  useEffect(()=>{setCaptures([]);setIndex(0)},[projectId]);
  useEffect(()=>{thumbnails.current.clear()},[captures]);
  useEffect(()=>{
    let closed=false;
    setReady(false);setScope(undefined);setPreviewError('');
    const frame=requestAnimationFrame(async()=>{
      try{
        const input=source?await decodeCapture(source):null;
        if(closed)return;
        const image=original.current!;
        if(input){
          image.width=input.width;image.height=input.height;
          image.getContext('2d')!.drawImage(input,0,0);
        }else renderSample(image);
        setRatio(image.width/image.height);
        const r=renderer.current??=createPostRenderer(host.current!);
        r.setSource(image,looks,Array.from(thumbs.current!.querySelectorAll('canvas')));
        r.render(lastLook.current);
        setReady(true);
      }catch(e){
        if(!closed)setPreviewError(source?'Could not open this capture. '+String(e):'Preview unavailable. Enable WebGL 2 and reopen the studio to render the grade.');
      }
    });
    return ()=>{closed=true;cancelAnimationFrame(frame)};
  },[source]);
  useEffect(()=>{
    const r=renderer.current;
    if(!ready||!r)return;
    const frame=requestAnimationFrame(()=>r.render(lastLook.current));
    const stats=window.setTimeout(()=>{
      try{setScope(scopeImage(r.canvas,overlay?mask.current!:undefined))}
      catch{setImageError('Could not read the preview pixels.')}
    },100);
    return ()=>{cancelAnimationFrame(frame);clearTimeout(stats)};
  },[ready,v,overlay]);
  useEffect(()=>{
    let closed=false,frame=0;
    setResults([]);
    if(captures.length<2)return;
    async function next(i:number){
      const capture=captures[i];
      if(!capture||closed)return;
      let result:Result='failed';
      try{
        const image=thumbnails.current.get(capture)??await decodeCapture(capture,384);
        if(closed)return;
        if(thumbnails.current.size<64)thumbnails.current.set(capture,image);
        const r=scanner.current??=createPostRenderer(document.createElement('div'));
        r.setSource(image,[],[]);
        r.render(lastLook.current);
        result=scopeImage(r.canvas);
      }catch{ /* The unreadable frame stays selectable and is never marked safe. */ }
      if(closed)return;
      setResults(old=>[...old,result]);
      frame=requestAnimationFrame(()=>void next(i+1));
    }
    const timer=window.setTimeout(()=>void next(0),250);
    return ()=>{closed=true;cancelAnimationFrame(frame);clearTimeout(timer)};
  },[captures,v]);

  function openImages(files:FileList|null){
    if(!files?.length)return;
    const sorted=Array.from(files).sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}));
    if(sorted.some(file=>!/^image\/(png|jpeg|webp)$/.test(file.type)||file.size>25*1024*1024)){
      setImageError('Choose PNG, JPEG or WebP screenshots up to 25 MB each.');return;
    }
    setImageError('');setIndex(0);
    setCaptures(sorted.map(file=>({name:file.name,load:async()=>file})));
  }

  return <section className="post-studio" data-look={look.id} aria-label="Post-processing studio">
    <header className="post-top">
      <h2><Icon d="M3 6h3m4 0h11M3 12h11m4 0h3M3 18h5m4 0h9M6 4h4v4H6zM14 10h4v4h-4zM8 16h4v4H8z" size={20}/>Post-processing studio</h2>
      <input aria-label="Piece name" className="post-name" maxLength={80} placeholder="Name this look" value={look.name}
        onChange={e=>setLook({...look,name:e.target.value})}/>
      <CopyText value={serialized} label="Copy JSON"/>
      <button className="launch post-save" disabled={!look.name.trim()||!!warning} onClick={()=>onSavePiece(look.name.trim(),serialized)}>
        <Icon d={ICONS.plus}/>Save as piece
      </button>
    </header>
    {warning&&<div role="alert" className="post-alert">{warning}<button className="deck-btn" onClick={()=>setWarning(undefined)}>Start fresh</button></div>}
    {storageIssue&&<div role="alert" className="post-alert">Draft storage is full. Copy the JSON before leaving.</div>}
    <div className="post-layout">
      <div className="post-main" onDragOver={e=>{e.preventDefault()}}
        onDrop={e=>{e.preventDefault();openImages(e.dataTransfer.files)}}>
        <div className="post-tools">
          <input type="file" multiple hidden ref={imageInput} accept="image/png,image/jpeg,image/webp" onChange={e=>{
            openImages(e.target.files);e.target.value='';
          }}/>
          <button className="deck-btn" title="Preview a local screenshot. Only the settings are saved." onClick={()=>imageInput.current?.click()}>
            <Icon d="M3 4h18v16H3zM3 16l5-5 4 4 4-6 5 7M9 8h.1"/>Open images
          </button>
          {!!groups.length&&projectId!=null&&<select value="" aria-label="Open playtest captures" onChange={e=>{
            const group=e.target.value;
            setImageError('');setIndex(0);
            setCaptures(projectCaptures.filter(f=>frameGroup(f)===group).map(f=>({
              name:f.path,load:async()=>new Blob([await call<ArrayBuffer>('read_asset',{projectId,path:f.path})]),
            })));
          }}>
            <option value="" disabled>Playtests</option>
            {groups.map(group=><option key={group}>{group}</option>)}
          </select>}
          <span title={source?.name}>{source?.name||'Sunset gate'}</span>
          {source?<button className="iconbtn" title="Return to sample" aria-label="Return to sample" onClick={()=>{
            setImageError('');setIndex(0);setCaptures([]);
          }}><Icon d={ICONS.x}/></button>:<small>Sample scene</small>}
          <button className="deck-btn post-compare" aria-pressed={compare} disabled={!ready} onClick={()=>setCompare(!compare)}>
            <Icon d="M12 2v20M9 5H3v14h6M15 5h6v14h-6"/>Compare
          </button>
        </div>
        {imageError&&<div className="post-alert" role="alert">{imageError}</div>}
        <div className="post-view">
          <div className="post-frame" style={{'--ratio':ratio,'--cut':divider+'%',visibility:ready?'visible':'hidden'} as CSSProperties}>
            <canvas ref={original} className="post-original" aria-label="Original image"/>
            <div className="post-preview" ref={host} style={compare?{clipPath:'inset(0 0 0 var(--cut))'}:undefined}/>
            <canvas ref={mask} aria-hidden style={{display:overlay&&scope?'block':'none',pointerEvents:'none',clipPath:compare?'inset(0 0 0 var(--cut))':undefined}}/>
            {ready&&compare&&<>
              <span className="post-before">Before</span><span className="post-after">After</span>
              <i className="post-handle" aria-hidden><Icon d="M9 8l-4 4 4 4M15 8l4 4-4 4"/></i>
              <input className="post-divider" type="range" min="0" max="100" value={divider}
                aria-label="Comparison divider" onChange={e=>setDivider(Number(e.target.value))}/>
            </>}
          </div>
          {!ready&&<p role="status">{previewError||'Rendering preview…'}</p>}
        </div>
        {captures.length>1&&<div className="post-sequence">
          <label>Frame {index+1} / {captures.length}
            <input type="range" aria-label="Playtest frame" min={1} max={captures.length} value={index+1} onChange={e=>setIndex(Number(e.target.value)-1)}/>
          </label>
          <button className="deck-btn" title="Jump to the next flagged frame. Sequence checks use reduced previews." disabled={!flagged.length}
            onClick={()=>setIndex(flagged.find(i=>i>index)??flagged[0])}>{flagged.length} flagged{results.length<captures.length?' · Scanning…':''}</button>
          {results.includes('failed')&&<button className="deck-btn" onClick={()=>setIndex(results.indexOf('failed'))}>Scan error</button>}
          <div className="post-track">{captures.map((c,i)=>{
            const s=statusAt(i);
            const state=!s?'Pending':s==='failed'?'Unavailable':clipped(s)?'Clipped':'OK';
            return <button key={i} title={c.name+' · '+state} aria-label={'Frame '+(i+1)+' · '+state} data-status={state}
              aria-pressed={i===index} onClick={()=>setIndex(i)}/>;
          })}</div>
        </div>}
        <div className="post-presets">
          <div className="post-label"><strong>Presets</strong>
            {customized&&<small>Modified</small>}
            <label>Mix<input type="range" aria-label="Mix" min={0} max={100} value={v.mix}
              style={{'--pos':v.mix+'%'} as CSSProperties} onChange={e=>update({mix:Number(e.target.value)})}/>
              <output>{v.mix}%</output></label>
          </div>
          <div className="post-strip" ref={thumbs}>
            {looks.map(item=><button className="post-look" data-look={item.id} key={item.id} aria-pressed={preset===item}
              onClick={()=>setLook({...item,name:look.name===preset.name?item.name:look.name})}>
              <canvas aria-hidden/>
              <span>{item.name}</span>
            </button>)}
          </div>
        </div>
      </div>
      <div className="post-controls">
        <div className="post-scope">
          <div className="post-label"><strong>Luminance</strong>
            <button className="post-reset" aria-pressed={overlay} onClick={()=>showOverlay(!overlay)}>{overlay?'Hide clipping':'Show clipping'}</button>
          </div>
          <svg viewBox="0 0 256 40" preserveAspectRatio="none" role="img" aria-label="Graded luminance histogram">
            {scope?.bins.map((n,i)=>{
              const h=Math.sqrt(n/Math.max(...scope.bins,1))*39;
              return <rect key={i} x={i*4} y={40-h} width={3.6} height={h}/>;
            })}
          </svg>
          <div title="A frame is flagged when at least 1% of graded pixels have luminance ≤ 2 or ≥ 253 on a scale of 0–255.">
            <span>Shadows {scope?(scope.low*100).toFixed(1)+'%':'—'}</span>
            <span>Highlights {scope?(scope.high*100).toFixed(1)+'%':'—'}</span>
          </div>
        </div>
        <div className="post-label"><strong>Adjustments</strong>
          <button className="post-reset" disabled={!customized} title="Restore this preset" onClick={()=>setLook({...look,values:preset.values})}>
            <Icon d={ICONS.refresh} size={14}/>Reset
          </button>
        </div>
        {sections.map(({id,title,sliders})=><section key={id} className="post-effect" data-effect={id}>
          <h3><Icon d={icons[id]} size={16}/>{title}
            <button role="switch" aria-label={title} aria-checked={v[id]} onClick={()=>update({[id]:!v[id]})}/>
          </h3>
          {sliders.map(([key,labelText,min,max,step])=><label className="post-slider" key={key}
            title="Double-click to restore the preset value" onDoubleClick={()=>update({[key]:preset.values[key]})}>
            {labelText}<output>{label(v[key],min)}</output>
            <input type="range" aria-label={labelText} min={min} max={max} step={step} value={v[key]} disabled={!v[id]}
              style={{'--pos':(v[key]-min)/(max-min)*100+'%'} as CSSProperties}
              onChange={e=>update({[key]:Number(e.target.value)})}/>
          </label>)}
        </section>)}
      </div>
    </div>
  </section>;
}
