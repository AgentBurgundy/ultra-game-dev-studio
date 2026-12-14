import {modelIssue} from './modelQuality.ts';
import type {Entry} from './game';
import type {Job} from './specialists';

// Inspect Unity text clips independently of the game project. For serialized
// binaries only recognize the envelope. Playback still needs an engine test.
export function unityClipIssue(bytes:ArrayBuffer){
  if(bytes.byteLength<32)return 'Truncated Unity animation.';
  const view=new DataView(bytes);
  const version=view.getUint32(8);
  if(version>=9&&version<=100){
    const size=version>=22&&bytes.byteLength>=48?Number(view.getBigUint64(24)):view.getUint32(4);
    if(size===bytes.byteLength)return;
  }
  const text=new TextDecoder().decode(bytes).split(/^\s*m_Events:/m,1)[0];
  if(!/^AnimationClip:\s*$/m.test(text)||!/^--- !u!74 /m.test(text))return 'Expected a Unity AnimationClip.';
  if(!/^\s*m_(?:Rotation|CompressedRotation|Euler|Position|Scale|Float|PPtr)Curves:[ \t]*\r?\n[ \t]*-/m.test(text))
    return 'No animation curves in this Unity clip.';
  if(/^\s*(?:time|value|inSlope|outSlope):[^\n]*[ :](?:[+-]?\.?(?:nan|inf(?:inity)?))\b/im.test(text))
    return 'Invalid number in a Unity curve.';
  if(/^\s*m_CompressedRotationCurves:[ \t]*\r?\n[ \t]*-/m.test(text))return;
  let previous=-1,first='',moves=false,haveKey=false;
  for(const line of text.split('\n')){
    if(/^\s*(?:m_Curve:|- curve:)/.test(line)){previous=-1;first='';haveKey=false}
    const item=line.match(/^\s*(?:- )?(time|value|inSlope|outSlope):\s*(.+?)\s*$/);
    if(!item)continue;
    const [,key,value]=item;
    if(key==='time'){
      const at=Number(value);
      if(!Number.isFinite(at)||at<0||at<=previous)return 'Non-increasing Unity key times.';
      previous=at;haveKey=true;
    }else if(haveKey&&key==='value'){
      if(first&&first!==value)moves=true;
      first=value;
    }else if(haveKey&&/Slope$/.test(key)&&/[1-9]/.test(value))moves=true;
  }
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
