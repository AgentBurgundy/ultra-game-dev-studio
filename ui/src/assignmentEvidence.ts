import {call,type Check,type GameIndex} from './game.ts';
import type {Job,Spec} from './specialists';
import type {Assignment} from './staffing';
import {targetFiles,runtimeMotion,primaryRigs} from './workflow.ts';
import {unrealSourceWork,unrealOutputs} from './unrealDelivery.ts';
import {modelRoles,productionRoles} from './staffing.ts';

type Digests=Record<string,string>;
type Result='changed'|'newly created'|'verified reuse'|'still missing';
export type Delivery={
  slot:number;expected:string;inputs:string;setup:string;before?:Digests;
  result?:Result;path?:string;check?:string;failure?:string;diagnostic?:string;observed?:string;motionDigest?:string;
};
export type Deliveries=Record<number,Delivery>;
const normalize=(text:string)=>text.replace(/\\/g,'/').toLowerCase();
const explicit=(scope:string)=>normalize(scope).split(',').map(p=>p.trim()).filter(p=>/\.(?:[cm]?[jt]sx?|cs|cpp|h|luau?|py|rs|html|css|glb|png|jpg|jpeg|webp|wav|mp3|ogg|fbx|blend|gltf|uasset|umap|unity|prefab|anim|controller|playable|rbx[ml]x?|shader|glsl|frag|vert|hlsl|usf|ush|wgsl)$/i.test(p));
const supported=(name:string)=>['Unity PlayMode','Unreal Automation','Roblox Studio smoke','Seeded smoke','npm run test:e2e'].includes(name);
async function hash(value:unknown){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}

// Keep the same file boundary before and after a retry. Temporary permission
// to change a shared engine module never qualifies as the intended output.
function outputs(index:GameIndex,spec:Spec,step:Assignment,scope:string){
  const {role,engine}=spec;
  const paths=targetFiles(index,scope);
  if(unrealSourceWork(engine,role,scope))return unrealOutputs(scope,index.entries).map(f=>f.path);
  if(role==='textures')return paths.filter(p=>/\.png$/i.test(p));
  if(role==='rigging')return primaryRigs(paths);
  if(modelRoles.includes(role))return paths.filter(p=>/\.glb$/i.test(p));
  if(role==='animation')return paths.filter(p=>(runtimeMotion(step)?/\.(?:[cm]?[jt]sx?|cs|anim|controller|playable|cpp|h|uasset|luau?)$/i:/\.(?:anim|glb)$/i).test(p));
  if(role==='code')return paths.filter(p=>!/\.(?:glb|png|jpg|jpeg|webp|wav|mp3|ogg|fbx|blend|gltf)$/i.test(p));
  return paths;
}
async function read(projectId:number,paths:string[]){
  const result:Digests={};
  for(let i=0;i<paths.length;i+=512){
    const part=paths.slice(i,i+512);
    const values=await call<Digests>('output_digests',{projectId,paths:part});
    // An unreadable file is still an existing file. Never count a failure
    // to read its original bytes as proof that it was created on this turn.
    for(const path of part)result[path]=values[path]??'';
  }
  return result;
}

export async function snapshot(spec:Spec,step:Assignment,index:GameIndex,dependencies:Job[]):Promise<Delivery>{
  const expected=step.scope||spec.scope;
  const required=!!expected&&!step.prepareAssets&&!step.integration&&
    (productionRoles.includes(spec.role)||['code','textures'].includes(spec.role));
  const paths=required?outputs(index,spec,step,expected):[];
  const before=required?await read(spec.project_id,paths):undefined;
  const setup=await hash([spec.role,spec.agent,spec.model,spec.engine,spec.goal,spec.scope,spec.inputs,
    index.profile.engine,[...index.profile.markers].sort(),[...index.profile.checks].sort(),dependencies.map(j=>j.id)]);
  // A prerequisite can be fixed on disk without rerunning its specialist.
  // Include changes to those inputs when deciding whether to pause a retry.
  const upstream=new Set(dependencies.flatMap(j=>targetFiles(index,j.spec.scope)));
  const inputs=await hash([expected,before,index.entries.filter(f=>upstream.has(f.path)).map(f=>[f.path,f.bytes,f.modified])]);
  return {slot:step.slot,expected,inputs,setup,before};
}

// Reuse needs a current, independent Studio check of the named component.
// An agent saying "passed" or a test recorded before assignment is insufficient.
function reuse(job:Job,path:string,history:Check[]){
  const name=normalize(path);
  const goal=normalize(job.spec.goal),report=normalize(job.reply);
  const seen=new Set<string>();
  for(const c of history){
    if(c.target||c.at<=job.started||job.ended!=null&&c.at>job.ended||!supported(c.check)||seen.has(c.check))continue;
    seen.add(c.check);
    if(c.status!=='Passed')continue;
    const check=normalize(c.check);
    if(!(goal.includes(check)||report.includes(check)))continue;
    if(normalize(c.detail).includes(name)||goal.includes(name)&&report.includes(name))return c.check;
  }
}
export function classify(delivery:Delivery,job:Job,after:Digests,history:Check[]):Pick<Delivery,'result'|'path'|'check'>{
  const required=explicit(delivery.expected);
  const found:{path:string;result:Result;check?:string}[]=[];
  for(const [path,digest] of Object.entries(after)){
    const prior=delivery.before?.[path];
    if(!digest||prior==='')continue;
    if(prior===undefined)found.push({path,result:'newly created'});
    else if(prior!==digest)found.push({path,result:'changed'});
    else {
      const check=reuse(job,path,history);
      if(check)found.push({path,result:'verified reuse',check});
    }
  }
  const missing=required.find(name=>!found.some(item=>normalize(item.path)===name));
  if(missing)return {result:'still missing',path:missing};
  return found.find(f=>f.result!=='verified reuse')??found[0]??{result:'still missing'};
}
export async function verifyOutput(delivery:Delivery,job:Job,step:Assignment,index:GameIndex){
  if(!delivery.before){
    // Integration may legitimately edit a finished component. Preserve the
    // receipt for that assignment, but report a deleted output on resume.
    if(delivery.path&&!outputs(index,job.spec,step,delivery.expected).includes(delivery.path))
      return 'A delivered file is missing. Restore '+delivery.path+' or revise the assignment.';
    return;
  }
  const after=await read(job.spec.project_id,outputs(index,job.spec,step,delivery.expected));
  const observed=await hash(after);
  let outcome=classify(delivery,job,after,[]);
  if(outcome.result==='still missing'&&Object.keys(after).length){
    const history=await call<Check[]>('check_history',{projectId:job.spec.project_id}).catch(()=>[]);
    outcome=classify(delivery,job,after,history);
  }
  Object.assign(delivery,outcome,{observed,before:undefined});
  if(job.spec.role==='animation'&&outcome.path&&/\.(anim|glb|fbx|uasset)$/i.test(outcome.path)&&
      (outcome.result==='changed'||outcome.result==='newly created'))delivery.motionDigest=after[outcome.path];
  if(outcome.result==='still missing')return 'No verified new or changed output in '+(outcome.path||delivery.expected)+'. Deliver the assigned file, or identify it and the current passing Studio runtime check that confirms reuse.';
}

export function failureKey(issue:string){
  return normalize(issue).replace(/(?:task\s*)?#\d+\b/g,'#').replace(/\s+/g,' ').trim().slice(0,600);
}
export function recordFailure(delivery:Delivery,reason:string){
  delivery.failure=failureKey(reason);
  delivery.diagnostic=reason.replace(/\s+/g,' ').trim().slice(0,180);
  delivery.before=undefined;
}
export function repairProposal(records:Deliveries,candidate:Delivery,owner:string,dependencies:number[]){
  const attempts=Object.entries(records).filter(([,a])=>a.slot===candidate.slot).slice(-2);
  if(attempts.length<2)return;
  const [[first,a],[second,b]]=attempts;
  if(!a.failure||a.failure!==b.failure||attempts.some(([,item])=>item.inputs!==candidate.inputs||item.setup!==candidate.setup))return;
  const upstream=dependencies.length?'Review the prerequisites in '+dependencies.map(n=>'#'+n).join(', ')+'. ':'';
  return owner+' #'+first+' and #'+second+' hit the same problem with unchanged inputs'+
    (candidate.expected?' in '+candidate.expected:'')+'. “'+(b.diagnostic||b.failure.slice(0,180))+'” '+
    upstream+'Use Edit & retry to specify a different repair, or select another provider in Team models. Studio paused before another paid attempt. Completed tasks stay in place.';
}
