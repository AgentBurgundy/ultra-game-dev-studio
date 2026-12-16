import {useEffect,useRef,useState} from 'react';
import {call} from '../game';
import {parseInvite} from './machinePolicy.ts';
import './incoming.css';

type Invitation=ReturnType<typeof parseInvite>;
type Pending={invite?:Invitation;accepted?:number};
export function readInvite(text:string){
  if(typeof text!=='string'||text.length>512)return;
  try{return parseInvite(text.trim())}catch{return}
}

// A link is a short-lived bearer secret. Never route it through the command
// palette, chat drafts, navigation state, telemetry or project storage.
export function useTeamInvites(){
  const [pending,set]=useState<Pending>();
  const held=useRef<Pending>();
  function replace(next?:Pending){held.current=next;set(next)}
  useEffect(()=>{
    let live=true,off:(()=>void)|undefined;
    function review(text:string){
      if(!live||held.current?.accepted!==undefined)return;
      replace({invite:readInvite(text)});
    }
    function paste(e:ClipboardEvent){
      if(e.target instanceof Element&&e.target.closest('.ct-join-panel'))return;
      const text=e.clipboardData?.getData('text/plain')??'';
      if(!/^\s*(?:ultrastudio:\/\/join\/|ultra-team-v1\|)/i.test(text))return;
      e.preventDefault();e.stopImmediatePropagation();
      review(text);
    }
    async function drain(){
      if(!live)return;
      try{
        const text=await call<string|null>('take_team_invite',{});
        if(text)review(text);
      }catch{/* Portable clients can always use paste. */}
    }
    async function listen(){
      try{
        const stop=await window.__TAURI__.event.listen('studio-team-invite',drain);
        if(!live){stop();return}
        off=stop;
      }catch{/* Still check startup on clients without native events. */}
      await drain();
    }
    window.addEventListener('paste',paste,true);
    if(!window.__TAURI__?.preview)void listen();
    return ()=>{live=false;off?.();window.removeEventListener('paste',paste,true)};
  },[]);
  useEffect(()=>{
    if(!pending)return;
    const timer=setTimeout(()=>{if(held.current===pending)replace()},pending.accepted===undefined?900000:30000);
    return ()=>clearTimeout(timer);
  },[pending]);
  return {pending,dismiss:()=>replace(),
    accept(pid:number){if(pending?.invite&&pending===held.current)replace({...pending,accepted:pid})},
    take(pid:number){
      if(!pending||pending!==held.current||pending.accepted!==pid)return;
      replace();return pending.invite;
    }};
}
export type Invites=ReturnType<typeof useTeamInvites>;
type Props={invitation:Invites;pid:number|null;game?:string;openTeams:()=>void;openGame?:()=>void;disabled?:boolean};
export function IncomingInvite({invitation,pid,game,openTeams,openGame,disabled}:Props){
  const pending=invitation.pending;
  if(!pending)return null;
  const invite=pending.invite,valid=invite&&!window.__TAURI__?.preview;
  const waiting=pending.accepted!==undefined;
  return <aside className="studio-invite" aria-label="Team invitation">
    <div><strong>{waiting?'Opening team…':valid?'Team invitation':'Check your invite'}</strong>
      <span>{!invite?'Copy the complete link from your team owner.':!valid?'Open this link in the Studio desktop app.':
        !pid?'Select the game in Studio or import the team’s checkout first.':
        <>Connect <b>{game}</b> to workspace {new URL(invite.endpoint).hostname.split('.')[0]} only if you trust the sender. Game files and AI accounts stay here.</>}</span>
    </div>
    {valid&&!waiting&&(pid?<button type="button" disabled={disabled} onClick={()=>{invitation.accept(pid);openTeams()}}>Join team</button>:
      openGame&&<button type="button" disabled={disabled} onClick={openGame}>Import game</button>)}
    <button type="button" onClick={invitation.dismiss}>Dismiss</button>
  </aside>;
}
