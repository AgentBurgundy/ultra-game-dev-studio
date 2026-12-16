import {useEffect,useRef,useState} from 'react';
import {call} from './game';
import type {AgentStatus,ConnectInfo} from './types';

export const builtinNames:Record<string,string>={codex:'Codex',claude:'Claude Code',mcode:'MiniMax',grok:'Grok',gemini:'Gemini',deepseek:'DeepSeek',ollama:'Ollama',magnitude:'Magnitude'};
// Self-hosted model servers. Each is its own provider with its own saved server.
export const serverProviders=['ollama','magnitude'];
export const isServer=(id?:string)=>!!id&&serverProviders.includes(id);
export const modelName=(id:string)=>id.replace(/^studio-(ollama|magnitude)\//,'');
export type Server={kind?:string;url:string;models:string[];openai?:boolean;keyed?:boolean};
export type Servers=Record<string,Server|null>;
export const tunnelUrl='http://127.0.0.1:11435';
// Copyable instructions only. SSH authentication stays in the user's terminal.
export function ollamaTunnel(target:string){
  const login=target.trim();
  if(!/^[a-z_][a-z0-9_.-]{0,63}@[a-z0-9][a-z0-9.-]{0,252}$/i.test(login))return '';
  return 'ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:11435:127.0.0.1:11434 '+login;
}
export type Link={info?:ConnectInfo;busy?:boolean;error?:string};
export const hostTool=(id:string,a?:AgentStatus)=>({
  codex:'Codex CLI',claude:'Claude Code',mcode:'MiniMax Code',grok:'Grok Build',
  gemini:a?.acp==='gemini --acp'?'Gemini CLI':'Antigravity CLI',deepseek:'OpenCode',ollama:'OpenCode',magnitude:'OpenCode'
}[id]||id);
export const loginCommand=(id:string,a?:AgentStatus)=>({
  codex:'codex login',claude:'claude auth login',mcode:'mcode login',grok:'grok login',
  gemini:a?.acp==='gemini --acp'?'gemini':'agy login',deepseek:'opencode auth login deepseek'
}[id]||'');
export function canDiscover(a:AgentStatus,servers:Servers){
  return a.installed&&a.id!=='imported'&&a.auth!=='signed out'&&(
    isServer(a.id)?!!servers[a.id]:a.auth==='signed in'||a.auth==='configured');
}
export function accountLabel(agent?:AgentStatus){
  if(!agent||agent.auth==='checking')return 'Checking…';
  if(agent.auth==='preview')return 'Demo';
  if(!agent.installed)return 'Not installed';
  if(isServer(agent.id))return agent.auth==='configured'?'Server saved':'No server';
  if(agent.auth.startsWith('signed in'))return 'Signed in';
  if(agent.auth==='signed out')return 'Signed out';
  if(agent.auth==='configured')return 'Configured';
  return 'Sign-in unknown';
}
const autoKey='studio-discover-providers';
export function useProviderSetup(){
  const preview=window.__TAURI__?.preview===true;
  const [agents,setAgents]=useState<AgentStatus[]>([]);
  const [links,setLinks]=useState<Record<string,Link>>({});
  const [servers,setServers]=useState<Servers>({});
  const [scanning,setScanning]=useState(false);
  const [error,setError]=useState('');
  const [automatic,setAutomatic]=useState(()=>localStorage.getItem(autoKey)!=='off');
  const [open,setOpen]=useState(false);
  const [details,setDetails]=useState('');
  const seq=useRef(0);
  const checking=useRef(new Set<string>());
  const checkingScan=useRef(false);
  const scanned=useRef(false);
  const update=(id:string,status:Link)=>setLinks(old=>({...old,[id]:status}));
  async function check(id:string,automatic=false){
    if(checking.current.has(id))return;
    checking.current.add(id);
    update(id,{busy:true});
    try{
      const info=await call<ConnectInfo>('provider_catalog',{id,automatic});
      update(id,{info});
      setAgents(old=>old.map(a=>a.id===id?{...a,catalogReady:true,auth:a.auth==='signed out'?'unknown':a.auth}:a));
    }catch(e){update(id,{error:String(e)})}
    finally{checking.current.delete(id)}
  }
  async function scan(auto=automatic){
    if(checkingScan.current||checking.current.size)return;
    scanned.current=true;
    checkingScan.current=true;
    const ticket=++seq.current;
    setScanning(true);setError('');
    try{
      const [detected,...found]=await Promise.all([call<AgentStatus[]>('detect_agents',{}),
        ...serverProviders.map(provider=>call<Server|null>('saved_model_server',{provider}).catch(()=>null))]);
      if(ticket!==seq.current)return;
      const saved:Servers=Object.fromEntries(serverProviders.map((id,i)=>[id,found[i]]));
      setServers(saved);
      setLinks({});
      setAgents(detected.map(a=>a.installed?{...a,auth:'checking'}:a));
      await Promise.all(detected.filter(a=>a.installed).map(async a=>{
        let auth=await call<string>('account_status',{id:a.id}).catch(()=>'unknown');
        if(ticket!==seq.current)return;
        if(saved[a.id])auth='configured';
        setAgents(old=>old.map(agent=>agent.id===a.id?{...a,auth}:agent));
        if(auto&&(preview||canDiscover({...a,auth},saved))){
          const server=saved[a.id];
          if(server){
            try{
              update(a.id,{busy:true});
              const fresh=await call<Server>('configure_model_server',{provider:a.id,url:server.url});
              setServers(old=>({...old,[a.id]:fresh}));
            }catch(e){update(a.id,{error:String(e)});return}
          }
          await check(a.id,true);
        }
      }));
    }catch(e){setError(String(e))}
    finally{checkingScan.current=false;setScanning(false)}
  }
  async function configure(provider:string,url:string|null,key?:string){
    const saved=await call<Server|null>('configure_model_server',{provider,url,key:key||null});
    setServers(old=>({...old,[provider]:saved}));update(provider,{});
    setAgents(old=>old.map(a=>a.id===provider?{...a,catalogReady:false,auth:saved?'configured':'unknown'}:a));
    if(saved&&agents.some(a=>a.id===provider&&a.installed))await check(provider);
  }
  function auto(value:boolean){
    localStorage.setItem(autoKey,value?'on':'off');setAutomatic(value);
    if(value)void scan(true);
  }
  // Opening an invitation alone must not start provider discovery. A manual
  // rescan or explicitly opening Connections still works in this window.
  useEffect(()=>{
    if(!scanned.current&&(!window.__STUDIO_TEAM_LAUNCH__||open))void scan();
  },[open]);
  function show(id:string){setDetails(id);setOpen(true)}
  return {agents,links,servers,error,open,setOpen,details,setDetails,show,automatic,auto,scanning,configure,check,scan:()=>void scan(),preview};
}
export type ProviderSetup=ReturnType<typeof useProviderSetup>;
