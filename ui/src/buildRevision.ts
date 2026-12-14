import {bytes} from './briefContext.ts';
import {isActive,type Job} from './specialists.ts';
import type {Assignment} from './staffing.ts';
import type {Links,QueueCommand} from './workflow.ts';

// Dependencies are one-based positions in the current schedule. Persisted
// links and edits use stable slot ids, including generated slots such as 102.
export function revisionSlots(items:Assignment[],slot:number){
  const affected=new Set([slot]);
  for(const item of items){
    if(item.dependsOn.some(n=>affected.has(items[n-1].slot)))affected.add(item.slot);
  }
  return affected;
}

export function revisionTargets(items:Assignment[],links:Links,rows:Job[],command:QueueCommand,clips:boolean){
  if(command.job)return items.filter(t=>links[t.slot]===command.job);
  if(command.step)return items.filter((_,i)=>i+1===command.step);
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

export function revisionGoal(item:Assignment,feedback:string){
  const change=feedback.trim()||'Try again. Take a different approach and verify the result.';
  if(change.length>2000)throw Error('Keep the revision to 2,000 characters or fewer.');
  const goal=item.goal+'\n\nLatest developer revision for this assignment\n'+change+
    '\nApply this feedback within the original scope. Inspect any partial work on disk. Preserve unrelated changes and verify a fresh result.'+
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
