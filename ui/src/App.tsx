import {Mobile} from './Mobile';
import {checkFiles,fileQuestion,readFiles} from './attachments';
import {assetOrder} from './assetInstall';
import {agentInput,noProseEnabled,previewRequest} from './noProse';
import {Mark,Wordmark,Glyph} from './PixelBrand';
import {Motion,Portrait,useStudioMotion} from './pixel';
import {ApprovalBar} from './ApprovalBar';
import {IncomingInvite,useTeamInvites} from './collab/IncomingInvite';
import {WorkerApprovals} from './WorkerApprovals';
import {StudioUpdates} from './StudioUpdates';
import {DirectorChat} from './DirectorChat';
import {version as uiVersion} from '../package.json';
import {useProjectProviderPolicy} from './ProjectProviderPolicy';
import {savedEngine,selectedProfile} from './team';
import {useBuilds} from './useBuilds';
import {ProjectActions} from './ProjectActions';
import {useDirector,carryConcept} from './useDirector';
import {usePieceChat} from './usePieceChat';
import {listIdeas} from './gameIdeas';
import {getDetails} from './design';
import {useBranding} from './branding';
import {Connections} from './Connections';
import {StudioTour,useStudioTour} from './StudioTour';
import {builtinNames,useProviderSetup} from './providerSetup';
import {GameMap} from './gamemap';
import {Playtests} from './playtest';
import {ImportGame} from './importgame';
import type {Spec} from './specialists';
import {call,type GameIndex,type Adapter,type Draft,type Check,type Route} from './game';
import './game.css';
import {TeamReview} from './teamreview';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import type {WorldRequest} from './world/request';
import {worldOrder} from './world/request';
import {isStarterRequest} from './starterLibrary';
const Workshop=lazy(()=>import('./world/Workshop'));
const Teams=lazy(()=>import('./collab/Teams'));
const MotionLibrary=lazy(()=>import('./MotionLibrary').then(m=>({default:m.MotionLibrary})));
const TestLab=lazy(()=>import('./TestLab'));
const Pieces=lazy(()=>import('./Pieces.tsx'));
import { ICONS, Icon, usd } from './kit';
import { AgentsPanel, ConnectedAgentButton, PermCard, ProjectsPanel, SessionBar } from './panels';
import { Composer, StageHead, Transcript } from './stage';
import { UsageButton } from './usagebutton';
import { NewProjectDialog } from './newproject';
import { PreviewPane, PreviewTabs } from './previews';
import { Deck, useBoard } from './deck';
import type { AgentStatus, ConnectInfo, Ledger, LogEntry, Project, ProjectTotal, PromptOutcome, Role } from './types';

import {appendDraft,saveDraft} from './directorAction';
import {engineEvent,readInterview,saveEngine} from './planning';
import {QuickFind} from './QuickFind';
import {useSidebar,WorkspaceAlert,OpenGame,KeyboardGuide} from './studioLayout';
import {pages,screens,type Screen} from './searchIndex';
import './ultra.css';
import './polish.css';
import './workspace.css';

declare global {interface Window {__TAURI__?:any}}
const invoke=(cmd:string,args?:object)=>window.__TAURI__.core.invoke(cmd,args);
type Channel={
  files:File[];
  conn:ConnectInfo|null; current:Record<string,string>; log:LogEntry[]; connecting:boolean; busy:boolean;
  turn?:string; policy:string; perms:{requestId:number;params:any}[]; prompt:string; error:string
};
const blank=():Channel=>({files:[],conn:null,current:{},log:[],connecting:false,busy:false,policy:'ask',perms:[],prompt:'',error:''});
const configValues=(info:ConnectInfo)=>Object.fromEntries((info.settings??[]).map(x=>[x.id,x.currentValue]));

export default function App(){
  const {motion,toggle}=useStudioMotion();
  const sidebar=useSidebar();
  const [showImport,setImport]=useState(false);
  const [fromGitHub,setFromGitHub]=useState(false);
  const [index,setIndex]=useState<GameIndex|null>(null);
  const [adapter,setAdapter]=useState<Adapter|null>(null);
  const [checks,setChecks]=useState<Check[]>([]);
  const [revision,rescan]=useState(0);
  const [target,setTarget]=useState('');
  const [draft,setDraft]=useState<Draft>();
  const setup=useProviderSetup();
  const invitation=useTeamInvites();
  const {agents:installed,scanning,scan}=setup;
  const [projects,setProjects]=useState<Project[]>([]);
  const [pid,setPid]=useState<number|null>(null);

  const [ideaId,setIdeaId]=useState(0);
  const currentProject=useRef(pid);currentProject.current=pid;
  const [showNew,setShowNew]=useState(false);
  const [tab,setTab]=useState<Screen>('director');
  const {focused:focusMode,setFocused}=sidebar;
  useEffect(()=>setFocused(false),[tab,pid,ideaId,setFocused]);
  const [workshop,setWorkshop]=useState<WorldRequest>();
  const [motionSearch,setMotionSearch]=useState<string>();
  useEffect(()=>{
    const open=(event:Event)=>{if(pid)setWorkshop((event as CustomEvent<WorldRequest>).detail??{})};
    window.addEventListener('ultra-world',open);
    setWorkshop(undefined);
    return ()=>window.removeEventListener('ultra-world',open);
  },[pid]);
  const [loaded,setLoaded]=useState(false);
  const [error,setError]=useState('');
  const tour=useStudioTour(loaded,!!projects.length||!!error||!!window.__STUDIO_TEAM_LAUNCH__);
  const [totals,setTotals]=useState<ProjectTotal[]>([]);
  const [ledger,setLedger]=useState<Ledger|null>(null);
  const [channels,setChannels]=useState<Record<string,Channel>>({});
  const [focus,setFocus]=useState('');
  const [version,setVersion]=useState(uiVersion);
  const [switching,setSwitching]=useState(false);
  const logRef=useRef<HTMLDivElement>(null);
  const taRef=useRef<HTMLTextAreaElement>(null);
  const counter=useRef(0);
  const generation=useRef(0);
  const active=projects.find(p=>p.id===pid)??null;
  const names:Record<string,string>={...builtinNames,imported:'Imported ACP'};
  const agents:AgentStatus[]=adapter?[...installed,{id:'imported',name:names.imported,installed:true,auth:'unknown',acp:adapter.acp?'acp':'stdio',version:null,path:adapter.path,drivable:null,notes:[]}]:installed;
  const current=channels[focus]??blank();
  const {conn,policy,perms,log,busy,prompt}=current;
  const online=agents.filter(a=>channels[a.id]?.conn);
  const pending=Object.values(channels).some(c=>c.connecting);
  const requesting=agents.find(a=>channels[a.id]?.perms.length);
  const update=(key:string,fn:(c:Channel)=>Channel)=>{
    setChannels(prev=>({...prev,[key]:fn(prev[key]??blank())}));
  };
  const patch=(key:string,v:Partial<Channel>)=>update(key,c=>({...c,...v}));
  const write=(key:string,role:Role,text:string,files?:string[])=>{
    const id=++counter.current;
    update(key,c=>({...c,log:[...c.log,{role,text,id,files}]}));
  };
  useEffect(()=>{setFocus(old=>old||installed.find(x=>x.installed)?.id||installed[0]?.id||'')},[installed]);
  useProjectProviderPolicy(pid,setup.server?.url);
  const usage=async()=>{
    const stamp=generation.current;
    try{
      const [l,t]=await Promise.all([invoke('get_ledger',{projectId:pid??0}),invoke('project_totals')]);
      if(stamp===generation.current){setLedger(l);setTotals(t)}
    }catch(e){setError(String(e))}
  };
  const board=useBoard(pid,()=>{void usage();rescan(n=>n+1)});
  const liveModels=useRef<Record<string,ConnectInfo>>({});
  const builds=useBuilds(active,board,index,installed,liveModels);
  const refresh=()=>rescan(n=>n+1);
  useEffect(()=>{
    if(!pid)return;
    const read=()=>localStorage.getItem('engine-'+pid);
    let current=read();
    const refreshChoice=()=>{const choice=read();if(choice!==current){current=choice;refresh()}};
    window.addEventListener(engineEvent,refreshChoice);
    return ()=>window.removeEventListener(engineEvent,refreshChoice);
  },[pid]);
  const director=useDirector(active,installed,()=>void usage(),builds,index,ideaId,refresh);
  const pieceChat=usePieceChat(()=>void usage());
  // Only read saved drafts on a switch. The current chat already lives in
  // useDirector and should never show up as a second copy in the sidebar.
  const ideas=useMemo(()=>listIdeas(director.attachedIdeas).filter(i=>pid!==null||i.id!==ideaId),[pid,ideaId,loaded]);
  const go=(page:Route,path='')=>{setTarget(path);setTab(page)};
  const assign=(d:Draft)=>{setDraft(d);setTab('deck')};
  const art=useBranding(pid??0,index,refresh);
  // Reconcile status with the underlying local transports, even if an idle agent exits.
  const liveRef=useRef({channels,director});liveRef.current={channels,director};
  const hasChats=!!director.session||online.length>0;
  useEffect(()=>{
    if(!hasChats)return;
    let disposed=false;
    const timer=setInterval(async()=>{
      const before=liveRef.current;
      try{
        const live:string[]=await invoke('chat_sessions',{projectId:pid??0});
        if(disposed)return;
        const latest=liveRef.current;
        if(before.director.session&&before.director.session===latest.director.session&&!live.includes('director'))latest.director.lost();
        for(const [key,c] of Object.entries(before.channels)){
          if(c.conn&&!live.includes(key))update(key,old=>old.conn!==c.conn?old:
            {...blank(),log:old.log,prompt:old.prompt,files:old.files,error:'Session ended. Reconnect to continue.'});
        }
      }catch{ /* a missed status sample is not a disconnect */ }
    },3500);
    return ()=>{disposed=true;clearInterval(timer)};
  },[pid,hasChats]);
  useEffect(()=>{
    if(!active)return;
    let live=true;
    const projectId=active.id;
    const failed=(e:unknown)=>{if(live)setError(String(e))};
    call<GameIndex>('inspect_game',{path:active.path}).then(i=>{if(live)setIndex({...i,profile:selectedProfile(active.id,i.profile)})}).catch(failed);
    call<Adapter|null>('project_adapter',{projectId}).then(a=>{if(live)setAdapter(a)}).catch(failed);
    call<Check[]>('check_history',{projectId}).then(r=>{if(live)setChecks(r)}).catch(failed);
    return ()=>{live=false};
  },[pid,revision]);
  // The capture count can stay constant when a file is replaced.
  const playtesting=board.running.some(j=>j.spec.role==='review');
  useEffect(()=>{
    if(!playtesting||!active)return;
    let live=true;
    const t=setInterval(()=>{void call<GameIndex>('inspect_game',{path:active.path}).then(i=>{
      if(live)setIndex(old=>old?.entries.length===i.entries.length&&old.entries.every((file,n)=>file.path===i.entries[n].path&&file.bytes===i.entries[n].bytes)?old:{...i,profile:selectedProfile(active.id,i.profile)});
    }).catch(()=>{})},4500);
    return ()=>{live=false;clearInterval(t)};
  },[playtesting,pid]);
  const configureAdapter=async(remove:boolean,acp:boolean)=>{
    const stamp=generation.current;
    try{
      const a=await call<Adapter|null>('choose_adapter',{projectId:pid,remove,acp});
      if(generation.current!==stamp)return;
      if(!remove&&!a)return;
      setAdapter(a);
      if(remove){if(focus==='imported')setFocus(installed[0]?.id??'');patch('imported',blank())}
    }catch(e){if(generation.current===stamp)setError(String(e))}
  };
  useEffect(()=>{
    invoke('list_projects').then((ps:Project[])=>{
      const last=localStorage.getItem('last-project');
      setProjects(ps);
      if(last!==null&&Number.isSafeInteger(Number(last))&&Number(last)<=0)setIdeaId(Number(last));
      else setPid(ps.find(p=>String(p.id)===last)?.id??ps[0]?.id??null);
    }).catch((e:unknown)=>setError(String(e))).finally(()=>setLoaded(true));
    window.__TAURI__.app?.getVersion?.().then(setVersion).catch(()=>setVersion(uiVersion));
  },[]);
  useEffect(()=>{void usage();if(loaded)localStorage.setItem('last-project',String(pid??ideaId))},[pid,ideaId,loaded]);
  useEffect(()=>{
    let open=true;
    const u=window.__TAURI__.event.listen('acp://update',({payload:p}:any)=>{
      if(!open||p.projectId!==pid||p.agentId==='director'||p.agentId==='piece')return;
      const k=p.agentId,chunk=p.update?.content?.text??'';
      if(p.kind==='agent_message_chunk'){
        const id=++counter.current;
        update(k,c=>{
          const log=c.log.slice();
          for(let i=log.length-1;i>=0;i--){
            if(log[i].role==='you')break;
            if(log[i].role==='agent'){log[i]={...log[i],text:log[i].text+chunk};return {...c,log};}
          }
          return {...c,log:[...log,{role:'agent',id,text:chunk}]};
        });
      }else if(p.kind==='tool_call')write(k,'sys',p.update.title??'Tool call');
      else if(p.kind==='usage_update')write(k,'usage','Context '+(p.update.used??0).toLocaleString()+' / '+(p.update.size??0).toLocaleString());
    });
    const a=window.__TAURI__.event.listen('acp://permission',({payload:p}:any)=>{
      if(open&&p.projectId===pid&&p.agentId!=='piece')update(p.agentId,c=>({...c,perms:[...c.perms.filter(old=>old.requestId!==p.requestId),p]}));
    });
    return ()=>{open=false;u.then((f:()=>void)=>f());a.then((f:()=>void)=>f())};
  },[pid]);
  useEffect(()=>{logRef.current?.scrollTo({top:logRef.current.scrollHeight})},[log,busy,tab]);
  useEffect(()=>{const el=taRef.current;if(el){el.style.height='auto';el.style.height=Math.min(el.scrollHeight,190)+'px'}},[prompt,tab]);

  const switchProject=async(id:number|null,idea=0,starter?:{text:string;engine:string})=>{
    if((id===pid&&(id!==null||idea===ideaId))||switching)return;
    if(director.busy||pending||Object.values(channels).some(c=>c.busy)){
      setError('Stop or finish the active chat before switching projects.');return;
    }
    setSwitching(true);
    try{
      await pieceChat.disconnect();
      if(director.session&&!await director.disconnect())throw Error('Could not disconnect the Director.');
      await Promise.all(online.map(a=>invoke('acp_disconnect',{agentId:a.id})));
      // Store the tour brief only for the newly allocated chat, before its
      // Director loads. A replay must leave an existing game and draft intact.
      if(starter&&id===null&&idea<0){
        saveDraft(idea,starter.text);
        if(starter.engine!=='Auto')saveEngine(idea,starter.engine);
      }
      generation.current++;setIndex(null);setTarget('');setAdapter(null);setChecks([]);setDraft(undefined);if(focus==='imported')setFocus(installed[0]?.id??'');setChannels({});setLedger(null);setError('');setIdeaId(idea);setPid(id);return true;
    }catch(e){setError(String(e))}finally{setSwitching(false)}
  };
  const removeProjects=async(ids:number[],cleanup=false)=>{
    if(switching||director.busy||pending||Object.values(channels).some(c=>c.busy)||builds.working(ids))
      throw Error('Please finish or stop the current work first.');
    const remaining=projects.filter(p=>!ids.includes(p.id));
    if(pid&&ids.includes(pid)){
      if(board.allRunning.length)throw Error('Stop the active tasks first.');
      if(!await switchProject(remaining[0]?.id??null))throw Error('Could not close the active project.');
      setTab('director');
    }
    await invoke('remove_projects',{ids,cleanup});
    director.forgetFiles(ids);
    setProjects(remaining);
    for(const id of ids)for(const key of Object.keys(localStorage)){
      if(['trials','provided','direction','director','director-draft','chat-only','no-prose','interview','design','engine','routing','art','budget','budget-queue','report-pin','game-map-groups','team-id','unreal-archive','reconnect','shot-notes'].some(prefix=>key===prefix+'-'+id)||
          ['worker','plan','run-plan','player-notes','ultra-team'].some(prefix=>key.startsWith(prefix+'-'+id+'-')))localStorage.removeItem(key);
    }
    rescan(n=>n+1);void usage();
  };
  const openIdea=async(id:number)=>{
    if(await switchProject(null,id))setTab('director');
  };
  const nextIdea=()=>Math.min(-Date.now(),ideaId-1,(ideas[0]?.id??0)-1);
  const newGame=()=>openIdea(nextIdea());
  async function tryPitch(text:string,engine:string){
    if(await switchProject(null,nextIdea(),{text,engine}))setTab('director');
  }
  const chooseFolder=()=>{if(director.busy||pending||Object.values(channels).some(c=>c.busy)){setError('Finish or stop the chat first.');return;}setShowNew(true)};
  const created=async(p:Project)=>{
    setShowNew(false);
    let failure='';
    if(!active)try{
      failure=await director.transfer(p.id)||'';
      carryConcept(ideaId,p.id,failure);
    }catch{failure='The concept could not be copied.'}
    setProjects(old=>[p,...old]);if(await switchProject(p.id))setTab('director');
    if(failure)setError('The project was created. '+failure);
  };
  const importFrom=(github:boolean)=>{
    if(switching||director.busy||pending||Object.values(channels).some(c=>c.busy)){setError('Finish or stop the active chat before importing.');return}
    setFromGitHub(github);
    setImport(true)
  };
  const importGame=()=>importFrom(false);
  const [importReview,setImportReview]=useState<Spec>();
  useEffect(()=>{
    if(!importReview)return;
    setImportReview(undefined);
    if(importReview.project_id!==pid)return;
    void board.launch(importReview).catch(e=>setError('Imported the project. The Director could not start the review. '+String(e)));
  },[pid,importReview]);
  const imported=async(p:Project,d?:Draft,issue?:string,profile?:Spec)=>{
    setImport(false);setProjects(old=>[p,...old.filter(x=>x.id!==p.id)]);
    if(p.id!==pid){if(!await switchProject(p.id))return}else refresh();
    setImportReview(profile);
    if(issue)setError(issue);
    if(d)assign(d);else setTab('director');
  };
  const connect=async(id:string,activate=true)=>{
    if(activate){setTab('chat');setFocus(id)}
    if(!active){chooseFolder();return;}
    if(channels[id]?.conn||channels[id]?.connecting||switching)return;
    patch(id,{turn:'',connecting:true,error:'',policy:'ask',perms:[]});
    try{
      const info:ConnectInfo=await invoke('acp_connect',{opts:{agentId:id,projectId:active.id,cwd:active.path,effort:'medium',permissionMode:'default'}});
      patch(id,{conn:info,current:{model:info.current_model??'',...configValues(info)}});
      write(id,'sys','Connected to '+names[id]+' in '+active.name);
      for(const w of info.warnings)write(id,'config',w);
    }catch(e){patch(id,{error:String(e)});write(id,'error',String(e))}
    finally{patch(id,{connecting:false})}
  };
  const disconnect=async()=>{
    try{await invoke('acp_disconnect',{agentId:focus});
      patch(focus,{conn:null,perms:[],current:{},busy:false,policy:'ask'});
      write(focus,'sys','Disconnected');
    }catch(e){write(focus,'error',String(e))}
  };
  const configure=async(configId:string,value:string)=>{
    if(busy)return;
    try{
      if(configId==='host'){
        const result=await invoke('acp_set_permission_policy',{agentId:focus,policy:value});
        patch(focus,{policy:result});return;
      }
      const result:string[]=await invoke('acp_set_config',{agentId:focus,configId,value});
      const values=Object.fromEntries(result.map(x=>[x.slice(0,x.indexOf('=')),x.slice(x.indexOf('=')+1)]));
      update(focus,c=>({...c,current:{...c.current,...values}}));
      write(focus,'config',result.join(' · '));
    }catch(e){write(focus,'error',String(e))}
  };
  const answerChat=async(agentId:string,requestId:number,optionId:string)=>{
    await invoke('acp_respond_permission',{agentId,requestId,optionId});
    update(agentId,c=>({...c,perms:c.perms.filter(p=>p.requestId!==requestId)}));
  };
  const respond=(requestId:number,optionId:string)=>answerChat(focus,requestId,optionId).catch(e=>write(focus,'error',String(e)));
  const sendTurn=async(id:string,text:string,clear=false)=>{
    const channel=channels[id];
    const session=channel?.conn;
    // Team review shares this sender but never consumes a private chat draft.
    const files=clear?channel?.files??[]:[];
    const original=text;
    if(clear&&previewRequest(text)!==undefined)return;
    if(!text.trim()&&files.length)text=fileQuestion;
    if(!text.trim()||!session||channel.busy||switching)return;
    const stamp=generation.current;
    const valid=()=>stamp===generation.current;
    patch(id,{busy:true,turn:'Working',...(clear?{prompt:''}:{})});
    write(id,'you',text,files.map(f=>f.name));
    try{
      const outgoing=agentInput(text,clear&&noProseEnabled(pid??0));
      const r:PromptOutcome=await invoke('acp_prompt',{text:outgoing,attachments:await readFiles(files),agentId:id,projectId:pid,sessionId:session.session_id});
      if(!valid())return;
      write(id,'usage',r.missing_usage?'Usage unavailable':[r.stop_reason,r.model,'in '+r.input_tokens.toLocaleString(),'out '+r.output_tokens.toLocaleString(),'cache r/w '+r.cache_read_tokens+'/'+r.cache_write_tokens,r.cost_usd===null?'unpriced':usd(r.cost_usd)].join(' · '));
      update(id,c=>{
        if(c.conn!==session)return c;
        let replied=false;
        for(let i=c.log.length-1;i>=0&&c.log[i].role!=='you';i--){
          if(c.log[i].role==='agent'&&c.log[i].text.trim()){replied=true;break;}
        }
        return {...c,...(clear?{files:[]}:{}),turn:r.stop_reason==='end_turn'?(replied?'Replied':'No reply'):'Stopped'};
      });
      await usage();
    }catch(e){
      if(valid()){
        write(id,'error',String(e));
        update(id,c=>c.conn===session?{...c,...(clear?{prompt:original}:{}),turn:'Failed'}:c);
      }
    }finally{
      if(valid())update(id,c=>c.conn===session?{...c,busy:false,perms:[]}:c);
    }
  };
  const send=()=>void sendTurn(focus,prompt,true);
  const team=Object.keys(builtinNames).filter(id=>installed.some(a=>a.id===id&&a.installed)).map(id=>{
    const c=channels[id];
    return {id,name:names[id],model:c?.current.model||'Provider default',
      ready:!!c?.conn&&!c.busy&&!switching,
      status:c?.perms.length?'Approval':c?.busy?'Working':c?.connecting?'Connecting':c?.error?'Retry':c?.conn?c.turn||'Online':'Offline'};
  });
  const show=(id:string)=>{setFocus(id);setTab('chat')};
  const catalogs:Record<string,ConnectInfo>=Object.fromEntries(online.map(a=>[a.id,{...channels[a.id].conn!,current_model:channels[a.id].current.model||channels[a.id].conn!.current_model}]));
  if(director.session&&!catalogs[director.session.agent])catalogs[director.session.agent]=director.session;
  for(const [id,link] of Object.entries(setup.links)){
    if(link.info&&!catalogs[id])catalogs[id]=link.info;
  }
  const sessions=[
    {id:'director',name:'Director'+(director.session?' · '+names[director.session.agent]:''),connected:!!director.session,
      state:director.phase==='connecting'?'Connecting':director.phase==='thinking'?'Thinking':director.phase==='closing'?'Closing':director.session?'Online':director.error?'Retry':'Idle'},
    ...agents.map(a=>{const c=channels[a.id];return {id:a.id,name:names[a.id],connected:!!c?.conn,
      state:c?.connecting?'Connecting':c?.perms.length?'Approval':c?.busy?'Working':c?.conn?'Online':c?.error?'Retry':a.installed?'Offline':'Missing'}})
  ];
  const focused=sessions.find(row=>row.id===focus);
  liveModels.current=catalogs;
  const chatAgents=installed.filter(a=>a.installed&&a.auth!=='signed out'&&
    (a.id!=='ollama'||setup.server)&&(a.id!=='deepseek'||setup.links.deepseek?.info||a.auth==='signed in'||a.auth==='configured'));
  const canConnect=chatAgents.some(a=>!channels[a.id]?.conn&&!channels[a.id]?.connecting);
  const connectBuiltins=()=>{
    if(!active)return importGame();
    chatAgents.forEach(a=>void connect(a.id,false));
  };
  const [remember,setRemember]=useState(false);
  const restored=useRef<number|null>(null);
  useEffect(()=>{
    setRemember(!!pid&&localStorage.getItem('reconnect-'+pid)==='yes');
    restored.current=null;
  },[pid]);
  useEffect(()=>{
    if(!active||!installed.length||scanning||switching||restored.current===pid)return;
    restored.current=pid;
    if(localStorage.getItem('reconnect-'+pid)==='yes')connectBuiltins();
  },[pid,installed,switching,scanning]);
  function draftChange(text:string,file?:File,start=false){
    if(switching||(!pid&&!isStarterRequest(text)))return false;
    const current=director.thread.draft;
    if((assetOrder(text)||assetOrder(current)||worldOrder(text)||worldOrder(current)||isStarterRequest(text)||isStarterRequest(current))&&(current.trim()||director.files.length)){
      setError('Finish your open Director draft first. Your files and draft are still there.');return false;
    }
    if(director.busy||readInterview(pid??ideaId,current)){
      setError('Finish the Director conversation or planning questions first.');return false;
    }
    const combined=appendDraft(current,text);
    if(combined===undefined){setError('Shorten your Director draft before adding more text.');return false}
    if(file){
      try{checkFiles([file]);director.setFiles([file])}
      catch(e){setError(String(e));return false}
    }
    director.draft(combined);setError('');setTab('director');
    if(start&&(assetOrder(combined)||worldOrder(combined)))void director.startAsset(combined,file,index?.profile.engine??board.profile.engine);
    return true;
  }
  function navigate(page:Screen,file=''){
    if(page==='chat'&&!conn&&online.length)setFocus(online[0].id);
    setTarget(file);setTab(page);
  }
  return <Motion.Provider value={motion}><WorkerApprovals projects={projects} buildId={builds.active?.id} project={active} switching={switching} refresh={board.refresh}>
  <div className="app studio" data-motion={motion?'on':'off'} data-sidebar={sidebar.collapsed?'rail':'full'} data-focus={focusMode}>
    <header className="topbar">
      <button className="wordline studio-brand" onClick={()=>setTab('director')} aria-label="Ultra Game Dev Studio">
        <Mark/><Wordmark/>{version&&<small className="ver" title={window.__STUDIO_LOCAL_REVISION__||undefined}>{window.__STUDIO_LOCAL_REVISION__?'Local':'v'+version}</small>}
      </button>
      {sidebar.control}
      <div className="crumb"><span title={active?.path}>{active?.name??(tab==='director'?'New game':'No project')}</span><Icon d="M9 6l6 6-6 6" size={14}/><strong>{screens.find(s=>s[0]===tab)?.[1]}</strong></div>
      <QuickFind jobs={board.rows} checks={checks} projects={projects} project={pid} index={index} disabled={!loaded||switching}
        navigate={navigate} switchTo={async id=>{if(await switchProject(id))setTab('director')}}/>
      <div className="topright">
        {active&&<Mobile key={active.id} project={active} director={director} builds={builds} index={index} switching={switching}/>}
        <StudioUpdates version={version} busy={director.busy||switching||builds.working(projects.map(p=>p.id))||
          board.allRunning.length>0||Object.values(channels).some(c=>c.busy||c.connecting||c.perms.length>0)}
          draft={director.hasDraftFiles||!!director.thread.draft.trim()||Object.values(channels).some(c=>!!c.prompt.trim()||!!c.files.length)}/>
        {conn&&tab==='chat'&&<ConnectedAgentButton probe={null} agentId={conn.agent} name={names[conn.agent]} version={agents.find(a=>a.id===focus)?.version??null} sessionId={conn.session_id} onDisconnect={disconnect}/>}
        <Connections project={pid} jobs={board.rows} channels={channels} setup={setup} catalogs={catalogs}
          locked={!!channels.ollama?.conn||director.session?.agent==='ollama'||board.allRunning.some(j=>j.spec.agent==='ollama')}
          busy={director.busy||switching} current={director.provider} currentModel={director.thread.model}
          choose={async(id,model)=>{await director.choose(id,model);setTab('director')}}/>
        <UsageButton refresh={usage} running={board.allRunning.length} ledger={ledger} projectName={active?.name??'Design chats'} totals={totals} activeProjectId={pid} models={(tab==='director'?director.session:conn)?.models??[]} currentModel={tab==='director'?director.session?.current_model??null:current.current.model??null} onSelectProject={switchProject}/>
      </div>
    </header>
    <ApprovalBar pid={pid} projects={projects} jobs={board.allRunning} names={names} channels={channels} answerChat={answerChat} refresh={board.refresh}
      reviewArt={builds.pending&&tab!=='director'?()=>setTab('director'):undefined}/>
    <IncomingInvite invitation={invitation} pid={pid} game={active?.name} disabled={switching||!loaded}
      openTeams={()=>navigate('teams')} openGame={importGame}/>
    <div className="workspace" style={switching?{pointerEvents:'none'}:undefined}>
      <aside className="panel side" id="studio-navigation" aria-label="Studio sidebar">
        {sidebar.collapsed&&<div className="rail-start">
          <button className="iconbtn" title="New game" aria-label="New game" onClick={newGame}><Icon d={ICONS.plus}/></button>
          <button className="iconbtn" title="Import game" aria-label="Import game" onClick={importGame}><Icon d={ICONS.folder}/></button>
        </div>}
        <ProjectsPanel openTask={async(id,job)=>{if(id===pid||await switchProject(id))navigate('deck','task:'+job+':'+Date.now())}} onRemove={removeProjects} activeIcon={art.icon} projects={projects} activeProject={pid} onSelect={switchProject} onNew={newGame} ideas={ideas} onIdea={openIdea}/>
        {active&&<ProjectActions key={active.id} project={active} detected={index?.profile.engine??board.profile.engine} revision={revision} report={setError} ask={draftChange}/>}
        <div className="project-imports">
          <button className="deck-btn import-game" onClick={importGame}><Icon d={ICONS.folder} size={15}/>Import game</button>
          <button className="deck-btn import-game open-github" title="Connect GitHub or clone a repository" onClick={()=>importFrom(true)}>
            <Icon d="M6 3a3 3 0 1 0 .01 0 M6 9v7 M6 16a3 3 0 1 0 .01 0 M18 3a3 3 0 1 0 .01 0 M18 9q0 5-6 5H9l-2 2" size={15}/>GitHub
          </button>
        </div>
        <nav aria-label="Studio pages">{pages(!!active).map(([id,label],i)=><div key={id}>
          {(i===0||id==='3d'||id==='files')&&<div className="nav-section">{i===0?'Workspace':'Workbench'}</div>}
          <button data-page={id} aria-label={label} title={sidebar.collapsed?label:undefined} aria-current={id===tab?'page':undefined} onClick={()=>navigate(id)} className={'nav-link'+(id===tab?' nav-selected':'')}><Glyph name={id}/><span className="nav-label">{label}</span>
            {id==='lab'&&board.allRunning.length>board.running.length&&<span className="small-count">{board.allRunning.length-board.running.length}</span>}
            {id==='deck'&&board.running.length>0&&<span className="small-count">{board.running.length}</span>}
            {id==='chat'&&requesting&&<i className="lamp"/>}
            {id==='director'&&director.session&&<i className="lamp"/>}
            {id==='director'&&builds.pending&&<span className="small-count">Review art</span>}
          </button>
        </div>)}</nav>
        {tab==='chat'&&active&&<div className="suppliers">
          <button className="deck-btn connect-all" disabled={switching||!canConnect} onClick={connectBuiltins}><Icon d={ICONS.plug}/>{pending?'Connecting…':canConnect?'Open direct chats':'Direct chats open'}</button>
          <label className="remember-connect"><input type="checkbox" checked={remember} onChange={e=>{localStorage.setItem('reconnect-'+pid,e.target.checked?'yes':'no');setRemember(e.target.checked)}}/>Open on project switch</label>
        </div>}
        <div className="rooftop">
          <div className="roof-lights" aria-hidden="true"><i/><i/><i/><i/><i/></div>
          <Portrait role="ninja" size={39}/>
          <KeyboardGuide openTour={tour.show}/>
          <button type="button" className="motion-control" title={motion?'Pause animations':'Play animations'}
            aria-label={motion?'Pause animations':'Play animations'} onClick={toggle}>
            <svg viewBox="0 0 14 14" width="14" height="14" aria-hidden="true"><path fill="currentColor"
              d={motion?'M3 2h3v10H3zM8 2h3v10H8z':'M3 1v12l9-6z'}/></svg>
          </button>
        </div>
      </aside>
      <main className="stage">
        {error&&<WorkspaceAlert message={error} dismiss={()=>setError('')}/>}
        {tab==='director'?(loaded?<DirectorChat index={index} refresh={refresh} builds={builds} key={pid??ideaId} director={director} project={active} art={art}
          focusMode={focusMode} setFocusMode={setFocused} openTour={tour.show}
          detected={active?index?.profile.engine??board.profile.engine:'Auto'} models={catalogs} connectModels={()=>setup.setOpen(true)} working={board.running.some(j=>j.spec.role==='branding')}
          assign={assign} navigate={navigate} create={chooseFolder} rescan={scan} scanning={scanning} openMotion={setMotionSearch}/>:<div className="previewloading">Opening Director…</div>):
          tab==='teams'?active?<Suspense fallback={<div className="previewloading">Opening Cloud &amp; Teams…</div>}>
            <Teams key={active.id} project={active} index={index} jobs={board} agents={installed} preferred={director.provider} catalogs={catalogs}
              invitation={invitation} onJoin={window.__STUDIO_TEAM_LAUNCH__&&!installed.length?scan:undefined}
              initialGoal={target.startsWith('plan:')?target.slice(5):''}
              refresh={refresh} inspect={job=>navigate('deck','task:'+job+':'+Date.now())}/>
          </Suspense>:<div className="previewloading">Open a game to collaborate.</div>:
          tab==='lab'?<Suspense fallback={<div className="previewloading">Opening Test lab…</div>}>
            <TestLab key={pid??'local'} project={active} board={board} game={index} agents={installed} catalogs={catalogs}
              director={director.provider} setup={()=>setup.setOpen(true)} refresh={refresh} openProject={importGame} create={chooseFolder}/>
          </Suspense>:
          tab==='pieces'||tab==='shader'||tab==='post'?<Suspense fallback={<div className="previewloading">Opening workbench…</div>}>
            <Pieces target={target} key={pid??ideaId} page={tab} navigate={navigate} project={active} game={index} chat={pieceChat}
              builds={builds} agent={director.provider} model={director.thread.model||null} connected={!!director.selected&&director.selected.auth!=='signed out'}
              scratch={String(pid??ideaId)} refresh={refresh} setup={()=>setup.setOpen(true)} openProject={importGame}/>
          </Suspense>:
          tab==='map'||tab==='verify'?(!active?<OpenGame page={tab} create={chooseFolder} open={importGame} github={()=>importFrom(true)}/>:!index?<div className="game-page">Indexing project… <button className="deck-btn" onClick={refresh}>Retry</button></div>:
          tab==='map'?<GameMap projectId={active.id} key={pid} game={index} refresh={refresh} checks={checks} jobs={board.rows} go={go} draft={assign} adapter={adapter} configure={configureAdapter} locked={!!channels.imported?.conn||!!channels.imported?.connecting||board.running.some(j=>j.spec.agent==='imported')}/>:
          <Playtests target={target} key={pid} projectId={active.id} game={index} checks={checks} draft={assign} refresh={refresh} storeRun={r=>{if(active.id===currentProject.current)setChecks(old=>[r,...old].slice(0,40))}}/>):
          tab==='deck'?<Deck target={target} builds={builds} art={art} key={pid??ideaId} idea={ideaId} incoming={draft} consumed={()=>setDraft(undefined)} git={!!index?.git} refresh={refresh} openImport={importGame} board={board} agents={agents} project={active} open={chooseFolder} models={catalogs}/>:<>
          {tab==='chat'&&<>
            <StageHead create={chooseFolder} openProject={importGame} status={focused?focused.name+' · '+focused.state:scanning?'Finding providers…':'Select a provider'} conn={conn} hasProject={!!active} canClear={!!log.length} onClear={()=>patch(focus,{log:[]})} onDisconnect={disconnect}/>
            <div className="chat-tabs">
              {team.map(m=><button key={m.id} title={m.name+' · '+m.status} onClick={()=>show(m.id)} className={m.id===focus?'chosen':''}>{m.name}<small>{m.status==='Offline'?'':' · '+m.status}</small>{channels[m.id]?.conn&&<i className="lamp"/>}</button>)}
              {active&&<TeamReview key={active.id} team={team} project={active.name} engine={board.profile.engine} send={sendTurn}/>}
            </div>
            {conn?<SessionBar conn={conn} current={current.current} policy={policy} onConfig={configure} onPolicy={p=>configure('host',p)}/>:
            <AgentsPanel selected={focus} agents={agents.filter(a=>!channels[a.id]?.conn)} probes={{}} scanning={scanning} connecting={agents.filter(a=>channels[a.id]?.connecting).map(a=>a.id)} canConnect={!!active&&!switching} onConnect={connect} onSetup={setup.show} onRescan={scan}/>}
            {current.error&&<div className="deck-error provider-error"><span>{names[focus]} · {current.error}</span><button className="deck-btn" disabled={current.connecting} onClick={()=>void connect(focus)}>Retry</button></div>}
            {perms.map(p=><PermCard key={p.requestId} perm={p} onRespond={respond}/>)}
          </>}
          <PreviewTabs tab={tab} project={!!active} onPick={t=>{setTarget('');setTab(t)}}/>
          <Transcript log={log} busy={busy} agentId={conn?.agent??''} hasProject={!!active} hasConn={!!conn} logRef={logRef} hidden={tab!=='chat'}
            onDraft={conn&&!busy&&!prompt&&!current.files.length?(text)=>{patch(focus,{prompt:text});taRef.current?.focus()}:undefined}/>
          {tab!=='chat'&&<PreviewPane key={pid+'-'+tab+'-'+target} openMotion={()=>setMotionSearch('')} onAsk={draftChange} refresh={refresh} game={index} target={target} tab={tab} onUsePrompt={text=>{patch(focus,{prompt:text});setTab('chat');setTimeout(()=>taRef.current?.focus(),0)}} projectId={pid} projectName={active?.name??null}/>}
          {tab==='chat'&&<Composer key={pid??0} projectId={pid??0} channel={focus} files={current.files} onFiles={files=>patch(focus,{files})} value={prompt} onChange={v=>patch(focus,{prompt:v})} onSend={send} disabled={!conn||busy} connected={!!conn} hasProject={!!active} busy={busy} taRef={taRef}/>}
        </>}
      </main>
    </div>
    {workshop&&active&&<Suspense fallback={<div className="previewloading">Opening World Workshop…</div>}>
      <Workshop key={active.id} project={active.id} name={active.name} index={index} request={workshop} selectedEngine={savedEngine(active.id)}
        close={()=>setWorkshop(undefined)} refresh={refresh}
        ask={text=>{const sent=draftChange(text,undefined,!!worldOrder(text));if(sent)setWorkshop(undefined);return sent}}/>
    </Suspense>}
    {motionSearch!==undefined&&<Suspense fallback={<div className="previewloading">Opening free animations…</div>}>
      <MotionLibrary key={pid??ideaId} projectId={pid} entries={index?.entries} initial={motionSearch} close={()=>setMotionSearch(undefined)} refresh={refresh} ask={draftChange}/>
    </Suspense>}
    {showImport&&<ImportGame projects={projects} agents={agents} github={fromGitHub} project={active} refresh={refresh} close={()=>setImport(false)} done={imported}
      director={director.selected&&(director.selected.catalogReady||director.selected.auth?.startsWith('signed in')||director.selected.auth==='configured')?
        {provider:director.selected,model:director.thread.model||null}:undefined}/>}
    {showNew&&<NewProjectDialog suggestedName={!active?getDetails(ideaId).title:undefined} onClose={()=>{director.cancelCreation();setShowNew(false)}} onCreated={created}/>}
    {tour.visible&&<StudioTour close={tour.close} newGame={newGame} tryPitch={tryPitch} importGame={importGame}
      setup={()=>setup.setOpen(true)} available={Object.keys(catalogs).length} scanning={scanning}
      preview={setup.preview} openTools={()=>navigate('post')}
      busy={switching||director.busy||pending||Object.values(channels).some(c=>c.busy)}/>}
  </div></WorkerApprovals></Motion.Provider>;
}
