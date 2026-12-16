import {useEffect,useRef,useState} from 'react';
import {call} from '../game';
import {savedEngine} from '../team';
import {denyReason,projectAccess,providers} from '../modelRouting.ts';
import {isActive} from '../specialists.ts';
import {awsEndpoint,awsIdentity,awsRequest,inviteCode,checkAwsPlan,forgetAwsPlan,paidNow,AwsPlanError,InviteRejected,type AwsBoard,type Machine} from './aws.ts';
import {linkedJob} from './run.ts';
import {canTake,formatInvite,online} from './machinePolicy.ts';
import {amend,blocked,mine,newSpace,parseSpace,roleTitle,snapshot,ticket} from './board.ts';
import type {Session,Ticket,Workspace} from './types';

export type Desktop=Pick<Session,'project'|'index'|'jobs'|'agents'|'catalogs'|'preferred'|'refresh'|'inspect'>;
type Link={repo:string;login:string;id:string;endpoint?:string;paidThrough?:number};
type Remote={repo:string;login:string;writable:boolean;revision:string|null;data:string|null};
type Loaded={space:Workspace;actor:string;writable:boolean;revision:string;repo:string;
  aws?:{endpoint:string;machines:Machine[];key:string;owner:boolean;paidThrough:number}};
export const errorText=(e:unknown)=>e instanceof Error?e.message:String(e);
export const readRemote=(repo:string)=>call<Remote>('cloud_team_read',{repo});
const writeRemote=(base:Pick<Remote,'repo'|'login'|'revision'>,space:Workspace)=>
  call<Remote>('cloud_team_write',{repo:base.repo,login:base.login,expected:base.revision,data:snapshot(space)});

function remoteView(r:Remote,link:Link):Loaded{
  if(!r.data||!r.revision||link.repo!==r.repo||r.login!==link.login)
    throw Error('The GitHub account or repository changed. Disconnect this link and reconnect to verify access.');
  const space=parseSpace(r.data);
  if(space.id!==link.id)throw Error('The repository now contains a different team. Disconnect and review it before joining.');
  return {space,actor:r.login,repo:r.repo,writable:r.writable,revision:r.revision};
}
function allowAws(){
  if(window.__TAURI__?.preview)throw Error('Use the desktop app to connect a real AWS team.');
}
async function awsView(endpoint:string,id:string,r:AwsBoard,expectedLogin?:string):Promise<Loaded>{
  const key=await awsIdentity();
  const self=r.machines.find(m=>m.key===key);
  const space=parseSpace(r.data);
  if(!self||self.login!==r.login||self.owner!==r.owner||space.id!==id||expectedLogin&&r.login!==expectedLogin)
    throw Error('The AWS board or machine identity changed. Verify the connection before continuing.');
  return {space,actor:r.login,writable:true,revision:r.revision,repo:'AWS · '+endpoint.split('.')[0].slice(8),
    aws:{endpoint,key,owner:r.owner,machines:r.machines,paidThrough:r.paidThrough}};
}
async function loadLink(link:Link){
  if(!link.endpoint)return remoteView(await readRemote(link.repo),link);
  allowAws();
  if(!paidNow(link.paidThrough))throw new AwsPlanError();
  // A saved expiry is only a hint that the user opted in. Verify with the
  // service before restoring the connection, including Director lookups.
  await checkAwsPlan(link.endpoint,link.id);
  return awsView(link.endpoint,link.id,await awsRequest(link.endpoint,link.id,'read'),link.login);
}
function localView(json:string):Loaded{
  return {space:parseSpace(json),actor:'Me',repo:'',writable:true,revision:json};
}
function deviceId(key:string){
  const id=localStorage.getItem(key)||crypto.randomUUID();
  localStorage.setItem(key,id);
  return id;
}
function savedLink(key:string):Link|null{
  const raw=localStorage.getItem(key);
  if(!raw)return null;
  const x=JSON.parse(raw);
  if(!x?.repo||!x?.id||!x?.login)throw Error('Invalid team connection. Disconnect and link it again.');
  return x;
}
function getLink(key:string){
  const link=savedLink(key);
  return link?.endpoint&&!paidNow(link.paidThrough)?null:link;
}
function retireLink(prefix:string,link:Link){
  if(!link.endpoint)return;
  const saved=savedLink(prefix+'link');
  if(saved?.endpoint!==link.endpoint||saved.id!==link.id||saved.login!==link.login||saved.paidThrough!==link.paidThrough)return;
  localStorage.setItem(prefix+'last-aws',JSON.stringify({endpoint:link.endpoint,board:link.id}));
  localStorage.removeItem(prefix+'link');
  forgetAwsPlan(link.endpoint,link.id);
}
const changed='This team changed. Refresh and review the latest version first.';
export function useWorkspace(desktop:Desktop,follow=false){
  const pid=desktop.project.id;
  const key='ultra-team-'+pid+'-',linkKey=key+'link',boardKey=key+'local';
  const [device]=useState(()=>deviceId(key+'device'));
  const [view,set]=useState<Loaded>();
  const [,renderSettings]=useState(0);
  const [presence,showPresence]=useState<{base:Loaded;machines:Machine[];problem:string}>();
  const [error,fail]=useState(''),[busy,working]=useState(false),[stale,warn]=useState('');
  const [planNotice,notice]=useState('');
  const active=useRef(false),lock=useRef(false),current=useRef<Loaded>();
  const following=useRef(follow);
  following.current=follow&&!stale;
  const selected=savedEngine(pid);
  const engine=selected==='Auto'?desktop.index?.profile.engine??desktop.jobs.profile.engine:selected;
  const apply=(v:Loaded)=>{current.current=v;set(v);warn('');fail('');if(v.repo)notice('')};
  async function exclusive<T>(f:()=>Promise<T>){
    if(lock.current||!active.current)throw Error('Wait for the current team operation to finish.');
    working(true);lock.current=true;
    try{return await f()}catch(e){
      if(e instanceof AwsPlanError&&current.current?.aws)openOffline(current.current);
      throw e;
    }finally{lock.current=false;working(false)}
  }
  function loadLocal(){
    let raw=localStorage.getItem(boardKey);
    if(!raw){
      raw=JSON.stringify(newSpace(desktop.project.name,engine));
      localStorage.setItem(boardKey,raw);
    }
    return localView(raw);
  }
  function openOffline(base:Loaded){
    if(!active.current||!base.aws||current.current!==base)return;
    const link=savedLink(linkKey);
    if(link?.endpoint===base.aws.endpoint&&link.id===base.space.id&&link.login===base.actor)retireLink(key,link);
    apply(loadLocal());
    notice(new AwsPlanError().message);
  }
  async function refresh(){
    try{
      await exclusive(async()=>{
        const link=savedLink(linkKey);
        try{
          const next=link?await loadLink(link):loadLocal();
          if(active.current)apply(next);
        }catch(e){
          if(!(e instanceof AwsPlanError)||!link?.endpoint)throw e;
          retireLink(key,link);
          if(active.current){apply(loadLocal());notice(e.message)}
        }
      });
    }catch(e){fail(errorText(e));if(current.current)warn('Unable to verify the latest board. Refresh before editing.')}
  }
  useEffect(()=>{
    active.current=true;
    void refresh();
    const onStorage=(event:StorageEvent)=>{
      if((event.key===linkKey||event.key===null)&&current.current?.aws&&!localStorage.getItem(linkKey)){
        apply(loadLocal());return;
      }
      if(event.key===linkKey||event.key===boardKey||event.key===null)warn(changed);
    };
    window.addEventListener('storage',onStorage);
    return ()=>{active.current=false;window.removeEventListener('storage',onStorage)};
  },[pid]);
  // Check for drift but never replace a draft or a reviewed prompt in place.
  useEffect(()=>{
    if(!view?.repo||view.aws||stale)return;
    let open=true,checking=false;
    const timer=setInterval(async()=>{
      if(document.hidden||checking||lock.current)return;
      checking=true;
      try{
        const r=await readRemote(view.repo);
        if(open&&current.current===view&&!lock.current&&
           (view.revision!==r.revision||view.actor!==r.login||view.writable!==r.writable))warn(changed);
      }catch{if(open&&!lock.current)warn('Could not reach GitHub. Refresh to reconnect.')}
      finally{checking=false}
    },45000);
    return ()=>{open=false;clearInterval(timer)};
  },[view,stale]);

  function verifyBase(v:Loaded){
    if(!active.current||current.current!==v||stale)throw Error(changed);
    if(v.aws&&!paidNow(v.aws.paidThrough))throw new AwsPlanError();
    const link=getLink(linkKey);
    if(link?link.repo!==v.repo||link.login!==v.actor||link.id!==v.space.id||link.endpoint!==v.aws?.endpoint:
        v.repo||localStorage.getItem(boardKey)!==v.revision)throw Error(changed);
    if(!v.writable)throw Error('Write access to the private repository is required.');
  }
  const change:Session['change']=(description,mutate)=>exclusive(async()=>{
    if(!view)throw Error(changed);
    verifyBase(view);
    const next=amend(view.space,view.actor,description,mutate);
    if(view.repo){
      const link={id:view.space.id,login:view.actor,repo:view.repo};
      const data=snapshot(next);
      try{
        const fresh=view.aws?await awsView(view.aws.endpoint,view.space.id,
          await awsRequest(view.aws.endpoint,view.space.id,'write',{data,expected:view.revision}),view.actor):
          remoteView(await writeRemote({...link,revision:view.revision},next),link);
        if(snapshot(fresh.space)!==data)throw Error(changed);
        apply(fresh);
      }catch(e){warn('Refresh to verify the saved version before continuing.');throw e}
    }else{
      const raw=JSON.stringify(next);
      localStorage.setItem(boardKey,raw);
      apply(localView(raw));
    }
    return next;
  });
  const settingsKey=key+'offer-'+view?.aws?.endpoint+'-'+view?.space.id;
  const available=view?.aws?providers(desktop.agents,desktop.catalogs,desktop.jobs.rows,desktop.preferred)
    .filter(p=>!denyReason(p.id,projectAccess(pid))&&/^[\w.-]{1,64}$/.test(p.id)).map(p=>p.id).slice(0,16):[];
  const settings=()=>{
    try{
      const o=JSON.parse(localStorage.getItem(settingsKey)||'null');
      if(Number.isInteger(o?.capacity)&&o.capacity>=0&&o.capacity<=8&&Array.isArray(o.providers))
        return {capacity:o.capacity as number,providers:available.filter(p=>o.providers.includes(p))};
    }catch{}
    return {capacity:0,providers:[] as string[]};
  };
  const offer=settings();
  function setCapacity(capacity:number,ids:string[]){
    if(!view?.aws||!Number.isInteger(capacity)||capacity<0||capacity>8)return;
    localStorage.setItem(settingsKey,JSON.stringify({capacity,providers:available.filter(p=>ids.includes(p))}));
    renderSettings(n=>n+1);
  }
  const live=presence&&presence.base===view?presence:undefined;
  const fleet=view?.aws&&{...view.aws,...offer,available,machines:live?.machines??view.aws.machines,problem:live?.problem??''};
  const session:Session|undefined=view&&{...desktop,actor:view.actor,repo:view.repo,device,space:view.space,fleet,
    writable:view.writable&&!stale,busy:busy||!!stale,change};
  const running:string[]=[],reports:string[]=[];
  if(session&&fleet)for(const t of session.space.tasks){
    if(t.stage!=='claimed'||!mine(t,session.actor,device))continue;
    const job=linkedJob(session,t);
    if(job&&isActive(job))running.push(t.id);
    else if(job?.status==='review')reports.push(t.id);
  }
  const pulse=JSON.stringify({...offer,providers:offer.capacity?offer.providers:[],running,reports});
  useEffect(()=>{
    if(!view?.aws)return;
    // Browser timers overflow past ~24 days. Recheck long plans daily.
    const until=view.aws.paidThrough;
    let timer:ReturnType<typeof setTimeout>;
    function checkExpiry(){
      if(!paidNow(until)){openOffline(view!);return}
      timer=setTimeout(checkExpiry,Math.min(86400000,until*1000-Date.now()));
    }
    checkExpiry();
    return ()=>clearTimeout(timer);
  },[view]);
  useEffect(()=>{
    if(!view?.aws)return;
    const {endpoint,key:identity}=view.aws;
    let open=true,checking=false;
    async function sync(){
      if(!view||!open||checking||lock.current||current.current!==view)return;
      checking=true;
      try{
        const link=getLink(linkKey);
        if(link?.endpoint!==endpoint||link?.id!==view.space.id||link.login!==view.actor)return;
        const r=await awsRequest<Pick<AwsBoard,'revision'|'machines'>>(endpoint,view.space.id,'pulse',JSON.parse(pulse));
        if(!open||lock.current||current.current!==view)return;
        if(!r.machines.some(m=>m.key===identity&&m.login===view.actor))throw Error('This machine is no longer connected.');
        showPresence({base:view,machines:r.machines,problem:''});
        if(r.revision!==view.revision){
          // Follow incoming assignments only on the idle board. Never change
          // a draft, an open review or the prompts under a launch confirmation.
          if(!following.current){warn(changed);return}
          const next=await loadLink(link);
          if(!open||lock.current||current.current!==view)return;
          if(!following.current||localStorage.getItem(linkKey)!==JSON.stringify(link)){warn(changed);return}
          apply(next);
        }
      }catch(e){
        if(open&&current.current===view&&!lock.current){
          if(e instanceof AwsPlanError){openOffline(view);return}
          showPresence({base:view,machines:view.aws!.machines,problem:errorText(e)});
          warn('Unable to verify the AWS team. Refresh before editing.');
        }
      }finally{checking=false}
    }
    const soon=setTimeout(()=>void sync(),250);
    const timer=setInterval(()=>void sync(),25000);
    return ()=>{open=false;clearTimeout(soon);clearInterval(timer)};
  },[view,pulse]);
  async function check(task:Ticket){
    if(!view||lock.current)throw Error(changed);
    verifyBase(view);
    const t=ticket(view.space,task.id);
    if(t.stage!=='claimed'||!mine(t,view.actor,device)||t.claim!==task.claim)throw Error('Claim the assignment on this computer first.');
    if(!canTake(fleet,t))throw Error('Check the destination machine and local provider settings.');
    const commits=[...new Set(t.depends.map(key=>ticket(view.space,key).revision).filter(Boolean))];
    if(commits.length){
      const git=await call<{head:string|null;missing:string[]}>('cloud_team_revision',{projectId:pid,commits});
      if(!git.head||git.missing.length)throw Error('This checkout needs the accepted changes first. Integrate '+(git.missing[0]||commits[0]).slice(0,12)+' using Git, then retry.');
    }
    if(view.aws){
      const fresh=await loadLink({repo:view.repo,login:view.actor,id:view.space.id,endpoint:view.aws.endpoint,paidThrough:view.aws.paidThrough})
        .catch(e=>{if(e instanceof AwsPlanError)openOffline(view);throw e});
      if(view.revision!==fresh.revision||fresh.aws?.key!==view.aws.key){warn(changed);throw Error(changed)}
    }else if(view.repo){
      const r=await readRemote(view.repo);
      if(r.login!==view.actor||!r.writable||r.revision!==view.revision||r.repo!==view.repo){
        warn(changed);throw Error(changed);
      }
    }
    verifyBase(view);
  }
  function connect(remote:Remote){return exclusive(async()=>{
    if(!view||view.repo)throw Error(changed);
    verifyBase(view);
    if(view.space.tasks.some(t=>t.stage==='claimed'))throw Error('Release or submit claimed local work before connecting.');
    const data=remote.data===null?snapshot(view.space):remote.data;
    const id=parseSpace(data).id;
    const r=remote.revision===null?await writeRemote(remote,view.space):await readRemote(remote.repo);
    if(remote.revision&&r.revision!==remote.revision)throw Error('The remote board changed. Check the repository again.');
    const link={repo:remote.repo,login:remote.login,id};
    const fresh=remoteView(r,link);
    verifyBase(view);
    localStorage.setItem(linkKey,JSON.stringify(link));apply(fresh);
  })}
  const lastKey=key+'last-aws';
  function previous():{endpoint:string;board:string}|undefined{
    try{
      const info=JSON.parse(localStorage.getItem(lastKey)||'null');
      if(info&&typeof info.board==='string')return {endpoint:awsEndpoint(info.endpoint),board:info.board};
    }catch{}
  }
  function pair(input:string,id:string,action:'create'|'join'|'read',code=''){
    return exclusive(async()=>{
      allowAws();
      if(!view||view.repo)throw Error(changed);
      verifyBase(view);
      if(view.space.tasks.some(t=>t.stage==='claimed'))throw Error('Release or submit claimed work before pairing.');
      const endpoint=awsEndpoint(input);
      const create=action==='create';
      const board=create?view.space.id:id;
      if(action==='join'&&!/^[a-f0-9]{64}$/.test(code))throw Error('Ask the team owner for a complete invite link.');
      const data=create?snapshot(view.space):'';
      // Every path uses the same paid preflight. Never send a name, invitation
      // or board in the access request, even when resuming an existing link.
      await checkAwsPlan(endpoint,board);
      const name=action==='read'?'':'Studio '+(await awsIdentity()).slice(0,6);
      verifyBase(view);
      // Keep only the non-secret coordinates in case the enrollment response is lost.
      const coordinates=JSON.stringify({endpoint,board});
      const remember=action!=='read'&&!previous();
      if(remember)localStorage.setItem(lastKey,coordinates);
      let result:AwsBoard;
      try{
        result=create?await awsRequest(endpoint,board,'create',{name,data}):
          action==='join'?await awsRequest(endpoint,board,'join',{name,code}):await awsRequest(endpoint,board,'read');
      }catch(e){
        if(remember&&(e instanceof InviteRejected||e instanceof AwsPlanError)&&
           localStorage.getItem(lastKey)===coordinates&&!getLink(linkKey))localStorage.removeItem(lastKey);
        throw e;
      }
      const fresh=await awsView(endpoint,board,result);
      verifyBase(view);
      if(create&&snapshot(fresh.space)!==data)throw Error(changed);
      // New membership after a revocation cannot restore an old provider offer.
      if(action!=='read')localStorage.removeItem(key+'offer-'+endpoint+'-'+board);
      localStorage.setItem(lastKey,coordinates);
      localStorage.setItem(linkKey,JSON.stringify({repo:fresh.repo,login:fresh.actor,id:board,endpoint,paidThrough:result.paidThrough}));
      apply(fresh);
    });
  }
  const awsCreate=(endpoint:string)=>pair(endpoint,'','create');
  const awsJoin=(endpoint:string,board:string,code:string)=>pair(endpoint,board,'join',code);
  const awsReconnect=(endpoint:string,board:string)=>pair(endpoint,board,'read');
  const awsInvite=()=>exclusive(async()=>{
    if(!view?.aws?.owner)throw Error('Only the owner can pair machines.');
    verifyBase(view);
    const {code,digest}=await inviteCode();
    await awsRequest<{ok:true}>(view.aws.endpoint,view.space.id,'invite',{digest});
    verifyBase(view);
    return formatInvite(view.aws.endpoint,view.space.id,code);
  });
  const awsRevoke=(key:string)=>exclusive(async()=>{
    if(!view?.aws?.owner||key===view.aws.key)throw Error('Only the owner can remove another machine.');
    verifyBase(view);
    await awsRequest<{ok:true}>(view.aws.endpoint,view.space.id,'revoke',{key});
    verifyBase(view);
    showPresence({base:view,machines:(fleet?.machines??[]).filter(m=>m.key!==key),problem:''});
  });
  function disconnect(){
    if(lock.current)return;
    try{
      if(view?.aws)forgetAwsPlan(view.aws.endpoint,view.space.id);
      localStorage.removeItem(linkKey);apply(loadLocal());notice('');
    }catch(e){fail(errorText(e))}
  }
  return {session,check,connect,disconnect,refresh,busy,error,stale,planNotice,revision:view?.repo?view.revision:'',linked:!!localStorage.getItem(linkKey),
    awsCreate,awsJoin,awsReconnect,awsRevoke,awsInvite,setCapacity,previousAws:previous()};
}
export type WorkspaceState=ReturnType<typeof useWorkspace>;

// Director gets the state of this board only. Never include shared prompts,
// private worker reports, notes, commit data or local paths in an inspection.
export async function teamEvidence(pid:number,query:string){
  const key='ultra-team-'+pid+'-';
  const link=getLink(key+'link'), local=localStorage.getItem(key+'local');
  let view:Loaded|null=null;
  if(link)try{view=await loadLink(link)}catch(e){
    if(!(e instanceof AwsPlanError))throw e;
    retireLink(key,link);
  }
  const space=view?view.space:local?parseSpace(local):null;
  if(!space)return {connected:false,assignments:[],next:'Open Cloud & Teams in this game.'};
  const match=query.trim().toLowerCase();
  const rows=space.tasks.map(t=>({
    title:t.title,role:roleTitle(space,t.role),stage:t.stage,owner:view?.aws?.machines.find(m=>m.login===t.owner)?.name||t.owner||null,
    routedTo:t.target?view?.aws?.machines.find(m=>m.key===t.target)?.name||'Unavailable':undefined,
    waiting:t.stage==='open'?blocked(space,t)||null:null,
  })).filter(t=>[t.title,t.role,t.stage,t.owner,t.routedTo].join(' ').toLowerCase().includes(match));
  return {connected:!!view,engine:space.engine,matching:rows.length,assignments:rows.slice(0,20),
    machines:view?.aws?.machines.map(m=>({name:m.name,online:online(m),capacity:m.capacity,providers:m.providers,running:m.running.length})),
    note:'A claim reserves scope. It does not prove that the worker ran or that a playable build exists.'};
}
