import {useEffect,useRef,useState} from 'react';
import {call} from './game';
import {Icon,ICONS} from './kit';

type Status={
  installed:boolean;version:string|null;path:string|null;probing_disabled:boolean;
  verified:boolean;source:'store'|'steam'|'selected'|'system'|null;custom:boolean;
  detection_failed:boolean;winget_available:boolean;
};
type Setup={state:'available'|'current'|'finished'|'manual';version:string|null;message:string};
type Change='install'|'install_desktop'|'upgrade';
type Action=Change|'check'|'store';
const progress:Record<Action,string>={
  check:'Checking for updates…',store:'Opening Microsoft Store…',install:'Installing Blender…',
  install_desktop:'Installing desktop Blender…',upgrade:'Updating Blender…',
};

function guidance(info:Status){
  if(info.verified)return 'Studio verified the Blender executable for background tasks.';
  if(info.custom)return 'Studio can’t run your saved copy. Choose another executable or switch back to automatic detection.';
  if(info.source==='store')return 'Studio couldn’t start the Store copy from the command line. Open Blender once from Start, then choose Recheck. You can also choose another executable.';
  if(info.installed)return 'Studio found Blender but couldn’t run it from the command line. Check that Blender opens or choose a different executable.';
  if(info.detection_failed)return 'Studio couldn’t finish searching. Recheck or choose your Blender executable.';
  return 'Already installed Blender? Choose its executable to use it for background tasks. Model previews work without Blender.';
}

export function BlenderCheck(){
  const dialog=useRef<HTMLDialogElement>(null);
  const preview=typeof window==='undefined'||window.__TAURI__?.preview;
  const [status,setStatus]=useState<Status>();
  const [busy,setBusy]=useState('Checking Blender…');
  const [problem,fail]=useState('');
  const [setup,setSetup]=useState<Setup>();
  const [pending,confirm]=useState<Change>();
  const off=preview||status?.probing_disabled;
  const store=status?.source==='store';
  const steam=status?.source==='steam';
  const windows=typeof window!=='undefined'&&window.__STUDIO_OS__==='windows';
  const canManage=status?.winget_available&&!status.custom&&!status.detection_failed&&!steam;
  const label=off?'Blender checks off':!status?(busy?'Checking Blender…':'Blender check failed'):
    status.verified?'Blender '+status.version:store?'Blender · Store':status.installed?'Blender unverified':
    status.custom?'Blender path missing':status.detection_failed?'Blender check failed':'Blender not found';
  const source=store?'Microsoft Store':steam?'Steam':status?.source==='selected'?'Your selection':'Automatic detection';

  useEffect(()=>{
    if(preview)return;
    let current=true;
    call<Status>('blender_status',{}).then(info=>{if(current)setStatus(info)},e=>{if(current)fail(String(e))})
      .finally(()=>{if(current)setBusy('')});
    return ()=>{current=false};
  },[preview]);

  async function run(message:string,task:()=>Promise<unknown>){
    if(off||busy)return;
    setBusy(message);fail('');setSetup(undefined);confirm(undefined);
    try{await task()}
    catch(e){fail(String(e))}
    finally{setBusy('')}
  }
  async function scan(){
    setBusy('Checking Blender…');
    setStatus(undefined);
    const info=await call<Status>('blender_status',{});
    setStatus(info);
    return info;
  }
  function choose(remove:boolean){
    return run(remove?'Searching for Blender…':'Choosing Blender…',async()=>{
      const info=await call<Status|null>('choose_blender',{remove});
      if(info)setStatus(info);
    });
  }
  function manage(action:Action){
    const change=action==='install'||action==='install_desktop'||action==='upgrade';
    if(change&&pending!==action)return;
    return run(progress[action],async()=>{
      const target=action==='upgrade'?{source:status?.source,version:setup?.version}:{};
      const result=await call<Setup>('blender_setup',{action,confirmed:change,...target});
      if(result.state==='finished'){
        const info=await scan();
        if(action==='upgrade'&&info.version===status?.version)
          fail('Studio still sees the previous version. Recheck or choose the updated executable.');
        else if(action!=='upgrade'&&!info.verified)
          fail('Studio couldn’t verify desktop Blender after installation. Recheck or choose its executable.');
      }
      setSetup(result);
    });
  }

  return <div className="blender-check" data-found={!!status?.verified}>
    <button type="button" className="deck-btn" aria-haspopup="dialog" title="Blender setup and updates"
      onClick={()=>dialog.current?.showModal()}>
      <i/><span>{label}</span><Icon d="M6 9l6 6 6-6" size={12}/>
    </button>
    <dialog ref={dialog} className="blender-detail" aria-label="Blender setup" onClose={()=>confirm(undefined)}>
      <header><h2>Blender setup</h2>
        <button type="button" className="iconbtn" aria-label="Close Blender setup" onClick={()=>dialog.current?.close()}><Icon d={ICONS.x}/></button>
      </header>
      {off?<p>Desktop tool checks are disabled here.</p>:<>
        <div role="status">
          {status&&<>
            <strong><i/>{status.installed?'Blender'+(status.version?' '+status.version:'')+' · '+source:label}</strong>
            <p>{guidance(status)}</p>
            {status.path&&<code>{status.path}</code>}
          </>}
          {busy&&<p className="blender-progress">{busy}</p>}
        </div>
        {problem&&<p role="alert">{problem}</p>}
        {pending?<div className="blender-confirm">
          <strong>{pending==='upgrade'?'Update Blender to '+setup?.version+'?':pending==='install_desktop'?'Install a second copy of Blender?':'Install Blender?'}</strong>
          <p>{pending==='upgrade'?store?'WinGet will update your Microsoft Store copy.':'WinGet will update desktop Blender. Older versions may remain installed.':
            pending==='install_desktop'?'WinGet will install desktop Blender alongside your Microsoft Store copy. Studio will look for the desktop copy first.':
            'WinGet will download and install Blender on this computer.'} Save your work and close Blender first. Windows may ask for approval.</p>
          <div className="blender-actions">
            <button type="button" className="deck-btn" autoFocus onClick={()=>confirm(undefined)}>Cancel</button>
            <button type="button" className="launch" onClick={()=>manage(pending)}>{pending==='upgrade'?'Confirm update':'Confirm install'}</button>
          </div>
        </div>:<>
          <div className="blender-actions">
            <button type="button" className="deck-btn" disabled={!!busy} onClick={()=>choose(false)}><Icon d={ICONS.folder}/>Choose executable</button>
            {status?.custom&&<button type="button" className="deck-btn" disabled={!!busy} onClick={()=>choose(true)}>Use automatic detection</button>}
            <button type="button" className="deck-btn" disabled={!!busy} onClick={()=>run('Checking Blender…',scan)}><Icon d={ICONS.refresh}/>Recheck</button>
            {canManage&&store&&!status.verified&&<button type="button" className="deck-btn" disabled={!!busy} onClick={()=>confirm('install_desktop')}>Install desktop copy</button>}
          </div>
          {status&&<div className="blender-updates">
            <strong>{status.installed?'Updates':'Installation'}</strong>
            {steam?<p>Manage this copy in your Steam library.</p>:
              status.custom&&status.verified&&status.source!=='selected'?<p>Studio is using a fallback copy. Reset your saved path with automatic detection to check for updates.</p>:
              status.custom?<p>Manage your selected copy with its original installer.</p>:
              status.detection_failed?<p>Recheck to finish detection before using automatic setup.</p>:
              status.installed&&!store&&!status.verified?<p>Verify this copy before checking for updates.</p>:
              !status.winget_available&&windows?<p>WinGet is unavailable. {store?'Use Microsoft Store to check for updates.':'Use the official download, then recheck.'}</p>:null}
            {setup&&<p role="status">{setup.message}</p>}
            <div className="blender-actions">
              {canManage&&status.installed&&(store||status.verified)&&(setup?.state==='available'&&setup.version?
                <button type="button" className="launch" onClick={()=>confirm('upgrade')}>Update Blender</button>:
                <button type="button" className="launch" disabled={!!busy} onClick={()=>manage('check')}>Check for updates</button>)}
              {store&&<button type="button" className="deck-btn" disabled={!!busy} onClick={()=>manage('store')}>Store updates ↗</button>}
              {canManage&&!status.installed&&<button type="button" className="launch" disabled={!!busy} onClick={()=>confirm('install')}>Install Blender</button>}
              {(!canManage||!status.installed||!store&&!status.verified||setup?.state==='manual'||problem)&&!steam&&
                <button type="button" className="deck-btn" disabled={!!busy} onClick={()=>run('Opening Blender downloads…',()=>call('engine_guide',{engine:'Blender'}))}>Blender downloads ↗</button>}
            </div>
          </div>}
        </>}
      </>}
    </dialog>
  </div>;
}
