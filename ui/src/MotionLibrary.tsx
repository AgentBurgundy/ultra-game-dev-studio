import {useEffect,useMemo,useRef,useState} from 'react';
import {LocalModel} from './assetpreview';
import {CopyText} from './CopyText';
import {call,type Entry} from './game';
import {Icon,ICONS} from './kit';
import {isMotionSource,motionDraft,motionPacks,motionPath,searchMotion,type MotionCopy,type MotionPack} from './motionLibraryData';
import type {Proposal,RootMode} from './retarget';
import {Glyph} from './PixelBrand';
import './motion-library.css';

type Props={projectId:number|null;entries?:Entry[];initial?:string;close:()=>void;refresh:()=>void;ask:(text:string)=>void};
type Request={id:string;action:'preview'|'add'};
const total=motionPacks.reduce((n,p)=>n+p.clips.length,0);
const title=(name:string)=>name.replace(/_RM$/,' · Root motion').replace(/_/g,' ').replace(/([a-z])([A-Z])/g,'$1 $2').replace(/\bFwd\b/g,'Forward');
const size=(pack:MotionPack)=>(pack.bytes/1e6).toFixed(1)+' MB';

// The illustration is local. Opening the library or searching never downloads a model.
function RunCycle(){
  return <svg className="motion-cycle" viewBox="0 0 206 80" fill="none" aria-hidden="true">
    <path d="M3 73H203" stroke="#706095" strokeDasharray="3 5"/>
    <g stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round">
      <g opacity=".36"><circle cx="40" cy="10" r="4" fill="currentColor"/>
        <path d="M38 19L32 39M20 34L26 21L38 19L46 32L57 25M32 39L23 57L9 59M32 39L44 50L40 69H47"/></g>
      <g opacity=".62"><circle cx="105" cy="9" r="4" fill="currentColor"/>
        <path d="M101 18L94 37M87 39L88 24L101 18L111 28L121 19M94 37L90 56L76 47M94 37L113 41L109 60L116 61"/></g>
      <g><circle cx="176" cy="9" r="4" fill="#7ae9d4" stroke="#7ae9d4"/>
        <path d="M171 17L161 35M139 26L155 16L171 17L183 27L195 16M161 35L145 50L128 43M161 35L181 39L192 56L199 54"/></g>
    </g>
  </svg>;
}

export function MotionLibrary({projectId,entries,initial='',close,refresh,ask}:Props){
  const dialog=useRef<HTMLDialogElement>(null);
  const search=useRef<HTMLInputElement>(null);
  const list=useRef<HTMLDivElement>(null);
  const [query,setQuery]=useState(initial);
  const [packId,setPackId]=useState('');
  const [cursor,setCursor]=useState(0);
  const [previews,setPreviews]=useState<Record<string,ArrayBuffer>>({});
  const [copies,setCopies]=useState<Record<string,MotionCopy>>({});
  const [busy,setBusy]=useState<Request>();
  const [failed,setFailed]=useState<Request&{message:string}>();
  const [target,setTarget]=useState(''),[root,setRoot]=useState<RootMode>('in-place');
  const [rig,setRig]=useState<{path:string;projectId:number;data?:ArrayBuffer;issue?:string}>();
  const [mapped,setMapped]=useState<{key:string;value:Proposal}>();
  const targets=entries?.filter(e=>/\.glb$/i.test(e.path)&&!isMotionSource(e.path))??[];
  const results=useMemo(()=>{
    const matches=searchMotion(query,packId?motionPacks.filter(p=>p.id===packId):motionPacks);
    if(!query.trim()){
      const sprint=matches.findIndex(m=>m.clip.name==='Sprint_Loop');
      if(sprint>0)return [matches[sprint],...matches.slice(0,sprint),...matches.slice(sprint+1)];
    }
    return matches;
  },[query,packId]);
  const selected=results[cursor];
  const pack=selected?.pack,clip=selected?.clip;
  const preview=pack&&previews[pack.id],saved=pack&&copies[pack.id];
  const exists=pack&&entries?.some(e=>e.path===motionPath(pack));
  const active=busy?.id===pack?.id?busy?.action:undefined;
  const problem=failed?.id===pack?.id?failed:undefined;
  const requestKey=JSON.stringify([projectId,pack?.id,clip?.name,target,root]);
  const proposal=mapped?.key===requestKey?mapped.value:undefined;
  const character=rig&&rig.path===target&&rig.projectId===projectId?rig:undefined;
  useEffect(()=>{
    let live=true;
    setRig(undefined);
    if(projectId&&target&&preview){
      call<ArrayBuffer>('read_asset',{projectId,path:target}).then(data=>{
        if(live)setRig({path:target,projectId,data});
      }).catch(e=>{if(live)setRig({path:target,projectId,issue:String(e)})});
    }
    return ()=>{live=false};
  },[target,projectId,preview]);
  useEffect(()=>setMapped(undefined),[requestKey]);
  useEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    search.current?.focus();
    return ()=>el.close();
  },[]);
  useEffect(()=>{list.current?.scrollTo(0,0)},[query,packId]);
  function dismiss(){
    dialog.current?.close();
    close();
  }

  async function fetchPack(action:Request['action']){
    if(busy||!pack||(action==='add'&&!projectId))return;
    const id=pack.id;
    setBusy({id,action});setFailed(undefined);
    try{
      if(action==='preview'){
        const data=await call<ArrayBuffer>('preview_motion',{packId:id,projectId});
        setPreviews(old=>({...old,[id]:data}));
      }else{
        const result=await call<MotionCopy>('install_motion',{packId:id,projectId});
        setCopies(old=>({...old,[id]:result}));
        refresh();
      }
    }catch(e){setFailed({id,action,message:String(e)})}
    finally{setBusy(undefined)}
  }
  function move(index:number){
    if(!results.length)return;
    const next=Math.max(0,Math.min(index,results.length-1));
    setCursor(next);
    list.current?.querySelectorAll('button')[next]?.focus();
  }

  return <dialog ref={dialog} className="motion-library" aria-label="Free animations"
    onCancel={e=>{e.preventDefault();dismiss()}}
    onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();dismiss()}}}>
    <header className="motion-heading">
      <Glyph name="rig" size={24}/><h2>Free animations</h2>
      <span role="status">{busy?(busy.action==='add'?'Adding ':'Loading ')+motionPacks.find(p=>p.id===busy.id)?.name+'…':
        total+' clips · '+motionPacks.length+' packs'}</span>
      <button className="iconbtn motion-close" aria-label="Close animation library" title="Close (Esc)" onClick={dismiss}><Icon d={ICONS.x} size={19}/></button>
    </header>
    <div className="motion-browser">
      <div className="motion-filters">
        <label><Icon d="M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0M16 16l6 6"/>
          <input ref={search} type="search" aria-label="Search animations" placeholder="Search run, jump, dodge…" value={query}
            onChange={e=>{setQuery(e.target.value);setCursor(0)}}
            onKeyDown={e=>{if(e.key==='ArrowDown'||e.key==='Enter'){e.preventDefault();move(0)}}}/>
        </label>
        <select aria-label="Animation pack" value={packId} onChange={e=>{setPackId(e.target.value);setCursor(0)}}>
          <option value="">All packs</option>
          {motionPacks.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>
      <div className="motion-count"><span role="status">{results.length} {results.length===1?'clip':'clips'}</span><span>Length</span></div>
      <div className="motion-results" ref={list} role="group" aria-label="Animation clips"
        onKeyDown={e=>{
          const next=({ArrowDown:cursor+1,ArrowUp:cursor-1,Home:0,End:results.length-1} as Record<string,number>)[e.key];
          if(typeof next==='number'){e.preventDefault();move(next)}
        }}>
        {results.map(({pack:p,clip:c},i)=><button key={p.id+'/'+c.name} className="motion-clip" data-clip={c.name} data-pack={p.id}
          aria-pressed={i===cursor} tabIndex={i===cursor?0:-1} onClick={()=>setCursor(i)} title={c.name+' · '+p.name}>
          <span><b>{title(c.name)}</b><small>{p.name}</small></span><time dateTime={'PT'+c.duration+'S'}>{c.duration.toFixed(2)} s</time>
        </button>)}
      </div>
    </div>
    {!selected?<div className="motion-placeholder">
      <p>No matching animations</p>
      <button className="deck-btn" onClick={()=>{setPackId('');setQuery('');setCursor(0);search.current?.focus()}}>Show all clips</button>
    </div>:<div className="motion-detail">
      <header className="motion-selection">
        <div><h3>{title(clip.name)}</h3><code>{clip.name} · {clip.duration.toFixed(2)} s</code></div>
        <CopyText value={clip.name} label="Copy clip name"/>
      </header>
      <div className="motion-stage">
        {preview?target?!character?.data?<div role="status" className="motion-placeholder">{character?.issue||'Loading character…'}</div>:
          <LocalModel data={character.data} key={requestKey} clipName={clip.name} rig={false}
            projection={{source:preview,root,path:target,ready:value=>setMapped({key:requestKey,value})}}/>:
          <LocalModel data={preview} key={pack.id} clipName={clip.name} rig={false}/>:
          <div className="motion-placeholder">
            <RunCycle/>
            <button disabled={!!busy} className="launch motion-preview-btn" onClick={()=>fetchPack('preview')}>
              <Icon d="M6 4l13 8L6 20Z"/>{active==='preview'?'Loading pack…':problem?.action==='preview'?'Retry preview':'Preview'}
            </button>
            <small>{saved||exists?'Play clips on the source rig.':'Preview loads the full pack ('+size(pack)+') on its source rig.'}</small>
          </div>}
      </div>
      <footer className="motion-footer">
        {preview&&projectId&&(targets.length>0||target)&&<div className="motion-target">
          <label>Preview on
            <select aria-label="Target rig" value={target} onChange={e=>setTarget(e.target.value)}>
              <option value="">Source rig</option>
              {targets.map(e=><option key={e.path} value={e.path}>{e.path}</option>)}
            </select>
          </label>
          {target&&<label>Root motion
            <select value={root} onChange={e=>setRoot(e.target.value as RootMode)}>
              <option value="in-place">In place</option><option value="travel">Keep travel</option>
            </select>
          </label>}
          {proposal&&<details>
            <summary>{proposal.links.length} mapped joints · {proposal.unmapped.length} unmatched · {proposal.scale.toFixed(2)}× travel</summary>
            <p>Local rest-pose preview. Check contacts and rotations in the engine.</p>
            {proposal.links.map(([a,b])=><code key={a}>{a} → {b}</code>)}
            {proposal.unmapped.length>0&&<p>Unmatched · {proposal.unmapped.join(', ')}</p>}
          </details>}
        </div>}
        <div className="motion-pack">
          <div><strong>{pack.name}</strong> <span>{pack.license}</span></div>
          <div title={pack.source}>{pack.author} <CopyText value={pack.source} label="Copy source URL"/></div>
        </div>
        <p>{pack.rig} · {pack.clips.length} clips · GLB · {size(pack)}</p>
        {problem&&<p className="motion-error" role="alert">{problem.message}</p>}
        {saved&&<div className="motion-saved" role="status" title={saved.path}>
          <Icon d={ICONS.check}/><code>{saved.path}</code><CopyText value={saved.path} label="Copy path"/>
        </div>}
        <div className="motion-actions">
          {!projectId?<span>Choose a project folder in Director to add a pack. You can preview clips here anytime.</span>:
            saved?<><span title={saved.manifest}>{saved.reused?'Already in this project.':'Saved with the license.'} Review the retargeting request in Director before sending.</span>
              <button className="deck-btn motion-draft" disabled={!!(preview&&target&&!proposal)} onClick={()=>{dismiss();ask(motionDraft(pack,clip.name,saved.path,proposal))}}>
                <Glyph name="director"/>Draft retarget request
              </button></>:
            <><span>{exists?'This pack is in your project. Verify it before retargeting a clip.':'Add the source GLB and license to your project. Retarget the clips to use them on your character.'}</span>
              <button className="deck-btn motion-add" disabled={!!busy} onClick={()=>fetchPack('add')}>
                <Icon d={exists?ICONS.check:ICONS.plus}/>{active==='add'?(exists?'Verifying…':'Adding pack…'):exists?'Use saved pack':problem?.action==='add'?'Retry adding pack':'Add pack'}
              </button></>}
        </div>
      </footer>
    </div>}
  </dialog>;
}
