import type {Job} from './specialists';
import type {Assignment} from './staffing';
import type {Deliveries} from './assignmentEvidence';
import {assetRole,type Install} from './assetInstall.ts';
import {motionPacks,motionPath,type MotionPack} from './motionLibraryData.ts';

export type MotionOrigin={pack:string;clips:string[]};
type Context={deliveries?:Deliveries;install?:Install;references:string[];motionOrigin?:MotionOrigin};
export type Findings={pointers:string[];missing:string[];conflicts:string[];reserved:string[]};
const paths=(s:string)=>s.split(',').map(p=>p.trim().replace(/\\/g,'/').replace(/\/+$/,'')).filter(Boolean);

// Candidate files listed in the brief are suggestions. Only check declared
// inputs, named upstream outputs and exact write targets against the checkout.
export function assignmentFiles(step:Assignment,parents:Job[],context:Context){
  const inputs=new Set(step.reads??[]);
  for(const parent of parents){
    if(parent.spec.role==='concept'){
      for(const path of context.references)inputs.add(path);
      continue;
    }
    const file=context.deliveries?.[parent.id]?.path;
    if(file)inputs.add(file);
    else for(const path of paths(parent.spec.scope))inputs.add(path);
  }
  const order=context.install;
  if(order?.source==='Project'&&(step.integration||assetRole(order.recipe)===step.role))inputs.add(order.path);
  if(step.role==='animation'&&context.motionOrigin){
    const pack=motionPacks.find(p=>p.id===context.motionOrigin?.pack);
    if(pack)inputs.add(motionPath(pack));
  }
  return {reads:[...inputs],writes:paths(step.scope)};
}

export function checkoutIssue(title:string,findings:Findings){
  const problems=[['Restore Git LFS assets',findings.pointers],['Initialize missing submodules',findings.missing],
    ['Resolve merge conflicts',findings.conflicts],['Wait for the active reservation or coordinate with its owner',findings.reserved]] as const;
  const actions=problems.filter(([,files])=>files.length).map(([label,files])=>
    label+' · '+files.slice(0,3).join(', ')+(files.length>3?' and '+(files.length-3)+' more':''));
  return actions.length?title+' is waiting for project files. '+actions.join('. ')+
    '. Open GitHub → Team handoff to inspect the checkout or reservations. Continue build rechecks these files.':'';
}

// Historical work is a suggestion. Match this project's still-linked, newly
// authored bytes to one selected take. Filenames and prose cannot prove origin.
export function motionCredit(jobs:Job[],projectId:number,output:string,digest:string){
  const matches=new Map<string,{source:string;pack:MotionPack;clip:string}>();
  for(const job of jobs){
    if(job.spec.project_id!==projectId||job.spec.role!=='orchestrator')continue;
    const state=(job as Job&{run_state?:{state:Context&{links:Record<string,number>;missing?:Record<string,string>}}}).run_state?.state;
    const origin=state?.motionOrigin;
    if(!state||!origin||!Array.isArray(origin.clips)||origin.clips.length!==1)continue;
    const pack=motionPacks.find(p=>p.id===origin.pack);
    const clip=origin.clips[0];
    if(!pack?.clips.some(c=>c.name===clip))continue;
    for(const id of Object.values(state.links??{})){
      const item=state.deliveries?.[id];
      if(item?.motionDigest!==digest||item.path!==output||item.failure||state.missing?.[id]||
        !['changed','newly created'].includes(item.result??''))continue;
      if(!jobs.some(j=>j.id===id&&j.spec.project_id===projectId&&j.spec.role==='animation'&&j.status==='review'))continue;
      matches.set(pack.id+'/'+clip,{source:motionPath(pack),pack,clip});
    }
  }
  return matches.size===1?[...matches.values()][0]:undefined;
}
