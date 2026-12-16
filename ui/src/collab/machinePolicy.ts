import {awsEndpoint,type Machine} from './aws.ts';
import {blocked,ticket} from './board.ts';
import type {Fleet,Ticket,Workspace} from './types.ts';

const boardId=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const inviteCode=/^[0-9a-f]{64}$/;
const invalidInvite='Use the complete single-use team invitation.';
export function formatInvite(endpoint:string,board:string,code:string):string{
  if(!boardId.test(board)||!inviteCode.test(code))throw Error(invalidInvite);
  const [api,,region]=new URL(awsEndpoint(endpoint)).hostname.split('.');
  return ['ultrastudio:','','join',api,region,board,code].join('/');
}
export function parseInvite(value:string){
  // Match raw input before URL normalization can discard paths or escapes.
  if(typeof value!=='string')throw Error(invalidInvite);
  const link=/^ultrastudio:\/\/join\/([a-z0-9]{10})\/([a-z0-9-]+)\/([^/]+)\/([^/]+)$/.exec(value);
  if(link){
    const [,api,region,board,code]=link;
    if(!boardId.test(board)||!inviteCode.test(code))throw Error(invalidInvite);
    const endpoint=awsEndpoint('https://'+api+'.execute-api.'+region+'.amazonaws.com');
    return {endpoint,board,code};
  }
  const [tag,endpoint,board,code,extra]=value.trim().split('|',5);
  if(tag!=='ultra-team-v1'||extra!==undefined||!boardId.test(board?.toLowerCase())||!inviteCode.test(code))
    throw Error(invalidInvite);
  return {endpoint:awsEndpoint(endpoint),board,code};
}
export const online=(m:Machine,now=Date.now())=>m.seen>0&&Math.abs(now-m.seen)<90000;
export const machineName=(fleet:Fleet|undefined,login:string)=>fleet?.machines.find(m=>m.login===login)?.name||login;
export function destination(fleet:Fleet|undefined,t:Ticket){
  return t.target?(fleet?.machines.find(m=>m.key===t.target)?.name||'Unavailable machine')+' · '+t.targetProvider:'';
}
export function routedElsewhere(fleet:Fleet|undefined,t:Ticket){
  return !!t.target&&t.target!==fleet?.key;
}
export function canTake(fleet:Fleet|undefined,t:Ticket){
  return !routedElsewhere(fleet,t)&&(!t.target||!!fleet&&fleet.capacity>0&&fleet.providers.includes(t.targetProvider!));
}
export function currentStatus(fleet:Fleet|undefined,t:Ticket){
  if(t.stage!=='claimed')return '';
  const m=fleet?.machines.find(m=>m.login===t.owner);
  if(!m)return '';
  if(!online(m))return 'Last seen offline';
  if(m.running.includes(t.id))return 'Running';
  if(m.reports.includes(t.id))return 'Report ready';
  return '';
}
export type Route={id:string;key:string;provider:string};
export function slots(space:Workspace,m:Machine,now=Date.now()){
  if(!online(m,now)||!m.providers.length)return 0;
  const taken=new Set(m.running);
  for(const t of space.tasks){
    if(t.stage==='claimed'&&t.owner===m.login&&!m.reports.includes(t.id)||
      t.stage==='open'&&t.target===m.key&&!blocked(space,t))taken.add(t.id);
  }
  return Math.max(0,m.capacity-taken.size);
}
// Reserve paths on a private copy when planning. An offer is not a claim.
// Competing writers are checked again inside the board change on the recipient.
export function candidates(space:Workspace){
  const copy={...space,tasks:space.tasks.map(t=>({...t}))};
  const ready:Ticket[]=[];
  for(const t of copy.tasks){
    if(t.stage!=='open'||t.target||blocked(copy,t))continue;
    ready.push(ticket(space,t.id));
    t.stage='claimed';
  }
  return ready;
}
export function distribute(space:Workspace,machines:Machine[],now=Date.now()):Route[]{
  const pool=machines.map(m=>({m,free:slots(space,m,now),assigned:0})).filter(x=>x.free>0);
  return candidates(space).map(({id})=>{
    const target=pool.filter(x=>x.free>0).sort((a,b)=>a.assigned-b.assigned||b.free-a.free)[0];
    if(!target)return {id,key:'',provider:''};
    target.free--;
    return {id,key:target.m.key,provider:target.m.providers[target.assigned++%target.m.providers.length]};
  });
}
export function applyRoutes(space:Workspace,machines:Machine[],routes:Route[],now=Date.now()){
  const available=new Set(candidates(space).map(t=>t.id));
  const counts=new Map(machines.map(m=>[m.key,slots(space,m,now)]));
  const selected=routes.filter(r=>r.key);
  if(!selected.length)throw Error('Choose a destination for at least one assignment.');
  for(const r of selected){
    const m=machines.find(x=>x.key===r.key);
    if(!m||!available.delete(r.id)||!m.providers.includes(r.provider)||!counts.get(r.key))
      throw Error('Check assignments, available slots and providers. Refresh if the team has changed.');
    counts.set(r.key,counts.get(r.key)!-1);
  }
  for(const r of selected)Object.assign(ticket(space,r.id),{target:r.key,targetProvider:r.provider,updated:now});
}
export function clearRoute(t:Ticket){
  if(t.stage!=='open')throw Error('Release this claim first.');
  delete t.target;delete t.targetProvider;t.updated=Date.now();
}
