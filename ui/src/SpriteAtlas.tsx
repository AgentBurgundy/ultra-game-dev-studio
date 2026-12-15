import {useEffect,useMemo,useRef,useState,type PointerEvent} from 'react';
import {call} from './game';
import {gridFrames,previewBounds,placedFrame,readAtlas,validateAtlas,type Sheet,type Cell} from './atlasData';
import './sprite-atlas.css';

type Props={projectId:number;path:string;data:ArrayBuffer};
export function SpriteAtlas({projectId,path,data}:Props){
  const [image,load]=useState<HTMLImageElement>();
  const [error,fail]=useState(false);
  useEffect(()=>{
    const img=new Image(),url=URL.createObjectURL(new Blob([data]));
    img.onload=()=>load(img);img.onerror=()=>fail(true);img.src=url;
    return ()=>{img.onload=null;img.onerror=null;URL.revokeObjectURL(url)};
  },[data]);
  if(error)return <p role="alert">Unable to decode this image.</p>;
  if(!image)return <p>Reading sheet…</p>;
  return <AtlasEditor key={projectId+'-'+path} image={image} projectId={projectId} path={path}/>;
}

type Saved={at:number;data:Sheet};
function history(key:string,path:string,width:number,height:number){
  const raw=localStorage.getItem(key);
  if(!raw)return [];
  const records:Saved[]=JSON.parse(raw);
  if(!Array.isArray(records))throw Error('Invalid atlas history.');
  for(const v of records){
    if(!Number.isSafeInteger(v?.at))throw Error('Invalid atlas version.');
    validateAtlas(v.data,path,width,height);
  }
  return records;
}
type Numeric={title:string;value:number;max:number;min?:number;change:(n:number)=>void};
function Numeric({title,value,max,min=0,change}:Numeric){
  const [typing,set]=useState<string>();
  return <label>{title}<input type="number" min={min} max={max} step={1} value={typing??value}
    onFocus={e=>e.target.select()} onChange={e=>set(e.target.value)}
    onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();if(e.key==='Escape')set(undefined)}}
    onBlur={()=>{if(typing)change(Math.max(min,Math.min(max,Math.round(Number(typing)))));set(undefined)}}/></label>;
}
function AtlasEditor({projectId,path,image}:{projectId:number;path:string;image:HTMLImageElement}){
  const {naturalWidth:width,naturalHeight:height}=image;
  const key='studio-atlas-v1:'+JSON.stringify([projectId,path,width,height]);
  const [versions,keep]=useState(()=>{try{return history(key,path,width,height)}catch{return []}});
  const [sheet,set]=useState<Sheet>(()=>versions[0]?.data??{format:'studio-atlas-v1',image:path,width,height,
    padding:0,gap:0,clips:[{name:'Idle',frames:gridFrames(width,height,1,1,0,0,8)}]});
  const [selected,select]=useState(0),[index,choose]=useState(0);
  const [playing,play]=useState(false),[light,toggle]=useState(false),[onion,skin]=useState(true);
  const [mode,view]=useState<'frame'|'pivot'|'play'>('play');
  const [grid,configure]=useState({cols:1,rows:1,row:-1,fps:8});
  const [error,fail]=useState(''),[notice,notify]=useState(''),[writing,busy]=useState(false);
  const [box,outline]=useState<{x:number;y:number;w:number;h:number}>();
  const start=useRef<{x:number;y:number}>();
  const picker=useRef<HTMLInputElement>(null);
  const clip=sheet.clips[selected],frames=clip.frames,current=frames[index];
  const bounds=useMemo(()=>previewBounds(sheet.clips.flatMap(c=>c.frames)),[sheet.clips]);
  useEffect(()=>{
    if(!playing||frames.length===1)return;
    const timer=window.setTimeout(()=>choose((index+1)%frames.length),current.ms);
    return ()=>window.clearTimeout(timer);
  },[frames,current,index,playing]);
  function edit(data:Sheet,frame=index,clip=selected){
    play(false);select(clip);choose(frame);set(data);notify('');fail('');
  }
  function replace(next:Cell[],i=index){
    edit({...sheet,clips:sheet.clips.map((c,j)=>j===selected?{...c,frames:next}:c)},i);
  }
  function adjust(change:Partial<Cell>){
    const f={...current,...change};
    f.w=Math.min(width-f.x,f.w);f.h=Math.min(height-f.y,f.h);
    f.px=Math.min(f.px,f.w);f.py=Math.min(f.py,f.h);
    replace(frames.map((old,i)=>i===index?f:old));
  }
  function slice(){
    const {cols,rows,row,fps}=grid;
    try{replace(gridFrames(width,height,cols,rows,sheet.padding,sheet.gap,fps,row),0);view('play')}
    catch(e){fail(String(e))}
  }
  function restore(data:Sheet){
    edit(data,0,0);view('play');
  }
  function toJSON(){
    const data=JSON.stringify(validateAtlas(sheet,path,width,height));
    if(new TextEncoder().encode(data).length>256*1024)throw Error('Use fewer frames. The atlas limit is 256 KB.');
    return data;
  }
  function save(){
    try{
      toJSON();
      const items=[{at:Date.now(),data:sheet},...history(key,path,width,height)];
      localStorage.setItem(key,JSON.stringify(items));keep(items);fail('');notify('Version '+items.length+' saved on this device.');
    }catch(e){fail('Could not save a local version. '+String(e))}
  }
  async function write(){
    busy(true);fail('');notify('');
    try{
      const relPath=path+'.atlas-'+Date.now()+'.json';
      await call('write_project_file',{projectId,relPath,contents:toJSON(),overwrite:false});
      notify('Exported '+relPath);
    }catch(e){fail(String(e))}finally{busy(false)}
  }
  function point(e:PointerEvent<SVGSVGElement>){
    const r=e.currentTarget.getBoundingClientRect();
    return {x:Math.max(0,Math.min(width-1,Math.floor((e.clientX-r.left)*width/r.width))),
      y:Math.max(0,Math.min(height-1,Math.floor((e.clientY-r.top)*height/r.height)))};
  }
  function rect(e:PointerEvent<SVGSVGElement>){
    const a=start.current!,b=point(e);
    return {x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),w:Math.abs(a.x-b.x)+1,h:Math.abs(a.y-b.y)+1};
  }
  return <div className="sprite-atlas">
    <div className="atlas-top">
      <b>{width} × {height}</b>
      <select aria-label="Local atlas versions" value="" disabled={!versions.length} onChange={e=>restore(versions[Number(e.target.value)].data)}>
        <option disabled value="">Versions ({versions.length})</option>
        {versions.map((v,i)=><option key={i} value={i}>v{versions.length-i} · {new Date(v.at).toLocaleString()}</option>)}
      </select>
      <button className="deck-btn" onClick={save}>Save version</button>
      <input type="file" hidden ref={picker} accept=".json" onChange={async e=>{
        const file=e.target.files?.[0];e.target.value='';
        if(file)try{
          if(file.size>256*1024)throw Error('Choose an atlas file under 256 KB.');
          restore(readAtlas(await file.text(),path,width,height));notify('Imported '+file.name);
        }catch(err){fail('Could not import. '+String(err))}
      }}/>
      <button className="deck-btn" onClick={()=>picker.current?.click()}>Import JSON</button>
      <button className="deck-btn" disabled={writing} title="Write a new JSON file beside the sheet" onClick={()=>void write()}>Export JSON</button>
    </div>
    {(error||notice)&&<div className="atlas-status" role={error?'alert':'status'}>{error||notice}</div>}
    <div className="atlas-body">
      <div className="atlas-stage">
        <div className="atlas-row">
          {(['play','frame','pivot'] as const).map((tool,i)=><button key={tool} className="deck-btn" aria-pressed={mode===tool}
            onClick={()=>{view(tool);play(false);outline(undefined);start.current=undefined}}>
            {['Preview','Draw frame','Set pivot'][i]}</button>)}
        </div>
        <div className="atlas-screen" data-light={light}>
          {mode==='play'?<Playback image={image} frames={frames} bounds={bounds} index={index} onion={onion}/>:
          <div className="atlas-source" style={{aspectRatio:width+'/'+height,width:'min(100cqw,'+(100*width/height)+'cqh)'}}>
            <img src={image.src} alt="" draggable={false}/>
            <svg viewBox={'0 0 '+width+' '+height} preserveAspectRatio="none" aria-label="Source sheet"
              onPointerDown={e=>{
                if(!e.isPrimary||e.button!==0)return;
                const p=point(e);
                if(mode==='pivot'){
                  const px=p.x-current.x,py=p.y-current.y;
                  if(px>=0&&py>=0&&px<=current.w&&py<=current.h)adjust({px,py});
                  else fail('Choose a pivot inside the selected frame.');
                  return;
                }
                e.currentTarget.setPointerCapture(e.pointerId);start.current=p;outline(rect(e));
              }}
              onPointerMove={e=>{if(start.current&&e.isPrimary)outline(rect(e))}}
              onPointerCancel={()=>{outline(undefined);start.current=undefined}}
              onPointerUp={e=>{
                if(!start.current||!e.isPrimary)return;
                const r=rect(e);outline(undefined);start.current=undefined;
                adjust({...r,px:Math.floor(r.w/2),py:r.h});
              }}>
              {frames.map((f,i)=><rect key={i} x={f.x} y={f.y} width={f.w} height={f.h} fill="none"
                stroke={i===index?'#7dfbd6':'#bbb3dc88'} strokeWidth={i===index?2:1} vectorEffect="non-scaling-stroke"/>)}
              {box&&<rect x={box.x} y={box.y} width={box.w} height={box.h} stroke="#fff4a5" fill="#ffe38142" vectorEffect="non-scaling-stroke"/>}
            </svg>
            <i className="atlas-cross" style={{left:100*(current.x+current.px)/width+'%',top:100*(current.y+current.py)/height+'%'}}/>
          </div>}
        </div>
        {mode!=='play'&&<small>{mode==='frame'?'Drag across the sheet to replace this frame.':'Click inside the selected rectangle to anchor the frame.'}</small>}
        <div className="atlas-row">
          <button className="deck-btn" disabled={frames.length===1} onClick={()=>{view('play');play(!playing)}}>{playing?'Pause':'Play'}</button>
          <input aria-label="Sprite frame" type="range" min={0} max={frames.length-1} value={index}
            onChange={e=>{play(false);choose(Number(e.target.value))}}/>
          <output aria-live="off">{index+1}/{frames.length}</output>
        </div>
        <div className="atlas-row">
          <button className="deck-btn" aria-pressed={onion} onClick={()=>skin(!onion)}>Onion skin</button>
          <button className="deck-btn" onClick={()=>toggle(!light)}>{light?'Dark backdrop':'Light backdrop'}</button>
        </div>
      </div>
      <aside>
        <div className="atlas-row">
          <select aria-label="Sprite clip" value={selected} onChange={e=>edit(sheet,0,Number(e.target.value))}>
            {sheet.clips.map((c,i)=><option key={i} value={i}>{c.name||'Untitled'}</option>)}
          </select>
          <button className="deck-btn" disabled={sheet.clips.length>=64} onClick={()=>{
            const names=new Set(sheet.clips.map(c=>c.name));let n=sheet.clips.length+1;
            while(names.has('Clip '+n))n++;
            edit({...sheet,clips:[...sheet.clips,{name:'Clip '+n,frames:[current]}]},0,sheet.clips.length);
          }}>+ Clip</button>
        </div>
        <label>Clip name<input type="text" value={clip.name} maxLength={60} onChange={e=>edit({...sheet,
          clips:sheet.clips.map((c,i)=>i===selected?{...c,name:e.target.value}:c)})}/></label>
        <details>
          <summary>Slice a grid</summary>
          <div className="atlas-pair">
            <Numeric title="Columns" min={1} max={64} value={grid.cols} change={cols=>configure({...grid,cols})}/>
            <Numeric title="Rows" min={1} max={64} value={grid.rows} change={rows=>configure({...grid,rows,row:-1})}/>
            <Numeric title="Padding" max={65535} value={sheet.padding} change={padding=>edit({...sheet,padding})}/>
            <Numeric title="Gap" max={65535} value={sheet.gap} change={gap=>edit({...sheet,gap})}/>
            <Numeric title="FPS" min={1} max={120} value={grid.fps} change={fps=>configure({...grid,fps})}/>
            <label>Rows<select aria-label="Sprite animation row" value={grid.row} onChange={e=>configure({...grid,row:Number(e.target.value)})}>
              <option value={-1}>All rows</option>{Array.from({length:grid.rows},(_,i)=><option key={i} value={i}>Row {i+1}</option>)}
            </select></label>
          </div>
          <button className="deck-btn" onClick={slice}>Replace clip with grid</button>
        </details>
        <div className="atlas-row"><b>Frame {index+1}</b>
          <button className="deck-btn" disabled={frames.length>=4096} onClick={()=>replace([...frames.slice(0,index+1),current,...frames.slice(index+1)],index+1)}>+ Frame</button>
        </div>
        <div className="atlas-pair" onFocus={()=>play(false)}>
          {([['X','x',0,width-1],['Y','y',0,height-1],['Width','w',1,width-current.x],['Height','h',1,height-current.y],
            ['Pivot X','px',0,current.w],['Pivot Y','py',0,current.h],['Hold (ms)','ms',1,60000]] as const).map(([title,k,min,max])=>
              <Numeric key={k} title={title} value={current[k]} min={min} max={max} change={n=>adjust({[k]:n})}/>)}
        </div>
        <div className="atlas-row">
          <button className="deck-btn" disabled={frames.length===1} onClick={()=>replace(frames.filter((_,i)=>i!==index),Math.max(0,index-1))}>Remove frame</button>
          <button className="deck-btn" disabled={sheet.clips.length===1}
            onClick={()=>edit({...sheet,clips:sheet.clips.filter((_,i)=>i!==selected)},0,Math.max(0,selected-1))}>Remove clip</button>
        </div>
      </aside>
    </div>
  </div>;
}

function Playback({image,frames,bounds,index,onion}:{
  image:HTMLImageElement;frames:Cell[];bounds:ReturnType<typeof previewBounds>;index:number;onion:boolean;
}){
  const canvas=useRef<HTMLCanvasElement>(null);
  useEffect(()=>{
    const el=canvas.current!,ctx=el.getContext('2d')!;
    const scale=Math.min(1,4096/bounds.width,4096/bounds.height);
    el.width=Math.max(1,Math.round(bounds.width*scale));el.height=Math.max(1,Math.round(bounds.height*scale));
    ctx.imageSmoothingEnabled=false;ctx.scale(scale,scale);
    function draw(frame:Cell,alpha:number){
      const point=placedFrame(frame,bounds);
      ctx.globalAlpha=alpha;
      ctx.drawImage(image,frame.x,frame.y,frame.w,frame.h,point.x,point.y,frame.w,frame.h);
    }
    if(onion&&frames.length>1)draw(frames[(index+frames.length-1)%frames.length],.27);
    draw(frames[index],1);
  },[bounds,image,frames,index,onion]);
  return <div className="atlas-source" style={{aspectRatio:bounds.width+'/'+bounds.height,width:'min(100cqw,'+100*bounds.width/bounds.height+'cqh)'}}>
    <canvas ref={canvas} aria-label="Anchored clip preview"/>
    <i className="atlas-cross" style={{left:100*bounds.left/bounds.width+'%',top:100*bounds.top/bounds.height+'%'}}/>
  </div>;
}
