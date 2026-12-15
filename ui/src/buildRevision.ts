import {bytes,shorten} from './briefContext.ts';
import {isActive,type Job} from './specialists.ts';
import type {Assignment} from './staffing.ts';
import type {Links,QueueCommand} from './workflow.ts';
import type {EditOptions} from './directorTools.ts';

export type Revision=QueueCommand&EditOptions;

// Dependencies are one-based positions in the current schedule. Persisted
// links and edits use stable slot ids, including generated slots such as 102.
export function revisionSlots(items:Assignment[],slot:number){
  const affected=new Set([slot]);
  for(const item of items){
    if(item.dependsOn.some(n=>affected.has(items[n-1].slot)))affected.add(item.slot);
  }
  return affected;
}

export function revisionTargets(items:Assignment[],links:Links,rows:Job[],command:Revision,clips:boolean){
  if(command.slots){
    const selected=items.filter(t=>command.slots!.includes(t.slot));
    const roles=new Set(selected.map(t=>t.role));
    if(!selected.length||selected.length!==command.slots.length||command.roles&&
      (roles.size!==command.roles.length||!command.roles.every(id=>roles.has(id))))return [];
    return selected;
  }
  if(command.job)return items.filter(t=>links[t.slot]===command.job);
  if(command.step)return items.filter((_,i)=>i+1===command.step);
  if(command.roles?.length){
    const roles=command.roles;
    if(roles.length===1)return revisionTargets(items,links,rows,{role:roles[0]},false);
    // A combined request must be satisfiable in full. Never silently drop
    // a missing role or select one of two assignments with the same role.
    if(roles.some(role=>!items.some(item=>item.role===role)))return [];
    return items.filter(item=>roles.includes(item.role));
  }
  if(command.revisionSource)return [];
  const writers=items.filter(t=>!t.integration&&t.role!=='review'&&t.role!=='concept');
  if(command.role||clips){
    const role=command.role||'animation';
    const exact=items.filter(t=>t.role===role);
    if(exact.length||role!=='animation')return exact;
    return writers.filter(t=>t.role==='cinematic-animation'||t.role==='code'&&/animat|locomotion|walk cycle/i.test(t.scope+' '+t.goal));
  }
  // "Try again" on an animation order means the clips, even when the
  // integrator is busy. Never guess between several matching specialists.
  if(writers.length===1)return writers;
  const live=items.filter(t=>rows.some(j=>j.id===links[t.slot]&&isActive(j)));
  if(live.length===1&&!live[0].integration&&live[0].role!=='review')return live;
  return writers.length?writers:items;
}

export function exactRevision(matches:Assignment[],command:Revision){
  if(command.slots)return matches.length>0&&matches.length===command.slots.length;
  return matches.length===(command.roles?.length||1)&&new Set(matches.map(m=>m.role)).size===matches.length;
}

// Keep every accepted developer constraint until a deliberate replacement.
// Never truncate the oldest lines to make space for a newer instruction.
export function revisionNote(item:Assignment,previous:string|undefined,edit:Revision,manual=false){
  const lines=previous?.split('\n')??[];
  const next=edit.revise?.trim();
  if(edit.replace){
    const at=lines.indexOf(edit.replace);
    if(at<0||at!==lines.lastIndexOf(edit.replace))throw Error('The constraint to replace changed. Check the assignment and choose one exact line.');
    lines.splice(at,1);
  }
  const constraints=manual&&next?[]:lines;
  const additions=next?.split('\n').filter(line=>!constraints.includes(line))??[];
  const note=[...constraints,...additions].join('\n').trim()||'Try again. Take a different approach and verify the result.';
  revisionGoal(item,note);
  return {note,constraints};
}

// Integration and review may be several dependency edges away. Preserve
// acceptance criteria even if the intermediate handoffs are very short.
export function revisionChecks(items:Assignment[],step:Assignment,revisions?:Record<number,string>){
  if(!revisions||!(step.integration||step.role==='review'||step.role==='technical-art'))return '';
  const notes=new Set<string>();
  for(const item of items){
    const note=revisions[item.slot];
    if(note&&step.slot!==item.slot&&revisionSlots(items,item.slot).has(step.slot))notes.add(note);
  }
  return notes.size?'Revision criteria for verification only. Check the revised result in play within your own assignment. Report missing evidence honestly.\n'+shorten([...notes].join('\n'),2400):'';
}

export function revisionGoal(item:Assignment,feedback:string){
  const change=feedback.trim()||'Try again. Take a different approach and verify the result.';
  if(change.length>2000)throw Error('Keep the revision to 2,000 characters or fewer.');
  const goal=item.goal+'\n\nLatest developer revision for this assignment\n'+change+
    '\nApply this feedback within the listed file scope. Inspect any partial work on disk. Preserve unrelated changes and verify a fresh result.'+
    (item.role==='animation'?' Rework the actual motion on the existing rig. Check timing, weight, foot contact and transitions. Report what changed.':'');
  if(bytes(goal)>10000)throw Error('This assignment and feedback are too long together. Shorten the feedback.');
  return goal;
}

// A cancellation request only signals the native worker. Its file reservation
// and editor lease can still be held until the job enters a terminal state.
export async function cancelAndWait(project:number,ids:number[],list:()=>Promise<Job[]|undefined>,
    cancel:(id:number)=>Promise<unknown>,pause=()=>new Promise(resolve=>setTimeout(resolve,150))){
  const active=async()=>{
    const rows=await list();
    if(!rows)throw Error('Could not verify which tasks are still running. Check team activity.');
    return rows.filter(j=>j.spec.project_id===project&&ids.includes(j.id)&&isActive(j));
  };
  let jobs=await active();
  if(!jobs.length)return;
  const signals=await Promise.allSettled(jobs.map(j=>cancel(j.id)));
  const errors=new Map(signals.flatMap((s,i)=>s.status==='rejected'?[[jobs[i].id,String(s.reason)] as const]:[]));
  for(let attempt=0;attempt<40;attempt++){
    jobs=await active();
    if(!jobs.length)return;
    const failed=jobs.find(j=>errors.has(j.id));
    if(failed)throw Error('Could not stop job #'+failed.id+'. '+errors.get(failed.id));
    await pause();
  }
  throw Error('Still waiting for '+jobs.map(j=>'#'+j.id).join(', ')+' to stop. Check team activity before retrying.');
}
