/// <reference types="vite/client" />
import license from '../../LICENSE?raw';
import {platform,hostLabel} from './platform';
import {Portrait} from './pixel';
import {useEffect,useRef,useState} from 'react';
import {call} from './game';
import {Icon,ICONS} from './kit';
import './updates.css';

type Offer={version:string;bytes:number;notes:string;package?:string};
type Props={version:string;busy:boolean;draft:boolean};
const download='M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4';

export function StudioUpdates({version,busy,draft}:Props){
  const portable=platform==='windows';
  const dialog=useRef<HTMLDialogElement>(null);
  const lock=useRef(false);
  const [offer,setOffer]=useState<Offer|null>(null);
  const [checking,setChecking]=useState(false);
  const [installing,setInstalling]=useState(false);
  const [error,setError]=useState('');
  const [checked,setChecked]=useState(false);
  async function check(){
    if(lock.current)return;
    lock.current=true;
    setChecking(true);
    setError('');
    try{
      const next=await call<Offer|null>('check_studio_update',{});
      setOffer(next);
      setChecked(true);
    }catch(e){setError(String(e))}
    finally{lock.current=false;setChecking(false)}
  }
  useEffect(()=>{
    // Background checks never steal focus, download a binary or restart Studio.
    if(window.__STUDIO_TEAM_LAUNCH__)return;
    const first=window.setTimeout(()=>void check(),1800);
    const timer=window.setInterval(()=>{if(!dialog.current?.open)void check()},6*60*60*1000);
    return ()=>{clearTimeout(first);clearInterval(timer)};
  },[]);
  async function install(){
    if(!offer||busy||draft||lock.current)return;
    lock.current=true;
    setInstalling(true);
    setError('');
    try{
      await call('install_studio_update',{version:offer.version});
      if(!portable){lock.current=false;setInstalling(false);dialog.current?.close()}
    }
    catch(e){setError(String(e));setInstalling(false);lock.current=false}
  }
  const open=()=>{
    dialog.current?.showModal();
    if(!offer||error)void check();
  };
  const notes=offer?.notes.replace(/^\*\*Full Changelog\*\*:\s*https:\/\/github\.com\/\S+\s*$/gim,'').trim();
  return <>
    <button className={'studio-updates'+(offer?' available':'')} type="button" onClick={open}
      aria-label={offer?'Update Studio to v'+offer.version:'Check for Studio updates'} title={offer?'Studio v'+offer.version+' available':'Check for updates'}>
      <Icon d={download} size={16}/><span>{offer?(window.__STUDIO_LOCAL_REVISION__?'Public release':'Update available'):'Updates'}</span>
    </button>
    <dialog className="update-dialog" ref={dialog} aria-labelledby="updates-title" onCancel={event=>{if(installing)event.preventDefault()}}>
      <header>
        <span className="update-symbol"><Portrait role="ninja" size={35}/></span>
        <div><h2 id="updates-title">Studio updates</h2><small>{window.__STUDIO_LOCAL_REVISION__?'Local build '+window.__STUDIO_LOCAL_REVISION__:'Installed v'+version} · {hostLabel}</small></div>
        <button className="iconbtn" disabled={installing} aria-label="Close updates" onClick={()=>dialog.current?.close()}><Icon d={ICONS.x}/></button>
      </header>
      <div className="update-status" role="status">
        {installing?(portable?'Downloading and verifying v'+offer?.version+'…':'Opening download…'):checking?'Checking GitHub for updates…':
          offer?'Version '+offer.version+' available':error?'Unable to check for updates':checked?'No newer release found':'Check for a new release'}
      </div>
      {offer&&<>
        {window.__STUDIO_LOCAL_REVISION__&&<p className="update-wait">Installing the public release replaces this local build. It may lack changes you’re testing.</p>}
        {notes&&<div className="update-notes">{notes}</div>}
        <p>{(offer.bytes/1048576).toFixed(1)} MB · {portable?'Studio will verify the download, keep a backup and restart. Your projects and saved chats stay in place.':'Download '+offer.package+' from GitHub, then quit Studio and install the new version.'}</p>
        {!installing&&busy&&<p className="update-wait">Finish active tasks and chats before restarting Studio.</p>}
        {!installing&&!busy&&draft&&<p className="update-wait">Send or clear your unsent chat draft before restarting.</p>}
      </>}
      {error&&<p role="alert">{error}</p>}
      <details className="update-license">
        <summary>MIT License</summary>
        <div className="update-notes" tabIndex={0}>{license}</div>
      </details>
      <footer>
        <button className="update-github" disabled={installing} onClick={()=>void call('open_studio_releases',{}).catch(e=>setError(String(e)))}>GitHub releases ↗</button>
        <button className="deck-btn" disabled={checking||installing} onClick={()=>void check()}><Icon d={ICONS.refresh}/> Check again</button>
        {offer&&<button className="launch" disabled={busy||draft||checking||installing} onClick={()=>void install()}>{installing?'Updating…':portable?'Update & restart':'Download update'}</button>}
      </footer>
    </dialog>
  </>;
}
