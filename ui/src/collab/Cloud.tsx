import {useEffect,useState} from 'react';
import {call} from '../game';
import {CopyText} from '../CopyText';
import {AwsSetup,Machines} from './Machines';
import {parseSpace,snapshot} from './board.ts';
import {errorText,readRemote,type WorkspaceState} from './workspace';
import type {Workspace} from './types';

type Status={origin:string|null;installed:boolean;login:string|null;disabled:boolean};
type Remote=Awaited<ReturnType<typeof readRemote>>;
export function Cloud({state,back}:{state:WorkspaceState;back:()=>void}){
  if(state.session?.fleet)return <Machines state={state} back={back}/>;
  return <>
    {!state.session?.repo&&!window.__TAURI__?.preview&&<AwsSetup state={state} back={back}/>}
    <GitHub state={state} back={back}/>
  </>;
}
function GitHub({state,back}:{state:WorkspaceState;back:()=>void}){
  const s=state.session!;
  const [status,update]=useState<Status>(),[repo,choose]=useState(''),[waiting,wait]=useState(false);
  const [found,show]=useState<{remote:Remote;space:Workspace}>(),[ok,agree]=useState(false),[error,fail]=useState('');
  const [confirm,unlink]=useState(false);
  const demo=!!window.__TAURI__?.preview;
  useEffect(()=>{
    if(s.repo)return;
    let alive=true;
    call<Status>('github_status',{projectId:s.project.id}).then(r=>{if(alive){update(r);choose(old=>old||r.origin||'')}})
      .catch(e=>{if(alive)fail(errorText(e))});
    return ()=>{alive=false};
  },[s.repo,s.project.id]);
  const busy=waiting||s.busy;
  const active=s.space.tasks.some(t=>t.stage==='claimed'&&t.device===s.device);
  async function check(){
    wait(true);fail('');show(undefined);agree(false);
    try{
      const remote=await readRemote(repo.trim());
      if(!remote.revision&&!remote.writable)throw Error('A collaborator with write access must publish the first board.');
      const space=remote.data===null?parseSpace(snapshot(s.space)):parseSpace(remote.data);
      show({remote,space});
    }catch(e){fail(errorText(e))}finally{wait(false)}
  }
  const creating=found&&found.remote.revision===null;
  const matching=found&&found.space.id===s.space.id;
  return <div className="ct-cloud">
    <article className="ct-block">
      <h3>{s.repo?'Connected team':'Share through GitHub'}</h3>
      {demo&&<p className="ct-notice">Browser demo · All repositories and writes are simulated on this device.</p>}
      {s.repo?<><b>{s.repo}</b>
        <p>Signed in as {s.actor} · {s.writable?'Write access':'Read only'} · Revision {state.revision.slice(0,10)}</p>
        <p>Access follows the private repository. Add collaborators on GitHub. Writers can claim assignments and review handoffs.</p>
        <CopyText label="Copy join instructions" value={'Open your local copy of '+s.space.name+' in Ultra Studio. Go to Cloud & Teams → Cloud sync. Check '+s.repo+' and choose Join team. Your GitHub CLI needs access to that private repository. Sync game files separately.'}/>
        <hr/>
        {confirm?<><p>Disconnecting restores your separate local board. The GitHub board and its history stay available to collaborators.</p>
          {active&&<p role="alert">You still have claimed work. Disconnecting leaves those claims on the team and does not stop workers.</p>}
          <div className="ct-actions"><button className="ct-btn" onClick={()=>unlink(false)}>Cancel</button>
          <button className="ct-btn" disabled={busy} onClick={()=>{state.disconnect();back()}}>Disconnect this device</button></div></>:
          <button className="ct-btn" disabled={busy} onClick={()=>unlink(true)}>Disconnect…</button>}
      </>:<>
        <p>Use a private GitHub repository with at least one commit. Choose a dedicated private repository if the game itself is public.</p>
        {status&&<small>{status.disabled?'GitHub is off in this session. Local assignments still work.':status.login?'GitHub CLI · '+status.login:
          status.installed?'Sign in with GitHub CLI, then reopen Cloud sync.':'Install GitHub CLI and sign in through Studio’s GitHub panel.'}</small>}
        <label>Private repository<input aria-label="Private repository" placeholder="owner/repository" disabled={busy} autoComplete="off" value={repo}
          onChange={e=>{choose(e.target.value);show(undefined);fail('');agree(false)}}/></label>
        <button className="ct-btn" disabled={busy||!repo.trim()} onClick={()=>void check()}>{waiting?'Checking…':'Check repository'}</button>
        {found&&<div className="ct-check">
          <strong>{creating?'Create a team board':'Team found'} · {found.remote.repo}</strong>
          <p>{found.space.name} · {found.space.engine} · {found.space.tasks.length} assignments · {found.space.templates.length} templates</p>
          <p>{creating?'The local board will be copied to a new branch. The local copy stays here.':
            'Joining opens the shared board. Your local board stays separate and no project files change.'}</p>
          {!creating&&!matching&&<small>Verify this is the same game before connecting this checkout.</small>}
          <details><summary>{creating?'Review everything to be published':'Review shared data'}</summary>
            <pre>{JSON.stringify(found.space,null,2)}</pre></details>
          {active&&<p role="alert">Release or hand off local claims before connecting.</p>}
          <label className="ct-cloud-confirm"><input type="checkbox" checked={ok} disabled={busy} onChange={e=>agree(e.target.checked)}/>
            <span>I reviewed the board. {creating?'Publish it':'Connect this project'} as {found.remote.login}. Board edits will be visible in repository history.</span></label>
          <button className="ct-btn ct-primary" disabled={!ok||active||busy} onClick={async()=>{
            fail('');try{await state.connect(found.remote);back()}catch(e){fail(errorText(e));agree(false)}
          }}>{busy?'Connecting…':creating?'Publish board':'Join team'}</button>
        </div>}
      </>}
      {error&&<p role="alert">{error}</p>}
    </article>
    <aside className="ct-block">
      <h3>What teammates share</h3>
      <p>Assignments, scopes, review notes, handoffs and published game direction and specialist prompts.</p>
      <p>Each saved change creates a commit on <code>ultra-studio-teams</code>. Every repository reader can see the history, even after an item is removed.</p>
      <hr/><h3>What stays local</h3>
      <p>AI logins, model choices, conversations, raw worker reports and permission decisions. Only a person at this computer can launch its workers.</p>
      <p>Sync the actual game code and assets through your normal source control. Reference a commit in a handoff so the next specialist can check their copy.</p>
    </aside>
  </div>
}
