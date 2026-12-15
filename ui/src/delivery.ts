import {modelIssue} from './modelQuality.ts';
import type {Entry} from './game';
import type {Job} from './specialists';

// Only supported, unweighted numeric Unity curves can prove movement offline.
const engineCheck='Unsupported Unity curve encoding. Verify this clip in the Unity editor.';
function numeric(text:string){
  const parse=(v:string)=>/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(v)?Number(v):NaN;
  if(!text.startsWith('{'))return [parse(text)];
  const fields=text.slice(1,-1).split(',').map(v=>v.trim().split(/\s*:\s*/));
  const axes='xyzw'.slice(0,fields.length).split('');
  if(!text.endsWith('}')||fields.length<2||fields.length>4||fields.some(f=>f.length!==2))return [NaN];
  return axes.map(axis=>parse(fields.find(([k])=>axis===k)?.[1]??''));
}
export function unityClipIssue(bytes:ArrayBuffer){
  if(bytes.byteLength<32)return 'Truncated Unity animation.';
  const view=new DataView(bytes);
  const version=view.getUint32(8);
  if(version>=9&&version<=100)return engineCheck;
  const text=new TextDecoder().decode(bytes).split(/^\s*m_Events:/m,1)[0];
  if(!/^AnimationClip:\s*$/m.test(text)||!/^--- !u!74 /m.test(text))return 'Expected a Unity AnimationClip.';
  if(/^\s*m_(?:CompressedRotation|PPtr)Curves:[ \t]*(?:\r?\n[ \t]*-|\[(?!\s*\])|\{)/m.test(text)||
     /^\s*weightedMode:\s*[1-9]/m.test(text))return engineCheck;
  if(!/^\s*m_(?:Rotation|Euler|Position|Scale|Float)Curves:[ \t]*\r?\n[ \t]*-/m.test(text))
    return /^\s*m_\w+Curves:[ \t]*(?:\r?\n[ \t]*-|\[(?!\s*\])|\{)/m.test(text)?engineCheck:'No animation curves in this Unity clip.';
  type Key={time:number;value?:number[];inSlope?:number[];outSlope?:number[]};
  let current:Key|undefined,previous:Key|undefined,moves=false,curve=false;
  for(const line of text.split('\n')){
    if(/^\s*m_\w+Curves:/.test(line))curve=/^\s*m_(?:Rotation|Euler|Position|Scale|Float)Curves:/.test(line);
    if(!curve)continue;
    if(/^\s*(?:m_Curve:|- curve:)/.test(line)){previous=current=undefined;continue}
    const item=line.match(/^\s*(?:- )?(time|value|inSlope|outSlope):\s*(.*?)\s*$/);
    if(!item)continue;
    const [,key,raw]=item;
    if(key==='time'){
      const time=numeric(raw)[0];
      if(!raw||!Number.isFinite(time)||time<0||current&&time<=current.time)return 'Non-increasing Unity key times.';
      previous=current;current={time};continue;
    }
    if(!current)return engineCheck;
    const values=numeric(raw);
    if(!values.every(Number.isFinite))return 'Invalid number in a Unity curve. Verify its encoding in Unity.';
    current[key as 'value'|'inSlope'|'outSlope']=values;
    if(!previous||!current.value)continue;
    const a=previous.value,b=current.value;
    if(!a||a.length!==b.length||previous.outSlope&&previous.outSlope.length!==b.length||
        current.inSlope&&current.inSlope.length!==b.length)return engineCheck;
    const dt=current.time-previous.time;
    // Hermite tangents are derivatives. Only the slopes inside this interval
    // can contribute. Two interior samples also catch equal opposing values.
    for(let k=0;k<b.length;k++){
      const d=b[k]-a[k],out=(previous.outSlope?.[k]??0)*dt,into=(current.inSlope?.[k]??0)*dt;
      const eps=1e-6*Math.max(1,Math.abs(a[k]),Math.abs(b[k]));
      const delta=(t:number)=>d*t*t*(3-2*t)+out*t*(t-1)**2+into*t*t*(t-1);
      if(Math.abs(d)>eps||Math.abs(delta(.25))>eps||Math.abs(delta(.75))>eps)moves=true;
    }
  }
  if(!current?.value)return engineCheck;
  if(!moves)return 'No changing Unity curve values. Check the exported take.';
}

async function spriteIssue(data:ArrayBuffer){
  const image=await createImageBitmap(new Blob([data]));
  try{
    if(image.width<2||image.height<2)return 'Empty sprite dimensions.';
    const canvas=document.createElement('canvas');
    canvas.width=Math.min(512,image.width);canvas.height=Math.min(512,image.height);
    const ctx=canvas.getContext('2d');
    if(!ctx)return 'Could not inspect sprite pixels.';
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;
    if(!new Uint32Array(pixels.buffer).some((value,_,all)=>value!==all[0]))return 'Single-color or transparent sprite sheet.';
  }finally{image.close()}
}

export async function deliveryIssue(job:Job,files:Entry[],read:(path:string)=>Promise<ArrayBuffer>){
  const role=job.spec.role;
  const explicit=job.spec.scope.split(',').map(p=>p.trim().replace(/\\/g,'/')).filter(p=>role==='textures'?/\.png$/i.test(p):/\.(glb|anim)$/i.test(p));
  for(const path of explicit)if(!files.some(f=>f.path.toLowerCase()===path.toLowerCase()))return 'Missing delivery · '+path;
  if(!files.length)return 'No '+(role==='textures'?'PNG sprite sheet':'GLB model')+' in '+job.spec.scope+'.';
  // Read serially. A good first file must not hide a damaged second export.
  for(const file of files){
    const path=file.path;
    if(!file.bytes)return path+' · Empty file.';
    if(!/\.(glb|anim|png)$/i.test(path))continue;
    if(file.bytes>32*1024*1024)return path+' · Export under 32 MB for inspection.';
    try{
      const data=await read(path);
      const issue=/\.anim$/i.test(path)?unityClipIssue(data):role==='textures'?await spriteIssue(data):modelIssue(data,role);
      if(issue)return path+' · '+issue;
    }catch{return path+' · Could not open the exported file.'}
  }
}
