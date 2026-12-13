import {useEffect,useRef,useState} from 'react';
import {Icon} from './kit';

import type {AgentStatus} from './types';

export function accountLabel(agent?:AgentStatus){
  if(!agent||agent.auth==='checking')return 'Checking…';
  if(!agent.installed)return 'Not installed';
  if(agent.auth.startsWith('signed in'))return 'Signed in';
  if(agent.auth==='signed out')return 'Signed out';
  return 'Sign-in unknown';
}
export function Connections({agents,scan,scanning}:{agents:AgentStatus[];scan:()=>void;scanning:boolean}){
  const [open,setOpen]=useState(false);
  const wrap=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(!open)return;
    const close=(e:MouseEvent)=>{if(!wrap.current?.contains(e.target as Node))setOpen(false)};
    const escape=(e:KeyboardEvent)=>{if(e.key==='Escape')setOpen(false)};
    document.addEventListener('mousedown',close);
    document.addEventListener('keydown',escape);
    return ()=>{document.removeEventListener('mousedown',close);document.removeEventListener('keydown',escape)};
  },[open]);
  const rows=[['codex','Codex'],['claude','Claude'],['mcode','MiniMax']].map(([id,name])=>{
    const agent=agents.find(a=>a.id===id);
    const label=accountLabel(agent);
    return {name,agent,label,state:label==='Signed in'?'verified':!agent||agent.auth==='checking'?'checking':!agent.installed?'missing':'unknown'};
  });
  return <div ref={wrap} className="session-summary">
    <button className="account-toggle" aria-label="Provider installation and sign-in" aria-expanded={open} onClick={()=>setOpen(!open)}>
      {rows.map(r=><span key={r.name} data-state={r.state} title={r.name+' · '+(r.agent?.installed?'Installed · ':'')+r.label}>
        <i/>{r.name}<small>{r.label}</small>
      </span>)}
      <Icon d="M6 9l6 6 6-6" size={12}/>
    </button>
    {open&&<div className="session-list accounts">
      <header><strong>AI providers</strong><button className="iconbtn" title="Refresh sign-in status" aria-label="Refresh sign-in status" onClick={scan} disabled={scanning}><Icon d="M20 11a8 8 0 1 0-2.6 6.5M20 5v6h-6"/></button></header>
      {rows.map(r=><div key={r.name}><b>{r.name}</b><span>{r.agent?.installed?'Installed':r.agent?'Missing':'Checking…'}</span><small>{r.agent?.installed?r.label:'—'}</small></div>)}
    </div>}
  </div>;
}
