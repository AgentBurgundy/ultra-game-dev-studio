import type {Assignment} from './staffing';
import {unrealSourceWork} from './unrealDelivery.ts';

export const preparationSlot=104;
export type Preparation={consumer:number;owner:number;scope:string;job:number};
const paths=(scope:string)=>scope.split(',').map(s=>s.trim().replace(/\\/g,'/').replace(/\/+$/,'')).filter(Boolean);

function upstream(items:Assignment[],item:Assignment){
  const seen=new Set(item.dependsOn);
  for(const n of seen)for(const parent of items[n-1].dependsOn)seen.add(parent);
  return [...seen].sort((a,b)=>a-b);
}

// Derive authority from the plan graph only. Neither text in a failure
// report nor a filename supplied by an agent can expand a writer's scope.
export function preparationFor(items:Assignment[],slot:number){
  const index=items.findIndex(t=>t.slot===slot);
  const consumer=items[index];
  if(!consumer||consumer.role!=='code'||consumer.integration||items.some(t=>t.slot===preparationSlot))return;
  const source=paths(consumer.scope);
  if(!source.length||!source.every(p=>/^Source\//i.test(p)))return;
  const parents=upstream(items,consumer);
  const contributors=parents.map(n=>items[n-1]);
  if(!contributors.some(t=>unrealSourceWork('Unreal',t.role,t.scope)&&paths(t.scope).some(p=>/^Tools\/Unreal\//i.test(p))))return;
  const owners=items.filter(t=>t.integration&&upstream(items,t).includes(index+1));
  if(owners.length!==1)return;
  const owner=owners[0];
  const folders=paths(owner.scope).filter(p=>/^Content(?:\/|$)/.test(p)&&
    !/^Content\/Maps(?:\/|$)/i.test(p)&&p.split('/').every(part=>/^[\w -]+$/.test(part)&&part===part.trim()));
  if(!folders.length)return;
  const overlap=(a:string,b:string)=>a===b||a.startsWith(b+'/')||b.startsWith(a+'/');
  if(contributors.some(t=>paths(t.scope).some(p=>folders.some(f=>overlap(p.toLowerCase(),f.toLowerCase())))))return;
  return {consumer:slot,owner:owner.slot,scope:folders.join(','),parents};
}

// Keep existing slot ids (job links and revisions) and shift only the
// display positions referenced by the one-based dependency graph.
export function insertPreparation(items:Assignment[],saved:Preparation){
  const proposal=preparationFor(items,saved.consumer);
  if(!proposal||proposal.owner!==saved.owner||proposal.scope!==saved.scope)return items;
  const position=items.findIndex(t=>t.slot===saved.consumer)+1;
  const next=items.map(t=>{
    const dependsOn=t.dependsOn.map(n=>n>=position?n+1:n);
    if(t.slot===saved.consumer)dependsOn.push(position);
    return {...t,dependsOn};
  });
  next.splice(position-1,0,{slot:preparationSlot,role:'code',prepareAssets:true,
    summary:'Import and stage the assets needed by Gameplay.',
    goal:'Prepare the missing Unreal runtime assets for task #'+saved.job+'. Commandlet only for Unreal work. Review the supplied tools and original inputs. Check any required blockout pass before importing. Verify saved meshes and stage the converted data at the paths read by the runtime and its tests. Preserve validated outputs.',
    scope:proposal.scope,dependsOn:proposal.parents});
  return next;
}

export const stagingReceipt='End a successful handoff with a line starting STAGED_FILES: followed by a JSON array of 1–128 distinct project-relative Content file paths. Include the actual imported .uasset files and every required staged stream. No folders, temporary paths or virtual /Game paths. Confirm each file loads, give the verification results and identify what Gameplay should recheck. If any prerequisite or output is missing, report BLOCKED: with the exact cause instead.';

export function stagedFiles(reply:string){
  const line=reply.trim().split(/\r?\n/).pop()?.trim();
  if(!line?.startsWith('STAGED_FILES:'))throw Error('Asset preparation needs a final STAGED_FILES list of imported assets and staged streams.');
  let files:unknown;
  try{files=JSON.parse(line.slice('STAGED_FILES:'.length))}catch{throw Error('Asset preparation returned an unreadable STAGED_FILES list.')}
  if(!Array.isArray(files)||!files.length||files.length>128||
    files.some(p=>typeof p!=='string'||!/^Content\//.test(p)||/[\\:*?"<>|\x00-\x1f]/.test(p)||p.split('/').some((s:string)=>!s||/[. ]$/.test(s)))||
    new Set(files.map(p=>p.toLowerCase())).size!==files.length||!files.some(p=>/\.uasset$/i.test(p)))
    throw Error('Expected distinct Content files including at least one saved Unreal asset.');
  return files as string[];
}
