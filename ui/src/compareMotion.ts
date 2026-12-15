export type Alignment='phase'|'elapsed'|'contact';
export type DriftMode='plant'|'socket';
export const clamp=(x:number,limit=1)=>Math.min(limit,Math.max(0,x));

// Global time is relative to the earliest start. In contact mode the longer
// lead-in determines when both clips reach their independently marked pose.
export function comparisonClock(mode:Alignment,durations:number[],contacts:number[]){
  const marks=durations.map((d,i)=>clamp(contacts[i]||0,d));
  const sync=mode==='contact'?Math.max(0,...marks):0;
  const delay=marks.map(t=>mode==='contact'?sync-t:0);
  const duration=Math.max(0,...durations.map((d,i)=>d+delay[i]));
  return {duration,delay,sync,
    time:(i:number,progress:number)=>mode==='phase'?progress*durations[i]:clamp(progress*duration-delay[i],durations[i]),
    progress:(i:number,time:number)=>mode==='phase'?clamp(time/(durations[i]||1)):clamp((time+delay[i])/(duration||1))};
}

type Point={x:number;y:number;z:number};
// Coordinates are metres in the moving support/socket frame, before viewer fitting.
export function measureDrift(mode:DriftMode,start:number,end:number,fps:number,point:(time:number)=>Point|undefined){
  if(!Number.isFinite(start+end+fps)||start<0||end<=start||fps<=0)throw Error('Choose a non-empty contact window.');
  const count=Math.ceil((end-start)*fps);
  if(count>1200)throw Error('Mark a shorter contact window (up to 1,200 frames).');
  let worst=0,at=start,anchor:Point|undefined;
  for(let i=0;i<=count;i++){
    const time=Math.min(end,start+i/fps);
    const sample=point(time);
    if(!sample||!Number.isFinite(sample.x+sample.y+sample.z))return;
    if(!anchor)anchor=mode==='plant'?{...sample}:{x:0,y:0,z:0};
    const distance=Math.hypot(sample.x-anchor.x,sample.y-anchor.y,sample.z-anchor.z);
    if(distance>worst){worst=distance;at=time}
  }
  return {cm:worst*100,at};
}
