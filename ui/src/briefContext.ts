import {roleOf,sliceDetails,type Job} from './specialists.ts';
import {importantClauses} from './noProse.ts';

const encoder=new TextEncoder();
export const bytes=(s:string)=>encoder.encode(s).length;

// Keep the deliverable at the top and the caveats at the end. Count UTF-8
// bytes because the Rust job limit is a byte limit, not a JS string length.
export function shorten(text:string,limit:number,middle=' [...] '){
  const data=encoder.encode(text);
  if(data.length<=limit)return text;
  const room=limit-bytes(middle);
  if(room<=0)return '';
  let head=Math.floor(room*.6),tail=data.length-(room-head);
  // A UTF-8 cut may straddle as many as three continuation bytes.
  while(head>0&&(data[head]&0xc0)===0x80)head--;
  while(tail<data.length&&(data[tail]&0xc0)===0x80)tail++;
  const decoder=new TextDecoder();
  return decoder.decode(data.subarray(0,head))+middle+decoder.decode(data.subarray(tail));
}

export const planningBoundary='\n\nStudio planning constraints\n';

// Reserve up to a third of the handoff for constraints that would otherwise
// disappear from the middle. Never append anything already visible at an end.
export function shortenRequest(text:string,limit:number){
  const length=bytes(text);
  if(length<=limit)return text;
  if(limit<60)return shorten(text,limit);
  const gap=' [...] ';
  const room=Math.floor(limit/3);
  const head=Math.floor((limit-gap.length)*.6);
  const tail=limit-gap.length-head;
  let middle='',end=-1,offset=0,at=0,used=0;
  for(const span of importantClauses(text)){
    offset+=bytes(text.slice(at,span.start));
    at=span.start;
    if(offset<head)continue;
    const value=text.slice(span.start,span.end);
    const size=bytes(value);
    if(offset+size>length-tail)break;
    const separator=end<0?'':text.slice(end,span.start).trim()?gap:' ';
    if(used+separator.length+size>room)continue;
    middle+=separator+value;used+=separator.length+size;end=span.end;
  }
  return shorten(text,limit,middle?gap+middle+gap:gap);
}

export function designContext(plan:Job){
  // Never relay the planner's schema, staffing instructions or example as a task.
  const assignment=plan.spec.prompt.split('Assignment\n').slice(1).join('Assignment\n');
  const brief=assignment.split(planningBoundary)[0];
  const [history,...current]=brief.split('Current developer request\n');
  const discussion=history.split('Earlier discussion for reference only\n').pop()!.trim();
  const request=current.join('Current developer request\n').split(/\n(?:Start with a 2D concept|Reuse existing art|Working directory:|Return only a single read-only)/)[0].trim();
  const slice=sliceDetails(plan.reply);
  return [
    request?'Current game request (context only)\n'+shortenRequest(request,4200):'',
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
