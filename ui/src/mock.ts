type Listener = (e: { payload: any }) => void;

const listeners: Record<string, Listener[]> = {};

export const emit = (name: string, payload: any) =>
  (listeners[name] ?? []).forEach((l) => l({ payload }));

const BT = String.fromCharCode(96);
const FENCE = BT + BT + BT;

const agents = [
  {
    id: 'mcode',
    name: 'MiniMax Code',
    installed: true,
    path: 'C:/Users/Developer/.minimax/bin/mcode.cmd',
    version: '0.8.8',
    acp: 'native: mcode acp',
    auth: 'preview',
    drivable: true,
    notes: [],
  },
  {
    id: 'claude',
    name: 'Claude Code',
    installed: true,
    path: 'C:/Users/Developer/.claude/local/claude.exe',
    version: '2.1.330',
    acp: 'npx @agentclientprotocol/claude-agent-acp',
    auth: 'preview',
    drivable: true,
    notes: [],
  },
  {
    id: 'codex',
    name: 'Codex',
    installed: true,
    path: 'C:/nvm4w/nodejs/codex.cmd',
    version: '0.177.4',
    acp: 'npx @agentclientprotocol/codex-acp',
    auth: 'preview',
    drivable: true,
    notes: [],
  },
];

const projects = [
  { id: 1, name: 'Cloudhop', path: 'C:/Games/Cloudhop' },
  { id: 2, name: 'ultra-game-dev-studio', path: 'C:/Games/ultra-game-dev-studio' },
];

const ledger = {
  rows: [
    {
      agent: 'mcode',
      model: 'claude-opus-5-5',
      turns: 14,
      input_tokens: 184220,
      output_tokens: 41290,
      cache_read_tokens: 1204550,
      cache_write_tokens: 92400,
      cost_usd: 3.4128,
      priced: true,
    },
    {
      agent: 'claude',
      model: 'claude-sonnet-5-5',
      turns: 6,
      input_tokens: 52300,
      output_tokens: 18240,
      cache_read_tokens: 410200,
      cache_write_tokens: 32100,
      cost_usd: 0.6841,
      priced: true,
    },
    {
      agent: 'codex',
      model: 'gpt-6.2-sol',
      turns: 3,
      input_tokens: 20516,
      output_tokens: 4100,
      cache_read_tokens: 13056,
      cache_write_tokens: 0,
      cost_usd: 0.0936,
      priced: true,
    },
    {
      agent: 'mcode',
      model: 'minimax-m4',
      turns: 2,
      input_tokens: 12000,
      output_tokens: 2000,
      cache_read_tokens: 0,
      cache_write_tokens: 0,
      cost_usd: 0,
      priced: false,
    },
  ],
  total_turns: 25,
  total_input: 269036,
  total_output: 65630,
  total_cache_read: 1627806,
  total_cache_write: 124500,
  total_cost_usd: 4.1905,
  unpriced_turns: 2,
};

const REPLY =
  'Here is what I would build first.\n\n' +
  '## Plan\n' +
  '1. Add a spawn controller with coyote time\n' +
  '2. Wire the checkpoint ring to the level loader\n' +
  '3. Verify with a headless smoke test\n\n' +
  'The spawn controller looks like this:\n\n' +
  FENCE +
  'ts\n' +
  'export function jump(state: State, dt: number) {\n' +
  '  if (state.grounded || state.coyote > 0) state.vy = JUMP_V;\n' +
  '}\n' +
  FENCE +
  '\n\nI also checked the player controller — **no changes needed** there.\n';

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

import type {Job, Spec} from './specialists';
import type {ConnectInfo} from './types';
import {allowsCheck,policies,type Policy} from './enginePolicy.ts';
import {mockCloud,mockTeamPlan} from './collab/mockCloud.ts';
const jobs:Job[]=[];
const sessions = new Map<string, {model:string;effort:string;aborted:boolean}>();
let nextJob=0;
const decisions = new Map<string,(allowed:boolean)=>void>();

// Discovery and the simulated sessions share one set of sample model IDs.
// Looking up a catalog must never open a chat or contact the user's CLI.
function sampleCatalog(id:string):ConnectInfo{
  const sample=id+'-preview';
  return {agent:id,agent_info:{name:id,version:'preview'},session_id:'',
    models:[sample,sample+'-light'],current_model:sample,
    settings:[{id:'effort',currentValue:'medium',options:['low','medium','high'].map(value=>({value}))}],
    applied:[],warnings:[]};
}
function desktopProviders():never{
  throw Error('Open the Ultra Studio desktop app to connect a real provider.');
}

const adapters=new Map<number,{path:string;acp:boolean}>();
const engineModes=new Map<number,Policy>();
const autoApproval=new Map<number,{build_id:number|null;routine:boolean}>();
const modeFor=(id:number)=>engineModes.get(id)??'auto';
const handlers: Record<string, (args: any) => any> = {
  ...mockCloud,
  check_studio_update: async () => null,
  open_studio_releases: async () => undefined,
  install_studio_update: async () => {throw Error('Installation requires the Windows app.')},
  inspect_game:()=>({profile:{engine:'three.js',markers:['src','package.json'],checks:['Seeded smoke','npm run test']},git:true,analysed:2,truncated:false,entries:[
    {path:'src/game/index.html',kind:'Web',bytes:500,links:['src/game/Jump.ts']},
    {path:'src/game/Jump.ts',kind:'Script',bytes:350,links:['src/ui/HUD.tsx']},
    {path:'src/ui/HUD.tsx',kind:'Script',bytes:850,links:[]},
  ]}),
  pick_project_folder:()=> 'D:/Projects/Jump',
  project_adapter:({projectId})=>adapters.get(projectId)??null,
  choose_adapter:({projectId,remove,acp})=>{
    if(remove)adapters.delete(projectId);
    else adapters.set(projectId,{path:'DemoAgent.exe',acp});
    return adapters.get(projectId)??null;
  },
  check_history:()=>[],
  engine_control:({projectId,action})=>{
    if(Object.keys(policies).includes(action))engineModes.set(projectId,action);
    else if(action!=='status'&&action!=='release')throw Error('Unknown engine policy');
    return {mode:modeFor(projectId),editor:null};
  },
  unreal_status:({action})=>{
    if(action!=='status')throw Error('Live editor connections require the desktop app.');
    return {project:'Preview project',version:'',editor:null,active:null};
  },
  run_check:({projectId,check,seed})=>{
    if(!allowsCheck(check,modeFor(projectId)))throw Error('This check is disabled in Headless only mode.');
    return {check,seed,at:Math.floor(Date.now()/1000),ms:323,revision:'Preview',status:'Passed',detail:'Simulated check',metrics:{jumps:5}};
  },
  project_totals:()=>projects.map(p=>({project_id:p.id,name:p.name,turns:0,cost_usd:0})),
  project_profile:()=>({engine:'Auto',markers:[],checks:[]}),
  list_sources:()=>['src/game/Jump.ts','src/ui/HUD.tsx'],
  read_source:({path})=>'// '+path+'\nexport const jumpHeight = 4;',
  latest_build:()=>({kind:'Browser',path:'src/game/index.html'}),
  launch_latest:()=>true,
  open_game_folder:()=>true,
  list_jobs:({projectId})=>structuredClone(jobs.filter(j=>j.spec.project_id===projectId)),
  save_build_state:({projectId,planId,expected,state})=>{
    const job=jobs.find(j=>j.id===planId&&j.spec.project_id===projectId);
    if(!job||((job as any).run_state?.revision??0)!==expected)throw Error('Plan changed.');
    (job as any).run_state={revision:expected+1,state};
    return expected+1;
  },
  godot_pilot:()=>{throw Error('The Godot pilot requires the desktop app.')},
  blender_status:()=>({installed:false,path:null,version:null,source:null,verified:false,custom:false,
    probing_disabled:true,detection_failed:false,winget_available:false}),
  choose_blender:()=>{throw Error('Choosing Blender requires the desktop app.')},
  blender_setup:()=>{throw Error('Blender setup requires the desktop app.')},
  package_unreal:()=>{throw Error('Unreal packaging requires the desktop app.')},
  cancel_package:()=>false,
  export_shader:()=>['example.glsl','example.json','README.md'],
  project_provider_policy:()=>({allowed:null,endpoint:null,configured:null}),
  set_project_provider_policy:({allowed,endpoint})=>({allowed,endpoint,configured:null}),
  trial_storage:()=>[],
  take_team_invite:()=>null,
  latest_game_frame:()=>null,
  worker_approval_projects:()=>Array.from(autoApproval,([project_id,grant])=>({project_id,...grant})),
  stop_worker_approvals:()=>autoApproval.clear(),
  worker_permission_history:()=>[],
  worker_auto_approve:({projectId})=>autoApproval.has(projectId),
  enable_worker_routine:({projectId})=>{
    if(!projects.some(p=>p.id===projectId))throw Error('This project is no longer available.');
    autoApproval.set(projectId,{build_id:null,routine:true});
    return true;
  },
  set_worker_auto_approve:({projectId,enabled,buildId})=>{
    if(!projects.some(p=>p.id===projectId))throw Error('This project is no longer available.');
    if(enabled)autoApproval.set(projectId,{build_id:buildId??null,routine:false});
    else if(!buildId||autoApproval.get(projectId)?.build_id===buildId)autoApproval.delete(projectId);
    return autoApproval.has(projectId);
  },
  background_approvals:({projectId})=>jobs.filter(j=>j.spec.project_id!==projectId&&!j.ended&&j.approvals.length)
    .map(j=>({id:j.id,project:j.spec.project_id,role:j.spec.role,agent:j.spec.agent,approvals:j.approvals})),
  start_job:({spec}:{spec:Spec})=>{
    const job:Job={id:++nextJob,spec,started:Math.floor(Date.now()/1000),ended:null,status:'running',activity:'Working',reply:'',warnings:[],models:[],approvals:[],outcome:null};
    jobs.unshift(job);
    setTimeout(()=>{
      if(job.status!=='running')return;
      job.status='review';job.ended=Math.floor(Date.now()/1000);job.activity='Review';
      if(spec.role==='orchestrator'&&spec.prompt?.startsWith('Ultra Teams planning v1 · '))job.reply=mockTeamPlan;
      else job.reply=spec.role==='orchestrator'?JSON.stringify({tasks:[{role:'code',goal:spec.goal,scope:'src/game',dependsOn:[]},{role:'interface',goal:'Surface the objective.',scope:'src/ui',dependsOn:[]},{role:'review',goal:'Check the full result.',scope:'',dependsOn:[1,2]}]}):REPLY;
    },2400);
    return structuredClone(job);
  },
  cancel_job:({projectId,id})=>{
    const job=jobs.find(j=>j.id===id&&j.spec.project_id===projectId);
    if(job){job.status='cancelled';job.activity='Stopped';job.ended=Math.floor(Date.now()/1000)}
  },
  detect_agents: async () => agents,
  account_status:({id})=>agents.find(a=>a.id===id)?.auth||'unknown',
  provider_catalog:({id})=>agents.some(a=>a.id===id)?sampleCatalog(id):desktopProviders(),
  saved_model_server:()=>null,
  configure_model_server:desktopProviders,
  provider_guide:desktopProviders,
  remove_projects:({ids})=>{for(const id of ids){autoApproval.delete(id);const i=projects.findIndex(p=>p.id===id);if(i!==-1)projects.splice(i,1)}},
  probe_agent: async ({ id }: any) => ({ id, ok: true, detail: 'initialize ok (mock)' }),
  list_projects: async () => projects,
  create_project: async ({ name, path }: any) => ({ id: Date.now(), name, path }),
  get_ledger: async () => ledger,
  chat_sessions:()=>Array.from(sessions.keys()),
  piece_connect:async({agentId,model})=>{
    const current=model||agentId+'-preview';
    sessions.set('piece',{model:current,effort:'medium',aborted:false});
    return {agent:agentId,session_id:'piece-preview-'+Date.now(),warnings:[],applied:[],settings:[],current_model:current,
      models:[current]};
  },
  director_connect:async({agentId,model})=>{
    const catalog=sampleCatalog(agentId);
    const current=model||catalog.current_model;
    sessions.set('director',{model:current,effort:'medium',aborted:false});
    return {...catalog,session_id:'director-preview',current_model:current};
  },
  acp_connect: async ({opts})=>{
    const catalog=sampleCatalog(opts.agentId);
    sessions.set(opts.agentId,{model:catalog.current_model!,effort:'medium',aborted:false});
    return {...catalog,session_id:'c0ffee12-9f3a-4b7e-8d21-mock',applied:['permissionMode=default']};
  },
  acp_prompt: async ({agentId,projectId,sessionId,text}) => {
    const session=sessions.get(agentId)!;
    if(agentId==='piece'){
      const answer=text.startsWith('Studio piece discussion · Shader')?
        'Try a warm amber edge against a cool violet core. Preview both in the lab before saving.\n<<<CHANGES>>>{"colorA":"#6937b9","colorB":"#ffb752"}':
        text.startsWith('Studio piece discussion · Post-processing')?
        'Lift the exposure slightly and blend at 80% to preserve detail in bright areas.\n<<<CHANGES>>>{"exposure":0.25,"mix":80}':
        'Try a short, bright pulse followed by a slower fade. Keep the center clear so the player can still read the action. What should trigger the effect?';
      for(let i=0;i<answer.length;i+=20){
        if(session.aborted)throw Error('Stopped');
        emit('acp://update',{agentId,projectId,sessionId,kind:'agent_message_chunk',update:{content:{type:'text',text:answer.slice(i,i+20)}}});
        await delay(40);
      }
      return {stop_reason:'end_turn',model:session.model,input_tokens:100,output_tokens:40,cache_read_tokens:0,cache_write_tokens:0,cost_usd:null};
    }
    if(agentId==='director'){
      const answer='**Make every delivery a race against the tide.** Players choose a fast, risky canal or a longer route through the harbor. Let the water rise halfway through each run.\n\nWould you rather compete for a shared contract or work together to finish a route?\n<<<DETAILS>>>{"genre":"Arcade racing","loop":"Pick a contract, race the tide, upgrade your boat.","art":"Deep indigo water and bright harbor lights."}';
      for(let i=0;i<answer.length;i+=20){
        if(session.aborted)throw Error('Stopped');
        emit('acp://update',{agentId,projectId,kind:'agent_message_chunk',update:{content:{type:'text',text:answer.slice(i,i+20)}}});
        await delay(40);
      }
      return {stop_reason:'end_turn',model:session.model,input_tokens:100,output_tokens:85,cache_read_tokens:0,cache_write_tokens:0,cost_usd:null};
    }
    const allowed=await new Promise<boolean>(resolve=>{
      decisions.set(agentId,resolve);
      emit('acp://permission', {
        agentId,projectId,requestId: 7,
        params: {
          toolCall: { title: 'Write src/game/SpawnController.luau' },
          options: [
            { optionId: 'allow_once', name: 'Allow once', kind: 'allow_once' },
            { optionId: 'allow_always', name: 'Always allow', kind: 'allow_always' },
            { optionId: 'reject_once', name: 'Reject', kind: 'reject_once' },
          ],
        },
      });
    });
    if(!allowed)throw Error('Permission denied');
    for (let i = 0; i < REPLY.length; i += 30) {
      if(session.aborted)throw Error('Stopped');
      emit('acp://update', {agentId,projectId,
        kind: 'agent_message_chunk',
        update: { content: { type: 'text', text: REPLY.slice(i, i + 30) } },
      });
      await delay(45);
    }
    emit('acp://update', {
      agentId,projectId,kind: 'usage_update',
      update: { used: 48213, size: 200000, cost: { amount: 0.12, currency: 'USD' } },
    });
    return {
      stop_reason: 'end_turn',
      model:session.model,
      input_tokens: 1840,
      output_tokens: 512,
      cache_read_tokens: 42100,
      cache_write_tokens: 1200,
      cost_usd: 0.0412,
      priced: true,
    };
  },
  acp_set_config: async ({agentId,configId,value})=>{
    const session=sessions.get(agentId)!;
    if(configId==='model')session.model=value;
    if(configId==='effort')session.effort=value;
    return [configId+'='+value];
  },
  acp_set_permission_policy: async ({ policy }: any) => policy,
  acp_respond_permission: async ({agentId,optionId})=>{decisions.get(agentId)?.(optionId.startsWith('allow'));decisions.delete(agentId)},
  acp_disconnect: async ({agentId})=>{const s=sessions.get(agentId);if(s)s.aborted=true;decisions.get(agentId)?.(false);decisions.delete(agentId);sessions.delete(agentId)},
};

export function installMock() {
  if('__TAURI__' in window||'__TAURI_INTERNALS__' in window||'__STUDIO_OS__' in window)return;
  (window as any).__TAURI__ = {
    preview: true,
    core: {
      invoke: async (cmd: string, args: any) => {
        const h = handlers[cmd];
        if (!h) throw new Error('no mock handler for ' + cmd);
        return h(args ?? {});
      },
    },
    event: {
      listen: async (name: string, cb: Listener) => {
        (listeners[name] ??= []).push(cb);
        return () => {
          listeners[name] = (listeners[name] ?? []).filter((l) => l !== cb);
        };
      },
    },
  };
}
