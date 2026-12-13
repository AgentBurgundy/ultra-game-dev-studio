import {useEffect,useState} from 'react';
import {call} from './game';
import type {Project} from './types';
import {Icon,ICONS} from './kit';

type Target={path:string;kind:string};
export function ProjectActions({project,revision,report}:{project:Project;revision:number;report:(s:string)=>void}){
  const [target,setTarget]=useState<Target|null>(null);
  const [busy,setBusy]=useState(false);
  const projectId=project.id;
  useEffect(()=>{
    let live=true;
    const scan=()=>call<Target|null>('latest_build',{projectId}).then(t=>{if(live)setTarget(t)}).catch(()=>{if(live)setTarget(null)});
    void scan();
    window.addEventListener('focus',scan);
    return ()=>{live=false;window.removeEventListener('focus',scan)};
  },[projectId,revision]);
  async function play(){
    if(busy)return;
    setBusy(true);report('');
    try{
      const current=await call<Target|null>('latest_build',{projectId});
      setTarget(current);
      if(!current)throw Error('No playable build yet. I’ll look for a browser game or native build when the team finishes.');
      if(current.kind!=='Browser'&&target?.path!==current.path)throw Error('New '+current.kind+' build found at '+current.path+'. Click Play latest to launch it.');
      await call('launch_latest',{projectId,expected:current.path});
    }catch(e){report(String(e).replace(/^Error: /,''))}
    finally{setBusy(false)}
  }
  return <div className="project-actions">
    <button className="deck-btn play-build" title={target?target.kind+' · '+target.path:'Check for a playable build'} disabled={busy} onClick={play}>
      <Icon d="M6 4l13 8-13 8z" size={15}/>{busy?'Opening…':'Play latest'}
    </button>
    <button className="deck-btn open-folder" aria-label="Open game folder" title={'Open folder · '+project.path}
      onClick={()=>call('open_game_folder',{projectId}).catch(e=>report(String(e)))}><Icon d={ICONS.folder} size={16}/></button>
  </div>;
}
