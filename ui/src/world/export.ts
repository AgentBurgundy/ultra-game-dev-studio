import {call} from '../game';
import {audit,type World} from './layout';
import {bake,loadAsset,release} from './assets';
import type {Asset} from './kit';

function encode(file:Blob){
  return new Promise<string>((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(String(reader.result).split(',')[1]);
    reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(file);
  });
}
export async function exportWorld(projectId:number,engine:string,world:World,kit:Map<string,Asset>,extras:string[],progress:(s:string)=>void){
  const assets=[],models:Record<string,string>={},tris:Record<string,number>={};
  const ids=new Set([...world.items.map(p=>p.id).filter(Boolean),...extras]);
  for(const id of ids)for(const gear of world.settings.loadouts?.[id]??[])ids.add(gear);
  for(const id of ids)for(const ref of kit.get(id)?.piece.libraries??[])if(kit.has(ref))ids.add(ref);
  let total=0;
  for(const id of ids){
    const asset=kit.get(id);
    if(!asset)throw Error('Missing model · '+id);
    total+=asset.file.size;
  }
  if(total>96*1024*1024||ids.size>512)throw Error('Reduce the selection to 512 assets and 96 MB.');
  for(const id of ids){
    const asset=kit.get(id)!;
    progress('Packing '+id+' · '+(assets.length+1)+' / '+ids.size);
    const parsed=await loadAsset(asset.file);
    try{
      tris[id]=parsed.info.tris;
      const baked=engine==='three.js'||engine==='Unreal'?{meshes:[],boxes:[]}:bake(parsed.model.scene,engine);
      const clips=[...asset.piece.clips];
      for(const animation of parsed.model.animations)if(!clips.some(c=>c.name===animation.name))
        clips.push({name:animation.name,duration:animation.duration,loop:false,speed:0,yaw:0,events:[],frames:[]});
      assets.push({...asset.piece,clips,gear:world.settings.loadouts?.[id]??[],source:asset.source,bones:parsed.info.bones,...baked});
      models[id]=await encode(asset.file);
    }finally{release(parsed.model)}
  }
  const report=audit(world,tris);
  const manifest=JSON.stringify({...world,engine,assets,report});
  if(new Blob([manifest]).size>48*1024*1024)throw Error('Baked layout exceeds 48 MB. Reduce model detail or split this level.');
  progress('Saving to the game folder…');
  return call<string>('export_world',{projectId,engine,world:manifest,models});
}
