import type {AgentStatus,ConfigChoice,ConnectInfo} from './types';
import type {Job} from './specialists';

export type Routing=Record<string,string>;
export type Provider={id:string;name:string;models:string[];hints:Record<string,string>;current?:string;connected:boolean};
export type Selection={agent:string;model:string|null};
export type Route=Selection&{reason:string;blocked?:boolean};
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
export function providers(agents:AgentStatus[],live:Record<string,ConnectInfo>,rows:Job[],director:string):Provider[]{
  return agents.filter(a=>a.installed&&a.id!=='imported'&&a.auth!=='signed out'&&a.drivable!==false&&
    (a.id!=='ollama'||a.auth==='configured'||!!live[a.id])).map(a=>{
    const session=live[a.id];
    // A failed turn can still have a successful model handshake. Retain
    // that catalog for explicit overrides after restart. Live IDs win.
    const known=a.id==='ollama'?[]:rows.filter(j=>j.spec.agent===a.id&&j.models?.length);
    const recent=known.find(j=>j.outcome||j.status==='running'||j.session_model);
    const connected=!!session||(a.id===director||a.auth==='signed in')&&known.some(j=>j.outcome||j.status==='running');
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
    return {id:a.id,name:a.name,models:[...new Set(models)],hints,current:current??undefined,connected};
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
export function chooseModel(role:string,policy:Routing,available:Provider[],director:Selection):Route{
  // A private server should not silently opt a project into cloud routing.
  const preference=policy[role]||policy.team||(director.agent==='ollama'?'director':'best');
  if(preference==='director')return {...director,reason:'Follow Director'};
  if(preference!=='best'){
    for(const p of available)for(const m of [null,...p.models]){
      if(optionId(p.id,m)===preference)return {agent:p.id,model:m,reason:policy[role]?'Role override':'Team override'};
    }
    return {...director,blocked:true,reason:'Saved model unavailable. Check Team models before starting this assignment.'};
  }
  const ranked=available.filter(p=>p.connected).flatMap(p=>p.models.map(model=>({p,model,...quality(role,p,model)})));
  ranked.sort((a,b)=>b.score-a.score||
    Number(b.p.id===director.agent)-Number(a.p.id===director.agent)||
    (a.p.id===b.p.id?sameFamilyOrder(a.model,b.model):0)||
    Number(b.p.current===b.model)-Number(a.p.current===a.model));
  const best=ranked[0];
  if(!best||best.score<0)return {...director,reason:'No ranked choice. Use the Director’s provider.'};
  if(best.score===0&&!ranked.some(r=>r.score<0))return {...director,reason:'No capability hints. Use the Director’s selection.'};
  return {agent:best.p.id,model:best.model,reason:'Best available · '+best.why};
}
export function modelStatus(job:Job){
  const reported=job.outcome?.model;
  const actual=reported&&reported!=='unknown'?reported:job.session_model;
  const requested=job.spec.model||'Provider default';
  return {requested,model:actual||requested,label:actual?'Session':job.ended?'Unconfirmed':'Requested'};
}
