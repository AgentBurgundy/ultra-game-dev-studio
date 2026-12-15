import type {SkinnedMesh} from 'three';

export function oppositeJoint(names:string[],index:number){
  const label=names[index];
  if(!label)return -1;
  const mirror=label.replace(/left|right|(?:^|[._ -])[lr](?=$|[._ -])/i,token=>{
    const lower=token.toLowerCase();
    return lower==='left'?'right':lower==='right'?'left':lower.slice(0,-1)+(lower.endsWith('l')?'r':'l');
  }).toLowerCase();
  if(mirror===label.toLowerCase())return -1;
  const matches=names.map((name,i)=>name.toLowerCase()===mirror?i:-1).filter(i=>i!==-1);
  return matches.length===1?matches[0]:-1;
}

export function influences(mesh:SkinnedMesh,vertex:number){
  const ids=mesh.geometry.getAttribute('skinIndex'),weights=mesh.geometry.getAttribute('skinWeight');
  const result=new Map<number,number>();
  if(!Number.isInteger(vertex)||vertex<0||vertex>=ids.count)return result;
  for(let i=0;i<4;i++){
    const joint=ids.getComponent(vertex,i),weight=weights.getComponent(vertex,i);
    if(weight>0)result.set(joint,(result.get(joint)??0)+weight);
  }
  return result;
}
