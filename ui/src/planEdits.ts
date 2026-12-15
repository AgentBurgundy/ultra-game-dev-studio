import {bytes,planningBoundary} from './briefContext.ts';
import {exactRevision,revisionNote,revisionSlots,revisionTargets,type Revision} from './buildRevision.ts';
import {playBeats} from './playDirection.ts';
import {planObject,sliceDetails,type Job} from './specialists.ts';
import type {Assignment} from './staffing.ts';
import type {Links} from './workflow.ts';

export type PlanEdit=Revision&{inputs?:string[];baselineId?:number};
export type PendingEdit={edit:PlanEdit;candidates:number[];reason:string};
export type MechanicChange={before:string;after:string;version:number;seconds?:boolean};
export type EditState={
  editVersion?:number;
  planningEdits?:PlanEdit[];
  editInbox?:PendingEdit[];
  constraints?:Record<number,string[]>;
  revisions?:Record<number,string>;
  mechanics?:MechanicChange[];
  editInputs?:string[];
  startBrief?:string;
  exclusions?:string[];
};
type State=EditState&{links:Links;clips?:unknown;baselineId?:number};
const participants=['code','technical-art','animation','cinematic-animation','audio','shaders','interface','review'];

// Apply literal changes only to design text, after the schedule has been
// built. No replacement may rewrite role IDs, dependencies or file scopes.
export function reviseText(text:string,changes?:MechanicChange[]){
  for(const {before,after,seconds} of changes??[]){
    if(!before||typeof after!=='string')continue;
    text=text.split(before).reduce((result,part,i)=>{
      if(!i)return part;
      // A window of 0.8 must not change 10.8 or 0.85 too.
      const embedded=/\d$/.test(result)&&/^\d/.test(before)||/\d$/.test(before)&&/^\d/.test(part);
      const unrelated=seconds&&!/^\s*(?:s|seconds?)\b/i.test(part);
      return result+(embedded||unrelated?before:after)+part;
    },'');
  }
  return text;
}

export function revisedTasks(items:Assignment[],state:EditState){
  if(!state.mechanics?.length)return items;
  return items.map(t=>t.role==='concept'||t.prepareAssets?t:{...t,
    goal:reviseText(t.goal,state.mechanics),summary:t.summary&&reviseText(t.summary,state.mechanics)});
}

export function sharedDesign(plan:Job,state:EditState){
  const change=(text:string)=>reviseText(text,state.mechanics);
  const slice=Object.fromEntries(Object.entries(sliceDetails(plan.reply)).map(([key,value])=>[key,change(value)]));
  const beats=playBeats(plan.reply).map(b=>({trigger:change(b.trigger),response:change(b.response),check:change(b.check)}));
  return {slice,beats};
}

function extraDesign(reply:string,changes:MechanicChange[]){
  // Preserve structured handoffs and experiment data, including the
  // producer's original file path. Consumers validate their own fields.
  let data;
  try{data=planObject(reply)?.slice}catch{return {}}
  const update=(record:unknown,keys:string[])=>{
    if(!record||typeof record!=='object'||Array.isArray(record))return record;
    return Object.fromEntries(Object.entries(record).map(([k,v])=>[k,
      keys.includes(k)&&typeof v==='string'?reviseText(v,changes):v]));
  };
  return {
    events:Array.isArray(data?.events)?data.events.map((e:unknown)=>update(e,['signature','units'])):undefined,
    experiment:update(data?.experiment,['quantity','expected','failure','compare']),
  };
}

// Supply a view of the approved design to stepSpec. Its original planning
// record is immutable, including the exact message shown in task history.
export function specialistPlan(plan:Job,state:EditState,engine:string):Job{
  const spec={...plan.spec,engine};
  if(state.editInputs?.length)spec.inputs=[...new Set([...(spec.inputs??[]),...state.editInputs])];
  if(!state.mechanics?.length)return {...plan,spec};
  const {slice,beats}=sharedDesign(plan,state);
  const [request,...rest]=spec.prompt.split(planningBoundary);
  spec.prompt=[reviseText(request,state.mechanics),...rest].join(planningBoundary);
  return {...plan,spec,reply:JSON.stringify({slice:{...slice,beats,...extraDesign(plan.reply,state.mechanics)}}),reply_start:undefined};
}

export function amendmentChecks(state:EditState){
  return [
    state.startBrief&&'Developer approval and changes to this draft. Apply within your assignment and verify in play.\n'+state.startBrief,
    state.exclusions?.length&&'Excluded from this build. These exclusions supersede earlier goals. Omit these features and verify their absence.\n'+JSON.stringify(state.exclusions),
  ].filter(Boolean).join('\n');
}

export function mergeInputs(plan:Job,state:EditState,inputs?:string[]){
  if(!inputs?.length)return state.editInputs;
  const next=[...new Set([...(state.editInputs??[]),...inputs])];
  if(new Set([...(plan.spec.inputs??[]),...next]).size>12||next.some(s=>bytes(s)>300))
    throw Error('This plan would exceed the attachment limit. Use fewer files or shorter names.');
  return next;
}

function mechanicChange(plan:Job,state:State,edit:PlanEdit){
  if(!edit.mechanicFrom&&!edit.mechanicTo)return;
  const before=edit.mechanicFrom?.trim(),after=edit.mechanicTo?.trim();
  if(!before||!after||before===after||before.length>120||after.length>120||/[<>{}\r\n]/.test(before+after))
    throw Error('Provide two distinct phrases from the shared design.');
  // Shared timing often appears as both “0.8s” and “0.8 seconds”.
  // Keep each author's unit label and never convert unrelated quantities.
  const duration=/^(\d+(?:\.\d+)?)\s*(s|seconds?)$/i;
  const from=before.match(duration),to=after.match(duration);
  const change={before:from&&to?from[1]:before,after:from&&to?to[1]:after,seconds:!!(from&&to),version:(state.editVersion??0)+1};
  const {slice,beats}=sharedDesign(plan,state);
  const phrases=[...Object.values(slice),...beats.flatMap(b=>Object.values(b))];
  if(!phrases.some(s=>s!==reviseText(s,[change])))throw Error('That phrase no longer appears in the shared design. Check What to playtest.');
  if(Object.values(slice).some(s=>reviseText(s,[change]).length>600)||beats.some(b=>Object.values(b).some(s=>reviseText(s,[change]).length>180)))
    throw Error('The revised design exceeds the shared interaction length. Use a shorter phrase.');
  return change;
}

export function previewEdit(plan:Job,items:Assignment[],state:State,rows:Job[],edit:PlanEdit,manual=false){
  const version=state.editVersion??0;
  if(edit.version!==undefined&&edit.version!==version)throw Error('The draft version changed. Review the current assignments.');
  const matches=revisionTargets(items,state.links,rows,edit,!!state.clips);
  const exact=exactRevision(matches,edit)&&!matches.some(t=>t.role==='concept');
  const options=matches.length?matches:items.filter(t=>t.role!=='concept'&&!t.prepareAssets&&t.role!=='review'&&!t.integration);
  if(!exact&&edit.slots)throw Error('The selected assignment changed. Check its current slot and role.');
  const change=items.length?mechanicChange(plan,state,edit):undefined;
  const targets=change?items.filter(t=>!t.prepareAssets&&t.role!=='concept'&&
    (matches.includes(t)||participants.includes(t.role)||reviseText(t.goal,[change])!==t.goal)):matches;
  const affected=new Set(targets.flatMap(t=>[...revisionSlots(items,t.slot)]));
  const expected=JSON.stringify([plan.id,plan.started,version,items.filter(t=>affected.has(t.slot)).map(t=>
    [t.slot,t.role,t.scope,t.goal,t.dependsOn,state.links[t.slot],state.revisions?.[t.slot]])]);
  const candidates=options.map(t=>t.slot);
  const revisions={...state.revisions},constraints={...state.constraints};
  const mechanics=change?[...state.mechanics??[],change]:state.mechanics;
  const exclusions=edit.exclude?.length?[...new Set([...(state.exclusions??[]),...edit.exclude])]:state.exclusions;
  if(exact){
    for(const item of targets){
      const direct=matches.includes(item);
      const note=revisionNote(item,revisions[item.slot],direct?edit:{revise:'Use the updated shared mechanic. Verify the revised response and timing.'},manual);
      revisions[item.slot]=change?reviseText(note.note,[change]):note.note;
      constraints[item.slot]=change?note.constraints.map(line=>reviseText(line,[change])):note.constraints;
    }
  }
  const next={revisions,constraints,mechanics,exclusions,editVersion:version+1,
    editInputs:mergeInputs(plan,state,edit.inputs),baselineId:edit.baselineId??state.baselineId,
    startBrief:change&&state.startBrief?reviseText(state.startBrief,[change]):state.startBrief};
  return {exact,targets,affected,expected,candidates,next};
}

export function blockedForEdits(items:Assignment[],edits?:PendingEdit[]){
  if(!edits?.length)return;
  const blocked=new Set<number>();
  for(const pending of edits){
    if(pending.edit.start||pending.edit.mechanicFrom)return new Set(items.map(t=>t.slot));
    for(const slot of pending.candidates)for(const child of revisionSlots(items,slot))blocked.add(child);
  }
  // Never send QA for a partial result, even in a legacy schedule with
  // incomplete dependency edges.
  for(const t of items)if(t.integration||t.role==='review')blocked.add(t.slot);
  return blocked;
}
