import {roleOf,type Job} from './specialists.ts';
import type {Entry} from './game';

export type ActivityFile=Pick<Entry,'path'|'kind'|'bytes'>&{modified:number};
export type ActivityEvent={at:number;action:string;state:'info'|'pending'|'in_progress'|'completed'|'failed';path?:string|null};
export type Progress={updated:number;note:string;note_at:number;events:ActivityEvent[];files:ActivityFile[];partial:boolean};
export const filename=(path:string)=>path.split('/').pop()||path;
export const clock=(seconds:number)=>new Date(seconds*1000).toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit',second:'2-digit'});
export const nowSeconds=()=>Math.floor(Date.now()/1000);
export function duration(seconds:number){
  const t=Math.floor(Math.max(0,seconds));
  if(t<60)return t+'s';
  if(t<3600)return Math.floor(t/60)+'m '+t%60+'s';
  return Math.floor(t/3600)+'h '+Math.floor(t%3600/60)+'m';
}
export const eventState={info:'',pending:'Queued',in_progress:'In progress',completed:'Done',failed:'Failed'};
export function eventText(event:ActivityEvent){
  return event.action+(event.path?' · '+filename(event.path):'');
}
// Older Studios saved a guessed editor state as a permanent job warning.
// Those jobs only established that live access was unavailable at startup.
export function jobWarning(message:string){
  const old="This project already appears open in Unreal. Choose its MCP port or continue with project files.";
  if(message===old||message==='Unreal editor unavailable. Continuing with project files. '+old)
    return 'This task started with project files only. Studio could not confirm Unreal Editor access at startup.';
  return message;
}

export function noteText(job:Job){
  // Keep structured plans and command/code blocks out of the progress surface.
  if(job.spec.role==='orchestrator')return '';
  const text=(job.progress?.note??job.reply??'').trim();
  if(!text||/^(?:\{|\[|~~~|\x60{3})/.test(text))return '';
  return text.split(/(?:\x60{3}|~~~|\{\s*"tasks"\s*:)/)[0].trim().slice(-1100);
}
export function activity(job:Job,now=nowSeconds()){
  const p=job.progress;
  const latest=p?.events[p.events.length-1];
  const file=p?.files[0];
  const elapsed=duration((job.ended||now)-(job.started??now));
  const last=Math.max(job.started??now,p?.updated||0,file?.modified||0);
  const age=Math.max(0,now-last);
  const waiting=!!job.approvals?.length;
  const quiet=!waiting&&age>=300;
  const note=noteText(job);
  const newFile=file&&file.modified>=(p?.updated||0);
  const newNote=!!note&&!newFile&&(!latest||(p?.note_at||0)>latest.at);
  let summary=job.status==='starting'?(job.activity||'Connecting'):job.spec.role==='orchestrator'?'Preparing the plan':'Waiting for an update';
  if(waiting)summary='Waiting for approval';
  else if(newFile)summary='File updated · '+filename(file.path);
  else if(newNote)summary=note.replace(/[*#\x60]/g,'').replace(/\s+/g,' ').slice(0,135);
  else if(latest)summary=eventText(latest)+(eventState[latest.state]?' · '+eventState[latest.state]:'');
  else if(p?.updated)summary='Receiving an update';
  return {elapsed,last,age,quiet,waiting,summary,note,newNote,recency:age<5?'Just now':duration(age)+' ago'};
}

// Handle direct status checks from the live board without sending another turn.
export function activityReply(input:string,running:Job[],now=nowSeconds()){
  const text=input.trim().toLowerCase().replace(/[?!.]+$/,'').replace(/\s+/g,' ');
  const target=[
    /^what(?:['’]s| is) (?:the |my )?(.+?) (?:doing|working on)(?: right now)?$/,
    /^(?:is (?:the |my )?)(.+?) (?:stuck|still working|still running)$/,
    /^why is (?:the |my )?(.+?) taking so long$/,
    /^how long has (?:the |my )?(.+?) been (?:working|running)$/,
    /^(?:show me )?(?:the |my )?(.+?) (?:status|progress|activity)$/
  ].map(pattern=>text.match(pattern)?.[1]).find(Boolean);
  if(!target||target==='director')return;
  const jobs=running.filter(j=>[roleOf(j.spec.role).name.toLowerCase(),j.spec.role,'task #'+j.id,'task '+j.id,'#'+j.id].includes(target));
  if(!jobs.length)return;
  const reports=jobs.map(j=>{
    const a=activity(j,now);
    const files=j.progress?.files.slice(0,3).map(f=>filename(f.path));
    return [
      '**'+roleOf(j.spec.role).name+' #'+j.id+'** · '+a.elapsed+' elapsed at '+clock(now),
      a.waiting?'Waiting for approval.':a.quiet?'No update for '+duration(a.age)+'. The task is still open.':'Last update at '+clock(a.last)+'.',
      a.note?'Agent update · '+a.note.slice(-360):a.waiting?'':a.summary,
      files?.length?'Recent files · '+files.join(', '):''
    ].filter(Boolean).join('\n\n');
  });
  return {text:reports.join('\n\n'),activityId:jobs[0].id};
}
