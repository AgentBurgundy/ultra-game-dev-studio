import {roleOf,sliceDetails,type Job} from './specialists.ts';

const encoder=new TextEncoder();
export const bytes=(s:string)=>encoder.encode(s).length;

// Keep the deliverable at the top and the caveats at the end. Count UTF-8
// bytes because the Rust job limit is a byte limit, not a JS string length.
export function shorten(text:string,limit:number){
  const data=encoder.encode(text);
  if(data.length<=limit)return text;
  const gap=' [...] ';
  if(limit<=gap.length)return '';
  const head=Math.floor((limit-gap.length)*0.6);
  const tail=limit-gap.length-head;
  const decode=(u:Uint8Array)=>new TextDecoder().decode(u).replace(/^\uFFFD|\uFFFD$/g,'');
  return decode(data.subarray(0,head))+gap+decode(data.subarray(data.length-tail));
}

export const planningBoundary='\n\nStudio planning constraints\n';

export function designContext(plan:Job){
  // Never relay the planner's schema, staffing instructions or example as a task.
  const assignment=plan.spec.prompt.split('Assignment\n').slice(1).join('Assignment\n');
  const brief=assignment.split(planningBoundary)[0];
  const [history,...current]=brief.split('Current developer request\n');
  const discussion=history.split('Earlier discussion for reference only\n').pop()!.trim();
  const request=current.join('Current developer request\n').split(/\n(?:Start with a 2D concept|Reuse existing art|Working directory:|Return only a single read-only)/)[0].trim();
  const slice=sliceDetails(plan.reply);
  return [
    request?'Current game request (context only)\n'+shorten(request,4200):'',
    Object.keys(slice).length?'Shared design from the Director (use for your assigned part only)\n'+JSON.stringify(slice):'',
    discussion?'Earlier discussion (reference only, newer decisions take priority)\n'+shorten(discussion,2100):'',
  ].filter(Boolean).join('\n\n');
}

// Never show part of a filename as if it were a real file. Rotate through
// specialists before showing additional files from any one folder.
export function fileList(groups:string[][],limit:number){
  const paths=new Set<string>();
  let left=limit-2,omitted=false;
  for(let i=0;groups.some(g=>i<g.length);i++){
    for(const group of groups){
      const path=group[i];
      if(!path||paths.has(path))continue;
      const cost=bytes(JSON.stringify(path))+(paths.size?1:0);
      if(cost>left){omitted=true;continue}
      paths.add(path);
      left-=cost;
    }
  }
  return JSON.stringify([...paths])+(omitted?' (more files omitted)':'');
}

export function handoffs(previous:Job[],budget:number){
  if(!previous.length||budget<160)return '';
  const per=Math.min(1100,Math.floor(budget/previous.length)-2);
  if(per<60)return '';
  return previous.map(j=>{
    const prefix='#'+j.id+' '+roleOf(j.spec.role).name+' ';
    const room=per-bytes(prefix);
    const folder=j.spec.scope;
    const scope=folder&&bytes(folder)<=room/3?'('+folder+')\n':'';
    return prefix+scope+shorten(j.reply.trim(),room-bytes(scope));
  }).join('\n');
}
