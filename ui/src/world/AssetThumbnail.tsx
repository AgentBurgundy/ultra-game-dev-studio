import {useEffect,useRef,useState} from 'react';
import * as T from 'three';
import {loadAsset,release} from './assets';
import type {Asset} from './kit';

const fallback='data:image/svg+xml,'+encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" fill="none" stroke="#998fb5" stroke-width="1.4" stroke-linejoin="round">'+
  '<path d="m16 5 10 5.5v11L16 27 6 21.5v-11ZM6 10.5l10 5.6 10-5.6M16 16v11"/></svg>');

// Palette and kit can show the same file. Keep only the PNG, never a parsed model.
const images=new WeakMap<Blob,string>();
const queue=new Map<Blob,Set<(url:string)=>void>>();
const cells=new Map<Element,(visible:boolean)=>void>();
let observer:IntersectionObserver|undefined;
let renderer:T.WebGLRenderer|undefined;
let running=false,unavailable=false;

function renderPreview(model:T.Object3D){
  const scene=new T.Scene(),pivot=new T.Group();
  pivot.add(model);
  pivot.rotation.set(.48,-.58,0);
  scene.add(pivot);
  // Measure the silhouette in camera space so even thin or off-centre pieces fill the cell.
  pivot.updateMatrixWorld(true);
  const bounds=new T.Box3().setFromObject(pivot,true);
  const center=bounds.getCenter(new T.Vector3()),size=bounds.getSize(new T.Vector3());
  const radius=Math.max(size.x,size.y)*.55;
  if(!(radius>0&&Number.isFinite(radius)))return fallback;
  const camera=new T.OrthographicCamera(-radius,radius,radius,-radius,0,size.z+radius*2);
  camera.position.set(center.x,center.y,bounds.max.z+radius);
  const key=new T.DirectionalLight(0xfff0d7,3.25),rim=new T.DirectionalLight(0xc9e4ff,2.1);
  key.position.set(-3,5,4);
  rim.position.set(3,2,-3);
  scene.add(new T.HemisphereLight(0xf5f8ff,0xc4adcd,2.3),key,rim);
  if(!renderer){
    const canvas=document.createElement('canvas');
    const context=canvas.getContext('webgl2',{alpha:true,antialias:true});
    if(!context){unavailable=true;return fallback}
    renderer=new T.WebGLRenderer({canvas,context,alpha:true});
    renderer.setSize(160,160,false);
  }
  renderer.render(scene,camera);
  return renderer.domElement.toDataURL('image/png');
}

// Decode at most one GLB at a time and yield to the main viewport between captures.
async function drain(){
  if(running||unavailable)return;
  running=true;
  while(queue.size&&!unavailable){
    await new Promise(requestAnimationFrame);
    const next=queue.entries().next();
    if(next.done)break;
    const [file,listeners]=next.value;
    let url=fallback;
    try{
      const {model}=await loadAsset(file);
      try{
        if(!listeners.size)continue;
        url=renderPreview(model.scene);
      }finally{release(model)}
    }catch{/* A broken asset should leave its cell usable. */}
    if(!listeners.size)continue;
    queue.delete(file);
    images.set(file,url);
    listeners.forEach(show=>show(url));
  }
  running=false;
}

export default function AssetThumbnail({asset:{file}}:{asset:Asset}){
  const ref=useRef<HTMLImageElement>(null);
  const [image,setImage]=useState<{file:Blob;url:string}>();
  useEffect(()=>{
    const cell=ref.current!;
    if(images.has(file)||typeof WebGL2RenderingContext==='undefined')return;
    const show=(url:string)=>setImage({file,url});
    function visibility(visible:boolean){
      const listeners=queue.get(file);
      if(!visible){
        if(listeners?.delete(show)&&!listeners.size)queue.delete(file);
        return;
      }
      const cached=images.get(file);
      if(cached){show(cached);return}
      if(unavailable)return;
      if(listeners)listeners.add(show);
      else queue.set(file,new Set([show]));
      void drain();
    }
    cells.set(cell,visibility);
    if(typeof IntersectionObserver==='undefined')visibility(true);
    else{
      observer??=new IntersectionObserver(entries=>{
        for(const entry of entries)cells.get(entry.target)?.(entry.isIntersecting);
      });
      observer.observe(cell);
    }
    return ()=>{
      visibility(false);
      observer?.unobserve(cell);
      cells.delete(cell);
      if(!cells.size){
        observer?.disconnect();observer=undefined;
        renderer?.dispose();renderer?.forceContextLoss();renderer=undefined;
        unavailable=false;
      }
    };
  },[file]);
  const src=image?.file===file?image.url:images.get(file)??fallback;
  return <img ref={ref} className="uw-thumb" alt="" draggable={false} src={src}/>;
}
