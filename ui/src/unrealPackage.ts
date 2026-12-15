import {call} from './game';
export type PackageTarget={path:string;kind:string;archive?:string;archives?:string[];build_id?:string;stale_reason?:string};
type Progress={ticket:string;automatic:boolean;cancelled:boolean;phase?:string};
const packaging=new Map<number,Progress>();
const change='studio-unreal-archive';
export const packageState=(id:number)=>packaging.get(id);
export function watchPackages(callback:()=>void){
  window.addEventListener(change,callback);
  return ()=>window.removeEventListener(change,callback);
}
function refresh(){window.dispatchEvent(new Event(change))}
export function preferredArchive(id:number){return localStorage.getItem('unreal-archive-'+id)||undefined}
export function chooseArchive(id:number,path?:string){
  try{
    if(path)localStorage.setItem('unreal-archive-'+id,path);
    else localStorage.removeItem('unreal-archive-'+id);
  }catch{ /* A full preferences store must not invalidate a successful package. */ }
  finally{refresh()}
}
export async function cancelPackage(projectId:number){
  const job=packaging.get(projectId);
  if(!job)return;
  packaging.set(projectId,{...job,cancelled:true});refresh();
  for(let retry=0;retry<4&&packaging.get(projectId)?.ticket===job.ticket;retry++){
    if(await call<boolean>('cancel_package',{projectId,ticket:job.ticket}))return;
    await new Promise(resolve=>setTimeout(resolve,150));
  }
}
export async function packageGame(projectId:number,automatic=false,signal?:AbortSignal){
  if(signal?.aborted)throw Error('Packaging cancelled.');
  if(packaging.has(projectId))throw Error('Packaging is already running for this game.');
  const ticket=crypto.randomUUID();
  packaging.set(projectId,{ticket,automatic,cancelled:false});refresh();
  const stop=()=>{void cancelPackage(projectId).catch(()=>{})};
  signal?.addEventListener('abort',stop);
  const unsubscribe=window.__TAURI__.event?.listen?.('studio://packaging',({payload}:any)=>{
    const current=packaging.get(projectId);
    if(current?.ticket===ticket&&payload?.ticket===ticket&&typeof payload.phase==='string'){
      packaging.set(projectId,{...current,phase:payload.phase});refresh();
    }
  });
  try{
    const result=await call<PackageTarget>('package_unreal',{projectId,ticket,automatic});
    if(signal?.aborted||packaging.get(projectId)?.cancelled)throw Error('Packaging cancelled.');
    if(!result?.archive||!result.build_id)throw Error('Unreal did not return a verified packaged player.');
    chooseArchive(projectId,result.archive);
    return result;
  }finally{
    void unsubscribe?.then((off:()=>void)=>off()).catch(()=>{});
    signal?.removeEventListener('abort',stop);
    packaging.delete(projectId);refresh();
  }
}
export async function verifyPlayer(projectId:number,archive?:string,since?:number){
  const result=await call<PackageTarget|null>('latest_build',{projectId,engine:'Unreal',archive,verify:true,since});
  if(!result?.archive||!result.build_id||result.kind.endsWith(' project')||result.kind==='Browser')
    throw Error('No verified Unreal player. Package the game under Builds before QA.');
  if(result.stale_reason)throw Error(result.stale_reason);
  return result;
}
export async function ensureUnrealPackage(projectId:number,since:number,signal?:AbortSignal){
  // Do not reuse a successful cook from an older integration or the user's pinned variant.
  try{
    const result=await verifyPlayer(projectId,undefined,since);
    if(!result.archive?.startsWith('Builds/'))throw Error('The staging folder is temporary. Archive this player under Builds.');
    return result;
  }
  catch(error){
    if(signal?.aborted)throw error;
    try{return await packageGame(projectId,true,signal)}
    catch(failure){
      throw Error(String(failure).replace(/^Error: /,'')+' Continue build retries packaging without repeating completed assignments.');
    }
  }
}
