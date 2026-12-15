import {type Trace,compareTrace,validTuning} from './playTrace.ts';
import {tuningSession} from './playTuning.mjs';
import {pickupDefault,simulatePickup} from './pickupProtocol.ts';

// A local fixed-step exercise. All presentation data (including intentionally
// delayed sound and the slow frame) is synthetic and isolated from game QA.
export const contact=90;
export const jumpSetting={key:'jumpBufferMs',unit:'ms',min:0,max:170,step:5,value:60};
const snapshots=simulatePickup({...pickupDefault,offlineTicks:83}).frames
  .filter(f=>f.checked||!f.online)
  .map(f=>({tick:f.tick,lagMs:pickupDefault.lagMs,connected:f.online,server:'coin'+f.host,a:'coin'+f.a,b:'coin'+f.b}));
export function sampleSession(initial=60){
  const jumpBufferMs=validTuning(jumpSetting,initial)?initial:jumpSetting.value;
  const runtime={jumpBufferMs};
  const session=tuningSession({build:'local-sample',route:'landing',setting:{...jumpSetting,value:jumpBufferMs}},{
    read:()=>runtime.jumpBufferMs,write:value=>{runtime.jumpBufferMs=value}
  });
  return {...session,read:()=>runtime.jumpBufferMs,run:(offset:number,fps:number)=>jumpTrace(runtime.jumpBufferMs,offset,fps)};
}
export function landing(offset:number,bufferMs:number,fps:number):Trace['sweep'][number]['result']{
  if(!Number.isInteger(fps)||fps<1||fps>1000)throw Error('Invalid frame rate.');
  const limit=Math.floor(bufferMs*60/1000);
  let tick=0,expires=-1;
  // Fixed simulation ticks, with zero, one or two updates per presented frame.
  for(let frame=1;tick<=contact+10;frame++){
    const next=Math.floor(frame*60/fps);
    for(;tick<next;tick++){
      const pressed=tick===contact+offset;
      if(pressed&&tick<contact)expires=tick+limit;
      if(tick===contact&&expires>=tick)return 'buffered';
      if(pressed&&tick>=contact&&tick<=contact+3)return 'direct';
    }
  }
  return 'dropped';
}

export function jumpTrace(bufferMs:number,offset=-6,fps=60):Trace{
  if(!validTuning(jumpSetting,bufferMs)||!Number.isInteger(offset)||offset< -contact||offset>=600-contact)
    throw Error('Invalid jump setting or offset.');
  const action=contact+offset;
  const outcome=landing(offset,bufferMs,fps);
  const launch=outcome==='dropped'?Infinity:Math.max(contact,action);
  const states=Array.from({length:600},(_,t)=>t<contact?'fall':t<launch?t<=contact+3?'ground':'miss':t<launch+32?'jump':'land');
  const sweep=[30,60,120].flatMap(fps=>Array.from({length:16},(_,i)=>({
    fps,offset:i-11,result:landing(i-11,bufferMs,fps)
  })));
  return {version:1,build:'local-sample',route:'landing',checkpoint:'roof',hz:60,seed:42,
    states,actions:[{tick:action,action:'jump'}],sweep,
    settings:[{...jumpSetting,value:bufferMs}],
    signals:[
      {lane:'input',tick:action,shown:action,cue:'jump'},
      {lane:'pose',tick:contact,shown:contact,cue:'contact'},
      {lane:'audio',tick:contact,shown:contact+3,cue:'contact'},
      {lane:'camera',tick:contact,shown:contact,cue:'contact'},
    ],
    profile:{device:'sample',quality:'cap'+fps,resolution:'1280x720',warmupTicks:30,budgetMs:16.7},
    frames:states.map((_,tick)=>({tick,ms:tick===104?40:15,visible:!(tick>=60&&tick<72),
      x:Math.min(.9,tick/200),y:.6,yaw:tick===60?48:30})),
    clients:snapshots.map(s=>({...s})),
    economy:[{name:'shortcut',start:2,target:8,steps:[
      {action:'pickup',delta:4},{action:'toll',delta:-2},{action:'cross',delta:0},{action:'upgrade',delta:-8}
    ]},{name:'detour',start:2,target:8,steps:[
      {action:'pickup',delta:4},{action:'climb',delta:0},{action:'bonus',delta:4},
      {action:'toll',delta:-2},{action:'cross',delta:0},{action:'upgrade',delta:-8}
    ]}]};
}

export function savedJump(t:Trace){
  const ms=t.settings.find(s=>s.key==='jumpBufferMs')?.value;
  const fps=Number(t.profile?.quality.replace(/^cap/,'')??60);
  if(t.build!=='local-sample'||t.route!=='landing'||t.checkpoint!=='roof'||t.seed!==42||t.hz!==60||
    t.actions.length!==1||t.actions[0].action!=='jump'||ms==null||!validTuning(jumpSetting,ms)||
    ![30,60,120].includes(fps))return;
  return {ms,fps,offset:t.actions[0].tick-contact};
}
export function replayLanding(t:Trace){
  const params=savedJump(t);
  if(!params)return;
  const {ms,offset,fps}=params;
  const results=Array.from({length:3},()=>jumpTrace(ms,offset,fps));
  const attempts=results.map(replay=>({
    first:compareTrace(t,replay).first,outcome:replay.states[replay.states.length-1],
    tick:replay.states.findIndex(s=>s==='miss'||s==='land')
  }));
  return {attempts,first:attempts.find(x=>x.first!==undefined)?.first,replay:results[0]};
}
export function repeatJump(t:Trace){
  return replayLanding(t)?.attempts.filter(a=>a.first===undefined).length??0;
}
