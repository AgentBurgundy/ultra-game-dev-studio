import {customLimits,readCustomAgents,validateCustomAgents,writeCustomAgents,type CustomAgent} from '../customAgents.ts';
import {loadArt} from '../attachments.ts';
import {getDetails} from '../design.ts';
import {importBrief,parseTeamBrief,savedEngine,sharedBrief,teamId,type TeamBrief} from '../team.ts';
import type {Session} from './types.ts';

type Source=Pick<Session,'space'|'project'|'index'|'repo'>;
type BriefReview={kind:'brief';local:TeamBrief;shared:TeamBrief|null;missing:string[];bound:boolean;engineConflict:boolean};
type AgentReview={kind:'agent';local?:CustomAgent;shared?:CustomAgent;used:number};
export type Review=(BriefReview|AgentReview)&{destination:string};
export type Change='share'|'apply'|'remove';
export const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const portable=(a:CustomAgent)=>validateCustomAgents([{...a,enabled:false}])[0];
const normalizeEngine=(engine:string)=>engine==='Browser'?'three.js':engine;

// Capture exactly what was shown, including which repository will receive it.
// A local storage event or sync may arrive while the user reads a long prompt.
export function previewDirection({space,project,index,repo}:Source,agentId?:string):Review{
  const destination=JSON.stringify([project.id,space.id,repo]);
  if(agentId){
    const local=readCustomAgents(project.id).find(a=>a.id===agentId);
    const shared=space.templates.find(a=>a.id===agentId);
    if(!local&&!shared)throw Error('This agent is no longer available.');
    return {kind:'agent',destination,local,shared:shared&&portable(shared),used:space.tasks.filter(t=>t.role===agentId).length};
  }
  const shared=space.brief&&parseTeamBrief(JSON.stringify(space.brief));
  const saved=teamId(project.id);
  const engine=normalizeEngine([savedEngine(project.id),index?.profile.engine,space.engine,shared?.engine].find(e=>e&&e!=='Auto')||'Auto');
  const local=sharedBrief(saved||shared?.id||space.id,engine,getDetails(project.id),loadArt(project.id));
  const missing=shared?.references.filter(path=>!index?.entries.some(e=>e.path===path))??[];
  const engineConflict=space.engine!=='Auto'&&normalizeEngine(space.engine)!==engine;
  return {kind:'brief',destination,local,shared,missing,bound:!!saved,engineConflict};
}

export function synced(review:Review){
  if(!review.local||!review.shared)return false;
  if(review.kind==='agent')return same(portable(review.local),review.shared);
  // Pinned IDs are local and may be reassigned when merging into an existing game.
  const comparable=(brief:TeamBrief)=>({...brief,pins:brief.pins.map(({scope,rule})=>({scope,rule}))});
  return same(comparable(review.local),comparable(review.shared));
}

// Never overwrite an existing profile by name. Preserve its identity across
// devices and require a fresh local opt-in to Director after every install.
function replace(list:CustomAgent[],agent:CustomAgent){
  const item=portable(agent);
  const next=list.some(a=>a.id===item.id)?list.map(a=>a.id===item.id?item:a):[...list,item];
  if(next.length>customLimits.agents)throw Error('The roster is full. Remove an unused agent first.');
  return validateCustomAgents(next);
}

export function changeDirection(source:Source,review:Review,action:Change){
  const id=review.kind==='agent'?(review.shared||review.local)?.id:undefined;
  if(!same(review,previewDirection(source,id)))throw Error('The comparison changed. Go back and review the latest version.');
  const {space,project}=source;
  if(action==='apply'){
    if(!review.shared)throw Error('There is no shared version to apply.');
    if(review.kind==='brief'){
      if(review.shared.references.length&&!source.index)throw Error('Wait for Studio to scan the project before applying references.');
      importBrief(project.id,review.shared,review.shared.references.filter(p=>!review.missing.includes(p)));
    }else{
      writeCustomAgents(project.id,replace(readCustomAgents(project.id,'strict'),review.shared));
    }
    return;
  }
  if(review.kind==='brief'){
    if(review.shared&&review.shared.id!==review.local.id)throw Error('The board and this game have different project IDs.');
    if(action==='share'&&review.engineConflict)throw Error('Check the board and game engines before sharing.');
    space.brief=action==='share'?review.local:null;
  }else{
    if(review.used)throw Error('Tasks use this template. Create a new local agent to share a different version.');
    if(action==='remove')space.templates=space.templates.filter(a=>a.id!==id);
    else if(review.local)space.templates=replace(space.templates,review.local);
    else throw Error('There is no local profile to share.');
  }
}
