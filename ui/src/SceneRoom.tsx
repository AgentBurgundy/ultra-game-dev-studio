import {useEffect,useMemo,useRef,useState} from 'react';
import {call,type Entry,type GameIndex} from './game';
import {boards,readShots,sceneRoot,type Shot} from './cinematics';
import {Picture} from './DirectorAssets';
import {Portrait} from './pixel';
import './cinematics.css';

type Props={id:number;index:GameIndex|null;refresh:()=>void;ask:(text:string)=>void};
export function Cinematics({id,index,refresh,ask}:Props){
  const scenes=useMemo(()=>boards(index?.entries??[]),[index]);
  const [selected,choose]=useState<number>();
  const scene=scenes.find(s=>s.plan===selected)??scenes[0];
  const [version,reload]=useState(0);
  return <div className="details-scroll scene-room">
    <div className="scene-heading"><Portrait role="cinematic-director" size={32}/><strong>Storyboards</strong>
      <button className="deck-btn" onClick={()=>{refresh();reload(v=>v+1)}}>Refresh</button>
    </div>
    {scene?<>{scenes.length>1&&<select aria-label="Storyboard version" value={scene.plan} onChange={e=>choose(Number(e.target.value))}>
      {scenes.map(s=><option key={s.plan} value={s.plan}>Plan #{s.plan} · {s.files.length} shots</option>)}
    </select>}
      <Storyboard key={[id,scene.plan,version].join('-')} id={id} plan={scene.plan} files={scene.files} ask={ask}/>
    </>:<div className="scene-empty">
      <strong>Start with a story beat</strong>
      <p>Prototypes and first builds skip cutscenes unless you ask for one. Preview timed panels here before committing to animation.</p>
      <button className="deck-btn" onClick={()=>ask('Create a storyboard only for an eight-second opening scene. Use three shots and end facing the first objective.')}>Draft a storyboard request</button>
    </div>}
    <button className="deck-btn" onClick={()=>ask('Add a skippable opening cutscene that sets up the first objective. Reuse the game’s cast and setting, include subtitles and return control to the player.')}>Draft a cutscene request</button>
    <small>Drafts open in Director chat. Review them before sending.</small>
  </div>;
}

function Storyboard({id,plan,files,ask}:{id:number;plan:number;files:Entry[];ask:Props['ask']}){
  const root=sceneRoot(plan);
  const [shots,setShots]=useState<Shot[]>([]);
  const [position,seek]=useState(0);
  const [playing,play]=useState(false);
  const [error,report]=useState('');
  const [notes,write]=useState<Record<string,string>>(()=>{
    try{
      const saved=JSON.parse(localStorage.getItem('shot-notes-'+id)||'{}');
      return saved&&typeof saved==='object'?saved:{};
    }catch{return {}}
  });
  const modal=useRef<HTMLDialogElement>(null);
  const [expanded,expand]=useState(false);
  const count=files.length;
  const cursor=Math.min(position,count-1);
  const file=files[cursor];
  const label=file.path.split('/').pop()!.slice(0,-4);
  const shot=shots.find(s=>s.id===label);
  const seconds=shot?.seconds??3;
  const note=typeof notes[file.path]==='string'?notes[file.path]:'';
  useEffect(()=>{
    let live=true;
    call<string>('read_source',{projectId:id,path:root+'/Direction/shots.json'}).then(text=>{
      if(live)setShots(readShots(text));
    }).catch(()=>{if(live)setShots([])});
    return ()=>{live=false};
  },[id,root,count]);
  useEffect(()=>{
    if(!playing)return;
    const timer=window.setTimeout(()=>{
      if(cursor===count-1)play(false);
      else seek(cursor+1);
    },seconds*1000);
    return ()=>window.clearTimeout(timer);
  },[playing,cursor,seconds,count]);
  function jump(i:number){play(false);seek(i)}
  function save(value:string){
    const next={...notes,[file.path]:value};
    if(!value)delete next[file.path];
    write(next);
    try{localStorage.setItem('shot-notes-'+id,JSON.stringify(next));report('')}
    catch{report('Could not save this note locally. Copy it before leaving.')}
  }
  const controls=<div className="scene-transport">
    <button className="deck-btn" disabled={!cursor} onClick={()=>jump(cursor-1)}>Previous</button>
    <button className="deck-btn" disabled={count<2} onClick={()=>{
      if(!playing&&cursor===count-1)seek(0);
      play(!playing);
    }}>{playing?'Pause':cursor===count-1&&count>1?'Replay':'Play'}</button>
    <button className="deck-btn" disabled={cursor===count-1} onClick={()=>jump(cursor+1)}>Next</button>
  </div>;
  const preview=<div className="scene-stage">
    {files.map((e,i)=><div hidden={cursor!==i} key={e.path+'-'+e.modified}><Picture id={id} path={e.path}/></div>)}
  </div>;
  const caption=<div className="scene-caption">
    <strong>Shot {cursor+1} / {count}</strong><span>{seconds}s{!shot?' default':''}</span>
    <p>{shot?.caption||label}</p>
  </div>;
  return <>
    <small>Timed storyboard · Plan #{plan}</small>
    <button className="scene-expand" aria-label="Enlarge storyboard" onClick={()=>{expand(true);modal.current?.showModal()}}>{preview}</button>
    {caption}{controls}
    <dialog ref={modal} aria-label="Storyboard preview" onClose={()=>{expand(false);play(false)}}>
      <div className="scene-heading"><strong>Storyboard preview</strong><button className="deck-btn" onClick={()=>modal.current?.close()}>Close</button></div>
      {expanded&&preview}{caption}{controls}
    </dialog>
    {shots.length>count&&<small>{count} of {shots.length} planned panels available.</small>}
    <div className="scene-strip">{files.map((e,i)=><button className="deck-btn" aria-label={'Shot '+(i+1)} key={e.path} aria-pressed={cursor===i} onClick={()=>jump(i)}>{i+1}{notes[e.path]?' •':''}</button>)}</div>
    <label>Shot {cursor+1} notes<textarea value={note} rows={3} maxLength={700} placeholder="Hold on the reaction a little longer…" onFocus={()=>play(false)} onChange={e=>save(e.target.value)}/></label>
    {error?<small role="alert">{error}</small>:<small>Notes save locally for this shot.</small>}
    <button className="deck-btn" disabled={!note.trim()} onClick={()=>ask('Revise the storyboard only. Use '+root+'/Direction/shots.json and the existing panels in '+root+'/Storyboard as references. Preserve the other shots and original files. Change '+label+' as follows. '+note.trim())}>Draft shot revision</button>
    <button className="deck-btn" onClick={()=>ask('Implement a skippable cutscene from the storyboard in '+root+'/Storyboard. Use the script in '+root+'/Script and follow '+root+'/Direction/shots.json. Preserve the panels and shot order.')}>Draft implementation from board</button>
  </>;
}
