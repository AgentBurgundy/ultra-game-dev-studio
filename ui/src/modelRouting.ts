import type {AgentStatus,ConfigChoice,ConnectInfo} from './types';
import type {Job} from './specialists';
import {builtinNames,isServer} from './providerIds.ts';

export type Routing=Record<string,string>;
export type Provider={id:string;name:string;models:string[];hints:Record<string,string>;current?:string;connected:boolean;
  imageInput?:boolean;imageGeneration?:boolean;studioTools?:boolean};
export type Selection={agent:string;model:string|null};
export type Route=Selection&{reason:string;blocked?:boolean;warning?:string};
export type ProviderPolicy={allowed:string[]|null;endpoints:Record<string,string>;configured:Record<string,string>;loadError?:string};
// Preview only. The native dispatcher rechecks persisted access when it
// opens a session and again before sending a prompt, including retries.
const policies=new Map<number,ProviderPolicy>();
export function projectAccess(id:number){return policies.get(id)}
export function updateProjectAccess(id:number,policy:ProviderPolicy){
  policies.set(id,policy);
  window.dispatchEvent(new Event(routingEvent));
}
export function denyReason(agent:string,access?:ProviderPolicy){
  if(access?.loadError)return 'Project access could not be checked. Reload access in Team models.';
  if(!access?.allowed)return '';
  if(!access.allowed.includes(agent))return 'This game does not allow '+agent+'. Choose an approved provider in Team models.';
  if(isServer(agent)&&(!access.endpoints[agent]||access.configured[agent]!==access.endpoints[agent]))
    return (builtinNames[agent]||agent)+'’s address changed. Approve the server in Team models and reconnect.';
  return '';
}
export const routingEvent='studio-models';
export const roleKey=(task:{integration?:boolean;prepareAssets?:boolean;role:string})=>task.integration||task.prepareAssets?'integration':task.role;
export const optionId=(agent:string,model:string|null)=>JSON.stringify([agent,model]);
export function readRouting(id:number):Routing{
  try{
    const saved=JSON.parse(localStorage.getItem('routing-'+id)||'{}');
    return Object.fromEntries(Object.entries(saved).filter(([,v])=>typeof v==='string'&&v.length<400)) as Routing;
  }catch{return {}}
}
export function writeRouting(id:number,choices:Routing){
  localStorage.setItem('routing-'+id,JSON.stringify(choices));
  window.dispatchEvent(new Event(routingEvent));
}
function catalogHints(options:ConfigChoice[],hints:Record<string,string>){
  for(const c of options){
    if(c.options)catalogHints(c.options,hints);
    const id=c.value||c.id;
    if(id&&c.name)hints[id]=[hints[id],c.name].filter(Boolean).join(' ');
  }
}
export function providers(agents:AgentStatus[],live:Record<string,ConnectInfo>,rows:Job[],_director:string):Provider[]{
  return agents.filter(a=>a.installed&&a.id!=='imported'&&a.auth!=='signed out'&&a.drivable!==false&&
    (!isServer(a.id)||a.auth==='configured'||!!live[a.id])).map(a=>{
    const session=live[a.id];
    // A failed turn can still have a successful model handshake. Retain
    // that catalog for explicit overrides after restart. Live IDs win.
    const known=isServer(a.id)?[]:rows.filter(j=>j.spec.agent===a.id&&j.models?.length);
    const recent=known.find(j=>j.outcome||j.status==='running'||j.session_model);
    const connected=!!session;
    const hints={...(session?session.model_hints:recent?.model_hints)};
    catalogHints(session?.settings?.find(s=>s.id==='model')?.options||[],hints);
    const offered=session?.models??recent?.models??[];
    // Some adapters advertise both native model[effort] IDs and bare config
    // IDs. Use the latter with the role's separate effort control.
    const models=offered.filter(m=>{
      const base=m.replace(/\[[^\]]+\]$/,'');
      return base===m||!offered.includes(base);
    });
    const current=session?.current_model??(!session?recent?.session_model:undefined);
    return {id:a.id,name:a.name,models:[...new Set(models)],hints,current:current??undefined,connected,
      imageInput:session?.image_input??undefined,imageGeneration:session?.image_generation??undefined,
      studioTools:session?.studio_tools};
  });
}

// Rank only advertised choices. Capability tiers and role fit are heuristics,
// not comparisons of version numbers across vendors or a quality benchmark.
function quality(role:string,p:Provider,model:string){
  const text=(model+' '+(p.hints[model]||'')).toLowerCase().replace(/[_-]/g,' ');
  const visual=['concept','textures','branding','materials','storyboard'].includes(role);
  const programming=['code','integration','technical-art','performance','netcode','shaders','post-process','cinematic-engineering'].includes(role);
  const reasons:string[]=[];
  let score=0;
  function add(weight:number,why:string){score+=weight;reasons.push(why)}
  if(/\b(deprecated|retired|legacy)\b/.test(text))add(-100,'legacy');
  if(/\b(mini|nano|lite|haiku|small|flash|instant|lightweight)\b/.test(text))add(-25,'speed tier');
  if(/\b(flagship|most capable|most intelligent|most powerful|frontier|opus|fable|astra)\b/.test(text))add(20,'flagship tier');
  if(/\b(recommended|best for|high reasoning|complex reasoning|advanced reasoning)\b/.test(text))add(8,'provider guidance');
  if(visual&&/\b(image generation|image editing|visual design)\b/.test(text))add(16,'visual work');
  if((programming||role==='review')&&/\b(coding|software engineering|code review|codex)\b/.test(text))add(6,'coding');
  if(role==='review'&&/\b(browser|computer use|vision)\b/.test(text))add(6,'visual QA');
  if(/\[(?:low|minimal)\]$/i.test(model))add(-4,'low effort');
  if(/\[high\]$/i.test(model))add(2,'high effort');
  if(!reasons.length&&p.current===model)reasons.push('session selection');
  return {score,why:reasons.join(', ')||'no tier information'};
}
function sameFamilyOrder(a:string,b:string){
  // Compare versions only inside the same family of the same provider.
  const stem=(s:string)=>s.replace(/\d+(?:[.-]\d+)*/g,'#');
  return stem(a)===stem(b)?b.localeCompare(a,'en',{numeric:true}):0;
}
export function savedSelection(value:string):Selection|undefined{
  try{
    const pair=JSON.parse(value);
    if(Array.isArray(pair)&&pair.length===2&&typeof pair[0]==='string'&&(pair[1]===null||typeof pair[1]==='string'))
      return {agent:pair[0],model:pair[1]};
  }catch{/* A removed or malformed preference still needs a replacement. */}
}
export function needsGeneration(role:string){return ['concept','branding','storyboard','textures'].includes(role)}
function selected(role:string,route:Route,available:Provider[],access?:ProviderPolicy):Route{
  const denied=denyReason(route.agent,access);
  if(denied)return {...route,blocked:true,reason:denied};
  const p=available.find(p=>p.id===route.agent);
  if(p?.connected&&route.model&&!p.models.includes(route.model))
    return {...route,blocked:true,reason:'The live catalog no longer offers '+route.model+'. Choose a replacement in Team models.'};
  if(!p?.connected)return {...route,warning:(p?.models.length?'Cached model list. ':'No live model list. ')+'Studio checks access before sending the assignment.'};
  if(needsGeneration(role)){
    if(p.imageGeneration===false)return {...route,blocked:true,reason:'Image generation is unavailable. Choose a provider with image output in Team models.'};
    if(p.imageGeneration!==true)return {...route,warning:(p.imageInput?'Image input supported. ':'')+'Image generation unverified.'};
  }
  return route;
}
export function chooseModel(role:string,policy:Routing,available:Provider[],director:Selection,access?:ProviderPolicy):Route{
  // A private server should not silently opt a project into cloud routing.
  const preference=policy[role]||policy.team||(isServer(director.agent)?'director':'best');
  const use=(route:Route)=>selected(role,route,available,access);
  if(preference==='director')return use({...director,reason:'Follow Director'});
  if(preference!=='best'){
    for(const p of available)for(const m of [null,...p.models]){
      if(optionId(p.id,m)===preference)return use({agent:p.id,model:m,reason:policy[role]?'Role override':'Team override'});
    }
    return {...(savedSelection(preference)??director),blocked:true,reason:'Saved model unavailable. Choose a replacement in Team models.'};
  }
  const ranked=available.filter(p=>p.connected&&!denyReason(p.id,access)&&(!needsGeneration(role)||p.imageGeneration!==false))
    .flatMap(p=>p.models.map(model=>({p,model,...quality(role,p,model)})));
  ranked.sort((a,b)=>(needsGeneration(role)?Number(b.p.imageGeneration===true)-Number(a.p.imageGeneration===true):0)||b.score-a.score||
    Number(b.p.id===director.agent)-Number(a.p.id===director.agent)||
    (a.p.id===b.p.id?sameFamilyOrder(a.model,b.model):0)||
    Number(b.p.current===b.model)-Number(a.p.current===a.model));
  const best=ranked[0];
  const fallback=use({...director,reason:'No ranked choice. Use the Director’s provider.'});
  if(!best)return fallback;
  if(!fallback.blocked&&!(needsGeneration(role)&&best.p.imageGeneration===true)){
    if(best.score<0)return fallback;
    if(best.score===0&&!ranked.some(r=>r.score<0))return {...fallback,reason:'No capability hints. Use the Director’s selection.'};
  }
  return use({agent:best.p.id,model:best.model,reason:'Best available · '+best.why});
}
export function checkRoutes(items:Parameters<typeof roleKey>[0][],pick:(role:string)=>Route){
  const routes=[...new Set(items.map(roleKey))].map(role=>({role,route:pick(role)}));
  const problems=routes.filter(({route})=>route.blocked);
  if(problems.length){
    const messages=problems.map(({role,route})=>role+' — '+route.reason);
    for(const {role,route} of routes)if(!route.blocked&&needsGeneration(role)&&route.warning)
      messages.push(role+' — '+route.warning);
    throw Error('Review Team models before launching specialists. '+messages.join(' '));
  }
}
export function modelStatus(job:Job){
  const reported=job.outcome?.model;
  const actual=reported&&reported!=='unknown'?reported:job.session_model;
  const requested=job.spec.model||'Provider default';
  return {requested,model:actual||requested,label:actual?'Session':job.ended?'Unconfirmed':'Requested'};
}
