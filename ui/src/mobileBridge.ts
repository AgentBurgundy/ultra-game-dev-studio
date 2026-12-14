import {call,type GameIndex} from './game';
import {previewRequest} from './noProse';
import {frames} from './captures';
import {getDetails} from './design';
import {buildEngine,readInterview,requestedEngine} from './planning';
import {hasGame} from './iteration';
import {roleOf,isActive} from './specialists';
import {activity} from './activity';
import {jobLabel,stepName,taskSummary} from './workflow';
import type {DirectorState} from './useDirector';
import type {Builds} from './useBuilds';
import type {Project} from './types';

export type Context={project:Project; director:DirectorState; builds:Builds; index:GameIndex|null; switching:boolean};
type Action={kind:string; text?:string; direct?:boolean; job?:number; request?:number; option?:string; path?:string; revision?:string};
const clip=(s:string|undefined,n=3500)=>(s||'').length>n?s!.slice(0,n)+'…':s||'';

function permissions({builds}:Context){
  return builds.board.running.flatMap(j=>j.approvals.map(p=>{
    // Never offer an unbounded grant or approval of a truncated request.
    const detail=JSON.stringify(p.params?.toolCall??{},null,2);
    const choices=Array.isArray(p.params?.options)?p.params.options:[];
    const options=detail.length<=16000&&detail!=='{}'?choices
      .filter((o:any)=>['allow_once','reject_once'].includes(o.kind)&&typeof o.optionId==='string')
      .map((o:any)=>({id:o.optionId,allow:o.kind==='allow_once',name:clip(o.name||o.optionId,100)})):[];
    return {job:j.id,request:p.requestId,role:roleOf(j.spec.role).name,
      title:clip(p.params?.toolCall?.title||'Tool request',96),detail:clip(detail,16000),options};
  }));
}
function gallery(c:Context){
  const plan=c.builds.pending;
  const review=plan&&c.builds.get(plan);
  return {plan:plan?.id,revision:review?.fingerprint,art:review?.references||[],
    captures:frames(c.index).slice(0,12).map(f=>f.path)};
}
function liveSummary(job:import('./specialists').Job){
  const a=activity(job);
  return clip(a.summary,145)+' · '+a.elapsed+' elapsed · Last update '+a.recency.toLowerCase();
}
export function snapshot(c:Context){
  const {project,director:d,builds:b}=c;
  const {rows,running}=b.board;
  const job=b.active?rows.find(j=>j.id===b.active!.id):b.pending??b.paused??b.lastBuild;
  const run=job&&b.get(job);
  const ids=new Set<number>();
  const tasks=job&&run?b.steps(job,run).map(t=>{
    const child=rows.find(j=>j.id===run.links[t.slot]);
    if(child)ids.add(child.id);
    return {name:stepName(t),summary:child&&isActive(child)?liveSummary(child):taskSummary(t),status:child?jobLabel(child,t.role==='concept'&&!!b.pending):'Waiting',
      model:child?.session_model||child?.spec.model,report:child?.spec.role==='review'?clip(child.reply,1200):''};
  }):[];
  const extra=running.filter(j=>!ids.has(j.id)).map(j=>({name:roleOf(j.spec.role).name,summary:liveSummary(j),status:jobLabel(j),model:j.session_model||j.spec.model}));
  const approvals=permissions(c);
  const review=gallery(c);
  const status=approvals.length?'Approval needed':b.pending?'Review concept art':b.active?'Building':b.paused?'Build paused':
    running.length?'Team working':run?.complete?'Team finished':'Ready';
  const blocked=d.busy?'Director is working':d.thread.draft.trim()||d.files.length?'Finish the desktop draft first':
    readInterview(project.id,d.thread.draft)?'Finish planning on desktop':!d.selected?'Choose a Director provider on desktop':'';
  return {project:project.name,status,provider:d.selected?.name,model:d.session?.current_model||d.thread.model,
    blocked,active:b.active?.id,paused:b.paused?.id,issue:clip(run?.issue,400),error:clip(d.error,500),
    tasks:[...extra,...tasks],approvals,...review,
    lines:d.thread.lines.slice(-18).map(l=>({who:l.who,text:clip(l.text)})),pending:d.pending,partial:clip(d.partial,4000)};
}

async function picture(c:Context,path:string){
  const view=gallery(c);
  if(![...view.art,...view.captures].includes(path)||!/\.(?:png|jpe?g|webp)$/i.test(path))throw Error('Preview unavailable.');
  const data=await call<ArrayBuffer>('read_asset',{projectId:c.project.id,path});
  const image=await createImageBitmap(new Blob([data]));
  try{
    const scale=Math.min(1,1600/Math.max(image.width,image.height));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(image.width*scale));
    canvas.height=Math.max(1,Math.round(image.height*scale));
    const ctx=canvas.getContext('2d');
    if(!ctx)throw Error('Cannot preview this image.');
    ctx.fillStyle='#161322';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    return {src:canvas.toDataURL('image/jpeg',0.91)};
  }finally{image.close()}
}

// The phone can select specific Studio actions. It cannot select a Tauri
// command, an arbitrary file, a project, a provider, or a permission policy.
export async function respond(c:Context,a:Action){
  const {project,director:d,builds:b}=c;
  if(c.switching||d.thread.id!==project.id)throw Error('The project changed. Pair again.');
  switch(a.kind){
    case 'state': return snapshot(c);
    case 'picture':return picture(c,a.path||'');
    case 'message':{
      const text=typeof a.text==='string'?a.text.trim():'';
      const blocked=snapshot(c).blocked;
      if(blocked)throw Error(blocked);
      if(!text||text.length>3000)throw Error('Enter up to 3,000 characters.');
      if(previewRequest(text)!==undefined)throw Error('Open /no-prose in the desktop Director for a local preview. No message sent.');
      const details=getDetails(project.id);
      const chat=a.direct!==true;
      const engine=localStorage.getItem('engine-'+project.id)||'Auto';
      const intent=d.preview(text,!!details.planning,hasGame(c.index),chat);
      if(!chat&&localStorage.getItem('chat-only-'+project.id)==='yes')throw Error('Chat only is enabled on the desktop.');
      if(intent.approve)throw Error('Review the images in Gallery to approve the concept.');
      if(intent.interview)throw Error('Complete the planning questions on your desktop first.');
      const choice=requestedEngine(text);
      if(!chat&&choice&&choice!==(engine==='Auto'?c.index?.profile.engine??b.board.profile.engine:engine))throw Error('Change the game engine on desktop first.');
      // The live Director owns streaming, errors and persistence. Do not hold
      // the network request open for an entire agent turn.
      void d.send(details,buildEngine(engine,details.planning,c.index?.profile.engine??b.board.profile.engine),undefined,chat,text);
      break;
    }
    case 'permission':{
      const current=permissions(c).find(p=>p.job===a.job&&p.request===a.request);
      if(!current||!current.options.some((o:{id:string})=>o.id===a.option))throw Error('Review this request on the desktop.');
      await call('answer_job',{projectId:project.id,id:a.job,requestId:a.request,optionId:a.option});
      await b.board.refresh();
      break;
    }
    case 'stop':
      if(!b.active||b.active.id!==a.job)throw Error('This build is no longer active.');
      await b.stop(b.active);
      break;
    case 'resume':
      if(!b.paused||b.paused.id!==a.job||b.active||snapshot(c).blocked)throw Error('Check the current build on desktop.');
      await b.resume(b.paused,d.provider,d.thread.model||null);
      break;
    case 'art':{
      const review=gallery(c);
      if(!b.pending||b.pending.id!==a.job||!review.revision||review.revision!==a.revision||b.active||d.busy)
        throw Error('The review changed. Refresh before approving.');
      if(a.text!==undefined&&(typeof a.text!=='string'||!a.text.trim()||a.text.length>1500))throw Error('Describe the revision in up to 1,500 characters.');
      await b.decide(b.pending,a.text);
      break;
    }
    default:throw Error('This action is unavailable.');
  }
  return {ok:true};
}
