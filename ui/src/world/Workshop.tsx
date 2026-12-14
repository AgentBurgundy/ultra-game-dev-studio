import {useEffect,useMemo,useRef,useState} from 'react';
import * as T from 'three';
import {call,type GameIndex} from '../game';
import {defaults,generate,audit,place,looks,palettes,facade,snap,categories,type Category,type Settings,type Edits,type Place} from './layout';
import {piece,playback,readKit,safeId,type Asset} from './kit';
import {starter,library,loadAsset,release} from './assets';
import Viewport,{type RigStats} from './Viewport';
import {exportWorld} from './export';
import {handoff,type WorldRequest} from './request';
import './workshop.css';

const pages=['Layout','Asset kit','Motion','Checks'] as const;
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
  const [state,save]=useState(()=>restore(key,index?.profile.engine??''));
  const {settings:s,engine,edits,extras}=state;
  const [page,tab]=useState<Page>(request.source?'Asset kit':'Layout');
  const [starterKit,setStarter]=useState<Asset[]>([]),[custom,setCustom]=useState<Asset[]>([]);
  const [selected,select]=useState(''),[choice,choose]=useState('cart_a'),[rig,setRig]=useState('figure_vanguard_light');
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
  const report=useMemo(()=>audit(world,costs),[world,costs]);
  const target=world.items.find(p=>p.key===selected);
  const sockets=target?.kind==='building'?facade:kit.get(target?.id??'')?.sockets??[];
  const entry=kit.get(choice);
  const current=stats?.clips.find(c=>c.name===clip)??stats?.clips[0],timing=current&&playback(current,speed);
  const projectFiles=index?.entries.filter(e=>/\.glb$/i.test(e.path)&&!/(^|\/)UltraWorlds\//.test(e.path))??[];
  const filtered=[...assets.values()].filter(a=>(a.piece.id+' '+a.piece.slot+' '+a.source).toLowerCase().includes(q.toLowerCase().trim().replace(/ /g,'_')));
  const rigs=[...kit.values()].filter(p=>p.skeleton&&!p.slot.includes('anim')||custom.some(a=>a.piece===p));
  const worn=s.loadouts?.[rig]??[];
  const gear=[...kit.values()].filter(p=>p.slot==='figure_gear'&&p.skeleton===kit.get(rig)?.skeleton);
  const visible=page==='Motion'?rig:page==='Asset kit'?choice:undefined;
  const complete=saved&&saved.state===state&&saved.custom===custom?saved.path:'';
  const update=(v:Partial<State>)=>{save(prev=>({...prev,...v}));tested('');note('')};
  const settings=(v:Partial<Settings>)=>update({settings:{...s,...v}});
  const changeTab=(p:Page)=>{tab(p);setPause(false);setStats(undefined)};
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
    const esc=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!busy){e.preventDefault();e.stopPropagation();close()}};
    window.addEventListener('keydown',esc,true);
    return ()=>window.removeEventListener('keydown',esc,true);
  },[busy,close]);
  async function importFolder(files:File[]){
    const read=await readKit(files.filter(f=>/(\.glb|kit\.json)$/i.test(f.name)).map(file=>({path:file.webkitRelativePath||file.name,file})));
    const ids=new Set([...assets.keys()].map(id=>id.toLowerCase()));
    const add=read.assets.filter(a=>!ids.has(a.piece.id.toLowerCase()));
    if(add.length){setCustom(await library(project,add));choose(add[0].piece.id);query('')}
    note('Added '+add.length+' models · '+(read.assets.length-add.length)+' already in kit · '+read.issues.length+' skipped. '+read.issues.slice(0,2).join(' / '));
  }
  function edit(next:Place|null){
    const changes:Edits={...edits,[selected]:next};
    for(const child of world.items.filter(p=>p.parent===selected)){
      const anchor=sockets.find(a=>a.name===child.socket);
      changes[child.key]=!next?null:anchor?snap(next,anchor,child):{...child,x:next.x,y:next.y,z:next.z,turn:next.turn};
    }
    update({edits:changes});if(!next)select('');
  }
  function add(snapToHost=false){
    if(!entry)return;
    const key='custom_'+Date.now(),p=place(entry,key,0,5);
    const anchor=sockets.find(v=>v.name===socket)??sockets[0];
    const next=snapToHost&&target&&anchor?snap(target,anchor,p):p;
    update({edits:{...edits,[key]:next}});select(key);changeTab('Layout');
  }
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
        {starterKit.length>0?<Viewport world={world} assets={assets} solo={visible} library={page==='Motion'?libraryId:undefined} clip={page==='Motion'?clip:''}
          pause={pause} skeleton={page==='Motion'&&skeleton} speed={speed} selected={selected} onSelect={id=>{select(id);if(id)changeTab('Layout')}}
          onCosts={setCosts} onRig={setStats}/>:<div className="uw-viewport"/>}
        <div className="uw-line"><span>Seed <b>{s.seed}</b></span><span>{world.items.length} placements</span>
          <span>{report.reachable}/{report.goals} routes</span><span>{Object.keys(costs).length?report.triangles.toLocaleString()+' triangles':'Geometry pending'}</span></div>
      </div>
      <aside>
        {page==='Layout'&&<>
          <div className="uw-line"><h3>District</h3><button onClick={()=>settings({seed:Math.floor(Math.random()*2147483647)})}>Shuffle seed</button></div>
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
          <h3>Placement</h3>
          <label>Pick in the scene or choose an object<select value={selected} onChange={e=>select(e.target.value)}><option value="">Choose a placement</option>
            {world.items.filter(p=>p.kind!=='floor').map(p=><option key={p.key} value={p.key}>{p.key} · {fmt(p.id||p.kind)}</option>)}</select></label>
          {target&&<>
            <div className="uw-pair">{(['x','y','z'] as const).map(k=><NumberField key={k} label={k.toUpperCase()} min={-100} max={100} step={.25} value={target[k]}
              set={v=>edit({...target,[k]:v,parent:undefined,socket:undefined})}/>)}
              <button onClick={()=>edit({...target,turn:(target.turn+1)%8})}>Turn 45°</button></div>
            <div className="uw-line"><button onClick={()=>edit({...target,solid:!target.solid})}>{target.solid?'Solid':'Passable'}</button>
              <button onClick={()=>edit({...target,solid:true,kind:target.kind==='jump'?'prop_ground':'jump'})}>{target.kind==='jump'?'Remove jump':'Mark jump'}</button>
              <button onClick={()=>edit(null)}>Remove</button></div>
            {!!sockets.length&&<><Select label="Snap to socket" choices={sockets.map(a=>a.name)} value={socket||sockets[0].name} set={setSocket}/>
              <button onClick={()=>add(true)}>Attach {fmt(choice)}</button></>}
          </>}
          <button onClick={()=>changeTab('Asset kit')}>Browse {assets.size} kit pieces</button>
          {!!Object.keys(edits).length&&<details><summary>Manual edits stay when shuffling</summary>
            <button onClick={()=>{update({edits:{}});select('')}}>Reset placements to seed</button></details>}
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
            <div className="uw-line"><button className="uw-primary" onClick={()=>add()}>Place in world</button>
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
            <button onClick={()=>{const p=place(kit.get(rig)!,'actor_'+Date.now(),0,5);update({edits:{...edits,[p.key]:p},extras:[...new Set([...extras,libraryId])]});select(p.key);changeTab('Layout')}}>Place character in world</button>
            <small>Animation metadata travels with the GLBs. Bind native character prefabs or Roblox tracks in the project.</small>
          </>}
        </>}
        {page==='Checks'&&<>
          <h3>Spatial checks</h3>
          <div className="uw-pair">
            <NumberField label="Player radius" value={s.clearance} min={.1} max={2} step={.05} set={clearance=>settings({clearance})}/>
            <NumberField label="Max jump gap" value={s.jump} min={0} max={12} step={.25} set={jump=>settings({jump})}/>
          </div>
          <NumberField label="Triangle budget" value={s.budget} min={0} max={1e8} step={1000} set={budget=>settings({budget})}/>
          <b>{report.reachable} / {report.goals} destinations · {report.walkableArea} m² reachable</b>
          <small>Half-unit ground grid and rectangular bounds. Jump markers are tested in placement order. Confirm in-engine.</small>
          <div className="uw-list">{report.findings.map((f,i)=><button key={i} onClick={()=>{select(f.key);changeTab('Layout')}}>{f.message} · {f.x}, {f.z}</button>)}
            {!report.findings.length&&<span>No estimated layout conflicts</span>}</div>
          <b>Square visibility</b>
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
