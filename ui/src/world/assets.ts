import * as T from 'three';
import {GLTFLoader,type GLTF} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {glbInfo,piece,type Asset} from './kit.ts';
import type {Box} from './layout.ts';

export async function bundledAsset(id:string,meta:{file:string},source:string,base:string,signal?:AbortSignal):Promise<Asset>{
  const res=await fetch('/'+base+meta.file,{signal});
  if(!res.ok)throw Error('Missing starter model '+id);
  return {piece:piece(id,meta),source,file:await res.blob()};
}

export async function starter(){
  const response=await fetch('/world-kit/kit.json');
  if(!response.ok)throw Error('The built-in kit could not be opened.');
  const data=await response.json();
  return Promise.all(Object.entries<any>(data.pieces).map(([id,m])=>bundledAsset(id,m,'World Kit · CC0','world-kit/')));
}

export async function library(project:number,changes?:Asset[],remove?:string){
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{
    const request=indexedDB.open('UltraWorlds',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('assets');
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
  try{
    return await new Promise<Asset[]>((resolve,reject)=>{
      const tx=db.transaction('assets',changes||remove?'readwrite':'readonly'),store=tx.objectStore('assets'),prefix=project+'/';
      if(remove)store.delete(prefix+remove);
      for(const asset of changes??[])store.put(asset,prefix+asset.piece.id);
      const result=store.getAll(IDBKeyRange.bound(prefix,prefix+'\uffff'));
      tx.oncomplete=()=>resolve(result.result);
      tx.onabort=()=>reject(tx.error??Error('Kit storage is unavailable.'));
    });
  }finally{db.close()}
}

export async function loadAsset(file:Blob){
  const bytes=await file.arrayBuffer();
  const info=glbInfo(bytes);
  const manager=new T.LoadingManager();
  manager.setURLModifier(url=>{
    if(!url.startsWith('blob:'))throw Error('External textures are disabled.');
    return url;
  });
  const model=await new GLTFLoader(manager).parseAsync(bytes,'');
  return {model,info};
}
export function release(g:GLTF){
  g.scene.traverse(node=>{
    if(!(node instanceof T.Mesh))return;
    node.geometry.dispose();
    for(const m of [node.material].flat()){
      for(const t of Object.values(m))if(t instanceof T.Texture){t.dispose();t.image?.close?.()}
      m.dispose();
    }
    if(node instanceof T.SkinnedMesh)node.skeleton.dispose();
  });
}

const round=(n:number)=>Math.round(n*100000)/100000;
function atlas(m:T.MeshStandardMaterial){
  const img=m.map?.image as HTMLImageElement|ImageBitmap|undefined;
  if(!img?.width||!img?.height)return;
  const canvas=document.createElement('canvas'),scale=Math.min(1,1024/Math.max(img.width,img.height));
  canvas.width=Math.max(1,Math.floor(img.width*scale));canvas.height=Math.max(1,Math.floor(img.height*scale));
  const ctx=canvas.getContext('2d')!;
  ctx.drawImage(img,0,0,canvas.width,canvas.height);
  const data=ctx.getImageData(0,0,canvas.width,canvas.height).data;
  return {png:canvas.toDataURL('image/png').split(',')[1],sample:(u:number,v:number)=>{
    const idx=4*(Math.floor((u-Math.floor(u))*canvas.width)+canvas.width*Math.floor((v-Math.floor(v))*canvas.height));
    return new T.Color().setRGB(data[idx]/255,data[idx+1]/255,data[idx+2]/255,T.SRGBColorSpace);
  }};
}
type Surface={positions:number[];normals:number[];uv:number[];triangles:number[];color:string;png:string};
// Bake transformed primitives once per template, never once per instance.
// Roblox uses a coarse, coloured surface approximation until a matching Model is available.
export function bake(scene:T.Object3D,engine:string){
  const meshes:Surface[]=[],boxes:Box[]=[];
  scene.updateMatrixWorld(true);
  const b=new T.Box3().setFromObject(scene),size=b.getSize(new T.Vector3());
  const dx=Math.max(.06,size.x/4),dy=Math.max(.06,size.y/6),dz=Math.max(.06,size.z/4);
  const cells=new Map<string,{i:number;j:number;k:number;color:T.Color;count:number}>();
  let total=0;
  scene.traverse(obj=>{
    if(!(obj instanceof T.Mesh))return;
    const g=obj.geometry as T.BufferGeometry,mat=[obj.material].flat()[0] as T.MeshStandardMaterial;
    const tex=atlas(mat),color=mat.color??new T.Color(1,1,1);
    const pos=g.attributes.position,normal=g.attributes.normal,uv=g.attributes.uv;
    if(!pos)return;
    if((total+=pos.count)>500000)throw Error('Reduce the model to 500,000 vertices before baking.');
    const surface:Surface={positions:[],normals:[],uv:[],triangles:[],color:'#'+color.getHexString(),png:tex?.png??''};
    const nmat=new T.Matrix3().getNormalMatrix(obj.matrixWorld);
    const vertex=(i:number)=>new T.Vector3().fromBufferAttribute(pos,i).applyMatrix4(obj.matrixWorld);
    if(engine==='Unity'){
      for(let i=0;i<pos.count;i++){
        const v=vertex(i),n=normal?new T.Vector3().fromBufferAttribute(normal,i).applyNormalMatrix(nmat):new T.Vector3();
        surface.positions.push(round(v.x),round(v.y),round(-v.z));
        if(normal)surface.normals.push(round(n.x),round(n.y),round(-n.z));
        surface.uv.push(round(uv?.getX(i)??0),round(1-(uv?.getY(i)??0)));
      }
    }
    const index=(i:number)=>g.index?.getX(i)??i;
    for(let i=0;i+2<(g.index?.count??pos.count);i+=3){
      const a=index(i),q=index(i+1),c=index(i+2);
      if(engine==='Unity'){
        surface.triangles.push(a,...(obj.matrixWorld.determinant()<0?[q,c]:[c,q]));
        continue;
      }
      const p=vertex(a),u=vertex(q).sub(p),v=vertex(c).sub(p);
      const steps=Math.min(12,Math.ceil(Math.max(u.length(),v.length())/Math.min(dx,dy,dz)));
      for(let t=0;t<=steps;t++)for(let s=0;s<=steps-t;s++){
        const tu=t/(steps||1),tv=s/(steps||1);
        const pt=p.clone().addScaledVector(u,tu).addScaledVector(v,tv).sub(b.min);
        const x=Math.min(3,Math.floor(pt.x/dx)),y=Math.min(5,Math.floor(pt.y/dy)),z=Math.min(3,Math.floor(pt.z/dz));
        const key=[x,y,z].join(',');
        const cell=cells.get(key)??{i:x,j:y,k:z,color:new T.Color(0,0,0),count:0};
        const coord=(d:number)=>uv.getComponent(a,d)*(1-tu-tv)+uv.getComponent(q,d)*tu+uv.getComponent(c,d)*tv;
        const sample=tex&&uv?tex.sample(coord(0),coord(1)).multiply(color):color;
        cell.color.add(sample);cell.count++;cells.set(key,cell);
      }
    }
    if(engine==='Unity')meshes.push(surface);
  });
  for(const cell of cells.values())boxes.push({x:round(b.min.x+(cell.i+.5)*dx),y:round(b.min.y+(cell.j+.5)*dy),z:round(b.min.z+(cell.k+.5)*dz),
    w:round(dx),h:round(dy),d:round(dz),color:'#'+cell.color.multiplyScalar(1/cell.count).getHexString(),glow:false});
  return {meshes,boxes};
}
