import {useEffect,useState,useSyncExternalStore} from 'react';
import {getDetails} from './design';
import {buildEngine,engineEvent} from './planning';
import {call} from './game';
import type {Project} from './types';
import {Icon,ICONS} from './kit';

function subscribe(f:()=>void){
  window.addEventListener(engineEvent,f);
  return ()=>window.removeEventListener(engineEvent,f);
}
type Target={path:string;kind:string};
export function ProjectActions({project,revision,report,detected}:{project:Project;revision:number;detected:string;report:(s:string)=>void}){
  const [target,setTarget]=useState<Target|null>(null);
  const [busy,setBusy]=useState(false);
  const [scanning,setScanning]=useState(true);
  const projectId=project.id;
  const engine=useSyncExternalStore(subscribe,()=>buildEngine(localStorage.getItem('engine-'+projectId)||'Auto',getDetails(projectId).planning,detected));
  const editor=target?.kind==='Unity project'?'Unity':target?.kind==='Unreal project'?'Unreal':'';
  const caption=scanning?'Checking build…':!target?'Find build':editor?'Open in '+editor:engine==='Unity'?'Play Unity':engine==='Unity Web'?'Play Unity Web':'Play latest';
  useEffect(()=>{
    let live=true,ticket=0;
    setScanning(true);
    async function scan(){
      const request=++ticket;
      try{
        const current=await call<Target|null>('latest_build',{projectId,engine});
        if(live&&request===ticket)setTarget(current);
      }catch{if(live&&request===ticket)setTarget(null)}
      finally{if(live&&request===ticket)setScanning(false)}
    }
    void scan();
    window.addEventListener('focus',scan);
    // Discard results from the previous project or engine.
    return ()=>{live=false;window.removeEventListener('focus',scan)};
  },[projectId,revision,engine]);
  async function play(){
    if(busy)return;
    setBusy(true);report('');
    try{
      const current=await call<Target|null>('latest_build',{projectId,engine});
      setTarget(current);
      if(!current)throw Error(engine==='Unity'?'No native Unity build or project yet. Ask the Director to build the game in Unity. Browser files are ignored.':engine==='Unity Web'?'No uncompressed Unity Web export found. Ask the Director to build the Unity Web player.':'No playable build yet.');
      if(target?.path!==current.path||target?.kind!==current.kind)throw Error('Found '+current.kind+' at '+current.path+'. Check the updated launch button and click again.');
      await call('launch_latest',{projectId,expected:current.path,engine});
    }catch(e){report(String(e).replace(/^Error: /,''))}
    finally{setBusy(false)}
  }
  return <div className="launcher">
    <div className="project-actions">
    <button className="deck-btn play-build" title={editor?'Open the source project with its matching '+editor+' Editor. No native player is available.':target?target.kind+' · '+target.path:'Check for a playable build'} disabled={busy||scanning} onClick={play}>
      <Icon d="M6 4l13 8-13 8z" size={15}/>{busy?'Opening…':caption}
    </button>
    <button className="deck-btn open-folder" aria-label="Open game folder" title={'Open folder · '+project.path}
      onClick={()=>call('open_game_folder',{projectId}).catch(e=>report(String(e)))}><Icon d={ICONS.folder} size={16}/></button>
    </div>
    <small title={target?.path}>{scanning?'Scanning game folder…':target?
      editor?editor+' source · no player yet':target.kind+' · '+target.path.split(/[\\/]/).pop():'No playable build found'}</small>
  </div>;
}
