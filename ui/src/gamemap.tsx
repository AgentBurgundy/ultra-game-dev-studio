import {useMemo,useState} from 'react';
import {Portrait} from './pixel';
import {isActive,roleOf,type Job} from './specialists';
import {group,groupNames,colors,onboard,rank,type GameIndex,type Draft,type Check,type Entry,type Route,type Adapter} from './game';

export function GameMap({game,refresh,checks,jobs,go,draft,adapter,configure,locked,projectId}:{
 projectId:number;
 game:GameIndex;refresh:()=>void;checks:Check[];jobs:Job[];go:(page:Route,path?:string)=>void;
 draft:(d:Draft)=>void;adapter?:Adapter|null;configure:(remove:boolean,acp:boolean)=>void;locked:boolean
}){
 const [area,setArea]=useState(-1);
 const [filter,setFilter]=useState('');
 const [path,setPath]=useState('');
 const [acp,setAcp]=useState(false);
 const key='game-map-groups-'+projectId;
 const [corrections,setCorrections]=useState<Map<string,number>>(()=>{
   try{return new Map(JSON.parse(localStorage.getItem(key)??'[]'))}catch{return new Map()}
 });
 const [unsaved,setUnsaved]=useState(false);
 function correct(path:string,value:string){
   const next=new Map(corrections);
   if(value==='')next.delete(path);else next.set(path,Number(value));
   setCorrections(next);setArea(-1);
   try{localStorage.setItem(key,JSON.stringify([...next]));setUnsaved(false)}catch{setUnsaved(true)}
 }
 const entries=game.entries;
 const groups=useMemo(()=>groupNames.map((name,i)=>{
   const files=entries.filter(e=>group(e,corrections)===i);
   const angle=i*Math.PI/4-Math.PI/2;
   return {name,files,x:360+247*Math.cos(angle),y:201+151*Math.sin(angle)};
 }),[entries,corrections]);
 const edges=useMemo(()=>{
   const ids=new Map(entries.map(e=>[e.path,group(e,corrections)]));
   const totals=new Map<number,number>();
   for(const e of entries)for(const ref of e.links){
     const a=group(e,corrections),b=ids.get(ref);
     if(b===undefined||a===b)continue;
     const key=Math.min(a,b)*8+Math.max(a,b);
     totals.set(key,(totals.get(key)??0)+1);
   }
   return [...totals].map(([key,n])=>({a:Math.floor(key/8),b:key%8,n}));
 },[entries,corrections]);
 const matches=(area<0?entries:groups[area].files).filter(e=>e.path.toLowerCase().includes(filter.toLowerCase()));
 const selected=entries.find(e=>e.path===path);
 const roles=['code','netcode','code','interface','world','model-3d','review','review'];
 function open(e:Entry){
   setPath(e.path);
 }
 const pending=jobs.filter(isActive);
 const recommended=rank(game,checks,jobs,corrections);
 return <div className="game-page"><div className="game-width">
   <div className="game-heading"><div><small>{game.profile.engine==='Auto'?'Local project':game.profile.engine} / {entries.length} indexed files</small><h1>Game map</h1></div>
    <button className="deck-btn" onClick={refresh}>Rescan</button>
    <button className="launch" onClick={()=>draft(onboard(game,adapter?'imported':undefined))}>Run import agent</button>
   </div>
   <div className="game-grid">
    <section className="glass mapview"><header><strong>Systems</strong><small>{edges.length} cross-system links</small></header>
     <svg viewBox="0 0 720 404" role="group" aria-label="Systems connected by likely script references">
      <defs><pattern id="dots" width="17" height="17" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1" fill="#313048"/></pattern></defs>
      <rect width="720" height="404" fill="url(#dots)"/>
      {groups.map((g,i)=>g.files.length>0&&<path key={i} d={'M360 201 L'+g.x+' '+g.y} stroke="#5b5578" strokeDasharray="3 6"/>)}
      {edges.map(({a,b,n})=><line key={a*8+b} x1={groups[a].x} x2={groups[b].x} y1={groups[a].y} y2={groups[b].y} stroke={area===a||area===b?'#e5d3ff':'#8472bf'} opacity={area<0||area===a||area===b?.88:.16} strokeWidth={Math.min(6,1+Math.log2(n))}><title>{n} inferred references</title></line>)}
      {[...groups,{name:'All files',files:entries,x:360,y:201}].map((g,k)=>{
        const i=k===8?-1:k,c=colors[i]??'#ccb9ff';
        return <g key={k} transform={'translate('+g.x+' '+g.y+')'} opacity={g.files.length?1:.45} role="button" aria-label={g.name} tabIndex={0} onClick={()=>{setArea(i);setFilter('');setPath('')}} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){setArea(i);setPath('');setFilter('')}}}>
          <rect x="-67" y="-30" width="134" height="60" rx="12" fill={area===i?'#332b52':'#1c1d30'} stroke={area===i?c:'#464261'} strokeWidth={area===i?2:1}/>
          <text y="-4" textAnchor="middle" fill={c} fontSize="16" fontWeight="600">{g.name}</text>
          <text y="17" textAnchor="middle" fill="#d6d3e8" fontSize="14">{g.files.length} files</text>
        </g>
      })}
     </svg>
     <p>Grouped by path and file type. Solid lines estimate references from {game.analysed} scripts. Select a system to filter files.{game.truncated?' Scan limit reached. This inventory is partial.':''}</p>
    </section>
    <section className="glass next-steps"><header><strong>Suggested work</strong><small>By priority</small></header>
     {recommended.map((r,i)=><button key={i} onClick={()=>draft({role:r.role,scope:'',goal:r.title+'. '+r.why})}><Portrait role={r.role} size={31}/><span><b>{r.title}</b><small>{r.why}</small></span></button>)}
     <button className="check-link" onClick={()=>go('verify')}>{checks[0]?checks[0].check+' · '+checks[0].status:'Open playtests'} →</button>
    </section>
   </div>
   {pending.length>0&&<section className="glass"><header><strong>Working now</strong><small>{pending.length} active</small></header>{pending.map(j=><p key={j.id}>#{j.id} · {roleOf(j.spec.role).name} · {j.spec.scope||j.spec.goal.slice(0,60)} · {j.activity}</p>)}</section>}
   <div className="game-grid">
    <section className="glass"><header><strong>{area<0?'All files':groupNames[area]} · {matches.length}</strong><input placeholder="Find a file" value={filter} onChange={e=>setFilter(e.target.value)}/></header>
      <div className="file-stack">{matches.slice(0,250).map(e=><button key={e.path} className={selected===e?'focus':''} onClick={()=>open(e)}><small style={{color:colors[group(e,corrections)]}}>{e.kind}</small><span title={e.path}>{e.path}</span><small>{(e.bytes/1024).toFixed(1)} KB</small></button>)}
      {!matches.length&&<p>No matches in this system.</p>}{matches.length>250&&<p>Showing the first 250. Search to narrow the results.</p>}</div>
    </section>
    <section className="glass"><header><strong>Inspector</strong></header>
     {selected?<div className="asset-detail"><strong>{selected.path}</strong>
      {['Script','Web'].includes(selected.kind)&&<label>Map group <select value={corrections.get(path)??''} onChange={e=>correct(path,e.target.value)}>
        <option value="">Automatic · {groupNames[group(selected)]}</option>
        {groupNames.map((name,i)=><option key={name} value={i}>{name}</option>)}
      </select></label>}
      {unsaved&&<small role="alert">This change could not be saved locally.</small>}
      <div className="game-actions">
       {['Script','Shader'].includes(selected.kind)&&selected.bytes<=262144&&<button className="launch" onClick={()=>go('code',selected.path)}>Open code</button>}
       {selected.kind==='GLB'&&<><button className="launch" onClick={()=>go('3d',path)}>Model</button><button className="deck-btn" onClick={()=>go('rig',path)}>Rig</button></>}
       {selected.kind==='Image'&&<button className="launch" onClick={()=>go('sprite',path)}>View image</button>}
       <button className="deck-btn" onClick={()=>draft({role:roles[group(selected,corrections)],scope:selected.path,goal:'Inspect '+selected.path+' and improve '})}>Assign</button>
      </div><small>Likely references</small>{selected.links.length?selected.links.map(l=><button key={l} className="ref-link" onClick={()=>setPath(l)}>{l}</button>):<p>No unambiguous script references found.</p>}</div>:<p>Select a file to inspect its references, preview supported assets or assign a specialist.</p>}
    </section>
   </div>
   <section className="glass"><header><strong>Imported agent</strong><small>Project only</small></header>
     <p>{adapter?adapter.path+(adapter.acp?' acp':''):'Choose a trusted local ACP executable. It runs with your local permissions when you connect or launch a task.'}</p>
     <div className="game-actions"><select disabled={locked} value={acp?'acp':''} onChange={e=>setAcp(!!e.target.value)}><option value="">Direct stdio</option><option value="acp">Pass acp argument</option></select>
     <button className="deck-btn" disabled={locked} onClick={()=>configure(false,acp)}>{adapter?'Replace agent':'Import agent'}</button>
     {adapter&&<button className="deck-btn" disabled={locked} onClick={()=>configure(true,false)}>Remove</button>}</div>
     {locked&&<p>Disconnect the imported agent and finish its tasks before replacing it.</p>}
   </section>
 </div></div>
}
