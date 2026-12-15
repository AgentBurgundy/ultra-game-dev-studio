import {createContext,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {call} from './game';
import {Icon,ICONS} from './kit';
import type {Project} from './types';
import './worker-approvals.css';

type Status={projectId:number;enabled?:boolean;busy:boolean;error?:string};
const Policy=createContext<(Status&{name:string;toggle:()=>void})|null>(null);
export const useWorkerApprovals=()=>useContext(Policy);

// Only the native job hub can change worker permissions. Never restore an
// approval from local storage, a conversation, or a pending worker request.
export function WorkerApprovals({project,switching,refresh,children}:{
  project:Project|null;switching:boolean;refresh:()=>Promise<unknown>;children:ReactNode;
}){
  const [status,setStatus]=useState<Status>();
  const [confirmFor,confirm]=useState<number>();
  const dialog=useRef<HTMLDialogElement>(null);
  const request=useRef(0);
  const id=project?.id;
  const current=status?.projectId===id?status:undefined;
  const busy=switching||!current||current.busy;

  async function sync(projectId:number,enabled?:boolean){
    const ticket=++request.current;
    setStatus({projectId,busy:true,enabled:current?.enabled});
    try{
      const value=await (enabled===undefined
        ?call<boolean>('worker_auto_approve',{projectId})
        :call<boolean>('set_worker_auto_approve',{projectId,enabled}));
      if(ticket!==request.current)return;
      if(typeof value!=='boolean')throw Error('Could not verify worker permissions.');
      setStatus({projectId,busy:false,enabled:value});
      if(enabled!==undefined){
        dialog.current?.close();
        void refresh();
      }
    }catch(e){
      if(ticket===request.current)setStatus({projectId,busy:false,enabled:current?.enabled,error:String(e)});
    }
  }
  useEffect(()=>{
    if(id)void sync(id);
    return ()=>{++request.current};
  },[id]);
  useEffect(()=>{
    if(confirmFor&&confirmFor===id&&!switching)dialog.current?.showModal();
    else dialog.current?.close();
  },[id,confirmFor,switching]);
  function toggle(){
    if(!id||busy)return;
    if(current.enabled===undefined)void sync(id);
    else if(current.enabled)void sync(id,false);
    else confirm(id);
  }
  return <Policy.Provider value={project?{...current,projectId:project.id,name:project.name,busy,toggle}:null}>
    {children}
    <dialog ref={dialog} className="worker-approval-confirm" aria-labelledby="worker-approval-title"
      onCancel={e=>{if(busy)e.preventDefault()}} onClose={()=>confirm(undefined)}>
      {project&&confirmFor===id&&<>
        <header><Icon d={ICONS.shield} size={20}/>Worker permissions</header>
        <h2 id="worker-approval-title">Auto-approve all for {project.name}?</h2>
        <p>Studio will approve pending and future tool requests from all workers on this project, including Test lab and background tasks. This stays on until you turn it off or quit Studio.</p>
        <div className="worker-risk"><Icon d={ICONS.warn} size={18}/><div>
          Workers can run commands and change files, potentially outside the project. Only enable this for a project and providers you trust.
          If a provider only offers permanent approval, it may remember that choice after you turn this off.
        </div></div>
        <p>Budget limits, provider restrictions, Direct chat settings and concept reviews stay unchanged.</p>
        {current?.error&&<p role="alert">{current.error}</p>}
        <footer>
          <button type="button" className="worker-approval-cancel" disabled={busy} onClick={()=>dialog.current?.close()}>Cancel</button>
          <button type="button" className="worker-approval-enable" disabled={busy||current?.enabled!==false}
            onClick={()=>void sync(project.id,true)}>{busy?'Enabling…':'Enable auto-approval'}</button>
        </footer>
      </>}
    </dialog>
  </Policy.Provider>;
}

export function WorkerApprovalButton({compact=false}:{compact?:boolean}){
  const policy=useWorkerApprovals();
  if(!policy)return null;
  const {name,enabled,busy,toggle}=policy;
  return <button type="button" className="worker-approval-toggle" aria-pressed={enabled}
    disabled={busy} onClick={toggle}
    title={(enabled?'Turn off auto-approval for ':enabled===false?'Review automatic permissions for ':'Check worker permissions for ')+name}>
    <Icon d={enabled?ICONS.power:ICONS.shield}/>
    {enabled===undefined?(busy?'Checking…':'Retry check'):enabled?(compact?'Turn off':'Auto-approve all · On'):'Auto-approve all'}
  </button>;
}
