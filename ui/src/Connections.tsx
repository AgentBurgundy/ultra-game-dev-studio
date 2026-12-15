import {useEffect,useRef,useState} from 'react';
import {Icon,ICONS,tintFor} from './kit';
import {Portrait} from './pixel';
import {call} from './game';
import {accountLabel,builtinNames,hostTool,loginCommand,ollamaTunnel,tunnelUrl,type ProviderSetup} from './providerSetup';
import type {ConnectInfo} from './types';
import './providers.css';
export {accountLabel} from './providerSetup';

type Props={setup:ProviderSetup;catalogs:Record<string,ConnectInfo>;first:boolean;busy:boolean;locked:boolean;
  current:string;choose:(id:string,model:string)=>Promise<void>};
const firstKey='provider-welcome-seen';
export function Connections({setup:s,catalogs,first,busy,locked,current,choose}:Props){
  const dialog=useRef<HTMLDialogElement>(null);
  const {details,setDetails,preview}=s;
  const [url,setUrl]=useState('');
  const [sshTarget,setSshTarget]=useState('');
  const tunnel=ollamaTunnel(sshTarget);
  const [working,setWorking]=useState(false);
  const [error,setError]=useState('');
  const [copied,setCopied]=useState('');
  const [models,setModels]=useState<Record<string,string>>({});
  const waiting=useRef(false);
  const rows=Object.entries(builtinNames).map(([id,name])=>({id,name,agent:s.agents.find(a=>a.id===id),link:s.links[id],info:catalogs[id]}))
    .filter(row=>!preview||row.agent);
  const ready=rows.filter(r=>r.info).length;
  useEffect(()=>{
    if(first&&!localStorage.getItem(firstKey)){localStorage.setItem(firstKey,'yes');s.setOpen(true)}
  },[first]);
  useEffect(()=>{
    if(s.open){
      if(!dialog.current?.open)dialog.current?.showModal();
      const focus=()=>{if(waiting.current){waiting.current=false;s.scan()}};
      window.addEventListener('focus',focus);
      return ()=>window.removeEventListener('focus',focus);
    }
    dialog.current?.close();
  },[s.open,s.automatic]);
  useEffect(()=>{setUrl(s.server?.url||'')},[s.server?.url]);
  useEffect(()=>{
    if(!s.open){setError('');setCopied('');setSshTarget('');waiting.current=false;return}
    dialog.current?.querySelector('.provider-detail')?.parentElement?.scrollIntoView({block:'nearest'});
  },[s.open,details]);
  async function guide(id:string){
    setError('');waiting.current=true;
    try{await call('provider_guide',{id})}catch(e){setError(String(e))}
  }
  async function configure(value:string|null){
    setError('');setWorking(true);
    try{await s.configure(value);setModels(old=>({...old,ollama:''}))}
    catch(e){setError(String(e))}finally{setWorking(false)}
  }
  function expand(id:string){setError('');setCopied('');setDetails(details===id?'':id)}
  function command(text:string){
    return <div className="provider-command"><code>{text}</code><button className="deck-btn" onClick={async()=>{
      try{await navigator.clipboard.writeText(text);setCopied(text);waiting.current=true}catch{setError('Select and copy the command above.')}
    }}>{copied===text?'Copied':'Copy'}</button></div>;
  }
  const scanning=s.scanning||working||Object.values(s.links).some(l=>l.busy);
  return <div className="session-summary">
    <button className="account-toggle provider-toggle" aria-label="AI providers" aria-haspopup="dialog" aria-expanded={s.open} onClick={()=>s.setOpen(true)}>
      <Icon d={ICONS.plug} size={15}/> {preview?'Demo providers':'AI providers'} <b data-ready={!preview&&ready>0}>{preview?'Preview':ready?ready+' ready':scanning?'Finding…':'Set up'}</b>
    </button>
    <dialog ref={dialog} className="provider-dialog" aria-labelledby="provider-title" onClose={()=>s.setOpen(false)}>
      <header><Portrait role="ninja" size={44}/><div><h2 id="provider-title">{preview?'AI providers · Browser preview':'Connect your AI'}</h2>
        <p>{preview?'Try sample models here. Open Ultra Studio on your desktop to connect Codex or another real provider.':'Choose one for the Director. Assign others in Team models.'}</p></div>
        <button className="iconbtn" aria-label="Close providers" onClick={()=>s.setOpen(false)}><Icon d={ICONS.x}/></button>
      </header>
      <div className="provider-scroll">
        {rows.map(({id,name,agent,link,info})=>{
          const tool=hostTool(id,agent);
          const ollama=id==='ollama';
          const login=loginCommand(id,agent);
          const missing=agent&&!agent.installed;
          const status=preview?'Demo':info?'Ready':link?.busy?'Connecting…':missing?'Not installed':ollama&&!s.server?'No server':link?.error?'Check setup':accountLabel(agent);
          const model=info?.models.includes(models[id])?models[id]:'';
          const setup=missing||ollama&&!s.server||agent?.auth==='signed out'||!!link?.error;
          const expanded=details===id;
          return <section key={id} data-ready={!!info}>
            <div className="provider-row">
              <span className="provider-initial" style={{color:tintFor(id)}}>{name[0]}</span>
              <button className="provider-info" onClick={()=>expand(id)} aria-expanded={expanded}>
                <strong>{name}{current===id&&info&&<em>Director</em>}</strong>
                <small>{info?tool+' · '+info.models.length+(info.models.length===1?' model':' models'):missing?'Install '+tool:tool}</small>
              </button>
              <span className="provider-state" role="status">{!preview&&<i/>}{status}</span>
              <button className="deck-btn provider-action" disabled={!agent||!!link?.busy||working||!!info&&busy}
                onClick={()=>{
                  if(info||setup){expand(id);return}
                  setDetails(id);void s.check(id);
                }}>{expanded?'Close':info?'Choose':preview?'Preview':ollama&&!s.server?'Add server':setup?'Set up':'Connect'}</button>
            </div>
            {expanded&&<div className="provider-detail">
              {info&&<label>Director model<select aria-label={name+' Director model'} value={model}
                onChange={e=>setModels({...models,[id]:e.target.value})}>
                <option value="">Provider default{info.current_model?' · '+info.current_model.replace(/^studio-ollama\//,''):''}</option>
                {info.models.map(m=><option key={m} value={m}>{m.replace(/^studio-ollama\//,'')}</option>)}
              </select></label>}
              {ollama&&<>
                <p>Enter a trusted server reachable from this computer. Choose a coding model with tool support and 64K or more context. Tasks send project context to that server.</p>
                <form onSubmit={e=>{e.preventDefault();void configure(url.trim())}}>
                  <input aria-label="Ollama server address" value={url} disabled={working||locked} placeholder="http://nas.local:11434" onChange={e=>setUrl(e.target.value)}/>
                  <button className="deck-btn" disabled={scanning||locked||!url.trim()}>{working?'Checking…':'Find models'}</button>
                  {s.server&&<button className="deck-btn" type="button" disabled={scanning||locked} onClick={()=>void configure(null)}>Forget</button>}
                </form>
                {locked&&<p>Close the active Ollama sessions before changing servers.</p>}
                {s.server&&<p>{s.server.models.length} models on {s.server.url} · {s.server.models.slice(0,4).join(', ')}</p>}
              </>}
              {link?.error&&<p role="alert">{link.error}</p>}
              {error&&<p role="alert">{error}</p>}
              {ollama&&<details className="tunnel-help">
                <summary>Connect through SSH</summary>
                <p>For Ollama listening on the server’s localhost port 11434, enter your SSH username and host. Enter passwords only in your terminal.</p>
                <label>SSH destination<input autoComplete="off" spellCheck={false} value={sshTarget}
                  placeholder="user@nas.local" onChange={e=>setSshTarget(e.target.value)}/></label>
                {sshTarget&&!tunnel&&<p>Use username@hostname or username@IPv4 with no spaces or port.</p>}
                {tunnel&&<>
                  <p>Run this command in your terminal. Keep it open while using Studio.</p>
                  {command(tunnel)}
                </>}
                <p>With the tunnel open, use {tunnelUrl} and select Find models.</p>
                <button className="deck-btn" disabled={working||locked} onClick={()=>{setUrl(tunnelUrl);setError('')}}>Use tunnel address</button>
              </details>}
              {!preview&&(!info||missing)&&<>
                {missing&&<p>Install {tool} on this computer{tool==='OpenCode'?' with npm, then refresh.':'.'}</p>}
                {missing&&tool==='OpenCode'&&command('npm install -g @opencode/cli')}
                {login?<><p>Run this in your terminal, finish signing in, then refresh.</p>{command(login)}</>:
                  <p>OpenCode runs the agent on this computer and connects to your Ollama server.</p>}
              </>}
              <div className="provider-links">
                {!preview&&<button className="deck-btn" onClick={()=>void guide(id)}>{missing?'Installation guide':'Setup guide'} ↗</button>}
                {!missing&&!info&&(!ollama||s.server)&&<button className="deck-btn" disabled={scanning} onClick={()=>void s.check(id)}>{preview?'Load sample models':'Connect'}</button>}
                {info&&<button className="deck-btn" disabled={busy} onClick={()=>void choose(id,model).then(()=>s.setOpen(false))}>Use for Director</button>}
              </div>
            </div>}
          </section>
        })}
        {s.error&&<p role="alert">{s.error}</p>}
      </div>
      <footer><div><label><input type="checkbox" checked={s.automatic} disabled={scanning} onChange={e=>s.auto(e.target.checked)}/> {preview?'Load sample models automatically':'Automatically connect configured providers'}</label>
        <p>{preview?'The preview uses simulated responses.':'Connection checks list models without sending a prompt.'}</p></div>
        <button className="deck-btn" disabled={scanning} onClick={s.scan}>{scanning?'Checking…':'Refresh'}</button>
        <button className="deck-btn" onClick={()=>s.setOpen(false)}>{ready?'Done':'Later'}</button>
      </footer>
    </dialog>
  </div>;
}
