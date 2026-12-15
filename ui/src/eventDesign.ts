// Saved game pieces contain settings and relative references, never decoded sounds.
export type Curve=[number,number,number];
export type Emitter={
  mode:'burst'|'trail'; blend:'lighter'|'source-over'; color:string; count:number;
  delayMs:number; lifeMs:number; speed:number; gravity:number; spread:number;
  size:Curve; opacity:Curve; enabled:boolean;
};
export type Effect={
  format:'studio-particles-v1'; name:string; event:string; seed:number;
  sweepMs:number; layers:Emitter[];
};
export function starterEffect():Effect{
  const sparks:Emitter={mode:'burst',blend:'lighter',color:'#ffc774',count:72,
    delayMs:60,lifeMs:950,speed:232,gravity:246,spread:290,
    size:[2,4,0],opacity:[100,84,0],enabled:true};
  return {format:'studio-particles-v1',name:'Starfall',event:'Landing',seed:42,sweepMs:840,
    layers:[sparks,{...sparks,mode:'trail',color:'#af8aff',delayMs:0,lifeMs:490,
      speed:55,gravity:50,count:165,spread:360,size:[12,6,0],opacity:[85,55,0]}]};
}
export function curveAt([start,middle,end]:Curve,age:number){
  return age<=.5?start+(middle-start)*age*2:middle+(end-middle)*(age*2-1);
}
export function effectLength(e:Effect){
  return Math.max(...e.layers.map(l=>l.delayMs+l.lifeMs+(l.mode==='trail'?e.sweepMs:0)));
}
// Reconstruct absolute particle state from the event clock. No frame-to-frame
// integration, random state shared across layers, or wall-clock inputs.
export function particlesAt(effect:Effect,ms:number){
  return effect.layers.map((l,i)=>{
    const particles:{x:number;y:number;size:number;alpha:number}[]=[];
    if(!l.enabled)return particles;
    let state=(effect.seed+Math.imul(i,0x9e3779b9))>>>0;
    const sample=()=>((state=(Math.imul(1664525,state)+1013904223)>>>0)/4294967296);
    for(let n=0;n<l.count;n++){
      const angle=(sample()-.5)*l.spread*Math.PI/180;
      const speed=l.speed*(.3+.7*sample());
      const life=l.lifeMs*(.55+.45*sample());
      const u=n/Math.max(1,l.count-1);
      const trail=l.mode==='trail';
      const elapsed=ms-l.delayMs-(trail?effect.sweepMs*u:0);
      if(elapsed<0||elapsed>=life)continue;
      const t=elapsed/1000,age=elapsed/life;
      particles.push({
        x:(trail?(u-.5)*450:0)+Math.sin(angle)*speed*t,
        y:(trail?44-104*Math.sin(Math.PI*u):0)-Math.cos(angle)*speed*t+.5*l.gravity*t*t,
        size:curveAt(l.size,age),alpha:curveAt(l.opacity,age)/100,
      });
    }
    return particles;
  });
}

export type SoundLayer={
  source:'bell'|'drum'|'file';path:string; level:number; delayMs:number;
  startMs:number; endMs:number; loop:boolean; enabled:boolean;
};
export type Cue={
  format:'studio-cue-v1';name:string;event:string;voices:number;spacingMs:number;layers:SoundLayer[];
};
export function starterCue():Cue{
  const hit:SoundLayer={source:'drum',path:'',level:70,delayMs:0,startMs:0,endMs:300,loop:false,enabled:true};
  return {format:'studio-cue-v1',name:'Pickup',event:'Pickup',voices:2,spacingMs:100,
    layers:[hit,{...hit,source:'bell',level:48,delayMs:65,endMs:650}]};
}
const between=(n:number,min:number,max:number)=>Number.isFinite(n)&&n>=min&&n<=max;
const whole=(n:number,min:number,max:number)=>Number.isInteger(n)&&between(n,min,max);
const curve=(a:Curve,max:number)=>Array.isArray(a)&&a.length===3&&a.every(n=>between(n,0,max));
export function parseEvent(text:string,kind:'effect'|'audio'):Cue|Effect{
  const e=JSON.parse(text) as Effect|Cue;
  const ok=typeof e?.event==='string'&&e.event.trim()&&e.event.length<=100&&typeof e.name==='string'&&e.name.length<=80&&
    Array.isArray(e.layers)&&e.layers.length>=1&&e.layers.length<=6&&
    e.layers.every(l=>typeof l?.enabled==='boolean'&&whole(l.delayMs,0,2000));
  if(ok&&kind==='effect'&&e.format==='studio-particles-v1'&&whole(e.seed,0,999999)&&
    whole(e.sweepMs,50,3000)&&e.layers.every(l=>['burst','trail'].includes(l.mode)&&
      ['source-over','lighter'].includes(l.blend)&&typeof l.color==='string'&&/^#[a-f0-9]{6}$/i.test(l.color)&&
      whole(l.count,1,300)&&whole(l.lifeMs,50,4000)&&between(l.speed,0,500)&&
      between(l.gravity,-500,500)&&between(l.spread,0,360)&&curve(l.size,48)&&curve(l.opacity,100)))return e;
  if(ok&&kind==='audio'&&e.format==='studio-cue-v1'&&whole(e.voices,1,16)&&
    whole(e.spacingMs,30,2000)&&e.layers.every(l=>!('mode'in l)&&!('color'in l)&&['drum','bell','file'].includes(l.source)&&
      typeof l.path==='string'&&(l.source!=='file'?l.path==='':(/\.(wav|mp3|ogg)$/i.test(l.path)&&
      !l.path.split('/').some(s=>!s||s==='..'||s==='.'||/[\\:\x00-\x1f]/.test(s))))&&
      between(l.level,0,100)&&whole(l.startMs,0,3599999)&&whole(l.endMs,l.startMs+1,l.source==='file'?3600000:1000)&&
      typeof l.loop==='boolean'))return e;
  throw Error('Check the event name, sources, layer timing and parameter ranges.');
}

// One voice is one event including all delayed and looping layers. On overflow
// steal the oldest entire event, including nodes scheduled to start later.
export class CueVoices{
  private voices=new Set<Map<AudioBufferSourceNode,GainNode>>();
  get count(){return this.voices.size}
  stop(){
    for(const voice of this.voices)this.release(voice);
  }
  private release(voice:Map<AudioBufferSourceNode,GainNode>){
    this.voices.delete(voice);
    for(const [source,gain] of voice){
      source.onended=null;
      source.stop();
      source.disconnect();
      gain.disconnect();
    }
    voice.clear();
  }
  trigger(context:AudioContext,out:AudioNode,cue:Cue,buffers:Map<string,AudioBuffer>){
    const layers=cue.layers.filter(l=>l.enabled).map(l=>{
      const buffer=buffers.get(soundKey(l));
      if(!buffer||l.endMs>Math.floor(buffer.duration*1000)||l.startMs>=l.endMs)
        throw Error('Choose a source and keep each trim inside the clip.');
      return {l,buffer};
    });
    if(!layers.length)throw Error('Enable at least one layer to play the cue.');
    if(!whole(cue.voices,1,16))throw Error('Choose a voice limit between 1 and 16.');
    while(this.count>=cue.voices)this.release(this.voices.values().next().value!);
    const voice=new Map<AudioBufferSourceNode,GainNode>();
    this.voices.add(voice);
    const at=context.currentTime;
    try{
      for(const {l,buffer} of layers){
        const source=context.createBufferSource(),gain=context.createGain();
        source.buffer=buffer;gain.gain.value=l.level/100;
        source.connect(gain);gain.connect(out);
        source.loop=l.loop;source.loopStart=l.startMs/1000;source.loopEnd=l.endMs/1000;
        source.onended=()=>{
          source.disconnect();gain.disconnect();
          voice.delete(source);if(!voice.size)this.voices.delete(voice);
        };
        const start=at+l.delayMs/1000;
        if(l.loop)source.start(start,source.loopStart);
        else source.start(start,source.loopStart,(l.endMs-l.startMs)/1000);
        voice.set(source,gain);
      }
    }catch(error){this.release(voice);throw error}
  }
}
export const soundKey=(l:SoundLayer)=>l.source==='file'?'file:'+l.path:l.source;
