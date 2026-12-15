// Versioned, data-only exchange with a game that opts in to recording.
// Copy only documented fields. File contents never become executable code.
export const lanes=['input','pose','audio','camera'] as const;
type Lane=typeof lanes[number];
type Signal={cue:string;lane:Lane;tick:number;shown:number};
type Frame={tick:number;ms:number;visible?:boolean;cut?:boolean;yaw?:number;x?:number;y?:number};
type Sweep={fps:number;offset:number;result:'direct'|'buffered'|'dropped'};
type Client={tick:number;lagMs:number;connected:boolean;server:string;a:string;b:string};
type Strategy={name:string;target:number;start:number;steps:{action:string;delta:number}[]};
export type Tuning={key:string;min:number;max:number;unit:string;value:number;step:number};
export type Trace={
  version:1;build:string;route:string;checkpoint:string;seed:number;hz:number;
  actions:{tick:number;action:string}[];states:string[];
  signals:Signal[];frames:Frame[];sweep:Sweep[];clients:Client[];economy:Strategy[];settings:Tuning[];
  profile?:{device:string;resolution:string;quality:string;warmupTicks:number;budgetMs:number};
};
export const traceLimit=2*1024*1024;

function requireValue(ok:unknown,message:string):asserts ok{
  if(!ok)throw Error('Invalid recording. '+message);
}
function record(v:unknown):Record<string,unknown>{
  requireValue(v&&typeof v==='object'&&!Array.isArray(v),'Expected an object.');
  return v as Record<string,unknown>;
}
function token(v:unknown){
  requireValue(typeof v==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_:.+-]{0,63}$/.test(v),'Use short IDs without spaces or file paths.');
  return v;
}
function number(v:unknown,low=0,high=1e9){
  requireValue(typeof v==='number'&&Number.isFinite(v)&&v>=low&&v<=high,'Number outside its allowed range.');
  return v;
}
function whole(v:unknown,high=1e9,low=0){
  requireValue(Number.isInteger(v),'Expected a whole number.');
  return number(v,low,high);
}
function flag(v:unknown){
  requireValue(typeof v==='boolean','Expected true or false.');
  return v;
}
function rows<T>(v:unknown,max:number,read:(r:Record<string,unknown>)=>T){
  if(v===undefined)return [];
  requireValue(Array.isArray(v)&&v.length<=max,'Too many entries or wrong list format.');
  return v.map(item=>read(record(item)));
}
export function parseTrace(text:string):Trace{
  requireValue(new TextEncoder().encode(text).length<=traceLimit,'Use JSON up to 2 MiB.');
  let value:unknown;
  try{value=JSON.parse(text)}catch{throw Error('Choose a valid JSON recording.')}
  const v=record(value);
  requireValue(v.version===1,'Expected version 1.');
  const hz=whole(v.hz,240,1);
  requireValue(Array.isArray(v.states)&&v.states.length>0&&v.states.length<=hz*10,'Record one state per tick for up to ten seconds.');
  const states=v.states.map(token);
  const tick=(t:unknown)=>whole(t,states.length-1);
  requireValue(Array.isArray(v.actions),'Missing action list.');
  const actions=rows(v.actions,1000,r=>({tick:tick(r.tick),action:token(r.action)}));
  const frames=rows(v.frames,4800,r=>({
    tick:tick(r.tick),ms:number(r.ms,0,60000),
    visible:r.visible===undefined?undefined:flag(r.visible),cut:r.cut===undefined?undefined:flag(r.cut),
    yaw:r.yaw===undefined?undefined:number(r.yaw,-360,360),
    x:r.x===undefined?undefined:number(r.x,-2,2),y:r.y===undefined?undefined:number(r.y,-2,2)
  }));
  const clients=rows(v.clients,2400,r=>({tick:tick(r.tick),lagMs:number(r.lagMs,0,60000),connected:flag(r.connected),
    server:token(r.server),a:token(r.a),b:token(r.b)}));
  for(const list of [actions,frames,clients])requireValue(list.every((r,i)=>!i||list[i-1].tick<=r.tick),'Record events in tick order.');
  const settings=rows(v.settings,20,r=>{
    const min=number(r.min,-1e6,1e6),max=number(r.max,min,1e6),step=number(r.step,0.0001,max-min);
    const setting={key:token(r.key),unit:token(r.unit),min,max,step,value:number(r.value,min,max)};
    requireValue(validTuning(setting,setting.value),'Setting is outside the declared steps.');
    return setting;
  });
  requireValue(new Set(settings.map(s=>s.key)).size===settings.length,'Duplicate setting.');
  const p=v.profile===undefined?undefined:record(v.profile);
  const profile=p?{device:token(p.device),resolution:token(p.resolution),quality:token(p.quality),
    warmupTicks:whole(p.warmupTicks,states.length),budgetMs:number(p.budgetMs,0.01,60000)}:undefined;
  const signals=rows(v.signals,2400,r=>{
    requireValue(lanes.some(l=>l===r.lane),'Unknown signal lane.');
    return {cue:token(r.cue),lane:r.lane as Lane,tick:tick(r.tick),shown:tick(r.shown)};
  });
  const sweep=rows(v.sweep,300,r=>{
    requireValue(r.result==='direct'||r.result==='buffered'||r.result==='dropped','Unknown input result.');
    return {fps:whole(r.fps,1000,1),offset:whole(r.offset,240,-240),result:r.result as Sweep['result']};
  });
  requireValue(new Set(sweep.map(r=>r.fps+':'+r.offset)).size===sweep.length,'Duplicate timing sample.');
  const economy=rows(v.economy,12,r=>({
    name:token(r.name),target:number(r.target),start:number(r.start),
    steps:rows(r.steps,150,s=>({action:token(s.action),delta:number(s.delta,-1e6,1e6)}))
  }));
  return {version:1,build:token(v.build),route:token(v.route),checkpoint:token(v.checkpoint),
    seed:whole(v.seed,4294967295),hz,states,actions,signals,frames,clients,economy,sweep,settings,profile};
}

export function validTuning(t:Tuning,n:number){
  const steps=(n-t.min)/t.step;
  return Number.isFinite(n)&&n>=t.min&&n<=t.max&&Math.abs(steps-Math.round(steps))<1e-6;
}
export function tuningDiff(t:Trace,key:string,n:number){
  const setting=t.settings.find(s=>s.key===key);
  if(!setting||!validTuning(setting,n)||setting.value===n)throw Error('Choose a different value within the declared range.');
  return {build:t.build,route:t.route,property:key,from:setting.value,to:n,unit:setting.unit};
}
export function compareTrace(a:Trace,b:Trace){
  const mismatch=(['route','checkpoint','seed','hz'] as const).find(k=>a[k]!==b[k]);
  const input=Math.max(a.actions.length,b.actions.length);
  let actionTick:number|undefined;
  for(let i=0;i<input;i++){
    const x=a.actions[i],y=b.actions[i];
    if(x?.tick!==y?.tick||x?.action!==y?.action){
      actionTick=Math.min(x?.tick??Infinity,y?.tick??Infinity);break;
    }
  }
  const n=Math.max(a.states.length,b.states.length);
  let first:number|undefined;
  for(let i=0;i<n;i++)if(a.states[i]!==b.states[i]){first=i;break}
  const profileMatch=!!a.profile&&!!b.profile&&JSON.stringify(a.profile)===JSON.stringify(b.profile);
  return {mismatch,actionTick,first,profileMatch};
}

export function costs(t:Trace){
  if(!t.profile)return;
  const {warmupTicks,budgetMs}=t.profile;
  const measured=t.frames.filter(f=>f.tick>=warmupTicks);
  if(!measured.length)return;
  const ms=measured.map(f=>f.ms).sort((a,b)=>a-b);
  const percentile=(n:number)=>ms[Math.ceil(ms.length*n)-1];
  const hitches=t.frames.flatMap((f,index)=>f.tick>=warmupTicks&&f.ms>budgetMs?[{...f,index}]:[]);
  return {n:ms.length,p50:percentile(.5),p95:percentile(.95),p99:percentile(.99),hitches};
}

export function hiddenIntervals(frames:Frame[],ignored:number[]=[]){
  const intervals:{first:number;last:number;tick:number;yaw?:number}[]=[];
  frames.forEach((f,i)=>{
    if(f.visible!==false||f.cut||ignored.includes(i))return;
    const prev=intervals[intervals.length-1];
    if(prev&&prev.last===i-1)prev.last=i;
    else intervals.push({first:i,last:i,tick:f.tick,yaw:f.yaw});
  });
  return intervals;
}

export function firstDesync(t:Trace){
  return t.clients.find(r=>r.connected&&(r.a!==r.server||r.b!==r.server));
}

// A finite script demonstrates only what that strategy can afford.
export function economyRun(strategy:Strategy){
  let funds=strategy.start,first=funds>=strategy.target?0:undefined,drought=0,longest=0;
  const balances=[funds];
  for(const step of strategy.steps){
    if(funds+step.delta<0)return {blocked:step.action,shortfall:-(funds+step.delta),balances,first,longest};
    funds+=step.delta;
    if(first===undefined&&funds>=strategy.target)first=balances.length;
    drought=step.delta>0?0:drought+1;
    longest=Math.max(longest,drought);balances.push(funds);
  }
  return {balances,first,longest,blocked:undefined};
}
