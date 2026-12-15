import {call} from './game.ts';

export type Grant={project_id:number;build_id:number|null};
export type ApprovalChange=
  | {action:'enable';projectId:number;buildId?:number}
  | {action:'disable';projectId:number}
  | {action:'stopAll'};
type Active={projectId?:number;buildId?:number};
type Invoke=(method:string,args:object)=>Promise<unknown>;
const validId=(id:unknown)=>typeof id==='number'&&Number.isSafeInteger(id)&&id>0;

export async function activeApprovals(invoke:Invoke=call):Promise<Grant[]>{
  const list=await invoke('worker_approval_projects',{});
  if(!Array.isArray(list)||list.some(g=>!validId(g?.project_id)||g.build_id!==null&&!validId(g.build_id)))
    throw Error('Could not verify worker permissions.');
  return list;
}

// Enabling is bound to the exact project and build shown at confirmation.
// Stopping approvals deliberately works across projects without switching games.
export async function changeApprovals(previous:Grant[],change:ApprovalChange,active:Active,invoke:Invoke=call):Promise<Grant[]>{
  if(change.action==='stopAll'){
    await invoke('stop_worker_approvals',{});
    return [];
  }
  const {projectId}=change;
  if(!validId(projectId))throw Error('Choose an existing project.');
  const enabled=change.action==='enable';
  const buildId=enabled?change.buildId:undefined;
  if(enabled&&(projectId!==active.projectId||previous.some(g=>g.project_id===projectId)||
    buildId!==undefined&&(!validId(buildId)||buildId!==active.buildId)))
    throw Error('Worker permissions changed. Check the active project and build.');
  const value=await invoke('set_worker_auto_approve',{projectId,enabled,buildId});
  if(value!==enabled)throw Error('Studio could not confirm the permission change. Check worker permissions again.');
  const others=previous.filter(g=>g.project_id!==projectId);
  return enabled?[...others,{project_id:projectId,build_id:buildId??null}]:others;
}
