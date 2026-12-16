import {ENGINES,ROLES} from '../specialists.ts';
import {parseTeamBrief} from '../team.ts';
import {validateCustomAgents} from '../customAgents.ts';
import type {Suggestion,Ticket,Work,Workspace} from './types.ts';

// The file is editable outside Studio. Never trust it as a job, account or authorization.
export const limit=384*1024;
const invalid='Invalid team board. Nothing was applied.';
const uid=()=>crypto.randomUUID();
function requireValue(ok:unknown,reason=invalid):asserts ok {if(!ok)throw Error(reason)}
function id(s:string){
  requireValue(typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s));
  return s;
}
function timestamp(n:number){requireValue(Number.isSafeInteger(n)&&n>0&&n<=8640000000000000);return n}
function line(s:string,max:number,field:string,optional=false){
  requireValue(typeof s==='string'&&s.length<=max&&(optional||s.trim())&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(s),
    'Check '+field+' (up to '+max+' characters).');
  return s.trim();
}
const account=(s:string)=>{requireValue(typeof s==='string'&&/^[\w-]{1,64}$/.test(s));return s};
function sourceRevision(value:string){
  requireValue(typeof value==='string'&&(!value||/^[a-f0-9]{40}$/i.test(value)),
    'Enter a full 40-character Git commit ID or leave it blank.');
  return value.toLowerCase();
}
function safeText(text:string){
  // Check copied links even inside a redirect URL or escaped JSON. Never
  // rewrite shared content or echo the private invitation in an error.
  const decoded=text.replace(/(?:%(?:25)*|\\u00|\\x)([0-9a-f]{2})/gi,(_,hex)=>String.fromCharCode(parseInt(hex,16)))
    .replace(/\\\//g,'/');
  requireValue(!/ultra-team-v1\||ultrastudio:\/\/join\/[a-z0-9]/i.test(decoded),'Remove the private team invitation before sharing.');
  requireValue(!/(?:\b[a-z]:[\\/]|file:\/\/|\/(?:Users|home)\/[\w.-]+\/|https?:\/\/[^/\s]+:[^/\s]+@|-----BEGIN [\w ]*PRIVATE KEY|github_pat_|gh[pousr]_[A-Za-z0-9]{30}|sk-[a-z0-9_-]{30}|Authorization:\s*Bearer\s+\S+)/i.test(text),
    'Remove credentials and local machine paths from the team content.');
}
function list<T>(items:T[],max:number,subject:string){
  requireValue(Array.isArray(items)&&items.length<=max,'A board supports up to '+max+' '+subject+'.');
  return items;
}
export function newSpace(name:string,engine:string):Workspace{
  return {version:1,id:uid(),name:name.trim().slice(0,100)||'My game',engine:ENGINES.includes(engine)?engine:'Auto',brief:null,templates:[],tasks:[],events:[]};
}
export const roles=ROLES.filter(r=>!['import','orchestrator'].includes(r.id));
export const roleTitle=(s:Workspace,r:string)=>s.templates.find(t=>t.id===r)?.name??roles.find(t=>t.id===r)?.name??'Missing specialist';
export const baseRole=(s:Workspace,r:string)=>s.templates.find(t=>t.id===r)?.role??r;
export function fixedScope(role:string){return role==='branding'?'Branding':role==='concept'?'Art/References':role==='review'?'':undefined}
export function validateWork(w:Work,s:Workspace):Work{
  const role=w.role,base=baseRole(s,role);
  requireValue(roles.some(x=>x.id===base),'Choose an available specialist.');
  const title=line(w.title,90,'assignment name'),goal=line(w.goal,3000,'goal'),acceptance=line(w.acceptance,600,'acceptance criteria');
  const fixed=fixedScope(base);
  const parts=line(w.scope,480,'file scope',true).replace(/\\/g,'/').split(',').map(p=>p.trim().replace(/\/+$/,''));
  const scope=parts.join(',');
  requireValue(fixed===undefined||scope===fixed,fixed?'Use '+fixed+' for this specialist.':'Playtesters have read-only scope.');
  if(base!=='review')requireValue(parts.every(p=>!/[<>:"*?|\r\n]/.test(p)&&p.split('/').every(x=>x&&x.trim()===x&&!x.endsWith('.')&&!/^(?:\.git|\.ssh|\.env(?:\..*)?)$/i.test(x))),
      'Give this specialist project-relative files or folders, separated by commas. No wildcards, private files or parent paths.');
  const depends=list(w.depends,12,'dependencies per task');
  requireValue(new Set(depends).size===depends.length&&depends.every(x=>typeof x==='string'&&!!x),'Check the dependencies.');
  return {title,goal,role,scope,acceptance,depends:[...depends]};
}
function overlaps(a:string,b:string){
  if(!a||!b)return false;
  const paths=(s:string)=>s.normalize('NFC').toLowerCase().split(',');
  return paths(a).some(x=>paths(b).some(y=>x===y||x.startsWith(y+'/')||y.startsWith(x+'/')));
}
export function waitingOn(s:Workspace,t:Ticket){
  return t.depends.map(x=>ticket(s,x)).filter(d=>d.stage!=='done');
}
export function conflict(s:Workspace,t:Ticket){
  return s.tasks.find(other=>other.id!==t.id&&(['claimed','review'].includes(other.stage)||
    other.stage==='open'&&other.target)&&overlaps(other.scope,t.scope));
}
export function blocked(s:Workspace,t:Ticket){
  const waiting=waitingOn(s,t);
  if(waiting.length)return 'Waiting for '+waiting.map(w=>w.title).join(', ');
  const other=conflict(s,t);
  return other?'Shared files with '+other.title+(other.owner?' · '+other.owner:' · Routed'):'';
}
export function parseSpace(json:string):Workspace{
  requireValue(typeof json==='string'&&new TextEncoder().encode(json).length<=limit,'The board exceeds 384 KiB. Shorten notes or archive completed work.');
  const raw:Workspace=JSON.parse(json);
  requireValue(raw?.version===1&&[...ENGINES,'Unity Web','Browser'].includes(raw.engine));
  const s:Workspace={id:id(raw.id),version:1,name:line(raw.name,100,'project name'),engine:raw.engine,
    brief:raw.brief===null?null:parseTeamBrief(JSON.stringify(raw.brief)),
    templates:validateCustomAgents(raw.templates).map(t=>({...t,enabled:false})),tasks:[],events:[]};
  s.tasks=list(raw.tasks,120,'assignments').map(t=>{
    const {stage,device,owner,claim}=t;
    requireValue(['open','claimed','review','done'].includes(stage));
    if(stage==='open')requireValue(!owner&&!device&&!claim);
    else {id(device);id(claim);account(owner)}
    const notes=list(t.notes,32,'notes per assignment').map(n=>({by:account(n.by),at:timestamp(n.at),text:line(n.text,1500,'note')}));
    const delivered=stage==='done'||stage==='review';
    if(t.target!==undefined||t.targetProvider!==undefined){
      requireValue(typeof t.target==='string'&&/^[a-f0-9]{64}$/.test(t.target)&&
        typeof t.targetProvider==='string'&&/^[a-zA-Z0-9_.-]{1,64}$/.test(t.targetProvider),'Check the destination computer and provider.');
    }
    return {...validateWork(t,s),...t.target?{target:t.target,targetProvider:t.targetProvider}:{},
      id:id(t.id),stage,owner:owner||'',device:device||'',claim:claim||'',updated:timestamp(t.updated),notes,
      result:line(t.result,3000,'handoff',!delivered),revision:sourceRevision(t.revision)};
  });
  const seen=new Set<string>();
  for(const t of s.tasks){
    requireValue(!seen.has(t.id),'Repeated assignment ID.');
    requireValue(t.depends.every(dep=>seen.has(dep)),'Choose dependencies earlier on the board.');
    if(t.stage!=='open')requireValue(!waitingOn(s,t).length,'A dependency still needs review.');
    if(t.stage==='claimed'||t.stage==='review')requireValue(!conflict(s,t),'Two active assignments overlap.');
    seen.add(t.id);
  }
  s.events=list(raw.events,80,'recent activity entries').map(e=>({actor:account(e.actor),at:timestamp(e.at),text:line(e.text,240,'update')}));
  requireValue(new TextEncoder().encode(JSON.stringify(s)).length<=limit,'Board full. Shorten notes or remove unused assignments.');
  return s;
}
export function snapshot(s:Workspace){
  const doc=JSON.stringify(parseSpace(JSON.stringify(s)),(_key,value)=>{
    if(typeof value==='string')safeText(value);
    return value;
  });
  return doc;
}
export function amend(s:Workspace,actor:string,description:string,mutate:(copy:Workspace)=>void){
  const copy=parseSpace(JSON.stringify(s));
  mutate(copy);
  requireValue(copy.id===s.id,'The workspace identity changed.');
  copy.events=[{actor,at:Date.now(),text:description},...copy.events].slice(0,80);
  return parseSpace(JSON.stringify(copy));
}
export function addItems(s:Workspace,items:Suggestion[]){
  requireValue(items.length,'Add an assignment first.');
  const ids=new Map<string,string>();
  for(const w of items){
    const work=validateWork(w,s);
    requireValue(w.id&&!ids.has(w.id),'Each assignment needs a distinct ID.');
    const next=uid();
    s.tasks.push({...work,id:next,depends:work.depends.map(d=>ids.get(d)??d),stage:'open',owner:'',claim:'',device:'',result:'',revision:'',updated:Date.now(),notes:[]});
    ids.set(w.id,next);
  }
}
export function ticket(s:Workspace,key:string){
  const found=s.tasks.find(t=>t.id===key);
  requireValue(found,'Assignment no longer available. Refresh the team.');
  return found;
}
export const mine=(t:Ticket,actor:string,device:string)=>t.owner===actor&&t.device===device;
export function claim(s:Workspace,t:Ticket,actor:string,device:string,machine?:string){
  requireValue(t.stage==='open','This assignment has already been claimed.');
  requireValue(!t.target||t.target===machine,'This assignment is routed to another machine.');
  const reason=blocked(s,t);
  requireValue(!reason,reason);
  Object.assign(t,{stage:'claimed',owner:actor,device,claim:uid(),updated:Date.now()});
}
export function note(t:Ticket,actor:string,text:string){
  t.updated=Date.now();
  t.notes=[...t.notes,{by:actor,text:line(text,1500,'note'),at:t.updated}].slice(-32);
}
export function handoff(t:Ticket,actor:string,device:string,result:string,revision:string){
  requireValue(t.stage==='claimed'&&mine(t,actor,device),'You no longer own this assignment.');
  Object.assign(t,{stage:'review',result:line(result,3000,'handoff'),revision:sourceRevision(revision),updated:Date.now()});
}
export function decide(t:Ticket,actor:string,accept:boolean,feedback:string){
  requireValue(t.stage==='review','Review the latest handoff first.');
  if(!accept||feedback.trim())note(t,actor,feedback);
  t.stage=accept?'done':'open';t.updated=Date.now();
  if(!accept)Object.assign(t,{owner:'',device:'',claim:''});
}
