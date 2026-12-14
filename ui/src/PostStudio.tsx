import {useEffect, useRef, useState, type CSSProperties} from 'react';
import {CopyText} from './CopyText';
import {Icon,ICONS} from './kit';
import {looks,parsePost,sections,serializePost,type Look} from './postStudioData';
import {createPostRenderer} from './postStudioRender';
import {renderSample} from './postStudioScene';
import './postStudio.css';

type Props={storageKey:string; initial?:string; onSavePiece:(name:string,content:string)=>void};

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

export function PostStudio({storageKey,initial,onSavePiece}:Props){
  const key='post-studio:'+storageKey;
  const [start]=useState(()=>openDraft(key,initial));
  const [look,setLook]=useState(start.look);
  const [warning,setWarning]=useState(start.warning);
  const [previewError,setPreviewError]=useState('');
  const [compare,setCompare]=useState(false);
  const [divider,setDivider]=useState(48);
  const [source,setSource]=useState<{name:string;image:HTMLCanvasElement}|null>(null);
  const [imageError,setImageError]=useState('');
  const [ready,setReady]=useState(false);
  const [storageIssue,setStorageIssue]=useState(false);
  const original=useRef<HTMLCanvasElement>(null);
  const imageInput=useRef<HTMLInputElement>(null);
  const host=useRef<HTMLDivElement>(null);
  const thumbs=useRef<HTMLDivElement>(null);
  const renderer=useRef<ReturnType<typeof createPostRenderer>>();
  const request=useRef(0);
  const lastLook=useRef(look);
  lastLook.current=look;
  const preset=looks.find(l=>l.id===look.id)!;
  const serialized=serializePost(look);
  const update=(changes:Partial<Look['values']>)=>setLook(prev=>({...prev,values:{...prev.values,...changes}}));
  const v=look.values;
  const ratio=source?source.image.width/source.image.height:16/9;
  const customized=Object.keys(v).some(k=>v[k as keyof typeof v]!==preset.values[k as keyof typeof v]);

  useEffect(()=>{
    if(warning)return;
    try{
      localStorage.setItem(key,JSON.stringify({initial,text:serialized}));
      setStorageIssue(false);
    }catch{setStorageIssue(true)}
  },[key,initial,serialized,warning]);

  useEffect(()=>{
    const frame=requestAnimationFrame(()=>{
      try{
        const r=renderer.current=createPostRenderer(host.current!);
        const image=original.current!;
        if(source){
          image.width=source.image.width;
          image.height=source.image.height;
          image.getContext('2d')!.drawImage(source.image,0,0);
        }else renderSample(image);
        r.setSource(image,looks,Array.from(thumbs.current!.querySelectorAll('canvas')));
        r.render(lastLook.current);
        setReady(true);
      }catch{
        setPreviewError('Preview unavailable. Enable WebGL 2 and reopen the studio to render the grade.');
      }
    });
    return ()=>{
      cancelAnimationFrame(frame);
      renderer.current?.dispose();
      renderer.current=undefined;
      setReady(false);
    };
  },[source]);
  useEffect(()=>{
    const frame=requestAnimationFrame(()=>renderer.current?.render(look));
    return ()=>cancelAnimationFrame(frame);
  },[look]);
  useEffect(()=>()=>{request.current++},[]);

  async function openImage(file:File){
    const ticket=++request.current;
    setImageError('');
    if(!/^image\/(png|jpeg|webp)$/.test(file.type)||file.size>25*1024*1024){
      setImageError('Choose a PNG, JPEG or WebP up to 25 MB.');
      return;
    }
    try{
      const bitmap=await createImageBitmap(file);
      try{
        if(ticket!==request.current)return;
        const image=document.createElement('canvas');
        const scale=Math.min(1,2048/Math.max(bitmap.width,bitmap.height));
        image.width=Math.max(1,Math.round(bitmap.width*scale));
        image.height=Math.max(1,Math.round(bitmap.height*scale));
        const ctx=image.getContext('2d')!;
        ctx.fillStyle='#10101c';
        ctx.fillRect(0,0,image.width,image.height);
        ctx.drawImage(bitmap,0,0,image.width,image.height);
        setPreviewError('');
        setSource({name:file.name,image});
      }finally{bitmap.close()}
    }catch{if(ticket===request.current)setImageError('Could not open this image. Try another screenshot.')}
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
        onDrop={e=>{e.preventDefault();const file=e.dataTransfer.files[0];if(file)void openImage(file)}}>
        <div className="post-tools">
          <input type="file" hidden ref={imageInput} accept="image/png,image/jpeg,image/webp" onChange={e=>{
            const file=e.target.files?.[0];
            e.target.value='';
            if(file)void openImage(file);
          }}/>
          <button className="deck-btn" title="Preview a local screenshot. Only the settings are saved." onClick={()=>imageInput.current?.click()}>
            <Icon d="M3 4h18v16H3zM3 16l5-5 4 4 4-6 5 7M9 8h.1"/>Open image
          </button>
          <span title={source?.name}>{source?.name||'Sunset gate'}</span>
          {source?<button className="iconbtn" title="Return to sample" aria-label="Return to sample" onClick={()=>{
            request.current++;setImageError('');setPreviewError('');setSource(null);
          }}><Icon d={ICONS.x}/></button>:<small>Sample scene</small>}
          <button className="deck-btn post-compare" aria-pressed={compare} disabled={!ready} onClick={()=>setCompare(!compare)}>
            <Icon d="M12 2v20M9 5H3v14h6M15 5h6v14h-6"/>Compare
          </button>
        </div>
        {imageError&&<div className="post-alert" role="alert">{imageError}</div>}
        <div className="post-view">
          <div className="post-frame" style={{'--ratio':ratio,'--cut':divider+'%'} as CSSProperties}>
            <canvas ref={original} className="post-original" aria-label="Original image"/>
            <div className="post-preview" ref={host} style={compare?{clipPath:'inset(0 0 0 var(--cut))'}:undefined}/>
            {ready&&compare&&<>
              <span className="post-before">Before</span><span className="post-after">After</span>
              <i className="post-handle" aria-hidden><Icon d="M9 8l-4 4 4 4M15 8l4 4-4 4"/></i>
              <input className="post-divider" type="range" min="0" max="100" value={divider}
                aria-label="Comparison divider" onChange={e=>setDivider(Number(e.target.value))}/>
            </>}
          </div>
          {!ready&&<p role="status">{previewError||'Rendering preview…'}</p>}
        </div>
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
