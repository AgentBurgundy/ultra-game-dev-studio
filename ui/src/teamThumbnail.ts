import * as THREE from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';

// Produce a small, metadata-free preview. Embedded GLB buffers only.
// A file without a usable thumbnail still contributes its digest.
export async function thumbnail(path:string,base64:string|null){
  if(!base64)return;
  try{
    const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));
    const canvas=document.createElement('canvas');
    canvas.width=192;canvas.height=128;
    if(!path.toLowerCase().endsWith('.glb')){
      const bitmap=await createImageBitmap(new Blob([bytes]));
      const scale=Math.min(canvas.width/bitmap.width,canvas.height/bitmap.height);
      const w=bitmap.width*scale,h=bitmap.height*scale;
      const ctx=canvas.getContext('2d')!;
      ctx.fillStyle='#181727';ctx.fillRect(0,0,192,128);
      ctx.drawImage(bitmap,(192-w)/2,(128-h)/2,w,h);bitmap.close();
      return canvas.toDataURL('image/jpeg',.78);
    }
    const header=new DataView(bytes.buffer);
    if(header.getUint32(0,true)!==0x46546c67||header.getUint32(4,true)!==2)return;
    const manager=new THREE.LoadingManager();
    manager.setURLModifier(url=>{
      if(url.startsWith('blob:')||/^data:(?:image\/(?:png|webp|jpeg)|application\/(?:octet-stream|gltf-buffer));base64,/i.test(url))return url;
      throw Error('External resources are disabled.');
    });
    const {scene}=await new GLTFLoader(manager).parseAsync(bytes.buffer,'');
    const render=new THREE.WebGLRenderer({canvas,antialias:true});
    try{
      const box=new THREE.Box3().setFromObject(scene),span=box.getSize(new THREE.Vector3());
      const radius=span.length()/2;
      if(!(radius>0&&Number.isFinite(radius)))return;
      const cam=new THREE.PerspectiveCamera(36,1.5,.01,100);
      cam.position.set(1.8,1.25,2.95);cam.lookAt(0,0,0);
      const group=new THREE.Group();
      group.add(scene);
      group.scale.setScalar(1/radius);
      group.position.copy(box.getCenter(new THREE.Vector3())).multiplyScalar(-1/radius);
      const stage=new THREE.Scene();
      stage.background=new THREE.Color(0x181727);
      const light=new THREE.DirectionalLight(0xffffff,2.2);light.position.set(4,5,2);
      stage.add(group,new THREE.HemisphereLight(0xf3f0ff,0x7580a1,1.75),light);
      render.render(stage,cam);
      return canvas.toDataURL('image/jpeg',.78);
    }finally{
      scene.traverse(item=>{
        const mesh=item as THREE.Mesh;
        mesh.geometry?.dispose();
        for(const m of Array.isArray(mesh.material)?mesh.material:[mesh.material]){
          if(!m)continue;
          for(const entry of Object.values(m))if(entry instanceof THREE.Texture)entry.dispose();
          m.dispose();
        }
      });
      render.dispose();render.forceContextLoss();
    }
  }catch{return}
}
