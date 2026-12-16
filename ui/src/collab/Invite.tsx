import {useEffect,useRef,useState} from 'react';
import {Icon,ICONS} from '../kit';
import {paidNow} from './aws.ts';
import type {WorkspaceState} from './workspace';
import './invite.css';

type Props={state:WorkspaceState;compact?:boolean};
type Phase='idle'|'copying'|'copied'|'error'|'blocked'|'shown';
const linkIcon='M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.8 1.8M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.8-1.8';
const privacy='Send privately. The link works once, expires in 15 minutes and grants permission to edit this board.';
const directions=<>On the other computer, open the same game in Studio. Open the invite link or copy it and click <b>Join team</b>.</>;

export function InviteButton({state,compact}:Props){
  const s=state.session,fleet=s?.fleet;
  if(!s||!fleet?.owner||!paidNow(fleet.paidThrough))return null;
  return <InviteControl key={fleet.endpoint+s.space.id+fleet.key} state={state} compact={compact}/>;
}

function InviteControl({state,compact}:Props){
  const [phase,setPhase]=useState<Phase>('idle');
  const anchor=useRef<HTMLDivElement>(null);
  const active=useRef(false),sending=useRef(false);
  // Retain a link only on clipboard failure so retries don't issue more invitations.
  const fallback=useRef('');
  const manual=phase==='blocked'||phase==='shown';
  useEffect(()=>{
    active.current=true;
    return ()=>{active.current=false;fallback.current=''};
  },[]);

  function reset(){
    fallback.current='';
    setPhase('idle');
  }
  useEffect(()=>{
    if(!manual&&phase!=='copied')return;
    const timer=setTimeout(reset,phase==='copied'?5000:phase==='shown'?20000:60000);
    const hide=()=>{if(document.hidden)reset()};
    document.addEventListener('visibilitychange',hide);
    return ()=>{
      clearTimeout(timer);
      document.removeEventListener('visibilitychange',hide);
    };
  },[phase,manual]);
  useEffect(()=>{
    if(!compact||phase==='idle'||phase==='copying')return;
    const outside=(e:PointerEvent)=>{if(!anchor.current?.contains(e.target as Node))reset()};
    const escape=(e:KeyboardEvent)=>{if(e.key==='Escape')reset()};
    document.addEventListener('pointerdown',outside);
    document.addEventListener('keydown',escape);
    return ()=>{
      document.removeEventListener('pointerdown',outside);
      document.removeEventListener('keydown',escape);
    };
  },[phase,compact]);

  async function copy(){
    if(sending.current||phase==='copied'||state.session!.busy)return;
    sending.current=true;
    setPhase('copying');
    try{
      const link=fallback.current||await state.awsInvite();
      fallback.current='';
      if(!active.current)return;
      try{
        await navigator.clipboard.writeText(link);
        if(active.current)setPhase('copied');
      }catch{
        if(!active.current)return;
        fallback.current=link;
        setPhase('blocked');
      }
    }catch{
      if(active.current)setPhase('error');
    }finally{sending.current=false}
  }

  const button=<span role="status" aria-atomic="true">
    <button type="button" className="ct-btn ct-primary ct-invite-copy" title={privacy} data-copied={phase==='copied'}
      disabled={state.session!.busy||phase==='copying'||phase==='copied'} onClick={copy}>
      <Icon d={phase==='copied'?ICONS.check:linkIcon}/>
      {phase==='copying'?'Copying…':phase==='copied'?'Invite link copied':manual?'Try copying again':'Copy invite link'}
    </button>
  </span>;
  const feedback=phase==='error'?<small role="alert">Couldn’t create an invite. Check your connection, refresh the board and try again.</small>:
    manual&&<div className="ct-spec">
      <small role="alert">Studio couldn’t access the clipboard. Retry or copy the link manually.</small>
      {phase==='shown'?<>
        <textarea className="ct-invite-link" aria-label="Private invite link" readOnly rows={3} autoFocus spellCheck={false}
          autoComplete="off" value={fallback.current} onFocus={e=>e.target.select()} onKeyDown={e=>{if(e.key==='Escape')reset()}}/>
        <small>Hidden in 20 seconds. Hiding the link leaves it valid until used or expired.</small>
        <button type="button" className="ct-btn" onClick={reset}>Hide link</button>
      </>:<div className="ct-actions">
        <button type="button" className="ct-btn" onClick={()=>setPhase('shown')}>Show link</button>
        <button type="button" className="ct-btn" onClick={reset}>Dismiss</button>
      </div>}
    </div>;
  if(compact)return <div className="ct-invite-compact" ref={anchor}>
    {button}
    {(phase==='copied'||feedback)&&<div className="ct-invite-popover">
      {feedback}
      {phase==='copied'&&<small>{directions}</small>}
      {phase!=='error'&&<small>{privacy}</small>}
    </div>}
  </div>;
  return <article className="ct-block ct-pc-invite">
    <div className="ct-pc-line"><h3>Invite a teammate or another computer</h3>{button}</div>
    <p>{directions}</p>
    <small>{privacy}</small>
    {feedback}
  </article>;
}
