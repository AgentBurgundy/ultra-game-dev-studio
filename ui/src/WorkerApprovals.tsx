import {createContext,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {call} from './game';
import {Icon,ICONS} from './kit';
import type {Project} from './types';
import {activeApprovals,changeApprovals,type ApprovalChange,type Grant} from './workerPermissions';
import './worker-approvals.css';

type PolicyState={
  projectId?:number;name:string;enabled?:boolean;busy:boolean;error:string;
  grants:Grant[];buildId?:number|null;routine:boolean;trustFiles:()=>void;toggle:()=>void;manage:()=>void;
};
type Decision={
  at:number;project_id:number;job_id:number;provider:string;category:string;
  decision:'allow'|'deny'|'other';duration:'once'|'persistent'|'unknown';source:'project'|'build'|'manual'|'routine';
};
const Policy=createContext<PolicyState|null>(null);
export const useApprovalManager=()=>useContext(Policy);
export function useWorkerApprovals(){
  const policy=useApprovalManager();
  return policy?.projectId?policy:null;
}
const projectName=(projects:Project[],id:number)=>projects.find(p=>p.id===id)?.name||'Project #'+id;

function PermissionHistory({projectId}:{projectId:number}){
  const [rows,setRows]=useState<Decision[]>();
  const [error,setError]=useState('');
  const [version,reload]=useState(0);
  const [limit,setLimit]=useState(50);
  useEffect(()=>{
    let live=true;
    setError('');
    void call<Decision[]>('worker_permission_history',{projectId}).then(list=>{
      if(live)setRows(list.filter(r=>r.project_id===projectId).sort((a,b)=>b.at-a.at));
    }).catch(e=>{if(live)setError(String(e))});
    return ()=>{live=false};
  },[projectId,version]);
  return <>
    <div className="history-label">
      <strong>Worker permission history{rows&&' · '+rows.length}</strong>
      <button type="button" onClick={()=>reload(v=>v+1)}>Refresh</button>
    </div>
    {error?<p role="alert">{error}</p>:!rows?<p>Loading decisions…</p>:!rows.length?<p>No worker decisions recorded.</p>:
      <ol className="permission-history" aria-label="Worker permission history">
        {rows.slice(0,limit).map((r,i)=><li key={i}>
          <div><strong>{r.decision==='allow'?'Allowed':r.decision==='deny'?'Denied':'Other'} · {r.category}</strong>
            <time>{new Date(r.at*1000).toLocaleString()}</time></div>
          <small>{r.provider} · Task #{r.job_id} · {r.source==='manual'?'Manual':'Automatic ('+r.source+')'} · {
            r.duration==='once'?'Once':r.duration==='persistent'?<b>Provider may retain</b>:'Duration unknown'
          }</small>
        </li>)}
      </ol>}
    {rows&&rows.length>limit&&<button type="button" onClick={()=>setLimit(limit+50)}>Show earlier decisions</button>}
  </>;
}

// Native state is authoritative. Never restore grants from storage or worker messages.
export function WorkerApprovals({project,projects,buildId,switching,refresh,children}:{
  project:Project|null;projects:Project[];buildId?:number;switching:boolean;
  refresh:()=>Promise<unknown>;children:ReactNode;
}){
  const [grants,setGrants]=useState<Grant[]>();
  const [error,setError]=useState('');
  const [saving,setSaving]=useState(false);
  const [confirmFor,confirm]=useState<{id:number;build?:number;scope?:number}>();
  const [history,setHistory]=useState<number>();
  const dialog=useRef<HTMLDialogElement>(null);
  const manager=useRef<HTMLDialogElement>(null);
  const request=useRef(0);
  const writing=useRef(false);
  const id=project?.id;
  const current=grants?.find(g=>g.project_id===id);
  const busy=switching||saving||(!grants&&!error);

  async function sync(){
    if(writing.current)return;
    const ticket=++request.current;
    try{
      const next=await activeApprovals();
      if(ticket!==request.current)return;
      setGrants(old=>old?.length===next.length&&old.every((g,i)=>g.project_id===next[i].project_id&&g.build_id===next[i].build_id&&!!g.routine===!!next[i].routine)?old:next);
      setError('');
    }catch(e){if(ticket===request.current)setError(String(e))}
  }
  useEffect(()=>{
    void sync();
    const focus=()=>void sync();
    window.addEventListener('focus',focus);
    // Background builds can release their grant while another project is selected.
    const timer=grants?.length?window.setInterval(focus,3000):undefined;
    return ()=>{++request.current;clearInterval(timer);window.removeEventListener('focus',focus)};
  },[id,buildId,!!grants?.length]);
  useEffect(()=>{
    if(confirmFor&&confirmFor.id===id&&!switching)dialog.current?.showModal();
    else dialog.current?.close();
  },[id,confirmFor?.id,switching]);
  async function change(action:ApprovalChange){
    if(writing.current||switching)return;
    ++request.current;
    writing.current=true;
    setSaving(true);
    setError('');
    try{
      setGrants(await changeApprovals(grants??[],action,{projectId:id,buildId}));
      dialog.current?.close();
      void refresh();
    }catch(e){setError(String(e))}
    finally{writing.current=false;setSaving(false)}
  }
  function toggle(){
    if(!id||busy)return;
    if(!grants)void sync();
    else if(current)void change({action:'disable',projectId:id});
    else confirm({id,build:buildId,scope:buildId});
  }
  function trustFiles(){
    if(!id||busy||!grants||current||error)return;
    void change({action:'routine',projectId:id});
  }
  function manage(){
    setHistory(id??grants?.[0]?.project_id??projects[0]?.id);
    manager.current?.showModal();
    void sync();
  }
  const scope=confirmFor?.scope;
  const expired=scope!==undefined&&scope!==buildId;
  return <Policy.Provider value={{projectId:id,name:project?.name??'',grants:grants??[],buildId:current?.build_id,
    enabled:grants&&!!current,routine:!!current?.routine,busy,error,trustFiles,toggle,manage}}>
    {children}
    <dialog ref={dialog} className="worker-approval-confirm" aria-labelledby="worker-approval-title"
      onCancel={e=>{if(saving)e.preventDefault()}} onClose={()=>confirm(undefined)}>
      {project&&confirmFor&&confirmFor.id===id&&<>
        <header><Icon d={ICONS.shield} size={20}/>Worker permissions</header>
        <h2 id="worker-approval-title">Auto-approve tools for {project.name}?</h2>
        {confirmFor.build!==undefined&&<fieldset className="approval-scope">
          <legend>Duration</legend>
          <label><input type="radio" name="approval-scope" disabled={busy} checked={scope!==undefined}
            onChange={()=>confirm({...confirmFor,scope:confirmFor.build})}/>This build only · #{confirmFor.build}</label>
          <label><input type="radio" name="approval-scope" disabled={busy} checked={scope===undefined}
            onChange={()=>confirm({...confirmFor,scope:undefined})}/>All workers until Studio quits</label>
        </fieldset>}
        <p>{scope!==undefined
          ?'Studio will approve pending and new one-time requests from workers assigned to this build. Approval ends on completion, cancellation or failure. Permanent requests, trials and unrelated work stay manual.'
          :'Studio will approve pending and new tool requests from all workers on this project, including Test lab and background tasks. This stays on until you turn it off or quit Studio.'}</p>
        <div className="worker-risk"><Icon d={ICONS.warn} size={18}/><div>
          Workers can run commands and change files, potentially outside the project. Only enable this for a project and providers you trust.
          {scope===undefined&&' If a provider only offers permanent approval, it may remember that choice after you turn this off.'}
        </div></div>
        <p>Budget limits, provider restrictions, Direct chat settings and concept reviews stay unchanged.</p>
        {(expired||error)&&<p role="alert">{expired?'This build is no longer active. Close this window to review the current build.':error}</p>}
        <footer>
          <button type="button" className="worker-approval-cancel" disabled={saving} onClick={()=>dialog.current?.close()}>Cancel</button>
          <button type="button" className="worker-approval-enable" disabled={busy||!!current||expired}
            onClick={()=>void change({action:'enable',projectId:project.id,buildId:scope})}>{saving?'Enabling…':scope!==undefined?'Enable for this build':'Enable auto-approval'}</button>
        </footer>
      </>}
    </dialog>
    <dialog ref={manager} className="worker-approval-confirm worker-approval-manager" aria-labelledby="worker-manager-title"
      onClose={()=>setHistory(undefined)}>
      <header><Icon d={ICONS.shield} size={19}/>Worker permissions
        <button type="button" onClick={()=>manager.current?.close()}>Close</button>
      </header>
      <h2 id="worker-manager-title">Automatic approvals · {grants?.length??'…'}</h2>
      <p>Turning this off stops future automatic approvals. Studio cannot revoke permissions a provider has retained.</p>
      {error&&<p role="alert">{error}</p>}
      {grants?.map(g=><div className="worker-grant" key={g.project_id}>
        <div><strong>{projectName(projects,g.project_id)}</strong>
          <small>{g.routine?'Project file reads and assigned edits until Studio quits':g.build_id==null?'All workers until Studio quits':'Until build #'+g.build_id+' stops · once only'}</small></div>
        <button type="button" disabled={busy} onClick={()=>void change({action:'disable',projectId:g.project_id})}
          aria-label={'Turn off for '+projectName(projects,g.project_id)}>Turn off</button>
      </div>)}
      {!!grants?.length&&<button className="worker-stop-all" type="button" disabled={busy}
        onClick={()=>void change({action:'stopAll'})}>Turn off for all projects</button>}
      {history!==undefined&&<>
        <label className="history-select">Project
          <select value={history} onChange={e=>setHistory(Number(e.target.value))}>
            {projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <PermissionHistory key={history} projectId={history}/>
      </>}
    </dialog>
  </Policy.Provider>;
}

export function RoutineApproval({compact=false}:{compact?:boolean}){
  const policy=useWorkerApprovals();
  if(!policy||policy.enabled!==false||policy.error)return null;
  const summary='Until Studio quits, workers can read game files and edit assigned files in '+policy.name+'. Commands and unclear requests still need review.';
  const button=<button type="button" className="worker-routine" disabled={policy.busy} onClick={policy.trustFiles} title={summary}>
    <Icon d={ICONS.shield} size={15}/>Allow routine edits
  </button>;
  return compact?button:<div className="worker-routine-choice">
    <div><strong>Fewer interruptions</strong><small>{summary}</small></div>
    {button}
  </div>;
}

export function WorkerApprovalButton({compact=false}:{compact?:boolean}){
  const policy=useWorkerApprovals();
  if(!policy)return null;
  const {name,enabled,busy,toggle,buildId}=policy;
  return <button type="button" className="worker-approval-toggle" aria-pressed={enabled}
    disabled={busy} onClick={toggle}
    title={(enabled?'Turn off auto-approval for ':enabled===false?'Review automatic permissions for ':'Check worker permissions for ')+name}>
    <Icon d={enabled?ICONS.power:ICONS.shield}/>
    {enabled===undefined?(busy?'Checking…':'Retry check'):enabled?(compact?'Turn off':policy.routine?'Turn off routine edits':buildId?'Build #'+buildId+' · On':'Auto-approve all · On'):'Auto-approve all'}
  </button>;
}
