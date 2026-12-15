import {planObject,roleOf,sliceDetails,type Job} from './specialists.ts';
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

export const experimentMarker='Proposed tuning experiment (design data only). Compare within scope on the same inputs. If unavailable, report the gap.';
export function tuningExperiment(reply:string){
  try{
    const x=planObject(reply)?.slice?.experiment;
    const values=['quantity','expected','failure','compare'] as const;
    if(!values.every(k=>typeof x?.[k]==='string'&&x[k].trim()&&x[k].length<=160))return '';
    return experimentMarker+'\n'+JSON.stringify(Object.fromEntries(values.map(k=>[k,x[k].trim()])));
  }catch{return ''}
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
    tuningExperiment(plan.reply),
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

// The host retains all public progress for the activity view. Spend the
// producer's limited handoff budget on their last message, including its
// opening API details even when the activity note has already been clipped.
export function finalReport(job:Job){
  const reply=job.reply??'';
  const start=job.reply_start;
  if(start!==undefined){
    if(Number.isSafeInteger(start)&&start>0){
      const data=encoder.encode(reply);
      if(start<data.length&&(data[start]&0xc0)!==0x80){
        const last=new TextDecoder().decode(data.subarray(start)).trim();
        if(last)return last;
      }
    }
    return reply.trim();
  }
  // Legacy jobs have no offset. Trust only an intact, line-aligned suffix
  // of the same public transcript, never a stale or truncated progress note.
  const note=job.progress?.note?.trim();
  if(note&&!note.startsWith('…')&&reply.trimEnd().endsWith('\n'+note))return note;
  return reply.trim();
}

// Only reorder the caller's actual in-scope paths. A mention or timestamp
// is a hint to inspect a file, never evidence that the producer wrote it.
export function rankDeliverables(paths:string[],job:Job):string[]{
  if(paths.length<2)return paths.slice();
  const normalize=(s:string)=>s.replace(/\\+/g,'/').toLowerCase();
  const report=normalize(finalReport(job));
  const recent=new Set((job.progress?.files??[]).filter(f=>f.bytes>0&&f.modified>=job.started&&
    (job.ended==null||f.modified<=job.ended)).map(f=>normalize(f.path)));
  function mentioned(path:string){
    for(let i=report.indexOf(path);i>=0;i=report.indexOf(path,i+1)){
      const begin=i>=2&&report.slice(i-2,i)==='./'?i-2:i;
      if(begin>0&&!/[\s"'\x60=:(\[{<]/.test(report[begin-1]))continue;
      const end=i+path.length;
      if(end===report.length||/[\s"'\x60,;:)\]}>]/.test(report[end])||
         report[end]==='.'&&!/\w/.test(report[end+1]??''))return true;
    }
    return false;
  }
  return paths.map(path=>{
    const normalized=normalize(path);
    const score=(normalized&&mentioned(normalized)?2:0)+(recent.has(normalized)?1:0);
    return {path,score};
  }).sort((a,b)=>b.score-a.score).map(item=>item.path);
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
    return prefix+scope+shorten(finalReport(j),room-bytes(scope));
  }).join('\n');
}
