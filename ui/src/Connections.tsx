import {useEffect,useRef,useState} from 'react';
import {Icon,ICONS,tintFor} from './kit';
import {Portrait} from './pixel';
import {call} from './game';
import {accountLabel,builtinNames,hostTool,isServer,loginCommand,modelName,ollamaTunnel,tunnelUrl,type ProviderSetup} from './providerSetup';
import type {ConnectInfo,ProbeResult} from './types';
import type {Job} from './specialists';
import {providerProof} from './providerProof';
import './providers.css';
export {accountLabel} from './providerSetup';

type Props={setup:ProviderSetup;catalogs:Record<string,ConnectInfo>;busy:boolean;locked:(id:string)=>boolean;
  project?:number|null;jobs?:Job[];channels?:Record<string,{turn?:string}>;
  current:string;currentModel?:string;choose:(id:string,model:string)=>Promise<void>};
export function Connections({setup:s,catalogs,busy,locked=()=>false,current,currentModel,choose,project=null,jobs=[],channels={}}:Props){
  const dialog=useRef<HTMLDialogElement>(null);
  const {details,setDetails,preview}=s;
  const [url,setUrl]=useState('');
  const [apiKey,setApiKey]=useState('');
  const [sshTarget,setSshTarget]=useState('');
  const tunnel=ollamaTunnel(sshTarget);
  const [working,setWorking]=useState(false);
  const [test,setTest]=useState<{id:string;project:number|null;status:string;failed?:boolean}>();
  const [replies,setReplies]=useState<Record<string,number>>({});
  const previous=useRef<Record<string,{turn?:string}>>({});
  useEffect(()=>{previous.current={};setReplies({})},[project]);
  useEffect(()=>{
    for(const [id,channel] of Object.entries(channels)){
      if(channel.turn==='Replied'&&previous.current[id]?.turn!=='Replied'){
        const now=Date.now();
        setReplies(old=>({...old,[id]:now}));
      }
    }
    previous.current=channels;
  },[channels,project]);
  const [applying,setApplying]=useState('');
  const [error,setError]=useState('');
  const [copied,setCopied]=useState('');
  const [models,setModels]=useState<Record<string,string>>({});
  const waiting=useRef(false);
  const rows=Object.entries(builtinNames).map(([id,name])=>({id,name,agent:s.agents.find(a=>a.id===id),link:s.links[id],info:catalogs[id]}))
    .filter(row=>!preview||row.agent);
  const ready=rows.filter(r=>r.info?.models.length).length;
  const selected=rows.find(r=>r.id===current&&r.info);
  useEffect(()=>{
    if(!copied)return;
    const timer=window.setTimeout(()=>setCopied(''),2500);
    return ()=>window.clearTimeout(timer);
  },[copied]);
  useEffect(()=>{
    if(s.open){
      if(!dialog.current?.open)dialog.current?.showModal();
      const focus=()=>{if(waiting.current){waiting.current=false;s.scan()}};
      window.addEventListener('focus',focus);
      return ()=>window.removeEventListener('focus',focus);
    }
    dialog.current?.close();
  },[s.open,s.automatic]);
  const editing=isServer(details)?s.servers[details]:null;
  useEffect(()=>{setUrl(editing?.url||'');setApiKey('')},[details,editing?.url]);
  useEffect(()=>{
    if(!s.open){setError('');setCopied('');setSshTarget('');setModels({});waiting.current=false;return}
    const panel=dialog.current?.querySelector('.provider-detail');
    const row=panel?.parentElement;
    if(row)row.scrollIntoView({block:row.clientHeight>(row.parentElement?.clientHeight||0)?'start':'nearest'});
  },[s.open,details]);
  async function guide(id:string){
    setError('');waiting.current=true;
    try{await call('provider_guide',{id})}catch(e){waiting.current=false;setError(String(e))}
  }
  async function configure(id:string,value:string|null){
    setError('');setWorking(true);
    try{await s.configure(id,value,apiKey.trim());setApiKey('');setModels(old=>({...old,[id]:''}))}
    catch(e){setError(String(e))}finally{setWorking(false)}
  }
  function expand(id:string){setError('');setCopied('');setDetails(details===id?'':id)}
  async function runTest(id:string){
    if(working||busy||preview)return;
    setWorking(true);
    setTest({id,project,status:'Waiting for the provider…'});
    try{
      const result=await call<ProbeResult>('probe_agent',{id,projectId:project});
      setTest({id,project,failed:!result.ok,status:result.ok?'Default CLI test completed. Test your chosen model in Direct chat.':'Test failed. Check sign-in and quota, then refresh.'});
    }catch(e){setTest({id,project,failed:true,status:'Could not run the test. '+String(e)})}
    finally{setWorking(false)}
  }
  async function apply(id:string,model:string){
    if(applying||busy)return;
    setError('');setApplying(id);
    try{await choose(id,model);s.setOpen(false)}
    catch(e){setError('Could not switch the Director. '+String(e))}
    finally{setApplying('')}
  }
  function command(text:string){
    return <div className="provider-command"><code>{text}</code><button className="deck-btn" aria-label={'Copy '+text} aria-live="polite" onClick={async()=>{
      try{await navigator.clipboard.writeText(text);setError('');setCopied(text);waiting.current=true}catch{setError('Select the command and copy it manually.')}
    }}>{copied===text?'Copied':'Copy'}</button></div>;
  }
  const scanning=s.scanning||working||!!applying||Object.values(s.links).some(l=>l.busy);
  const help=preview?'Try sample models here. Connect real providers in the desktop app.':
    selected?selected.name+' is selected for the Director. Change its model or choose another provider.':
    ready?'Choose a provider and model for the Director. You can assign others in Team models.':
    scanning?'Checking installed tools, sign-in and available models on this computer.':
    'Connect one provider to start. Open a provider for installation and sign-in help.';
  return <div className="session-summary">
    <button className="account-toggle provider-toggle" aria-label="AI providers" aria-haspopup="dialog" aria-expanded={s.open} onClick={()=>s.setOpen(true)}>
      <Icon d={ICONS.plug} size={15}/> {preview?'Demo providers':'AI providers'} <b data-ready={!preview&&ready>0}>{preview?'Preview':ready?ready+' model list'+(ready===1?'':'s')+' ready':scanning?'Finding…':'Set up'}</b>
    </button>
    <dialog ref={dialog} className="provider-dialog" aria-labelledby="provider-title" aria-describedby="provider-help" onClose={()=>s.setOpen(false)}>
      <header><Portrait role="ninja" size={44}/><div><h2 id="provider-title">{preview?'AI providers · Browser preview':'Connect your AI'}</h2>
        <p id="provider-help" aria-live="polite">{help}</p></div>
        <button className="iconbtn" aria-label="Close providers" onClick={()=>s.setOpen(false)}><Icon d={ICONS.x}/></button>
      </header>
      {s.error&&<p className="provider-scan-error" role="alert">Could not check providers. {s.error} Select Refresh to try again.</p>}
      <div className="provider-scroll">
        {rows.map(({id,name,agent,link,info})=>{
          const tool=hostTool(id,agent);
          const server=isServer(id);
          const saved=s.servers[id];
          const blocked=locked(id);
          const login=loginCommand(id,agent);
          const missing=agent&&!agent.installed;
          const unavailable=!agent&&!s.scanning&&!preview;
          const checking=(!agent&&!unavailable)||agent?.auth==='checking'||!!link?.busy;
          const proof=providerProof(id,project,s.open?jobs:[],channels[id]?.turn,replies[id]);
          const tested=test?.id===id&&test.project===project?test:undefined;
          if(tested?.failed)proof.failure=tested.status;
          const status=preview?'Demo':proof.failure?'Review turn':info?info.models.length?'Models listed':'Session open':unavailable?'Unavailable':link?.busy?'Connecting…':missing?'Not installed':server&&!saved?'No server':link?.error?'Check setup':accountLabel(agent);
          const chosen=models[id]??(current===id?currentModel:'');
          const model=chosen&&info?.models.includes(chosen)?chosen:'';
          const setup=missing||unavailable||server&&!saved||agent?.auth==='signed out'||!!link?.error;
          const expanded=details===id;
          const panel='provider-details-'+id;
          const action=expanded?'Collapse':info?current===id?'Model':'Choose':preview?'Preview':
            server&&!saved&&!missing?'Add server':setup?'Set up':checking?'Details':'Connect';
          const canConnect=!!agent&&!missing&&(!server||saved)&&!info&&!checking;
          const showCommand=!preview&&!info&&!checking&&login&&(unavailable||missing||agent?.auth==='signed out'||!!link?.error||agent?.auth==='unknown');
          const subtitle=tool===name?'Command line':tool;
          return <section key={id} data-ready={!!info&&!proof.failure} data-expanded={expanded} data-attention={!!proof.failure||!!link?.error||agent?.auth==='signed out'}>
            <div className="provider-row">
              <span className="provider-initial" aria-hidden="true" style={{color:tintFor(id)}}>{name[0]}</span>
              <button className="provider-info" disabled={!!applying||working} onClick={()=>expand(id)} aria-expanded={expanded} aria-controls={expanded?panel:undefined}>
                <strong>{name}{current===id&&info&&<em>Director</em>}</strong>
                <small>{info?subtitle+' · '+info.models.length+(info.models.length===1?' model':' models'):subtitle}</small>
              </button>
              <span className="provider-state" data-checking={checking&&!info&&!preview}>{!preview&&(info&&!proof.failure?<Icon d={ICONS.check} size={15}/>:<i/>)}{status}</span>
              <button className="deck-btn provider-action" aria-label={action+' '+name} aria-expanded={expanded} aria-controls={expanded?panel:undefined}
                disabled={working||!!applying}
                onClick={()=>{
                  expand(id);
                  if(!expanded&&!setup&&canConnect)void s.check(id);
                }}>{action}</button>
            </div>
            {expanded&&<div className="provider-detail" id={panel}>
              {!preview&&agent&&<div className="provider-proof">
                <p>{agent.installed?'Installed · '+accountLabel(agent):'Not installed'} · {info?info.models.length+' models listed':'Model list unavailable'}</p>
                <p>Last successful turn · {proof.last}</p>
                {proof.failure&&<p role="alert">{proof.failure}</p>}
                {info&&<details>
                  <summary>Test a message · usage may cost money</summary>
                  {['codex','mcode'].includes(id)?<>
                    <p>Send “Reply with exactly OK.” using the CLI default model. This uses your account quota and may incur a charge.</p>
                    <button className="deck-btn" disabled={scanning||busy} onClick={()=>void runTest(id)}>Send test message</button>
                    {tested&&!tested.failed&&<p role="status">{tested.status}</p>}
                  </>:<p>In Direct chat, choose {name} and your model, then send “Reply with exactly OK.” This uses your account quota and may incur a charge.</p>}
                </details>}
              </div>}
              {info&&<label>Director model<select aria-label={name+' Director model'} title={modelName(model||info.current_model||'Provider default')} value={model} disabled={!!applying||working}
                onChange={e=>setModels({...models,[id]:e.target.value})}>
                <option value="">Provider default{info.current_model?' · '+modelName(info.current_model):''}</option>
                {info.models.map(m=><option key={m} value={m}>{modelName(m)}</option>)}
              </select></label>}
              {info&&busy&&<p role="status">You can switch models when the Director finishes this turn.</p>}
              {!info&&checking&&!missing&&<p role="status">{link?.busy?'Requesting the model list from '+tool+'…':'Checking '+tool+' on this computer…'}</p>}
              {!preview&&(missing||unavailable)&&<div className="provider-step">
                <strong>{unavailable?'Check '+tool:'Install '+tool}</strong>
                <p>{unavailable?'Studio couldn’t check this tool. Verify the installation, then select Refresh.':'Install it on this computer, then select Refresh.'}</p>
                {tool==='OpenCode'&&command('npm install -g @opencode/cli')}
                <button className="deck-btn" onClick={()=>void guide(id)}>Installation guide ↗</button>
              </div>}
              {showCommand&&<div className="provider-step">
                <strong>Sign in to {name}</strong>
                <p>Run this command in a terminal and follow the prompts. Return here and select Refresh.</p>
                {command(login)}
              </div>}
              {!preview&&!info&&!showCommand&&!checking&&login&&agent&&<p>Select Connect to request the model list from {tool}.</p>}
              {!preview&&(id==='codex'||id==='claude')&&<p className="provider-privacy"><Icon d={ICONS.shield} size={15}/>Studio requests temporary sessions. Existing {name} chats stay untouched.</p>}
              {server&&<>
                <p>{id==='magnitude'?'Enter your Magnitude address and the API key from Magnitude Settings → Network access.':'Enter a trusted Ollama server.'} Studio sends it project context. Use a coding model with tool support.</p>
                <form onSubmit={e=>{e.preventDefault();void configure(id,url.trim())}}>
                  <input aria-label={name+' address'} value={url} disabled={working||blocked}
                    placeholder={id==='magnitude'?'http://100.82.235.9:10100/inference/v1':'http://nas.local:11434'} onChange={e=>setUrl(e.target.value)}/>
                  {id==='magnitude'&&<input aria-label="API key" type="password" autoComplete="off" value={apiKey} disabled={working||blocked}
                    placeholder={saved?.keyed?'API key saved':'API key'} onChange={e=>setApiKey(e.target.value)}/>}
                  <button className="deck-btn" disabled={scanning||blocked||!url.trim()}>{working?'Checking…':'Find models'}</button>
                  {saved&&<button className="deck-btn" type="button" disabled={scanning||blocked} onClick={()=>void configure(id,null)}>Forget</button>}
                </form>
                {blocked&&<p>Close the active {name} sessions before changing servers.</p>}
                {saved&&<p>{saved.models.length} models on {saved.url} · {saved.models.slice(0,4).join(', ')}</p>}
              </>}
              {link?.error&&<p role="alert">{link.error}</p>}
              {error&&<p role="alert">{error}</p>}
              {id==='ollama'&&<details className="tunnel-help">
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
                <button className="deck-btn" disabled={working||blocked} onClick={()=>{setUrl(tunnelUrl);setError('')}}>Use tunnel address</button>
              </details>}
              {(!missing&&!unavailable||info)&&<div className="provider-links">
                {!preview&&<button className="deck-btn" onClick={()=>void guide(id)}>Setup guide ↗</button>}
                {canConnect&&<button className="deck-btn provider-primary" disabled={!!applying||working} onClick={()=>void s.check(id)}>{preview?'Load sample models':link?.error?'Retry connection':'Connect'}</button>}
                {info&&<button className="deck-btn provider-primary" disabled={busy||!!applying||working} onClick={()=>void apply(id,model)}>{applying===id?'Switching…':'Use for Director'}</button>}
              </div>}
            </div>}
          </section>
        })}
      </div>
      <footer><div><label><input type="checkbox" checked={s.automatic} disabled={scanning} onChange={e=>s.auto(e.target.checked)}/> {preview?'Load sample models automatically':'Automatically connect configured providers'}</label>
        <p>{preview?'The preview uses simulated responses.':'Connection checks list models without sending a prompt.'}</p></div>
        <button className="deck-btn" disabled={scanning} onClick={s.scan}><Icon d={ICONS.refresh}/>{scanning?'Checking…':'Refresh'}</button>
        <button className="deck-btn" onClick={()=>s.setOpen(false)}>{ready?'Done':'Later'}</button>
      </footer>
    </dialog>
  </div>;
}
