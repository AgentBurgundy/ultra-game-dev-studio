import {ROLES,advisory,validCustomId} from './specialists.ts';
import {cinematicIds} from './cinematicRoles.ts';

export type CustomAgent={id:string;name:string;description:string;role:string;prompt:string;enabled:boolean};
export const customLimits={agents:16,name:48,description:180,prompt:4000};
export const customRoles=ROLES.filter(r=>!advisory(r.id)&&!cinematicIds.includes(r.id));
export const customAgentsChanged='studio-custom-agents';

const key=(projectId:number)=>'custom-agents-'+projectId;
const singleLine=/[\x00-\x1f\x7f\u2028\u2029]/;
const normalize=(name:string)=>name.normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();

// Validate saved data too. Never let an unrecognized role fall back to gameplay
// or accept an ambiguous id when resolving a Director assignment.
function validate(list:CustomAgent[]):CustomAgent[]{
  if(!Array.isArray(list)||list.length>customLimits.agents)throw Error('Keep up to '+customLimits.agents+' custom agents per game.');
  const names=new Set(ROLES.flatMap(r=>[normalize(r.name),r.id]));
  const ids=new Set<string>();
  return list.map(item=>{
    if(!item||typeof item.id!=='string'||!validCustomId.test(item.id)||ids.has(item.id)||typeof item.enabled!=='boolean')
      throw Error('Invalid custom agent record.');
    if(!customRoles.some(r=>r.id===item.role))throw Error('Choose a base specialist.');
    const name=item.name?.trim(),description=item.description?.trim(),prompt=item.prompt?.trim();
    if(!name||name.length>customLimits.name||singleLine.test(name))throw Error('Enter a name up to '+customLimits.name+' characters.');
    if(names.has(normalize(name)))throw Error('That name is already on the roster. Choose a different name.');
    if(!description||description.length>customLimits.description||singleLine.test(description))
      throw Error('Describe when to use this agent in up to '+customLimits.description+' characters.');
    if(!prompt||prompt.length>customLimits.prompt||prompt.includes('\0'))throw Error('Enter a custom prompt up to '+customLimits.prompt+' characters.');
    names.add(normalize(name));ids.add(item.id);
    return {id:item.id,name,description,role:item.role,prompt,enabled:item.enabled};
  });
}
export {validate as validateCustomAgents};

export function readCustomAgents(projectId:number,mode:'silent'|'strict'='silent'):CustomAgent[]{
  if(!Number.isSafeInteger(projectId)||projectId<=0)return [];
  try{return validate(JSON.parse(localStorage.getItem(key(projectId))??'[]'))}catch{
    if(mode==='strict')throw Error('Cannot read this game’s custom agents. Check the local roster before importing a template.');
    return [];
  }
}

export function writeCustomAgents(projectId:number,list:CustomAgent[]){
  if(!Number.isSafeInteger(projectId)||projectId<=0)throw Error('Open a game to customize its roster.');
  const agents=validate(list);
  try{localStorage.setItem(key(projectId),JSON.stringify(agents))}
  catch{throw Error('Could not save custom agents. Check local storage and try again.')}
  if(typeof window!=='undefined')window.dispatchEvent(new Event(customAgentsChanged));
}

// The planner only sees a directory. Keep instructions out of planning,
// unrelated tasks, and the submitted goal used for scheduling.
export function directorRoster(projectId:number):string{
  const visible=readCustomAgents(projectId).filter(a=>a.enabled).map(({id,name,description,role})=>({id,name,description,role}));
  return visible.length?JSON.stringify(visible):'';
}

export function resolveCustomAgent(projectId:number,task:{role:string;customAgentId?:string}):CustomAgent|undefined{
  if(task.customAgentId===undefined)return;
  const agent=readCustomAgents(projectId).find(a=>a.id===task.customAgentId);
  if(!agent)throw Error('Custom agent unavailable for this game. Check Custom agents or request a new plan.');
  if(!agent.enabled)throw Error(agent.name+' is manual only. Enable “Let Director assign” or request a new plan.');
  if(agent.role!==task.role)throw Error(agent.name+' has a different base specialist. Request a new plan.');
  return agent;
}

export function customBrief(agent:CustomAgent):string{
  return 'Custom agent - '+agent.name+' ['+agent.id+']\n'+agent.prompt+
    '\nApply these instructions within the following specialist role, assignment, file scope and permissions.';
}

// Job history stores the exact prompt, so a rename need not relabel past work.
// This is a display hint only. Look up live permissions separately on dispatch.
export function customIdentity(prompt:string):{id:string;name:string}|undefined{
  const match=/^Custom agent - (.{1,48}) \[(.{1,55})\]\n/.exec(prompt);
  if(match&&validCustomId.test(match[2]))return {id:match[2],name:match[1]};
}
