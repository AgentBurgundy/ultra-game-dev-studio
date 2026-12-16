import {useEffect,useRef,useState} from 'react';
import {readInvite,type Invites} from './IncomingInvite';
import {errorText,type WorkspaceState} from './workspace';

const prompt='Paste the complete link from your team owner.';
type Invite=NonNullable<ReturnType<typeof readInvite>>;
export function useQuickJoin(state:WorkspaceState,invitation:Invites|undefined,connected:()=>void){
  const [problem,fail]=useState(''),[manual,enter]=useState(false),[joining,wait]=useState(false);
  const [joined,success]=useState(false);
  const field=useRef<HTMLInputElement>(null),lock=useRef(false),alive=useRef(false);
  const session=state.session;
  useEffect(()=>{alive.current=true;return ()=>{alive.current=false}},[]);
  useEffect(()=>{
    if(!session?.fleet)success(false);
    if(!joined)return;
    const timer=setTimeout(()=>success(false),7500);
    return ()=>clearTimeout(timer);
  },[joined,!!session?.fleet]);
  useEffect(()=>{
    if(!manual)return;
    field.current?.focus();
    const timer=setTimeout(()=>{enter(false);fail('')},900000);
    return ()=>clearTimeout(timer);
  },[manual]);
  function close(){fail('');enter(false);success(false)}
  async function join(source:'clipboard'|'manual'|Invite){
    if(lock.current||!session)return;
    lock.current=true;wait(true);fail('');
    try{
      let invite:Invite|undefined;
      if(source==='clipboard'){
        try{invite=readInvite(await navigator.clipboard.readText())}
        catch{enter(true);fail('Studio couldn’t read your clipboard. '+prompt);return}
      }else if(source==='manual'){
        invite=readInvite(field.current?.value??'');
        if(field.current)field.current.value='';
      }else invite=source;
      if(!alive.current)return;
      if(!invite){enter(true);fail(prompt);return}
      enter(false);
      if(session.repo){
        if(session.fleet?.endpoint===invite.endpoint&&session.space.id===invite.board){connected();return}
        fail('This game is already connected. Disconnect in Cloud sync before joining another team.');return;
      }
      await state.awsJoin(invite.endpoint,invite.board,invite.code);
      if(alive.current){success(true);connected()}
    }catch(e){fail(errorText(e))}
    finally{lock.current=false;wait(false)}
  }
  useEffect(()=>{
    if(!session||state.busy||lock.current)return;
    const invite=invitation?.take(session.project.id);
    if(invite)void join(invite);
  });
  const disabled=joining||session?.busy;
  const button=!session?.repo&&!window.__TAURI__?.preview&&!manual&&!invitation?.pending&&
    <button type="button" className="ct-btn ct-primary ct-quick-join" disabled={disabled}
      title="Join with a trusted invite from your clipboard" onClick={()=>void join('clipboard')}>{joining?'Joining…':'Join team'}</button>;
  const panel=joined&&session?.fleet?<div className="ct-join-panel ct-joined" role="status">
    <strong>Connected to {session.space.name}</strong><small>You can work on the board now. Choose which AI providers to share below.</small>
  </div>:manual||problem?<form className="ct-join-panel" onSubmit={e=>{e.preventDefault();if(manual&&!disabled)void join('manual')}}>
    {problem&&<p role="alert">{problem}</p>}
    {manual&&<><label>Team invite<input type="password" ref={field} aria-label="Team invite" maxLength={512} autoComplete="off"
      autoCorrect="off" autoCapitalize="none" spellCheck={false} placeholder="Paste your private invite link" required/></label>
      <small>Only join a team you trust. This connects {session?.project.name} without uploading files or starting workers.</small></>}
    <div className="ct-actions">
      {manual&&<button className="ct-btn ct-primary" type="submit" disabled={disabled}>Join team</button>}
      <button className="ct-btn" type="button" onClick={close}>{manual?'Cancel':'Dismiss'}</button>
    </div>
  </form>:null;
  return {button,panel};
}
