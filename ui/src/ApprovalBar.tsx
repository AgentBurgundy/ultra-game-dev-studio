import {useEffect,useRef,useState} from 'react';
import {call} from './game';
import {Icon,ICONS} from './kit';
import {PermCard,permissionSummary} from './panels';
import {RoutineApproval,WorkerApprovalButton,useApprovalManager} from './WorkerApprovals';
import {roleOf,type Job} from './specialists';
import type {Project} from './types';
import './approval-bar.css';

type Permission=Job['approvals'][number];
type WaitingJob={id:number;project:number;role:string;agent:string;approvals:Permission[]};
type Props={
  pid:number|null; projects:Project[]; jobs:Job[]; names:Record<string,string>;
  channels:Record<string,{perms:Permission[]}>;
  answerChat:(agent:string,requestId:number,option:string)=>Promise<void>;
  refresh:()=>Promise<unknown>; reviewArt?:()=>void;
};

export function ApprovalBar({pid,projects,jobs,names,channels,answerChat,refresh,reviewArt}:Props){
  const [background,setBackground]=useState<WaitingJob[]>([]);
  const policy=useApprovalManager();
  const [error,setError]=useState('');
  const [open,setOpen]=useState(false);
  const dialog=useRef<HTMLDialogElement>(null);
  const sequence=useRef(0);
  const current=pid??0;
  const others=projects.some(p=>p.id!==current);
  useEffect(()=>{
    if(!others){setBackground([]);return}
    let live=true,timer=0;
    async function poll(){
      const ticket=++sequence.current;
      try{
        const list=await call<WaitingJob[]>('background_approvals',{projectId:current});
        if(live&&ticket===sequence.current)setBackground(old=>!list.length&&!old.length?old:list);
      }catch{/* Keep visible requests until the next successful refresh. */}
      finally{if(live)timer=window.setTimeout(poll,1000)}
    }
    void poll();
    return ()=>{live=false;clearTimeout(timer)};
  },[current,others]);

  const active=jobs.filter(j=>j.approvals.length).map(j=>({
    id:j.id,project:j.spec.project_id,role:j.spec.role,agent:j.spec.agent,approvals:j.approvals
  }));
  const requests=[
    ...[...active,...background.filter(j=>j.project!==current)].flatMap(j=>j.approvals.map(perm=>({
      key:'job-'+j.id+'-'+perm.requestId,perm,
      title:roleOf(j.role).name+' · '+(names[j.agent]||j.agent),
      context:(projects.find(p=>p.id===j.project)?.name||'Project '+j.project)+' · Task #'+j.id,
      answer:async(optionId:string)=>{
        await call('answer_job',{projectId:j.project,id:j.id,requestId:perm.requestId,optionId});
        ++sequence.current;
        setBackground(old=>old.map(item=>item.id===j.id?{...item,approvals:item.approvals.filter(p=>p.requestId!==perm.requestId)}:item));
        if(j.project===current)await refresh();
      },
    }))),
    ...Object.entries(channels).flatMap(([agent,c])=>c.perms.map(perm=>({
      key:'chat-'+agent+'-'+perm.requestId,perm,title:names[agent]||agent,
      context:'Direct chat · '+(projects.find(p=>p.id===current)?.name||'Studio'),
      answer:(optionId:string)=>answerChat(agent,perm.requestId,optionId),
    }))),
  ];
  const first=requests[0];
  useEffect(()=>{if(!first)setOpen(false)},[!!first]);
  const automatic=policy?.grants.length??0;
  const manage=policy&&(automatic>0||!!policy.error)&&<button type="button" className="worker-approval-manage"
    onClick={policy.manage} title="Manage automatic approvals and view worker permission history">
    {automatic?'Auto · '+automatic+(automatic===1?' project':' projects'):'Check permissions'}
  </button>;
  if(!first&&reviewArt)return <div className="approval-strip art-ready" role="status">
    <Icon d={ICONS.check}/><strong>Concept art ready</strong><span>Production is waiting for your review.</span>
    <button onClick={reviewArt}>Review art</button>
    {manage}
    {policy?.enabled&&<WorkerApprovalButton compact/>}
  </div>;
  if(!first)return policy&&(automatic>0||policy.error)?<div className="approval-strip worker-auto-status" role="status">
    <Icon d={ICONS.shield} size={16}/>
    <strong>{policy.routine?'Routine edits allowed':policy.enabled?'Auto-approval is on':automatic?'Background auto-approval is on':'Check worker permissions'}</strong>
    <span title={policy.error||policy.name}>{policy.error||(policy.enabled
      ?policy.name+(policy.routine?' · Project reads and assigned edits until quit':policy.buildId?' · Until build #'+policy.buildId+' stops':' · All workers until quit')
      :'Other projects can still approve worker tools.')}</span>
    {manage}
    {policy.enabled&&<WorkerApprovalButton compact/>}
  </div>:null;
  const count=requests.length;
  return <div className="approval-strip">
    <Icon d={ICONS.shield} size={21}/>
    <strong role="alert">{count===1?'Approval needed':count+' approvals waiting'}</strong>
    <span className="permission-owner">{first.title} · {first.context}</span>
    <span className="permission-summary">{permissionSummary(first.perm.params)}</span>
    <button onClick={()=>{setError('');setOpen(true);dialog.current?.showModal()}}>{count===1?'Review request':'Review all ('+count+')'} <Icon d="M9 5l7 7-7 7" size={15}/></button>
    {manage}
    {!!active.length&&['read','edit'].includes(first.perm.params?.toolCall?.kind)&&<RoutineApproval compact/>}
    {(!!active.length||policy?.enabled)&&<WorkerApprovalButton compact={!!policy?.enabled}/>}
    <dialog className="approval-center" ref={dialog} onClose={()=>setOpen(false)} aria-label="Pending approvals">
      <header><strong>Pending approvals · {count}</strong>
        {!!active.length&&<WorkerApprovalButton/>}
        <button className="iconbtn" onClick={()=>dialog.current?.close()} aria-label="Close approvals"><Icon d={ICONS.x}/></button>
      </header>
      {(error||policy?.error)&&<p role="alert">{error||policy?.error}</p>}
      {!!active.length&&(policy?.routine?<p>Routine edits are on. These requests still need review.</p>:<RoutineApproval/>)}
      {open&&requests.map(item=><section key={item.key}>
        <h3>{item.title}</h3><small>{item.context}</small>
        <PermCard perm={item.perm} onRespond={async(_,option)=>{
          setError('');
          try{await item.answer(option)}catch(e){setError(String(e))}
        }}/>
      </section>)}
    </dialog>
  </div>;
}
