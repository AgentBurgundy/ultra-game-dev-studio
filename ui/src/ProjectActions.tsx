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
import {cancelPackage,chooseArchive,packageGame,packageState,preferredArchive,watchPackages,type PackageTarget as Target} from './unrealPackage';
import {PlayerSmoke} from './PlayerSmoke';
import {TesterPackage} from './TesterPackage';
import {UnityPlayer,canEmbedUnity} from './UnityPlayer';
import './playerPackages.css';
export function ProjectActions({project,revision,report,detected,ask}:{project:Project;revision:number;detected:string;report:(s:string)=>void;ask:(draft:string)=>void}){
  const [target,setTarget]=useState<Target|null>(null);
  const [busy,setBusy]=useState(false);
  const [scanning,setScanning]=useState(true);
  const [missing,showMissing]=useState(false);
  const [failed,setFailed]=useState('');
  const projectId=project.id;
  const engine=useSyncExternalStore(subscribe,()=>buildEngine(localStorage.getItem('engine-'+projectId)||'Auto',getDetails(projectId).planning,detected));
  const progress=useSyncExternalStore(watchPackages,()=>packageState(projectId));
  const archive=useSyncExternalStore(watchPackages,()=>preferredArchive(projectId));
  const unreal=engine==='Unreal';
  const embedded=engine==='Unity'&&canEmbedUnity(target);
  const [result,setResult]=useState('');
  const editor=target?.kind==='Unity project'?'Unity':target?.kind==='Unreal project'?'Unreal':'';
  const caption=scanning?'Checking build…':failed?'Retry check':!target?'Find build':editor?'Open in '+editor:engine==='Unity'?'Play Unity':engine==='Unity Web'?'Play Unity Web':unreal&&archive?'Play selected':'Play latest';
  useEffect(()=>{
    let live=true,ticket=0;
    setScanning(true);showMissing(false);
    async function scan(){
      const request=++ticket;
      try{
        const current=await call<Target|null>('latest_build',{projectId,engine,archive:unreal?archive:undefined});
        if(live&&request===ticket){setTarget(current);setFailed('');if(current)showMissing(false)}
      }catch(e){if(live&&request===ticket){setTarget(null);setFailed(String(e))}}
      finally{if(live&&request===ticket)setScanning(false)}
    }
    void scan();
    window.addEventListener('focus',scan);
    // Discard results from the previous project or engine.
    return ()=>{live=false;window.removeEventListener('focus',scan)};
  },[projectId,revision,engine,archive,progress?.ticket]);
  async function packageNow(){
    setResult('');report('');
    try{
      if(progress){await cancelPackage(projectId);return}
      const player=await packageGame(projectId);
      setResult('Packaged '+player.path);
    }catch(e){setResult(String(e).replace(/^Error: /,''))}
  }
  async function play(){
    if(busy)return;
    setBusy(true);report('');showMissing(false);
    try{
      const current=await call<Target|null>('latest_build',{projectId,engine,archive:unreal?archive:undefined});
      setTarget(current);setFailed('');
      if(!current){showMissing(true);return}
      if(target?.path!==current.path||target?.kind!==current.kind)throw Error('Found '+current.kind+' at '+current.path+'. Check the updated launch button and click again.');
      await call('launch_latest',{projectId,expected:current.path,engine,archive:current.archive,buildId:current.build_id});
    }catch(e){report(String(e).replace(/^Error: /,''))}
    finally{setBusy(false)}
  }
  return <div className="launcher" data-ready={!!target}>
    <div className="project-actions" data-unity={embedded}>
    {target&&embedded&&<UnityPlayer projectId={projectId} target={target} className="play-build" disabled={busy||scanning||!!progress}/>}
    {embedded?<button type="button" className="deck-btn unity-external" aria-label="Play Unity in a separate window"
      title={'Play Unity in a separate window · '+target?.path} disabled={busy||scanning||!!progress} onClick={play}>
      <Icon d="M14 3h7v7M21 3L11 13M10 5H4v15h15v-6" size={16}/></button>:
    <button className="deck-btn play-build" title={editor?'Open the source project with its matching '+editor+' Editor. No native player is available.':target?target.kind+' · '+target.path:'Check for a playable build'} disabled={busy||scanning||!!progress} onClick={play}>
      <Icon d={target?'M6 4l13 8-13 8z':ICONS.refresh} size={15}/><span>{busy?target?'Opening…':'Checking…':caption}</span>
    </button>}
    <button className="deck-btn open-folder" aria-label="Open game folder" title={'Open folder · '+project.path}
      onClick={()=>call('open_game_folder',{projectId}).catch(e=>report(String(e)))}><Icon d={ICONS.folder} size={16}/></button>
    </div>
    <small title={failed||target?.path}>{scanning?'Scanning game folder…':failed?'Build check failed':target?
      editor?editor+' source · no player yet':target.kind+' · '+target.path.split(/[\\/]/).pop():'No playable build found'}</small>
    {failed&&!unreal&&<output className="build-guidance">{failed}</output>}
    {unreal&&<section className="player-packages" aria-label="Unreal packages">
      <button type="button" className="deck-btn" onClick={packageNow} disabled={busy||progress?.cancelled}
        title="Build, cook and archive this trusted Unreal project in a new Builds folder. This runs the project's native build tools.">
        <Icon d={progress?ICONS.x:'M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5M12 12v10'} size={14}/>
        {progress?.cancelled?'Stopping…':progress?'Cancel packaging':'Package game'}
      </button>
      {progress?<output role="status">{progress.phase??'Checking Unreal and project access'}…</output>:<>
        {result&&<output>{result}</output>}
        {failed&&<output>{failed}</output>}
        {target?.stale_reason&&<output>{target.stale_reason}</output>}
        {(archive||(target?.archives?.length??0)>1)&&<label>Game build
          <select value={archive??''} onChange={e=>{setResult('');chooseArchive(projectId,e.target.value)}}>
            <option value="">Latest archive</option>
            {[...new Set([...(target?.archives??[]),...archive?[archive]:[]])].map(dir=><option value={dir} key={dir}>{dir}</option>)}
          </select></label>}
        {target?.archive&&<details><summary>Test and share</summary>
          <PlayerSmoke projectId={projectId} archive={target.archive}/>
          <TesterPackage projectId={projectId} archive={target.archive}/>
        </details>}
      </>}
    </section>}
    {missing&&!target&&<div className="build-help">
      <button className="iconbtn" aria-label="Close build help" onClick={()=>showMissing(false)}><Icon d={ICONS.x} size={13}/></button>
      <p role="status">{engine==='Unity Web'?'Studio needs an uncompressed Unity Web export.':engine==='Unity'?'Open the folder containing Assets, Packages and ProjectSettings or build a native player.':engine==='Unreal'?'Open the folder with the .uproject file or package a playable build.':'The Director can check what’s missing from this game.'}</p>
      <button className="deck-btn" onClick={()=>{
        showMissing(false);
        ask('Check the project files, '+(engine==='Auto'?'engine':engine)+' setup and latest build. What’s missing before I can play?');
      }}>Draft a question</button>
    </div>}
  </div>;
}
