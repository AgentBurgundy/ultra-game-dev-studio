// The route is measured in pixels at 12 px/m. Every step is 1/60 second.
export const roof=122, ledge=214, start=66, ceiling=31, pxPerMetre=12;
export const moves=['Dash through the air','Flip gravity','Rewind time'];
export function pitchFor(move:number,length:number){
  return [
    {hook:'You get one '+length+' m dash per jump. Catch the neon spark to recharge and chain a shortcut.',
      task:'Give the courier a '+length+' m air dash and a recharge at the neon spark.',test:'Dash, miss the spark and retry.'},
    {hook:'Run along the walls and ceiling. Flip back to the rooftops before the city lights go out.',
      task:'Let the courier switch between rooftops and walls without losing speed.',test:'Run upside down, flip back and land on the train.'},
    {hook:'Rewind up to three seconds. Your echo holds a gate open for the next jump.',
      task:'Record the last three seconds of movement and replay them as an echo.',test:'Use an echo to hold the gate, then reset it.'}
  ][move];
}
export function planText(move:number,length:number,grade:string){
  return {hook:pitchFor(move,length).hook,palette:'Use a '+grade.toLowerCase()+' palette.'};
}
type Choices=ReturnType<typeof planText>;
export function pitchDraft(c:Choices){
  return 'Help me design Night Shift. A rooftop courier races the last train. '+c.hook+' '+c.palette+' Let’s plan the first minute together.';
}
// Replace only untouched fragments from the last draft. A rewritten fragment
// stays under the author's control, with the new choice added for review.
export function mergePitch(text:string,base:Choices,next:Choices){
  for(const key of ['hook','palette'] as const){
    if(base[key]===next[key])continue;
    if(text.includes(base[key]))text=text.replace(base[key],()=>text.includes(next[key])?'':next[key]);
    else if(!text.includes(next[key]))text+=(text?'\n':'')+next[key];
  }
  return text;
}
export type Phase='ready'|'air'|'miss'|'landed'|'gate';
export function newAttempt(){
  return {x:start,y:roof,vy:-4.25,tick:0,dash:0,charge:true,spark:true,flipped:false,
    echo:false,phase:'ready' as Phase,trail:[] as {x:number;y:number}[]};
}
export type Attempt=ReturnType<typeof newAttempt>;
export function moveCourier(s:Attempt,move:number,length:number){
  if(move===2&&!s.echo&&s.trail.length){
    // The one-room run lasts under three seconds. Replay the exact path.
    Object.assign(s,newAttempt(),{trail:s.trail,echo:true,phase:'air'});
  }else if(s.phase==='air'){
    if(move===0&&s.charge){s.charge=false;s.dash=length*pxPerMetre}
    else if(move===1)s.flipped=!s.flipped;
  }
}
export function advance(s:Attempt,move:number){
  if(s.phase!=='air')return;
  const burst=Math.min(5,s.dash);
  s.dash-=burst;
  s.x+=(move===2?2:1.5)+burst;
  s.vy+=s.flipped?-.105:.105;
  const prior=s.y;
  s.y+=s.vy;
  if(s.y<ceiling&&s.flipped){s.y=ceiling;s.vy=0}
  if(move===0&&s.spark&&Math.hypot(s.x-180,s.y-42)<21){
    s.spark=false;s.charge=true;
  }
  if(move===2&&!s.echo)s.trail.push({x:s.x,y:s.y});
  if(move===2&&s.x>=195&&(!s.echo||s.trail.length<36))s.phase='gate';
  else if(s.y>=roof&&prior<roof&&s.x>=ledge&&s.x<=354){
    s.y=roof;s.phase='landed';
  }else if(s.y>179||s.x>354)s.phase='miss';
  s.tick++;
}
