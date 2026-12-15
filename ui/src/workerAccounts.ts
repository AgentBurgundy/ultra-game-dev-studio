import {ROLES} from './specialists.ts';
import type {Ledger,TurnCoverage,WorkerAttempt} from './types.ts';

type Totals=TurnCoverage&{turns:number;cost_usd:number;priced?:boolean};
export function coverage(row:Totals){
  const missing=row.missing_turns??0;
  const unpriced=row.unpriced_turns??(row.priced===false?row.turns-missing:0);
  const priced=Math.max(0,row.turns-missing-unpriced);
  return {turns:row.turns,priced_turns:priced,missing_turns:missing,unpriced_turns:unpriced,
    estimated_usd:priced?row.cost_usd:null};
}
export function projectCoverage(ledger:Ledger){
  return coverage({turns:ledger.total_turns,cost_usd:ledger.total_cost_usd,
    missing_turns:ledger.missing_turns,unpriced_turns:ledger.unpriced_turns});
}
export function pendingWorkers(ledger:Ledger){
  return (ledger.attempts??[]).filter(a=>a.ended==null&&a.status!=='interrupted'&&a.turns===0).length;
}
export function budgetNotice(limit:number,known:number,unpriced:number,missing:number,conservative:boolean){
  if(!(limit>0))return '';
  if(known>=limit)return 'Limit reached. Review the estimate and raise the limit in Game brief to start more workers.';
  if(missing)return 'Launches paused. Check missing reports against provider billing before clearing the limit in Game brief.';
  if(unpriced)return 'Launches paused. Verify the unknown model prices with your provider before clearing the limit in Game brief.';
  return conservative&&known>=0.8*limit?'At least 80% used. Studio queues build workers one at a time.':'';
}

type Read=(key:string)=>string|null;
function importedTrials(read:Read,project:number){
  const imported=new Set<number>();
  let trials:unknown;
  try{trials=JSON.parse(read('trials-'+project)??'null')}catch{return imported}
  if(Array.isArray(trials))for(const trial of trials)if(trial?.project===project){
    for(const lane of [trial.A,trial.B])if(lane?.imported&&Number.isSafeInteger(lane.job))imported.add(lane.job);
  }
  return imported;
}
function result(a:WorkerAttempt,replaced:boolean,imported:boolean){
  if(a.status==='interrupted')return 'Interrupted';
  if(a.ended==null)return 'Running';
  if(a.status==='cancelled')return 'Cancelled';
  if(a.status==='failed')return 'Failed';
  if(replaced||a.accepted===false||a.status==='rejected')return 'Rejected or replaced';
  if(a.applied)return 'Applied';
  if(a.trial&&imported)return 'Imported';
  if(a.accepted===true)return a.role==='concept'?'Approved':'Accepted in build';
  return a.status==='review'?'Reported':'Unknown';
}

// Whitelist every exported field. No raw names, trial IDs, agent output, prompts,
// project paths or data from the persisted plan can escape through the summary.
export function workerSummary(ledger:Ledger,project:number,read:Read){
  const jobs=ledger.attempts??[];
  const buildIds=new Set(jobs.flatMap(a=>a.build_id==null?[]:[a.build_id]));
  const imported=jobs.some(a=>a.trial)?importedTrials(read,project):new Set<number>();
  const groups=new Map<string,WorkerAttempt[]>();
  const trialIds=new Map<string,number>();
  const residual={turns:ledger.total_turns,cost_usd:ledger.total_cost_usd,
    missing_turns:ledger.missing_turns??0,unpriced_turns:ledger.unpriced_turns};
  for(const job of [...jobs].sort((a,b)=>a.job_id-b.job_id)){
    const key=job.build_id!=null&&job.build_slot!=null?job.build_id+'/'+job.build_slot:'job/'+job.job_id;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key)!.push(job);
    if(job.trial){
      const id=job.trial.slice(0,36);
      if(!trialIds.has(id))trialIds.set(id,trialIds.size+1);
    }
    residual.turns-=job.turns;
    residual.cost_usd-=job.cost_usd;
    residual.missing_turns-=job.missing_turns;
    residual.unpriced_turns-=job.unpriced_turns;
  }
  residual.cost_usd=Math.max(0,residual.cost_usd);
  const changes=Array.from(groups.values(),group=>{
    const last=group[group.length-1];
    const kept=group.find(a=>a.accepted===true);
    const build=last.build_id??(buildIds.has(last.job_id)?last.job_id:null);
    const side=last.trial?.match(/[AB]$/)?.[0];
    const trial=last.trial?'Trial '+trialIds.get(last.trial.slice(0,36))+(side?' · '+side:''):null;
    const total={turns:0,cost_usd:0,missing_turns:0,unpriced_turns:0};
    let seconds=0;
    const attempts=group.map((a,index)=>{
      const elapsed=a.ended===null?null:Math.max(0,a.ended-a.started);
      seconds+=elapsed??0;
      total.turns+=a.turns;
      total.cost_usd+=a.cost_usd;
      total.unpriced_turns+=a.unpriced_turns;
      total.missing_turns+=a.missing_turns;
      return {job_id:a.job_id,attempt:index+1,seconds:elapsed,
        result:result(a,a!==(kept??last),imported.has(a.job_id)),...coverage(a)};
    });
    const accepted=attempts.find(a=>['Applied','Approved','Imported','Accepted in build'].includes(a.result));
    return {build_id:build,slot:last.build_slot,trial,role:ROLES.find(r=>r.id===last.role)?.name??'Worker',
      accepted_job_id:accepted?.job_id??null,completed_seconds:seconds,...coverage(total),attempts};
  });
  changes.sort((a,b)=>b.attempts[b.attempts.length-1].job_id-a.attempts[a.attempts.length-1].job_id);
  return {reported:projectCoverage(ledger),other_usage:coverage(residual),changes};
}

export function workerBreakdown(summary:ReturnType<typeof workerSummary>,filter:string){
  const changes=summary.changes.filter(row=>{
    if(filter==='accepted')return row.accepted_job_id!==null;
    if(filter==='retries')return row.attempts.length>1;
    if(filter==='trials')return !!row.trial;
    if(filter.startsWith('role/'))return filter.slice(5)===row.role;
    if(filter.startsWith('build/'))return filter.slice(6)===String(row.build_id);
    return true;
  });
  const total={turns:0,missing_turns:0,unpriced_turns:0,cost_usd:0};
  let seconds=0,attempts=0;
  for(const change of changes){
    total.turns+=change.turns;
    total.missing_turns+=change.missing_turns;
    total.unpriced_turns+=change.unpriced_turns;
    total.cost_usd+=change.estimated_usd??0;
    seconds+=change.completed_seconds;
    attempts+=change.attempts.length;
  }
  return {changes,seconds,attempts,...coverage(total)};
}
