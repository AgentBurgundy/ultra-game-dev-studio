import {useEffect,useMemo,useRef,useState} from 'react';
import * as T from 'three';
import {call,type GameIndex} from '../game';
import {defaults,generate,audit,place,looks,palettes,facade,snap,categories,type Category,type Settings,type Edits,type Place} from './layout';
import {piece,playback,readKit,safeId,type Asset} from './kit';
import {starter,library,loadAsset,release} from './assets';
import Viewport,{type RigStats} from './Viewport';
import {exportWorld} from './export';
import {handoff,type WorldRequest} from './request';
import {blankRoute,erase,quantize,trace,type Ground,type Pen} from './route';
import {drop,historyStep,members,remember,rootKey,spacing,transform,type History,type PlacementGrid} from './placements';
import type {MapTools,PaletteDrag,View} from './mapTools';
import './workshop.css';

const pages=['Layout','Route','Asset kit','Motion','Checks'] as const;
type Page=typeof pages[number];
type Props={project:number;name:string;index:GameIndex|null;request:WorldRequest;close:()=>void;refresh:()=>void;ask:(text:string)=>void};
type State={settings:Settings;edits:Edits;extras:string[];engine:string};
const engines=['Unity','Unreal','Roblox','three.js'];
function restore(key:string,engine:string):State{
  try{
    const data=JSON.parse(localStorage.getItem(key)??'null');
    if(data?.settings?.theme in palettes&&data?.settings?.look in looks&&engines.includes(data.engine))
      return {...data,settings:{...defaults,...data.settings}};
  }catch{}
  return {settings:defaults,edits:{},extras:[],engine:engines.find(e=>engine.toLowerCase().includes(e.toLowerCase()))??'three.js'};
}
function Select({label,value,choices,set}:{label:string;value:string;choices:string[];set:(s:string)=>void}){
  return <label>{label}<select value={value} onChange={e=>set(e.target.value)}>{choices.map(t=><option key={t}>{t}</option>)}</select></label>;
}
function NumberField({label,value,set,min,max,step=1}:{label:string;value:number;set:(v:number)=>void;min:number;max:number;step?:number}){
  return <label>{label}<input type="number" min={min} max={max} step={step} value={value}
    onChange={e=>set(Math.min(max,Math.max(min,Math.round(Number(e.target.value)/step)*step)))}/></label>;
}
const fmt=(s:string)=>s.replace(/_/g,' ');
export default function Workshop({project,name,index,request,close,refresh,ask}:Props){
  const key='ultra-world-v1/'+project;
  const [history,save]=useState<History<State>>(()=>({present:restore(key,index?.profile.engine??''),undo:[],redo:[]}));
  const state=history.present;
  const {settings:s,engine,edits,extras}=state;
  const [page,tab]=useState<Page>(request.source?'Asset kit':'Layout');
  const [starterKit,setStarter]=useState<Asset[]>([]),[custom,setCustom]=useState<Asset[]>([]);
  const [selection,setSelection]=useState<string[]>([]),[choice,choose]=useState('cart_a'),[rig,setRig]=useState('figure_vanguard_light');
  const [placing,arm]=useState(''),[grid,setGrid]=useState<PlacementGrid>('0.5 m'),[paletteSearch,filterPalette]=useState('');
  const [pen,setPen]=useState<Pen>('path'),[cursor,mark]=useState(''),[size,zoneSize]=useState(4);
  const [view,inspect]=useState<View>({walk:false}),[coverage,showCoverage]=useState(true);
  const palette=useRef<PaletteDrag>(),gesture=useRef<{x:number;y:number;drag:boolean}>();
  const [libraryId,setLibrary]=useState('figure_anims_humanoid'),[clip,setClip]=useState('run');
  const [stats,setStats]=useState<RigStats>(),[skeleton,bones]=useState(false),[speed,setSpeed]=useState(4),[pause,setPause]=useState(false);
  const [costs,setCosts]=useState<Record<string,number>>({}),[q,query]=useState(''),[path,pickPath]=useState('');
  const [error,fail]=useState(''),[message,note]=useState(''),[busy,work]=useState('');
  const [saved,result]=useState<{state:State;path:string;custom:Asset[]}>(),[seedReport,tested]=useState('');
  const [socket,setSocket]=useState(''),[prompt,brief]=useState(request.source==='create'?request.prompt??'':'');
  const [category,setCategory]=useState<Category>('Building');
  const file=useRef<HTMLInputElement>(null),folder=useRef<HTMLInputElement>(null);
  const assets=useMemo(()=>new Map([...starterKit,...custom].map(a=>[a.piece.id,a])),[starterKit,custom]);
  const kit=useMemo(()=>new Map([...assets].map(([id,a])=>[id,a.piece])),[assets]);
  const world=useMemo(()=>generate(s,kit,edits),[s,kit,edits]);
  const report=useMemo(()=>audit(world,costs,true),[world,costs]);
  const route=s.route??blankRoute;
  const selected=selection[0]??'';
  const target=world.items.find(p=>p.key===selected);
  const sockets=(target?.kind==='building'?facade:kit.get(target?.id??'')?.sockets??[]).filter(a=>!world.items.some(p=>p.parent===selected&&p.socket===a.name));
  const entry=kit.get(choice);
  const current=stats?.clips.find(c=>c.name===clip)??stats?.clips[0],timing=current&&playback(current,speed);
  const projectFiles=index?.entries.filter(e=>/\.glb$/i.test(e.path)&&!/(^|\/)UltraWorlds\//.test(e.path))??[];
  const filtered=[...assets.values()].filter(a=>(a.piece.id+' '+a.piece.slot+' '+a.source).toLowerCase().includes(q.toLowerCase().trim().replace(/ /g,'_')));
  const rigs=[...kit.values()].filter(p=>p.skeleton&&!p.slot.includes('anim')||custom.some(a=>a.piece===p));
  const worn=s.loadouts?.[rig]??[];
  const gear=[...kit.values()].filter(p=>p.slot==='figure_gear'&&p.skeleton===kit.get(rig)?.skeleton);
  const visible=page==='Motion'?rig:page==='Asset kit'?choice:undefined;
  const complete=saved&&saved.state===state&&saved.custom===custom?saved.path:'';
  const update=(v:Partial<State>)=>{save(h=>remember(h,{...h.present,...v}));tested('');note('')};
  const settings=(v:Partial<Settings>)=>update({settings:{...s,...v}});
  function select(id:string,extend=false){
    setSelection(prev=>!id?[]:!extend?[id]:prev.includes(id)?prev.filter(k=>k!==id):[id,...prev]);
  }
  function undo(dir:'undo'|'redo'){
    save(h=>historyStep(h,dir));select('');mark('');tested('');note('');inspect({walk:false});
  }
  const changeTab=(p:Page)=>{tab(p);arm('');inspect({walk:false});setPause(false);setStats(undefined)};
  async function run(label:string,action:()=>Promise<void>){
    work(label);fail('');note('');
    try{await action()}catch(e){fail(String(e))}finally{work('')}
  }
  async function addOne(blob:Blob,filename:string,all:Asset[]){
    if(!/\.glb$/i.test(filename)||blob.size>32*1024*1024)throw Error('Use an embedded GLB up to 32 MB. For a full kit choose its folder.');
    const id=filename.split(/[\\/]/).pop()!.slice(0,-4).replace(/[^\w-]/g,'_');
    if(!safeId(id))throw Error('Rename the model with a short alphanumeric ID.');
    if(all.some(a=>a.piece.id.toLowerCase()===id.toLowerCase()))throw Error(id+' already exists. Choose another name to keep both.');
    const {model,info}=await loadAsset(blob);
    try{
      const size=new T.Box3().setFromObject(model.scene).getSize(new T.Vector3());
      const p=piece(id,{footprint:[size.x,size.z],height:size.y,slot:info.bones.length?'figure':'prop_ground',skeleton:info.bones.length?'custom':''});
      setCustom(await library(project,[{file:blob,piece:p,source:filename}]));
      choose(id);query('');note('Added '+id+' to this project’s kit.');
      if(info.bones.length){setRig(id);setLibrary(id);setClip('');changeTab('Motion')}
      else changeTab('Asset kit');
    }finally{release(model)}
  }
  async function fromPath(path:string,all:Asset[]){
    if(!/\.glb$/i.test(path))throw Error('Select a finished GLB model or an exported kit folder.');
    await addOne(new Blob([await call<ArrayBuffer>('read_asset',{projectId:project,path})]),path,all);
  }
  useEffect(()=>{
    let live=true;
    void run('Opening the asset kit…',async()=>{
      const [built,user]=await Promise.all([starter(),library(project)]);
      if(!live)return;
      setStarter(built);setCustom(user);
      if(request.file)await addOne(request.file,request.file.name,[...built,...user]);
      else if(request.source&&request.source!=='create'&&request.source!=='file')await fromPath(request.source,[...built,...user]);
    });
    return ()=>{live=false};
  },[]);
  useEffect(()=>{
    try{localStorage.setItem(key,JSON.stringify(state))}catch{fail('Local storage is full. Export this layout before closing.')}
  },[key,state]);
  useEffect(()=>{
    const esc=(e:KeyboardEvent)=>{
      if(busy)return;
      if(e.key==='Escape'){
        e.preventDefault();e.stopPropagation();
        if(placing)arm('');
        else if(view.walk)inspect({...view,walk:false});
        else if(page==='Route'&&cursor)mark('');
        else close();
      }else if((e.ctrlKey||e.metaKey)&&['z','y'].includes(e.key.toLowerCase())&&
        !(e.target as HTMLElement).closest('textarea,input,[contenteditable=true]')){
        e.preventDefault();e.stopPropagation();
        undo(e.shiftKey||e.key.toLowerCase()==='y'?'redo':'undo');
      }
    };
    window.addEventListener('keydown',esc,true);
    return ()=>window.removeEventListener('keydown',esc,true);
  },[busy,close,placing,view,page,cursor]);
  async function importFolder(files:File[]){
    const read=await readKit(files.filter(f=>/(\.glb|kit\.json)$/i.test(f.name)).map(file=>({path:file.webkitRelativePath||file.name,file})));
    const ids=new Set([...assets.keys()].map(id=>id.toLowerCase()));
    const add=read.assets.filter(a=>!ids.has(a.piece.id.toLowerCase()));
    if(add.length){setCustom(await library(project,add));choose(add[0].piece.id);query('')}
    note('Added '+add.length+' models · '+(read.assets.length-add.length)+' already in kit · '+read.issues.length+' skipped. '+read.issues.slice(0,2).join(' / '));
  }
  function capture(ids:string[]){
    return Object.fromEntries(members(world.items,ids).map(p=>[p.key,p]));
  }
  function edit(next:Place|null,keys=selection){
    const base=next?.parent?capture([next.parent]):{};
    update({edits:{...edits,...base,...transform(world.items,kit,keys,next)}});
    setSelection(!next?[]:next.parent?[rootKey(world.items,next.parent)]:keys);
  }
  function add(id:string,at:Ground,attach=false){
    const item=kit.get(id);if(!item)return;
    const key='custom_'+Date.now(),anchor=sockets.find(v=>v.name===socket)??sockets[0];
    const next=attach&&target&&anchor?snap(target,anchor,place(item,key,0,0)):drop(world.items,kit,item,key,at,grid);
    const host=next.parent?rootKey(world.items,next.parent):'';
    update({edits:{...edits,...(host?capture([host]):{}),[key]:next}});
    select(host||key);choose(id);
  }
  function draw(at:Ground){
    const p=quantize(at,spacing(grid));
    if(Math.abs(p.x)>=world.half||Math.abs(p.z)>=world.half){note('Keep the route inside the map. Increase the block radius for more space.');return}
    const next=trace(route,pen,cursor,p,size);
    mark(next.cursor);settings({route:next.route});
    if(pen==='spawn'||pen==='objective'||pen==='move')setPen('path');
  }
  const tools:MapTools={mode:page==='Route'||page==='Checks'?page:'Layout',kit,grid,placing,cursor,view,survey:report,coverage,
    selection,select,move:(keys,next)=>edit(next,keys),place:add,draw,palette};
  function toggle(id:string){
    update({extras:extras.includes(id)?extras.filter(x=>x!==id):[...extras,id]});
  }
  function chooseRig(id:string){
    setRig(id);setClip('');setStats(undefined);
    setLibrary(kit.get(id)?.libraries.find(name=>kit.has(name))??id);
  }
  function equip(region:string,id:string){
    const keep=worn.filter(name=>kit.get(name)?.meta.region!==region);
    settings({loadouts:{...s.loadouts,[rig]:id?[...keep,id]:keep}});
  }
  const recent=filtered.slice(0,100);
  const rotate=(change:number)=>settings({turn:(s.turn+change+8)%8});
  const brushes=[...kit.values()].filter(p=>!['figure_anims','figure_gear'].includes(p.slot)&&
    fmt(p.id).toLowerCase().includes(fmt(paletteSearch.trim()).toLowerCase()));
  const point=[...route.points,...route.zones].find(p=>p.id===cursor);
  const pointLabel=(p:typeof route.points[number])=>p.kind==='spawn'?'Spawn':(p.kind==='objective'?'Objective ':'Point ')+p.id.split('_').pop();
  const anchorGroup=members(world.items,selection);
  return <div className="uw-backdrop"><section className="uw-panel" role="dialog" aria-modal="true" aria-label="World Workshop">
    <header><div><small>ULTRA STUDIO　/　{name}</small><h2>World Workshop</h2></div>
      <nav>{pages.map(t=><button key={t} aria-pressed={page===t} onClick={()=>changeTab(t)}>{t}{t==='Checks'&&report.findings.length?' · '+report.findings.length:''}</button>)}</nav>
      <button disabled={!!busy} autoFocus onClick={close} aria-label="Close World Workshop">✕</button>
    </header>
    <div className="uw-main">
      <div className="uw-stage">
        <div className="uw-line"><b>{visible?fmt(visible):s.theme+' · '+s.look}</b>
          <span>{world.camera.elevation}° elevation · {world.camera.ppu} px/unit</span>
          <button onClick={()=>rotate(-1)} aria-label="Rotate left">↶</button>{s.turn*45}°<button onClick={()=>rotate(1)} aria-label="Rotate right">↷</button>
        </div>
        {!visible&&<div className="uw-line uw-toolbar">
          <button title="Ctrl+Z" disabled={!history.undo.length} onClick={()=>undo('undo')}>Undo</button>
          <button title="Ctrl+Shift+Z" disabled={!history.redo.length} onClick={()=>undo('redo')}>Redo</button>
          {page!=='Checks'&&<label>Snap<select value={page==='Route'&&grid==='Sockets'?'Free':grid}
            onChange={e=>setGrid(e.target.value as PlacementGrid)}>{['Free','0.5 m','1 m',...page==='Layout'?['Sockets']:[]].map(g=><option key={g}>{g}</option>)}</select></label>}
          {page==='Layout'&&placing?<button aria-pressed="true" onClick={()=>arm('')}>Placing {fmt(placing)} ×</button>:
            page==='Layout'&&target?<button onClick={()=>edit({...target,turn:(target.turn+1)%8})}>Turn {anchorGroup.length>1?anchorGroup.length+' pieces ':''}45°</button>:
            page==='Route'?<span>{pen==='path'?(point&&'kind' in point?'Draw from '+pointLabel(point):'Start a path'):pen==='reserve'?'Mark a no-build area':pen==='move'?'Move selected point':'Place '+pen}</span>:
            page==='Checks'?<button aria-pressed={view.walk} onClick={()=>inspect({...view,walk:!view.walk})}>{view.walk?'Map view':'Player view'}</button>:null}
        </div>}
        {starterKit.length>0?<Viewport world={world} assets={assets} solo={visible} library={page==='Motion'?libraryId:undefined} clip={page==='Motion'?clip:''}
          pause={pause} skeleton={page==='Motion'&&skeleton} speed={speed} tools={tools}
          onCosts={setCosts} onRig={setStats}/>:<div className="uw-viewport"/>}
        <div className="uw-line"><span>Seed <b>{s.seed}</b></span><span>{world.items.length} placements</span>
          <span>{report.reachable}/{report.goals} reachable · estimate</span><span>{Object.keys(costs).length?report.triangles.toLocaleString()+' triangles':'Geometry pending'}</span></div>
      </div>
      <aside>
        {page==='Layout'&&<>
          <div className="uw-line"><h3>Place assets</h3><button onClick={()=>changeTab('Asset kit')}>Asset kit →</button></div>
          <input type="search" value={paletteSearch} placeholder="Find a piece to place" aria-label="Filter placement palette" onChange={e=>filterPalette(e.target.value)}/>
          <div className="uw-palette">{brushes.map(p=><button key={p.id} aria-pressed={placing===p.id} title={fmt(p.id)+' · '+p.width+' × '+p.depth}
            onPointerDown={e=>{
              if(e.button!==0)return;
              gesture.current={x:e.clientX,y:e.clientY,drag:false};e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={e=>{
              const g=gesture.current;if(!g||!e.currentTarget.hasPointerCapture(e.pointerId))return;
              if(!g.drag&&Math.hypot(e.clientX-g.x,e.clientY-g.y)<5)return;
              g.drag=true;palette.current?.(p.id,e.clientX,e.clientY,false);
            }}
            onPointerCancel={()=>{gesture.current=undefined;palette.current?.('',0,0,false)}}
            onPointerUp={e=>{if(gesture.current?.drag){arm('');palette.current?.(p.id,e.clientX,e.clientY,true)}}}
            onClick={e=>{if(!e.detail||!gesture.current?.drag){choose(p.id);arm(placing===p.id?'':p.id)}gesture.current=undefined}}>
            {fmt(p.id)}</button>)}{!brushes.length&&<small>No matching assets</small>}</div>
          <small>{grid==='Sockets'?'Drop near a teal socket to attach. A drop elsewhere stays free.':'Drag a piece to the map, or click to place copies. Shift-click to group.'}</small>
          {target&&<div className="uw-inspector">
            <b>{fmt(target.id||target.kind)}{anchorGroup.length>1?' · '+anchorGroup.length+' pieces':''}</b>
            <div className="uw-pair">{(['x','y','z'] as const).map(k=><NumberField key={k} label={k.toUpperCase()} min={-100} max={100} step={.25} value={target[k]}
              set={v=>edit({...target,[k]:v})}/>)}
              <button onClick={()=>edit({...target,turn:(target.turn+1)%8})}>Turn 45°</button></div>
            <div className="uw-line"><button onClick={()=>edit({...target,solid:!target.solid})}>{target.solid?'Solid':'Passable'}</button>
              <button onClick={()=>edit({...target,solid:true,kind:target.kind==='jump'?'prop_ground':'jump'})}>{target.kind==='jump'?'Remove jump':'Mark jump'}</button>
              <button onClick={()=>edit(null)}>Remove{selection.length>1?' group':''}</button></div>
            {anchorGroup.some(p=>!(p.key in edits))?<button onClick={()=>edit(target)}>Lock on shuffle</button>:
              <div className="uw-line"><small>Locked on shuffle</small>
                {selection.every(k=>!k.startsWith('custom_'))&&<button onClick={()=>{
                  const next={...edits};for(const p of anchorGroup)delete next[p.key];
                  update({edits:next});select('');
                }}>Restore generated</button>}</div>}
            {!!sockets.length&&<><Select label="Snap to socket" choices={sockets.map(a=>a.name)} value={socket||sockets[0].name} set={setSocket}/>
              <button disabled={!entry} onClick={()=>{arm('');add(choice,target,true)}}>Attach {fmt(choice)}</button></>}
            {anchorGroup.filter(p=>p.parent).map(p=><button key={p.key} onClick={()=>{
              update({edits:{...edits,...capture(selection),[p.key]:{...p,parent:undefined,socket:undefined}}});
              select(p.key);arm('');
            }}>Detach {fmt(p.id)}</button>)}
          </div>}
          <label>Find a placement<select value={target?selected:''} onChange={e=>{arm('');select(e.target.value)}}><option value="">Choose a placement</option>
            {world.items.filter(p=>p.kind!=='floor'&&!p.parent).map(p=><option key={p.key} value={p.key}>{p.key} · {fmt(p.id||p.kind)}</option>)}</select></label>
          <div className="uw-line"><h3>District</h3><button onClick={()=>{settings({seed:Math.floor(Math.random()*2147483647)});select('')}}>Shuffle seed</button></div>
          <div className="uw-pair">
            <NumberField label="Seed" value={s.seed} min={0} max={4294967295} set={seed=>settings({seed})}/>
            <NumberField label="Block radius" value={s.radius} min={1} max={5} set={radius=>settings({radius})}/>
            <Select label="Kit style" choices={Object.keys(palettes)} value={s.theme} set={t=>settings({theme:t as Settings['theme']})}/>
            <Select label="Look" choices={Object.keys(looks)} value={s.look} set={t=>settings({look:t as Settings['look']})}/>
            <Select label="Light" choices={['day','sunset','night']} value={s.time} set={t=>settings({time:t as Settings['time']})}/>
            <Select label="Season" choices={['summer','autumn','winter','spring']} value={s.season} set={t=>settings({season:t as Settings['season']})}/>
            <Select label="Weather" choices={['clear','rain','snow']} value={s.weather} set={t=>settings({weather:t as Settings['weather']})}/>
            <label>Building density<input type="range" min="0" max="1" step=".05" value={s.density} onChange={e=>settings({density:+e.target.value})}/></label>
          </div>
          {Object.entries(s.replacements??{}).map(([kind,id])=>id&&<button key={kind} title="Restore default"
            onClick={()=>settings({replacements:{...s.replacements,[kind]:undefined}})}>{kind} · {fmt(id)}　×</button>)}
          {!!Object.keys(edits).length&&<details><summary>Manual edits stay when shuffling</summary>
            <button onClick={()=>{update({edits:{}});select('')}}>Reset placements to seed</button></details>}
        </>}
        {page==='Route'&&<>
          <h3>Sketch a route</h3>
          <small>Click the map to set spawn and extend the path. End a stroke, then start on an existing point to fork. Connect two points for a shortcut.</small>
          <div className="uw-pair">{([['path','Path'],['objective','Objective'],['spawn','Set spawn'],['reserve','No-build square']] as const).map(([id,label])=>
            <button key={id} aria-pressed={pen===id} onClick={()=>setPen(id)}>{label}</button>)}</div>
          <div className="uw-pair">
            <NumberField label="Path width (m)" min={1} max={8} step={.5} value={route.width} set={width=>settings({route:{...route,width}})}/>
            <NumberField label="Square size (m)" min={1} max={30} value={size} set={zoneSize}/>
          </div>
          <div className="uw-line"><b>{route.points.length} points · {route.edges.length} links</b>
            <button onClick={()=>{mark('');setPen('path')}}>End stroke</button></div>
          <div className="uw-list">{[...route.points,...route.zones].map(p=><button key={p.id} aria-pressed={cursor===p.id}
            onClick={()=>{mark(p.id);setPen('kind' in p?'path':'move')}}>{'kind' in p?pointLabel(p):'No-build '+p.size+' m'} <small>{p.x}, {p.z}</small></button>)}</div>
          {point&&<>
            <div className="uw-line"><button aria-pressed={pen==='move'} onClick={()=>setPen('move')}>Move on map</button>
              <button onClick={()=>{settings({route:erase(route,cursor)});mark('');setPen('path')}}>Remove</button></div>
            {route.edges.filter(e=>e.from===cursor||e.to===cursor).map(e=>{
              const other=route.points.find(p=>p.id===(e.from===cursor?e.to:e.from));
              return <button key={e.from+e.to} onClick={()=>settings({route:{...route,edges:route.edges.filter(a=>a!==e)}})}>Unlink {other&&pointLabel(other)}</button>;
            })}
          </>}
          <small>Teal paths and pink squares stay clear of generated scenery. Manual placements stay put. Lock landmarks in Layout before drawing.</small>
          <button onClick={()=>settings({seed:Math.floor(Math.random()*2147483647)})}>Shuffle surrounding district</button>
          {s.route&&<button onClick={()=>{settings({route:undefined});mark('');setPen('path')}}>Restore town streets</button>}
        </>}
        {page==='Asset kit'&&<>
          <h3>Project kit · {assets.size}</h3>
          <input ref={file} type="file" hidden accept=".glb" onChange={e=>{const f=e.target.files?.[0];if(f)void run('Reading GLB…',()=>addOne(f,f.name,[...assets.values()]));e.target.value=''}}/>
          <input ref={folder} type="file" hidden multiple {...{webkitdirectory:''}} onChange={e=>{const files=Array.from(e.target.files??[]);if(files.length)void run('Checking kit files…',()=>importFolder(files));e.target.value=''}}/>
          <div className="uw-line"><button disabled={!!busy} onClick={()=>file.current?.click()}>Import GLB</button><button disabled={!!busy} onClick={()=>folder.current?.click()}>Import kit folder</button></div>
          <small>Choose a World Kit export folder with kit.json. Imports stay on this device. Existing IDs are kept.</small>
          {!!projectFiles.length&&<div className="uw-line"><select aria-label="Project model" value={path} onChange={e=>pickPath(e.target.value)}>
            <option value="">Project GLBs…</option>{projectFiles.map(e=><option key={e.path}>{e.path}</option>)}</select>
            <button disabled={!path||!!busy} onClick={()=>void run('Reading project…',()=>fromPath(path,[...assets.values()]))}>Add</button></div>}
          <details open={!!request.prompt&&request.source==='create'}><summary>Make a kit with the Director</summary>
            <textarea aria-label="Kit description" placeholder="What should the modular pieces look like?" value={prompt} onChange={e=>brief(e.target.value)}/>
            <button onClick={()=>ask('Create a reusable '+s.theme+' modular asset kit for '+engine+' in Art/WorldKits/Kit'+s.seed+'. Start with separate reference images. Deliver original embedded GLB files and kit.json with a pieces object keyed by filename stem. Use Y up, bottom-center pivots, a 2.5 unit grid, footprint [width,depth], height, slot, layer, matching sockets with name, at and facing, walkable flags and shared materials. Test seams and rotations. Keep existing gameplay untouched.\n'+prompt)}>Draft kit request</button>
          </details>
          <input type="search" placeholder="Filter models or slots" aria-label="Search kit" value={q} onChange={e=>query(e.target.value)}/>
          <div className="uw-list">{recent.map(({piece:p})=><button key={p.id} aria-pressed={choice===p.id} onClick={()=>choose(p.id)}>{fmt(p.id)} <small>{p.slot}</small></button>)}
            {filtered.length>100&&<small>First 100 matches. Refine your search.</small>}{!filtered.length&&<small>No matching pieces.</small>}</div>
          {entry&&<>
            <b>{fmt(choice)}</b><small>{assets.get(choice)?.source} · {entry.width} × {entry.depth} · {entry.sockets.length} sockets</small>
            <div className="uw-line"><button className="uw-primary" onClick={()=>{changeTab('Layout');arm(choice)}}>Place in world</button>
              <button onClick={()=>toggle(choice)}>{extras.includes(choice)?'Included ✓':'Pack as extra'}</button></div>
            <div className="uw-line">
              <Select label="Use across district" value={category} choices={[...categories]} set={v=>setCategory(v as Category)}/>
              <button onClick={()=>{settings({replacements:{...s.replacements,[category]:choice}});changeTab('Layout')}}>Apply to all</button>
            </div>
            <button onClick={()=>{chooseRig(choice);changeTab('Motion')}}>Inspect rig and clips</button>
            <details><summary>Placement metadata</summary><pre>{JSON.stringify(entry.meta,null,2).slice(0,4000)}</pre></details>
            {custom.some(a=>a.piece.id===choice)&&<button disabled={!!busy||world.items.some(p=>p.id===choice)||extras.includes(choice)||Object.values(s.replacements??{}).includes(choice)||Object.values(s.loadouts??{}).flat().includes(choice)}
              onClick={()=>void run('Updating kit…',async()=>{setCustom(await library(project,[],choice));choose('cart_a');chooseRig('figure_vanguard_light')})}>Forget unused model</button>}
          </>}
        </>}
        {page==='Motion'&&<>
          <h3>Rig and animation</h3>
          <Select label="Target rig" choices={[...new Set([rig,...rigs.map(p=>p.id)])]} value={rig} set={chooseRig}/>
          {kit.get(rig)?.slot==='figure_body'&&gear.length>0?<details open><summary>Modular equipment</summary>
            {[...new Set(gear.map(p=>p.meta.region).filter((v):v is string=>typeof v==='string'))].map(region=>{
              const options=gear.filter(p=>p.meta.region===region);
              return <label key={region}>{region}<select value={worn.find(id=>kit.get(id)?.meta.region===region)??''} onChange={e=>equip(region,e.target.value)}>
                <option value="">None</option>{options.map(p=><option key={p.id} value={p.id}>{fmt(p.id)}</option>)}
              </select></label>;
            })}
          </details>:kit.get(rig)?.skeleton==='humanoid'&&<button onClick={()=>chooseRig('figure_vanguard_body')}>Customize a modular character</button>}
          <Select label="Animation source" choices={[...new Set([rig,...kit.get(rig)?.libraries.filter(id=>kit.has(id))??[],...[...kit.values()].filter(p=>p.clips.length||p.skeleton==='custom').map(p=>p.id)])]}
            value={libraryId} set={id=>{setStats(undefined);setLibrary(id);setClip('')}}/>
          {stats&&<>
            <small>{stats.bones.length} joints · {stats.clips.length} clips · {stats.mesh.toLocaleString()} triangles</small>
            {current&&timing&&<>
              <Select label="Clip" choices={stats.clips.map(c=>c.name)} value={current.name} set={setClip}/>
              <div className="uw-line"><button onClick={()=>setPause(!pause)}>{pause?'Play':'Pause'}</button>
                <button onClick={()=>bones(!skeleton)} aria-pressed={skeleton}>Skeleton</button></div>
              {current.speed>0&&<label>Travel speed · {speed} units/s<input type="range" min="0" max="12" step=".25" value={speed} onChange={e=>setSpeed(+e.target.value)}/></label>}
              <b>{timing.rate.toFixed(2)}× · {timing.seconds?.toFixed(2)??'Paused'} s · {current.loop?'Loop':'Once'} · {current.yaw}° yaw</b>
              {timing.events.map(e=><small key={e.name}>{e.name} at {e.time.toFixed(3)} s</small>)}
            </>}
            {stats.issues.map((t,i)=><small className="uw-warn" key={i}>{t}</small>)}
            <details><summary>Joint names</summary><pre>{stats.bones.join('\n')}</pre></details>
            <button onClick={()=>update({extras:[...new Set([...extras,rig,libraryId])]})}>Include rig and clips in export</button>
            <button onClick={()=>{update({extras:[...new Set([...extras,libraryId])]});changeTab('Layout');arm(rig)}}>Place character in world</button>
            <small>Animation metadata travels with the GLBs. Bind native character prefabs or Roblox tracks in the project.</small>
          </>}
        </>}
        {page==='Checks'&&<>
          <h3>Spatial estimates</h3>
          <div className="uw-line">
            <button onClick={()=>inspect({walk:true})}>Walk from spawn</button>
            <button aria-pressed={coverage} onClick={()=>showCoverage(!coverage)}>Coverage</button>
          </div>
          <small>Teal is reachable from spawn. Amber is cut off. Red marks obstacles and blocked jumps. These estimates need in-engine verification.</small>
          {view.finding&&<div className="uw-inspector">
            <b>{view.finding.message}</b>
            {view.finding.blocker&&<small>First obstruction · {view.finding.blocker}</small>}
            {view.finding.key&&<button onClick={()=>{
              const f=view.finding!;select(rootKey(world.items,f.key));changeTab('Layout');
              const p=world.items.find(p=>p.key===f.key);inspect({walk:false,finding:p?{...f,x:p.x,z:p.z}:f});
            }}>{view.finding.blocker?'Move obstruction':'Edit placement'}</button>}
          </div>}
          <div className="uw-pair">
            <NumberField label="Player radius" value={s.clearance} min={.1} max={2} step={.05} set={clearance=>settings({clearance})}/>
            <NumberField label="Max jump gap" value={s.jump} min={0} max={12} step={.25} set={jump=>settings({jump})}/>
          </div>
          <NumberField label="Triangle budget" value={s.budget} min={0} max={1e8} step={1000} set={budget=>settings({budget})}/>
          <b>{report.reachable} / {report.goals} destinations · {report.walkableArea} m² reachable</b>
          <small>0.5 m grid · rectangular bounds · 1 m jump arc between pads in placement order. Select a finding to see it at player height.</small>
          <div className="uw-list">{report.findings.map((f,i)=><button key={i} aria-pressed={f===view.finding}
            onClick={()=>inspect({walk:true,finding:f})}>{f.message} · {f.x}, {f.z}</button>)}
            {!report.findings.length&&<span>No estimated layout conflicts</span>}</div>
          <b>{report.lookout.name} visibility</b>
          <div className="uw-angles">{report.views.map(v=><button key={v.turn} aria-pressed={s.turn===v.turn} title={v.blockedBy.join(', ')||'Clear'} onClick={()=>settings({turn:v.turn})}>{v.turn*45}°{v.blockedBy.length?' ●':''}</button>)}</div>
          <small>● Potential obstruction at player height</small>
          <button onClick={()=>{
            const failures=Array.from({length:32},(_,i)=>audit(generate({...s,seed:(s.seed+i)>>>0},kit,edits))).filter(a=>a.findings.some(f=>f.level==='error'));
            tested(failures.length?failures.length+' seeds with geometry errors · '+failures.slice(0,8).map(a=>a.seed).join(', '):'32 seeds checked · no geometry errors');
          }}>Check 32 consecutive seeds</button>
          {seedReport&&<small>{seedReport}</small>}
        </>}
      </aside>
    </div>
    {(error||message||busy)&&<div className="uw-status" role={error?'alert':'status'}>{error||busy||message}</div>}
    <footer>
      <Select label="Export for" choices={engines} value={engine} set={engine=>update({engine})}/>
      {engine==='Roblox'&&<NumberField label="Studs/unit" value={s.unit} min={.5} max={16} step={.25} set={unit=>settings({unit})}/>}
      <small>{complete||((engine==='Roblox'?'Rojo scene · Parts until models are bound':engine==='Unity'?'C# component · baked static meshes':engine==='Unreal'?'Editor Python · GLB imports and native actors':'Three.js module · original GLBs')+' · '+extras.length+' extras')}</small>
      {complete?<button className="uw-primary" title="Start the Director with the selected AI" onClick={()=>ask(handoff(engine,complete,s.seed))}>Start Director integration →</button>:
        <button className="uw-primary" disabled={!!busy||!starterKit.length} onClick={()=>void run('Preparing the export…',async()=>{
          const path=await exportWorld(project,engine,world,assets,extras,work);
          result({state,custom,path});refresh();note('Saved a new copy · '+report.findings.length+' spatial findings');
        })}>Export world →</button>}
    </footer>
  </section></div>
}
