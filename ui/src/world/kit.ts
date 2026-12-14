export type Vec = [number,number,number];
export type Socket = {name:string; at:Vec; facing:Vec};
export type Clip = {name:string; duration:number; loop:boolean; speed:number; yaw:number; events:{name:string;time:number}[];frames:number[]};
export type Piece = {
  id:string;slot:string;layer:string;width:number;height:number;depth:number;origin:string;walkable:boolean;
  sockets:Socket[];attach:string[];open:string[];skeleton:string;libraries:string[];clips:Clip[];
  meta:Record<string,unknown>;
};
export type Asset = {piece:Piece; file:Blob; source:string};
export const safeId=(s:string)=>/^[a-z0-9][a-z0-9_-]{0,95}$/i.test(s)&&!/^(con|prn|aux|nul|com[0-9]|lpt[0-9]|prototype|constructor)$/i.test(s);
const list=(a:unknown)=>Array.isArray(a)?a.filter((s):s is string=>typeof s==='string'&&s.length<=128).slice(0,128):[];
const num=(n:unknown,f=0)=>typeof n==='number'&&isFinite(n)?n:f;
const size=(n:unknown,f=1)=>Math.min(512,Math.max(.01,num(n,f)));
const vector=(v:any,f:Vec):Vec=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite)?v as Vec:f;
const tag=(s:any)=>typeof s==='string'?s.slice(0,160):'';
export function piece(id:string,m:any={}):Piece {
  if(!safeId(id)||!m||typeof m!=='object'||Array.isArray(m))throw Error('Invalid kit entry '+id.slice(0,100));
  const clips:Clip[]=[];
  if(m.clips&&!Array.isArray(m.clips))for(const [name,c] of Object.entries<any>(m.clips)){
    const duration=num(c?.dur??c?.duration);
    if(!(duration>0&&duration<=3600))continue;
    const events=Object.entries(c.beats??{}).filter(([,t])=>num(t,-1)>=0&&num(t)<=duration)
      .map(([name,t])=>({name,time:num(t)})).sort((a,b)=>a.time-b.time);
    clips.push({name,duration,loop:c.loop===true,speed:Math.max(0,num(c.speed)),yaw:num(c.root_motion?.yaw),events,
      frames:Array.isArray(c.frames)?c.frames.filter((t:any)=>num(t,-1)>=0&&num(t)<=duration):[]});
  }
  const ground=m.slot==='ground_tile';
  const sockets:Socket[]=[];
  for(const s of [...(Array.isArray(m.decor)?m.decor:[]),...(Array.isArray(m.sockets)?m.sockets:[])]){
    if(tag(s?.name))sockets.push({name:tag(s.name),at:vector(s.at,[0,0,0]),facing:vector(s.facing,[0,0,1])});
  }
  return {id,slot:tag(m.slot)||'prop_ground',layer:tag(m.layer)||'ground',origin:tag(m.origin)||'bottom centre',
    width:size(m.footprint?.[0]??m.size?.[0]),depth:size(m.footprint?.[1]??m.depth??(ground?m.size?.[1]:undefined)),
    height:size(m.height??(ground?m.thickness:m.size?.[1])),walkable:m.walkable===true,
    sockets,attach:list(m.attach),open:list(m.open),skeleton:tag(m.skeleton),libraries:list(m.clips),clips,meta:m};
}

// Parse the envelope before any loader sees it. World kits are self-contained, offline GLBs.
export function glbInfo(bytes:ArrayBuffer){
  if(bytes.byteLength<24||bytes.byteLength>32*1024*1024)throw Error('Expected a self-contained GLB up to 32 MB.');
  const v=new DataView(bytes),len=v.getUint32(12,true);
  if(v.getUint32(0,true)!==0x46546c67||v.getUint32(4,true)!==2||v.getUint32(8,true)!==bytes.byteLength||
    v.getUint32(16,true)!==0x4e4f534a||len>bytes.byteLength-20||len>8*1024*1024)throw Error('Invalid GLB 2.0 header.');
  const j=JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,20,len)));
  if(j?.asset?.version!=='2.0'||!Array.isArray(j.nodes)||j.nodes.length>30000||
    [...j.buffers??[],...j.images??[]].some((x:any)=>x.uri!=null))throw Error('Use a GLB 2.0 with embedded buffers and textures only.');
  const names=(indices:number[])=>indices.map(i=>String(j.nodes[i]?.name??'')).filter(Boolean);
  const bones=[...new Set<string>((j.skins??[]).flatMap((s:any)=>names(s.joints)))];
  const nodes=new Set<string>(names(j.nodes.map((_:any,i:number)=>i)));
  const tracks=(j.animations??[]).map((a:any,i:number)=>{
    const inputs=a.samplers.map((s:any)=>j.accessors?.[s.input]);
    return {name:a.name||'animation_'+i,targets:names(a.channels.map((c:any)=>c.target?.node)),
      duration:Math.max(0,...inputs.map((x:any)=>num(x?.max?.[0]))),keys:Math.max(0,...inputs.map((x:any)=>num(x?.count)))};
  }) as {name:string;targets:string[];duration:number;keys:number}[];
  const tris=(j.meshes??[]).reduce((n:number,m:any)=>n+m.primitives.reduce((t:number,p:any)=>
    t+Math.floor(num(j.accessors?.[p.indices??p.attributes?.POSITION]?.count)/3),0),0);
  return {nodes,bones,tracks,tris};
}
export type Info=ReturnType<typeof glbInfo>;
export function inspectMotion(target:Piece,rig:Info,lib:Piece,info:Info){
  const warnings:string[]=[];
  if(target.skeleton&&lib.skeleton&&target.skeleton!==lib.skeleton)warnings.push('Different skeleton families');
  if(!rig.bones.length)warnings.push('No skin joints on target');
  const missing=[...new Set(info.tracks.flatMap(t=>t.targets).filter(b=>!rig.nodes.has(b)))];
  if(missing.length)warnings.push('Missing targets · '+missing.slice(0,8).join(', '));
  const clips=info.tracks.map(t=>{
    const c=lib.clips.find(c=>c.name===t.name);
    if(t.keys<2)warnings.push(t.name+' has fewer than two keys');
    if(c&&t.duration&&Math.abs(c.duration-t.duration)>.05)warnings.push(t.name+' timing differs from the clip');
    return c??{name:t.name,duration:t.duration,loop:false,speed:0,yaw:0,events:[],frames:[]};
  });
  for(const c of lib.clips)if(!clips.some(t=>t.name===c.name))warnings.push('Missing clip · '+c.name);
  return {clips,warnings,missing};
}
export function playback(c:Clip,speed:number){
  const rate=c.speed>0?Math.max(0,speed)/c.speed:1;
  return {rate,seconds:rate?c.duration/rate:null,events:rate?c.events.map(e=>({...e,time:e.time/rate})):[]};
}

export async function readKit(files:{path:string;file:Blob}[]){
  const assets:Asset[]=[],issues:string[]=[];
  const byPath=new Map(files.map(f=>[f.path,f.file]));
  const ids=new Set<string>();
  const manifests=files.filter(f=>/(^|\/)kit\.json$/i.test(f.path));
  if(!manifests.length)throw Error('Choose a folder containing kit.json and GLB files.');
  let total=0;
  for(const {path,file} of manifests){
    if(file.size>12*1024*1024)throw Error('Kit manifest exceeds 12 MB.');
    const data=JSON.parse(await file.text()),base=path.slice(0,-8);
    if(!data.pieces||typeof data.pieces!=='object')throw Error('Missing pieces in '+path);
    for(const [id,m] of Object.entries<any>(data.pieces)){
      const name=m?.file??id+'.glb';
      const blob=typeof name==='string'&&/^[\w-]+(\/[\w-]+)*\.glb$/i.test(name)?byPath.get(base+name):null;
      if(!blob||!safeId(id)||ids.has(id.toLowerCase())||blob.size>32*1024*1024){
        issues.push(id+' · missing, duplicate, unsafe or oversized');continue;
      }
      if(assets.length>=4096||(total+=blob.size)>1024*1024*1024)throw Error('Import a smaller family (up to 1 GB and 4096 pieces).');
      try{
        glbInfo(await blob.arrayBuffer());
        assets.push({piece:piece(id,m),file:blob,source:base||'Local kit'});ids.add(id.toLowerCase());
      }catch(e){issues.push(id+' · '+String(e))}
    }
  }
  return {assets,issues};
}
