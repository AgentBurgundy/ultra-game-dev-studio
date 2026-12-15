import {detailsEvent,fields,getDetails,keys,saveDetails,validDetails,type Details} from './design.ts';
import {loadArt,storeArt} from './attachments.ts';
import {cleanAnswers,saveEngine,type Answers} from './planning.ts';
import {readDecisions,type Decision} from './gameDecisions.ts';
import type {Profile} from './specialists.ts';

export type Root={folder:string;engine:string;marker:string};
export type Checkout={
  roots:Root[];partial:boolean;assets:string[];files:string[];branch:string|null;
  conflicts:string[];missing:string[];pointers:string[];issues:string[];brief:string|null;
};
export type TeamBrief={
  version:1;id:string;engine:string;design:Details;constraints:Answers;pins:Decision[];references:string[];
};
const portable=['title','genre','platform','pitch','loop','progression','art'] as const;
const choices=['players','inputs','length','failure','camera','visuals','tone','audio','milestone','progress','access','goal'];
const engines=['Unity','Unity Web','Unreal','Roblox','three.js','Godot','Auto'];
const reference=/^Art\/References\/Provided\/[^./\\:*?"<>|\x00-\x1f][^/\\:*?"<>|\x00-\x1f]{0,248}\.(?:png|jpe?g|webp)$/i;
const paths=/(?:[a-z]:[\\/]|\\\\|(?:^|\s)~?\/(?:[\w.-]+\/)|file:\/\/|\x00)/i;
export function sharedBrief(id:string,engine:string,details:Details,refs:string[]):TeamBrief{
  const design:Details={},constraints:Answers={};
  const values=validDetails(details),answers=cleanAnswers(details.planning);
  for(const key of portable)if(values[key])design[key]=values[key];
  for(const key of choices)if(answers[key])constraints[key]=answers[key];
  const pins=readDecisions(details.decisions).filter(d=>d.state==='pinned').map(({id,rule,scope,state})=>({id,rule,scope,state,reason:''}));
  if(!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)||!engines.includes(engine)||
     !Array.isArray(refs)||refs.length>6||refs.some(p=>typeof p!=='string'||!reference.test(p))||
     [...Object.values(design),...Object.values(constraints),...pins.flatMap(d=>[d.rule,d.scope])].some(s=>paths.test(String(s))))
    throw Error('Check the project ID, engine and reference names. Remove machine paths from the public brief.');
  return {version:1,id,engine,design,constraints,pins,references:[...new Set(refs)]};
}
export function parseTeamBrief(raw:string):TeamBrief{
  const data=JSON.parse(raw);
  if(data?.version!==1||typeof data.id!=='string'||!data.design||!Array.isArray(data.pins)||
     !Array.isArray(data.references)||!data.constraints)throw Error('Unknown brief format.');
  return sharedBrief(data.id,data.engine,{...data.design,planning:data.constraints,decisions:data.pins},data.references);
}
export function briefConflicts(before:Details,engine:string,refs:string[],next:TeamBrief){
  const conflicts:string[]=[];
  for(const k of portable)if(before[k]&&next.design[k]&&before[k]!==next.design[k])conflicts.push(fields[k][0]);
  for(const k in next.constraints)if(before.planning?.[k]&&before.planning[k]!==next.constraints[k])conflicts.push(k);
  if(engine!=='Auto'&&engine!==next.engine)conflicts.push('Engine');
  if(refs.length&&refs.join('\n')!==next.references.join('\n'))conflicts.push('Visual references');
  const pinned=(before.decisions??[]).filter(d=>d.state==='pinned');
  if(pinned.length&&JSON.stringify(pinned.map(d=>[d.rule,d.scope]))!==JSON.stringify(next.pins.map(d=>[d.rule,d.scope])))conflicts.push('Pinned decisions');
  return conflicts;
}
export const teamId=(id:number)=>localStorage.getItem('team-id-'+id);
export const savedEngine=(id:number)=>localStorage.getItem('engine-'+id)||'Auto';
export function importBrief(id:number,brief:TeamBrief,assets:string[],explicit?:string){
  if(teamId(id)&&teamId(id)!==brief.id)throw Error('The saved project ID does not match this brief.');
  const before=getDetails(id);
  const previous=before.decisions??[];
  const matches=(d:Decision)=>brief.pins.some(p=>p.rule===d.rule&&p.scope===d.scope);
  const pinned=brief.pins.filter(d=>!previous.some(p=>p.state==='pinned'&&p.rule===d.rule&&p.scope===d.scope))
    .map((d,i)=>previous.length?{...d,id:i+1+Math.max(0,...previous.map(p=>p.id))}:d);
  const after:Details={...before,...brief.design,planning:cleanAnswers({...before.planning,...brief.constraints}),
    decisions:[...previous.map(d=>d.state==='pinned'&&!matches(d)?{...d,state:'retired' as const}:d),...pinned]};
  const engine=explicit||brief.engine;
  if(after.planning)after.planning.engine=engine;
  const changed=keys.filter(k=>before[k]!==after[k]);
  const backup=['design','direction','engine','provided','team-id'].map(k=>[k+'-'+id,localStorage.getItem(k+'-'+id)] as const);
  try{
    saveDetails(id,after);
    storeArt(id,brief.references.filter(ref=>assets.includes(ref)));
    localStorage.setItem('team-id-'+id,brief.id);
    saveEngine(id,engine);
  }catch(e){
    for(const [key,value] of backup.reverse())if(value===null)localStorage.removeItem(key);else localStorage.setItem(key,value);
    throw e;
  }
  window.dispatchEvent(new CustomEvent(detailsEvent,{detail:{id,before,after,changed}}));
  window.dispatchEvent(new Event('studio-team-art'));
}
export function projectBrief(id:number,projectId:string,detected:string){
  const selected=savedEngine(id);
  return sharedBrief(projectId,selected==='Auto'?detected:selected,getDetails(id),loadArt(id));
}
export function selectedProfile(id:number,profile:Profile):Profile{
  const engine=savedEngine(id);
  if((engine==='Unity'||engine==='Unity Web')&&profile.engine==='Unreal'&&profile.markers.includes('ProjectSettings/ProjectVersion.txt')){
    return {...profile,engine:'Unity',checks:[...profile.checks.filter(k=>k==='Seeded smoke'),'Unity EditMode','Unity PlayMode']};
  }
  return profile;
}

// Display one bounded replacement hunk per file. This is for code review,
// never a patch that is automatically applied to another workspace.
export function reviewDiff(before:string,after:string){
  const a=before.replace(/\r\n/g,'\n').split('\n'),b=after.replace(/\r\n/g,'\n').split('\n');
  let start=0,end=0;
  while(start<a.length&&start<b.length&&a[start]===b[start])start++;
  if(start===a.length&&start===b.length)return 'No text changes.';
  while(end<Math.min(a.length,b.length)-start&&a[a.length-end-1]===b[b.length-end-1])end++;
  const diff=['@@ -'+(start+1)+','+(a.length-start-end)+' +'+(start+1)+','+(b.length-start-end)+' @@',
    ...a.slice(start,a.length-end).map(x=>'-'+x),...b.slice(start,b.length-end).map(x=>'+'+x)].join('\n');
  if(diff.length>32000)throw Error('This diff exceeds 32,000 characters. Review the larger change in Git.');
  return diff;
}
