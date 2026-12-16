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

import {WorldStyle} from './WorldStyle';
import {glyph,pages,pageNames,ToolIcon,WorkshopHelp,WorldMark,type Page} from './WorldTools';
import AssetThumbnail from './AssetThumbnail';
import {Glyph} from '../PixelBrand';
type Props={project:number;name:string;index:GameIndex|null;selectedEngine?:string;request:WorldRequest;close:()=>void;refresh:()=>void;ask:(text:string)=>void|boolean};
type State={settings:Settings;edits:Edits;extras:string[];engine:string;overrideFor?:string};
const engines=['Unity','Unreal','Roblox','three.js'];
function restore(key:string,engine:string):State{
  try{
    const data=JSON.parse(localStorage.getItem(key)??'null');
    if(data?.settings?.theme in palettes&&data?.settings?.look in looks&&engines.includes(data.engine))
      return {...data,settings:{...defaults,...data.settings}};
  }catch{}
  return {settings:{...defaults,look:'Stylized low-poly'},edits:{},extras:[],engine:engines.find(e=>engine.toLowerCase().includes(e.toLowerCase()))??'three.js'};
}
function Select({label,value,choices,set}:{label:string;value:string;choices:string[];set:(s:string)=>void}){
  return <label>{label}<select value={value} onChange={e=>set(e.target.value)}>{choices.map(t=><option key={t}>{t}</option>)}</select></label>;
}
function NumberField({label,value,set,min,max,step=1}:{label:string;value:number;set:(v:number)=>void;min:number;max:number;step?:number}){
  return <label>{label}<input type="number" min={min} max={max} step={step} value={value}
    onChange={e=>set(Math.min(max,Math.max(min,Math.round(Number(e.target.value)/step)*step)))}/></label>;
}
const fmt=(s:string)=>s.replace(/_/g,' ');
const pretty=(s:string)=>fmt(s.replace(/^bench_free_a$/,'bench').replace(/_a(?=_|$)/g,'').replace(/^figure_/,'')).replace(/^./,c=>c.toUpperCase());
export default function Workshop({project,name,index,selectedEngine='Auto',request,close,refresh,ask}:Props){
  const key='ultra-world-v1/'+project;
  const panel=useRef<HTMLElement>(null),side=useRef<HTMLElement>(null);
  const [showGrid,setShowGrid]=useState(false),[help,setHelp]=useState(false),[persisted,localSave]=useState(true);
  const [history,save]=useState<History<State>>(()=>({present:restore(key,index?.profile.engine??''),undo:[],redo:[]}));
  const state=history.present;
  const {settings:s,edits,extras}=state;
  // A game can have a target before it has recognizable engine files. Keep a
  // manual export override only while the game's chosen target stays the same.
  const gameEngine=selectedEngine==='Unity Web'?'Unity':selectedEngine==='Browser'?'three.js':selectedEngine;
  const engine=engines.includes(gameEngine)&&state.overrideFor!==gameEngine?gameEngine:state.engine;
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
    if(id&&page==='Layout')changeTab('Place');
    if(id&&side.current)side.current.scrollTop=0;
    setSelection(prev=>!id?[]:!extend?[id]:prev.includes(id)?prev.filter(k=>k!==id):[id,...prev]);
  }
  function undo(dir:'undo'|'redo'){
    save(h=>historyStep(h,dir));select('');mark('');setPen('path');tested('');note('');inspect({walk:false});
  }
  const changeTab=(p:Page)=>{
    if(p===page)return;
    tab(p);arm('');inspect({walk:false});setPause(false);setStats(undefined);
    if(p!=='Place')setSelection([]);
    mark('');setPen('path');
  };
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
    try{localStorage.setItem(key,JSON.stringify(state));localSave(true)}catch{localSave(false);fail('Local storage is full. Export this layout before closing.')}
  },[key,state]);
  useEffect(()=>{
    const origin=document.activeElement as HTMLElement|null;
    panel.current?.querySelector<HTMLButtonElement>('button[aria-pressed=true]')?.focus({preventScroll:true});
    return ()=>origin?.focus({preventScroll:true});
  },[]);
  useEffect(()=>{
    const esc=(e:KeyboardEvent)=>{
      if(busy||help)return;
      if(e.key==='Escape'){
        e.preventDefault();e.stopPropagation();
        if(placing)arm('');
        else if(view.walk)inspect({...view,walk:false});
        else if(page==='Route'&&(cursor||pen!=='path')){mark('');setPen('path')}
        else if(selection.length)select('');
        else close();
      }else if((e.ctrlKey||e.metaKey)&&['z','y'].includes(e.key.toLowerCase())&&
        !(e.target as HTMLElement).closest('textarea,input,[contenteditable=true]')){
        e.preventDefault();e.stopPropagation();
        undo(e.shiftKey||e.key.toLowerCase()==='y'?'redo':'undo');
      }
    };
    window.addEventListener('keydown',esc,true);
    return ()=>window.removeEventListener('keydown',esc,true);
  },[busy,close,placing,view,page,cursor,pen,selection,help]);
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
    if(Math.abs(p.x)>=world.half||Math.abs(p.z)>=world.half){note('Keep the route inside the map. Increase the map size for more space.');return}
    const next=trace(route,pen,cursor,p,size);
    mark(next.cursor);settings({route:next.route});
    if(pen==='spawn'||pen==='objective'||pen==='move')setPen('path');
  }
  const tools:MapTools={mode:page==='Route'||page==='Checks'?page:page==='Export'?'Overview':'Layout',
    kit,grid:page==='Route'&&grid==='Sockets'?'Free':grid,gridVisible:showGrid,placing,cursor,view,survey:report,coverage,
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
    [fmt(p.id),pretty(p.id),fmt(p.slot)].join(' ').toLowerCase().includes(fmt(paletteSearch.trim()).toLowerCase()));
  const point=[...route.points,...route.zones].find(p=>p.id===cursor);
  const pointLabel=(p:typeof route.points[number])=>p.kind==='spawn'?'Spawn':(p.kind==='objective'?'Objective ':'Point ')+p.id.split('_').pop();
  const anchorGroup=members(world.items,selection);
  const pointTitle=point&&'kind' in point?pointLabel(point):'';
  const routeTip=pen==='move'?'Click a new location for the selection.':
    pen==='reserve'?'Click to keep a square clear of generated scenery.':
    pen==='spawn'?'Click where the player should start.':
    pen==='objective'?'Click the map to set a destination.':
    pointTitle?'Click to extend the path from '+pointTitle+'.':
    route.points.length?'Click an existing point to branch, or start a new path.':'Click the map to set the player’s starting point.';
  const stageHint=page==='Route'?routeTip:view.walk?'WASD to walk · Drag to look · Esc for map':
    placing?'Click to place '+pretty(placing)+' · Esc to stop':
    visible?'Drag to pan · Scroll to zoom · Use the arrows to turn':
    page==='Checks'?(report.findings.length?'Click an issue to inspect it at player height.':'Choose Walk from start to explore the level.'):
    page==='Export'?'Drag to pan · Scroll to zoom':
    target?'Drag to move · Shift-click to select more · Esc to deselect':
    'Click an object to edit · Drag empty space to pan · Scroll to zoom';
  const walk=page==='Checks'&&view.walk;
  const progress:Partial<Record<Page,Page>>={Layout:'Place',Place:'Route',Route:'Checks',Checks:'Export','Asset kit':'Place',Motion:'Place'};
  const next=progress[page];
  const items=world.items.filter(p=>p.kind!=='floor'&&!p.parent);
  const shuffle=()=>{settings({seed:Math.floor(Math.random()*2147483647)});select('')};
  const packDescription=engine==='Roblox'?'A Rojo scene with placeholder parts until you bind models.':
    engine==='Unity'?'A C# component and baked static meshes.':
    engine==='Unreal'?'An editor Python script, GLB models and actor placements.':
    'A three.js module, original GLB models and a layout file.';
  const send=(text:string)=>{
    if(ask(text)===false)fail('The Director is busy or has an open draft. Finish it first. Your layout is saved here.');
  };
  return <div className="uw-backdrop"><section className="uw-panel" role="dialog" aria-modal="true" aria-label="World Workshop"
    ref={panel} onKeyDown={e=>{
      if(e.key!=='Tab'||help)return;
      const focusable=[...e.currentTarget.querySelectorAll<HTMLElement>('button:enabled,input:enabled,textarea:enabled,select:enabled,summary,[tabindex="0"],a[href]')].filter(el=>el.getClientRects().length);
      const first=focusable[0],last=focusable[focusable.length-1];
      if(e.shiftKey?document.activeElement===first:document.activeElement===last){e.preventDefault();(e.shiftKey?last:first)?.focus()}
    }}>
    <header className="uw-head">
      <WorldMark/><div className="uw-title"><h2>World Workshop</h2>
        <p>Design a 3D level, walk through it and export it to your game.</p>
      </div>
      <div className="uw-project"><strong title={name}>{name}</strong><small data-failed={!persisted}>
        {persisted?<><ToolIcon icon="check"/>Draft saved locally</>:'Draft not saved'}</small></div>
      <button className="uw-help" onClick={()=>setHelp(true)}><ToolIcon icon="help"/>How it works</button>
      <button disabled={!!busy} className="uw-close" onClick={close} title="Close (Esc)" aria-label="Close World Workshop"><ToolIcon icon="close"/></button>
    </header>
    <nav className="uw-tabs" aria-label="World tools">{pages.map((p,i)=>
      <button key={p} data-tool={p} aria-pressed={page===p} onClick={()=>changeTab(p)}>
        {i<4?<span className="uw-num">{i+1}</span>:p==='Export'?<ToolIcon icon="export"/>:<Glyph name={glyph(p)} size={16}/>}
        {pageNames[p]}{p==='Checks'&&report.findings.length>0&&<span className="uw-count">{report.findings.length}</span>}
      </button>)}</nav>
    <div className="uw-main">
      <div className="uw-stage">
        <div className="uw-viewport-frame">
          {starterKit.length>0?<Viewport world={world} assets={assets} solo={visible} library={page==='Motion'?libraryId:undefined} clip={page==='Motion'?clip:''}
            pause={pause} skeleton={page==='Motion'&&skeleton} speed={speed} tools={tools}
            onCosts={setCosts} onRig={setStats}/>:<div className="uw-viewport uw-wait">{error?'World preview unavailable':'Opening the starter models…'}</div>}
          <div className="uw-floating">
            {!visible&&page!=='Export'&&!walk&&<div className="uw-tools">
              <button title="Undo (Ctrl+Z)" aria-label="Undo" disabled={!history.undo.length} onClick={()=>undo('undo')}><ToolIcon icon="undo"/></button>
              <button title="Redo (Ctrl+Shift+Z)" aria-label="Redo" disabled={!history.redo.length} onClick={()=>undo('redo')}><ToolIcon icon="redo"/></button>
              {page!=='Checks'&&<>
                <button title="Show placement grid" aria-label="Show placement grid" aria-pressed={showGrid} onClick={()=>setShowGrid(!showGrid)}><ToolIcon icon="grid"/></button>
                {(page==='Place'||page==='Route')&&<label>Snap<select value={page==='Route'&&grid==='Sockets'?'Free':grid}
                  onChange={e=>setGrid(e.target.value as PlacementGrid)}>{['Free','0.5 m','1 m',...page==='Place'?['Sockets']:[]].map(g=><option key={g}>{g}</option>)}</select></label>}
              </>}
            </div>}
            {!walk&&<div className="uw-tools uw-rotate">
              <button onClick={()=>rotate(-1)} title="Rotate left" aria-label="Rotate left"><ToolIcon icon="left"/></button>
              <span>{s.turn*45}°</span>
              <button onClick={()=>rotate(1)} title="Rotate right" aria-label="Rotate right"><ToolIcon icon="right"/></button>
            </div>}
            {walk&&<button className="uw-map-back" onClick={()=>inspect({walk:false})}>Back to map</button>}
          </div>
          <div className="uw-map-info">{visible?<b>{pretty(visible)}</b>:<>
            <b>{walk?'Player view':s.theme}</b>
            <span>{walk?'1.6 m eye height':world.half*2+' × '+world.half*2+' m'}</span>
            {!walk&&<span>{items.length} objects</span>}</>}
          </div>
        </div>
        <footer className="uw-hints"><ToolIcon icon="mouse"/><span aria-live="polite">{stageHint}</span>
          {placing&&<button onClick={()=>arm('')}>Done placing</button>}
        </footer>
      </div>
      <div className="uw-sidebar">
      <aside key={page} ref={side} aria-label={pageNames[page]}>
        {page==='Layout'&&<>
          <WorldStyle settings={s} update={settings} shuffle={shuffle} edited={!!Object.keys(edits).length} reset={()=>{update({edits:{}});select('')}}/>
          <details className="uw-advanced"><summary>Generation details</summary>
            <p>Use the same seed and settings to repeat a layout. Manual edits are kept separately.</p>
            <NumberField label="Layout seed" value={s.seed} min={0} max={4294967295} set={seed=>settings({seed})}/>
            <small>{world.camera.elevation}° elevation · {world.camera.ppu} pixels per unit · {report.triangles.toLocaleString()} triangles</small>
          </details>
          {Object.entries(s.replacements??{}).map(([kind,id])=>id&&<button key={kind} title="Restore default"
            onClick={()=>settings({replacements:{...s.replacements,[kind]:undefined}})}>Restore {kind} · {pretty(id)} ×</button>)}
        </>}
        {page==='Place'&&<>
          {target&&<div className="uw-inspector">
            <div className="uw-line"><b>{pretty(target.id||target.kind)}{anchorGroup.length>1?' · '+anchorGroup.length+' pieces':''}</b>
              <button aria-label="Deselect object" onClick={()=>select('')}><ToolIcon icon="close"/></button></div>
            <div className="uw-pair uw-position">{(['x','y','z'] as const).map(k=><NumberField key={k} label={k.toUpperCase()} min={-100} max={100} step={.25} value={target[k]}
              set={v=>edit({...target,[k]:v})}/>)}
            </div>
            <button onClick={()=>edit({...target,turn:(target.turn+1)%8})}>Turn 45°</button>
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
          <div className="uw-line"><h3>Place objects</h3><button onClick={()=>changeTab('Asset kit')}>Import models</button></div>
          <p>Drag an object onto the map, or choose one and click to place copies. Press Esc when done.</p>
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
            <AssetThumbnail asset={assets.get(p.id)!}/><span>{pretty(p.id)}</span></button>)}{!brushes.length&&<small>No matching assets</small>}</div>
          <small>{grid==='Sockets'?'Drop near a teal socket to attach. A drop elsewhere stays free.':'Shift-click objects on the map to move them together.'}</small>
          <label>Select an object on the map<select value={target?selected:''} onChange={e=>{arm('');select(e.target.value)}}><option value="">Choose an object</option>
            {items.map(p=><option key={p.key} value={p.key}>{pretty(p.id||p.kind)} · {p.x}, {p.z}</option>)}</select></label>
        </>}
        {page==='Route'&&<>
          <div className="uw-intro"><h3>Draw a player route</h3>
            <p>Set a start, extend the path, then choose Objective to mark a destination. Scenery moves aside as you draw.</p></div>
          <div className="uw-route-tip"><Glyph name="loop"/>{routeTip}</div>
          <div className="uw-pair">{([['path','Path'],['objective','Objective'],['spawn','Set start'],['reserve','No-build square']] as const).map(([id,label])=>
            <button key={id} aria-pressed={pen===id} onClick={()=>setPen(id)}>{label}</button>)}</div>
          <div className="uw-pair">
            <NumberField label="Path width (m)" min={1} max={8} step={.5} value={route.width} set={width=>settings({route:{...route,width}})}/>
            {pen==='reserve'&&<NumberField label="Square size (m)" min={1} max={30} value={size} set={zoneSize}/>}
          </div>
          <div className="uw-line"><b>{route.points.length} {route.points.length===1?'point':'points'} · {route.edges.length} {route.edges.length===1?'link':'links'}</b>
            <button onClick={()=>{mark('');setPen('path')}} disabled={!cursor}>End path</button></div>
          <small>End a path and click an existing point to branch from it. Click two existing points to join them.</small>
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
          <small>Teal paths and pink squares stay clear of generated scenery. Manual placements stay put. Lock landmarks under Place objects before drawing.</small>
          <button onClick={shuffle}>Shuffle surrounding scenery</button>
          {s.route&&<button onClick={()=>{settings({route:undefined});mark('');setPen('path')}}>Restore town streets</button>}
        </>}
        {page==='Asset kit'&&<>
          <div className="uw-intro"><h3>Asset kit · {assets.size}</h3>
            <p>Inspect the bundled models or bring your own. Select one to add it to the map.</p></div>
          <input ref={file} type="file" hidden accept=".glb" onChange={e=>{const f=e.target.files?.[0];if(f)void run('Reading GLB…',()=>addOne(f,f.name,[...assets.values()]));e.target.value=''}}/>
          <input ref={folder} type="file" hidden multiple {...{webkitdirectory:''}} onChange={e=>{const files=Array.from(e.target.files??[]);if(files.length)void run('Checking kit files…',()=>importFolder(files));e.target.value=''}}/>
          <div className="uw-line"><button disabled={!!busy} onClick={()=>file.current?.click()}>Import GLB</button><button disabled={!!busy} onClick={()=>folder.current?.click()}>Import kit folder</button></div>
          <small>Choose a World Kit export folder with kit.json. Imports stay on this device. Existing IDs are kept.</small>
          {!!projectFiles.length&&<div className="uw-line"><select aria-label="Project model" value={path} onChange={e=>pickPath(e.target.value)}>
            <option value="">Project GLBs…</option>{projectFiles.map(e=><option key={e.path}>{e.path}</option>)}</select>
            <button disabled={!path||!!busy} onClick={()=>void run('Reading project…',()=>fromPath(path,[...assets.values()]))}>Add</button></div>}
          <details open={!!request.prompt&&request.source==='create'}><summary>Make a kit with the Director</summary>
            <textarea aria-label="Kit description" placeholder="What should the modular pieces look like?" value={prompt} onChange={e=>brief(e.target.value)}/>
            <button onClick={()=>send('Create a reusable '+s.theme+' modular asset kit for '+engine+' in Art/WorldKits/Kit'+s.seed+'. Start with separate reference images. Deliver original embedded GLB files and kit.json with a pieces object keyed by filename stem. Use Y up, bottom-center pivots, a 2.5 unit grid, footprint [width,depth], height, slot, layer, matching sockets with name, at and facing, walkable flags and shared materials. Test seams and rotations. Keep existing gameplay untouched.\n'+prompt)}>Draft kit request</button>
          </details>
          <input type="search" placeholder="Filter models or slots" aria-label="Search kit" value={q} onChange={e=>query(e.target.value)}/>
          <div className="uw-list uw-model-list">{recent.map(({piece:p})=><button key={p.id} aria-pressed={choice===p.id} onClick={()=>choose(p.id)}><AssetThumbnail asset={assets.get(p.id)!}/><span>{pretty(p.id)}</span></button>)}
            {filtered.length>100&&<small>First 100 matches. Refine your search.</small>}{!filtered.length&&<small>No matching pieces.</small>}</div>
          {entry&&<>
            <b>{pretty(choice)}</b><small>{assets.get(choice)?.source} · {entry.width} × {entry.depth} · {entry.sockets.length} sockets</small>
            <div className="uw-line">{!['figure_anims','figure_gear'].includes(entry.slot)&&<button className="uw-primary" onClick={()=>{changeTab('Place');arm(choice)}}>Place in world</button>}
              <button onClick={()=>toggle(choice)}>{extras.includes(choice)?'Included ✓':'Pack as extra'}</button></div>
            {!['figure_anims','figure_gear'].includes(entry.slot)&&<div className="uw-line">
              <Select label="Replace every" value={category} choices={[...categories]} set={v=>setCategory(v as Category)}/>
              <button onClick={()=>{settings({replacements:{...s.replacements,[category]:choice}});changeTab('Layout')}}>Apply to all</button>
            </div>}
            {(entry.skeleton||entry.clips.length>0)&&<button onClick={()=>{
              if(entry.slot==='figure_anims'){setLibrary(choice);setClip('')}
              else if(entry.slot==='figure_gear')chooseRig('figure_vanguard_body');
              else chooseRig(choice);
              changeTab('Motion')
            }}>Inspect rig and clips</button>}
            <details><summary>Placement metadata</summary><pre>{JSON.stringify(entry.meta,null,2).slice(0,4000)}</pre></details>
            {custom.some(a=>a.piece.id===choice)&&<button disabled={!!busy||world.items.some(p=>p.id===choice)||extras.includes(choice)||Object.values(s.replacements??{}).includes(choice)||Object.values(s.loadouts??{}).flat().includes(choice)}
              onClick={()=>void run('Updating kit…',async()=>{setCustom(await library(project,[],choice));choose('cart_a');chooseRig('figure_vanguard_light')})}>Forget unused model</button>}
          </>}
        </>}
        {page==='Motion'&&<>
          <div className="uw-intro"><h3>Preview motion</h3><p>Try a clip on a character, then add it to the map or include it in your export.</p></div>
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
            <button onClick={()=>{update({extras:[...new Set([...extras,libraryId])]});changeTab('Place');arm(rig)}}>Place character in world</button>
            <small>Animation metadata travels with the GLBs. Bind native character prefabs or Roblox tracks in the project.</small>
          </>}
        </>}
        {page==='Checks'&&<>
          <div className="uw-intro"><h3>Test paths</h3><p>Preview the level at player height and check which destinations are reachable. Verify movement again inside the game.</p></div>
          <div className="uw-summary"><strong>{report.reachable} / {report.goals}</strong> destinations reachable<small>Includes doors and markers · {report.walkableArea} m² walkable</small></div>
          <div className="uw-line">
            <button className="uw-primary" onClick={()=>inspect({walk:!view.walk})}>{view.walk?'Back to map':'Walk from start'}</button>
            <button aria-pressed={coverage} onClick={()=>showCoverage(!coverage)}>Coverage</button>
          </div>
          <small>Teal shows reachable ground. Amber is cut off. Red marks obstacles and blocked jumps.</small>
          {view.finding&&<div className="uw-inspector">
            <b>{view.finding.message}</b>
            {view.finding.blocker&&<small>First obstruction · {view.finding.blocker}</small>}
            {view.finding.key&&<button onClick={()=>{
              const f=view.finding!;changeTab('Place');select(rootKey(world.items,f.key));
              const p=world.items.find(p=>p.key===f.key);inspect({walk:false,finding:p?{...f,x:p.x,z:p.z}:f});
            }}>{view.finding.blocker?'Move obstruction':'Edit placement'}</button>}
          </div>}
          <details><summary>Player size and performance</summary><div className="uw-pair">
            <NumberField label="Player radius (m)" value={s.clearance} min={.1} max={2} step={.05} set={clearance=>settings({clearance})}/>
            <NumberField label="Max jump gap" value={s.jump} min={0} max={12} step={.25} set={jump=>settings({jump})}/>
          </div>
          <NumberField label="Triangle budget" value={s.budget} min={0} max={1e8} step={1000} set={budget=>settings({budget})}/>
          </details><h3>Layout issues · {report.findings.length}</h3>
          <small>0.5 m grid · rectangular bounds · 1 m jump arc between pads in placement order. Select a finding to see it at player height.</small>
          <div className="uw-list">{report.findings.map((f,i)=><button key={i} aria-pressed={f===view.finding}
            onClick={()=>inspect({walk:true,finding:f})}>{f.message} · {f.x}, {f.z}</button>)}
            {!report.findings.length&&<span>No estimated layout conflicts</span>}</div>
          <details><summary>{report.lookout.name} visibility and seed tests</summary>
          <div className="uw-angles">{report.views.map(v=><button key={v.turn} aria-pressed={s.turn===v.turn} title={v.blockedBy.join(', ')||'Clear'} onClick={()=>settings({turn:v.turn})}>{v.turn*45}°{v.blockedBy.length?' ●':''}</button>)}</div>
          <small>● Potential obstruction at player height</small>
          <button onClick={()=>{
            const failures=Array.from({length:32},(_,i)=>audit(generate({...s,seed:(s.seed+i)>>>0},kit,edits))).filter(a=>a.findings.some(f=>f.level==='error'));
            tested(failures.length?failures.length+' seeds with geometry errors · '+failures.slice(0,8).map(a=>a.seed).join(', '):'32 seeds checked · no geometry errors');
          }}>Check 32 consecutive seeds</button>
          {seedReport&&<small>{seedReport}</small>}</details>
        </>}
        {page==='Export'&&<>
          <div className="uw-intro"><h3>Export your level</h3>
            <p>Save a new copy in the game folder. Existing levels stay intact.</p></div>
          <Select label="Game engine" choices={engines} value={engine} set={engine=>update({engine,overrideFor:gameEngine})}/>
          {engine==='Roblox'&&<NumberField label="Studs per unit" value={s.unit} min={.5} max={16} step={.25} set={unit=>settings({unit})}/>}
          <div className="uw-export-card">
            <div className="uw-line"><Glyph name="files"/><b>{engine==='Unity'?'Assets/UltraWorlds/':'UltraWorlds/'}</b></div>
            <p>{packDescription}</p>
            <dl>
              <dt>Layout</dt><dd>{s.theme} · {world.half*2} m</dd>
              <dt>Objects</dt><dd>{items.length}</dd>
              <dt>Extra models</dt><dd>{extras.length}</dd>
              <dt>Layout seed</dt><dd>{s.seed}</dd>
            </dl>
          </div>
          <button className="uw-check-link" onClick={()=>changeTab('Checks')}>
            <Glyph name="verify"/>{report.findings.length?report.findings.length+' issues to review':'Review path checks'}<ToolIcon icon="next"/>
          </button>
          {complete?<div className="uw-export-note"><b>Saved to your project</b><code>{complete}</code>
            <p>Start the Director to connect this copy to the player, build the level and run a playtest. This starts AI work with your current provider.</p></div>:
            <div className="uw-intro"><h3>What happens next?</h3>
            <p>Export saves the files locally. Afterward, you can have the Director connect the level to gameplay or import it yourself.</p></div>}
        </>}
      </aside>
      {(error||message||busy)&&<div className="uw-status" role={error?'alert':'status'}>{error||busy||message}</div>}
      <div className="uw-actions">
        {next?<button className="uw-primary" onClick={()=>changeTab(next)}>
          {next==='Export'?'Review export':page==='Asset kit'||page==='Motion'?'Back to objects':pageNames[next]}<ToolIcon icon="next"/>
        </button>:complete?<button className="uw-primary" onClick={()=>send(handoff(engine,complete,s.seed))}><Glyph name="director"/>Start Director integration</button>:
          <button className="uw-primary" disabled={!!busy||!starterKit.length} onClick={()=>void run('Preparing the export…',async()=>{
            const path=await exportWorld(project,engine,world,assets,extras,work);
            result({state,custom,path});refresh();
          })}><ToolIcon icon="export"/>{busy?'Working…':'Export for '+engine}</button>}
      </div>
      </div>
    </div>
    {help&&<WorkshopHelp dismiss={()=>setHelp(false)} visit={changeTab}/>}
  </section></div>
}
