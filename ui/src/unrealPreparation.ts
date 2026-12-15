import type {Assignment} from './staffing';
import {unrealSourceWork} from './unrealDelivery.ts';

export const preparationSlot=104;
export type Preparation={consumer:number;owner:number;scope:string;job:number;required?:string[]};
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

export const stagingReceipt='Reopen every required mesh, rig and stream through the actual Unreal or runtime loader. Explain the check. On a successful load record the saved file length in bytes. End with two lines of JSON. LOADED_FILES: followed by an object mapping each successfully loaded Content path to that positive byte count, then STAGED_FILES: followed by an array of 1–128 distinct project-relative Content file paths. Include every required asset and stream. No folders, temporary paths or virtual /Game paths. An existence or size check alone is insufficient. If any prerequisite, output or load is missing, report BLOCKED: with the exact cause instead.';

function validPaths(files:unknown):files is string[]{
  return Array.isArray(files)&&files.length>0&&files.length<=128&&files.every(p=>
    typeof p==='string'&&p.length<=1024&&/^Content\//.test(p)&&!/[\\:*?"<>|,\x00-\x1f]/.test(p)&&
    p.split('/').every((s:string)=>!!s&&!/^[. ]|[. ]$/.test(s)&&s.length<=255)&&/\.[a-z0-9_]+$/i.test(p))&&
    new Set(files.map(p=>p.toLowerCase())).size===files.length;
}

// Requirements must be known before the producer starts. A producer cannot
// reduce them to the subset it managed to import or acquire a wider scope.
export function declaredContent(reply:string):string[]{
  const lines=reply.split(/\r?\n/).map(s=>s.trim()).filter(s=>s.startsWith('REQUIRED_CONTENT:'));
  if(lines.length!==1)return [];
  try{
    const list:unknown=JSON.parse(lines[0].slice('REQUIRED_CONTENT:'.length));
    return validPaths(list)?list:[];
  }catch{return []}
}
export function requiredContent(declared:string[],extra:string,scope:string){
  const list=[...new Set([...declared,...extra.split(/\r?\n/).map(s=>s.trim()).filter(Boolean)])];
  if(!validPaths(list)||!list.some(p=>/\.uasset$/i.test(p)))
    throw Error('List the required Content files, including a .uasset, one project-relative path per line.');
  const folders=paths(scope);
  const outside=list.filter(p=>!folders.some(dir=>p===dir||p.startsWith(dir+'/')));
  if(outside.length)throw Error('Required files outside approved scope — '+outside.join(', '));
  return list;
}

export function stagedFiles(reply:string){
  const line=reply.trim().split(/\r?\n/).pop()?.trim();
  if(!line?.startsWith('STAGED_FILES:'))throw Error('Asset preparation needs a final STAGED_FILES list of imported assets and staged streams.');
  let files:unknown;
  try{files=JSON.parse(line.slice('STAGED_FILES:'.length))}catch{throw Error('Asset preparation returned an unreadable STAGED_FILES list.')}
  if(!validPaths(files)||!files.some(p=>/\.uasset$/i.test(p)))
    throw Error('Expected distinct Content files including at least one saved Unreal asset.');
  return files;
}

export function stagingEvidence(reply:string,required:string[]|undefined){
  if(!validPaths(required))throw Error('No consumer requirements were saved. Edit asset preparation and add REQUIRED_CONTENT: followed by a JSON array of the paths Gameplay needs.');
  const files=stagedFiles(reply);
  const missing=required.filter(path=>!files.includes(path));
  if(missing.length)throw Error('Missing required outputs — '+missing.join(', '));
  const lines=reply.trim().split(/\r?\n/);
  const line=lines[lines.length-2]?.trim();
  let loads:Record<string,unknown>={};
  if(line?.startsWith('LOADED_FILES:')){
    try{
      const data=JSON.parse(line.slice('LOADED_FILES:'.length));
      if(data&&typeof data==='object'&&!Array.isArray(data))loads=data;
    }catch{/* Report the specific load results that were not confirmed. */}
  }
  const unverified=files.filter(p=>!Number.isSafeInteger(loads[p])||Number(loads[p])<=0);
  if(unverified.length)throw Error('Load not confirmed — '+unverified.join(', ')+'. Reopen these files and include LOADED_FILES with their byte counts.');
  return {paths:files,loadedBytes:files.map(p=>Number(loads[p]))};
}
