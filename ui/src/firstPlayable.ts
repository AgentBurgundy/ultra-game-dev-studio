import {bytes,planningBoundary,shorten} from './briefContext.ts';
import {reviewFacts} from './quality.ts';
import {samePlayer} from './qaEvidence.ts';
import {sliceDetails,type Job} from './specialists.ts';
import type {Assignment} from './staffing.ts';

export const roomSlot=810,roomReviewSlot=811;
export const roomTask=(slot:number)=>slot===roomSlot||slot===roomReviewSlot;
export type PlayerTarget={path:string;kind:string;build_id?:string;archive?:string};
export type FirstPlayable={reviewId?:number;player?:PlayerTarget;approved?:'creator'|'playtest'};

export function roomEligible(requested:boolean,engine:string,fullGame:boolean){
  return requested&&fullGame&&['Unreal','Unity','Unity Web','three.js','Browser','Auto'].includes(engine);
}

export const roomPlanning='Studio will first build and playtest one room with temporary art, then pause for the creator. Plan the full game once. Give gameplay and integration sufficient files for a runnable entry and export at the project root. Keep the core mechanic independent of production art. Name a consequential choice in the shared moment.';

export function roomSteps(items:Assignment[],room?:FirstPlayable):Assignment[]{
  if(!room||room.approved||!items.length||!items.some(t=>t.role==='code'&&!t.prepareAssets))return items;
  if(items.some(t=>t.role==='shaders'||t.role==='post-process')&&
    items.every(t=>t.integration||['review','concept','shaders','post-process','materials','textures'].includes(t.role)))return items;
  // These scopes were assigned by the original game plan. The blockout
  // cannot use omitted roles or gain access to a new directory.
  const paths=new Set(items.filter(t=>['world','code'].includes(t.role)&&!t.prepareAssets)
    .flatMap(t=>t.scope.split(',').map(p=>p.trim()).filter(Boolean)));
  const scope=[...paths].join(',');
  return [
    {slot:roomSlot,role:'code',integration:true,scope,dependsOn:[],
      summary:'First playable · Build one room with temporary art.',
      goal:'Build and export one playable room in the game’s real entry point. Use temporary primitive geometry, simple colors and engine defaults. No new art, downloads or optional features. Give direct player control immediately. Show the controls and one consequential choice from the shared mechanic. Give each outcome a different visible response. Let the player fail, retry with one input and immediately regain control. Run both outcomes and retry. Report the player path, exact inputs, choice and reset behavior. Preserve this working room for the production team.'},
    {slot:roomReviewSlot,role:'review',scope:'',dependsOn:[1],
      summary:'First playable · Check player control, choice and retry.',
      goal:'Play the exported room. Verify actual input changes gameplay, try both sides of the core decision and observe the different outcomes. Fail, retry, then exercise the same control again. Capture the player response and each outcome. Treat absent control or a broken retry as a failure. Temporary art is expected.'},
    ...items.map(t=>({...t,dependsOn:t.dependsOn.map(n=>n+2)})),
  ];
}

export function roomSchedule(items:Assignment[],held?:Set<number>){
  if(items[0]?.slot!==roomSlot)return held;
  if(bytes(items[0].scope)>1500)throw Error('The first room needs a smaller set of gameplay and integration paths. Revise the plan before starting.');
  const blocked=new Set(held);
  for(const t of items)if(!roomTask(t.slot))blocked.add(t.slot);
  return blocked;
}

// Do not demand final art or full-game motion tests from a temporary room.
// Studio adds miss and retry checks to the two explicit interactions.
export function roomPlan(plan:Job):Job{
  const {moment,contract}=sliceDetails(plan.reply);
  const request=plan.spec.prompt.split(planningBoundary)[0].split('Current developer request\n')[1]?.trim();
  const action=moment||(request&&shorten(request,520))||'Make the core decision in this room.';
  const choice=shorten(action,165);
  const beats=[
    {trigger:'Use the first gameplay input.',response:'The controlled object responds visibly.',check:'Name the input and the immediate gameplay response.'},
    {trigger:choice,response:'Different choices lead to distinct visible outcomes.',check:'Report both outcomes, including the cost of the riskier choice.'},
  ];
  return {...plan,spec:{...plan.spec,prompt:'Assignment\nCurrent developer request\nProve the core interaction with temporary geometry before production.'},
    reply_start:undefined,reply:JSON.stringify({slice:{moment:action,contract,beats,playtest:'Play both outcomes, fail, retry and play again.'}})};
}

export function roomReview(job:Job,player:PlayerTarget){
  if(!player.path||player.kind.endsWith(' project'))throw Error('Export the first room before continuing. An editor project cannot establish a playable room.');
  const facts=reviewFacts(job.reply,job);
  const mismatch=!!(facts.target&&!samePlayer(facts.target,player.path)||job.spec.qa?.buildId&&job.spec.qa.buildId!==player.build_id);
  const automatic=!mismatch&&facts.verdict==='QA passed'&&facts.beats.length>=4&&
    !!facts.values.Build&&samePlayer(player.path,facts.values.Build);
  const failed=mismatch||facts.verdict==='Needs fixes';
  return {automatic,failed,verdict:mismatch?'The exported player changed. Run the room check again.':facts.verdict,
    inputs:facts.values.Inputs,loop:facts.values.Loop,retry:facts.values.Retry};
}
