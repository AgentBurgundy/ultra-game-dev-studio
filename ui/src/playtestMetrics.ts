import type {Check} from './game';

const bytes=(v:unknown)=>new TextEncoder().encode(JSON.stringify(v)).byteLength;

// The native check protocol accepts flat numeric keys. A companion
// jump_ms_samples gives the sample size of jump_ms. No assumed units.
export function metricRows(current:Check,prior?:Check){
  const before=prior?.metrics??{},after=current.metrics;
  const keys=[...new Set([...Object.keys(before),...Object.keys(after)])];
  const value=(map:Check['metrics'],key:string)=>Object.prototype.hasOwnProperty.call(map,key)&&Number.isFinite(map[key])?map[key]:null;
  function count(map:Check['metrics'],key:string){
    const n=value(map,key+'_samples');
    return n!==null&&Number.isSafeInteger(n)&&n>=0?n:null;
  }
  return keys.filter(key=>!key.endsWith('_samples')||!keys.includes(key.slice(0,-8))).map(key=>{
    const a=value(before,key),b=value(after,key);
    const unit=key.match(/_(ms|s|fps|frames|ticks|px|cm|m|bytes|kb|mb|pct|hz)$/i)?.[1]??null;
    const priorN=count(before,key),currentN=count(after,key);
    return {key,unit,prior:a,current:b,priorN,currentN,
      change:b==null?'missing':a==null?(prior?'added':'observed'):a!==b||priorN!==currentN?'changed':'same'};
  });
}

// Include lost metrics first, then changed ones, before optional prose.
// Keep complete values and report the count of rows excluded by the limit.
export function evidenceDiff(current:Check,prior?:Check){
  const rows=metricRows(current,prior);
  const order=['missing','changed','added','observed','same'];
  const describe=(c:Check)=>({revision:c.revision,status:c.status,at:c.at,ms:c.ms});
  const base={check:current.check,seed:current.seed,current:describe(current),prior:prior?describe(prior):null};
  const data={...base,measurements:[] as typeof rows,omitted:rows.length,details:[] as string[]};
  const limit=3200;
  if(bytes(data)>limit)return JSON.stringify({omitted:rows.length,error:'Check identifiers exceed the evidence limit.'});
  for(const row of rows.sort((a,b)=>order.indexOf(a.change)-order.indexOf(b.change))){
    data.measurements.push(row);
    if(bytes(data)>limit)data.measurements.pop();
    else data.omitted--;
  }
  for(const detail of [current.detail,prior?.detail]){
    if(!detail||bytes(detail)>limit)break;
    data.details.push(detail);
    if(bytes(data)>limit){data.details.pop();break}
  }
  return JSON.stringify(data);
}

export const accessTests=[
  ['Remappable controls','Rebind an action. Check the new binding, the old key, the prompt and the binding after restart.'],
  ['Reduced motion','Compare the same impact with reduced motion on and off. Note residual camera shake or flashing.'],
  ['High contrast','Check the route, HUD and focus indicator on the brightest and darkest backgrounds.'],
  ['Subtitles','Mute audio. Check speech, speakers, important offscreen cues and caption timing.'],
  ['Focus return','Tab out and back during play and pause. Check for stuck controls and lost focus.'],
  ['Readable text','Inspect long labels at the smallest target size and with text scaling. Record any clipping.'],
] as const;
export function accessDefaults(brief=''){
  const selected=brief.toLowerCase().split(/[,;\n+&]| and /).map(s=>s.trim());
  return accessTests.map(([label])=>label).filter(label=>selected.includes(label.toLowerCase()));
}

export type Choice='A'|'B'|'Tie'|'Neither';
export function blindOrder(random=crypto.getRandomValues(new Uint8Array(1))[0]):[0|1,0|1]{
  return random%2?[1,0]:[0,1];
}
export function chosenSource(order:ReturnType<typeof blindOrder>,choice:Choice){
  return choice==='A'?order[0]:choice==='B'?order[1]:null;
}
