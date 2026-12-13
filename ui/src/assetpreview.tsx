import {useEffect,useRef,useState} from 'react';
import * as THREE from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js';
import {call} from './game';

type AssetProps={projectId:number;path:string;mode:'3d'|'rig'|'sprite'};
export function AssetPreview({projectId,path,mode}:AssetProps){
 const [data,setData]=useState<ArrayBuffer>();
 const [error,setError]=useState('');
 useEffect(()=>{
   let live=true;
   call<ArrayBuffer>('read_asset',{projectId,path}).then(bytes=>{if(live)setData(bytes)}).catch(e=>{if(live)setError(String(e))});
   return ()=>{live=false};
 },[projectId,path]);
 if(error)return <p className="deck-error">{error}</p>;
 if(!data)return <div className="previewloading">Loading local asset…</div>;
 return mode==='sprite'?<ImageSheet data={data}/>:<LocalModel data={data} rig={mode==='rig'}/>;
}

function ImageSheet({data}:{data:ArrayBuffer}){
 const canvas=useRef<HTMLCanvasElement>(null);
 const [cols,setCols]=useState(1),[rows,setRows]=useState(1),[fps,setFps]=useState(8);
 const [play,setPlay]=useState(true);
 const [size,setSize]=useState('');
 useEffect(()=>{
   const image=new Image(),url=URL.createObjectURL(new Blob([data]));
   let timer=0;
   image.onerror=()=>setSize('Unsupported image');
   image.onload=()=>{
     const w=image.width/cols,h=image.height/rows;
     const scale=Math.min(1,4096/w,4096/h);
     const el=canvas.current;if(!el)return;
     el.width=Math.max(1,w*scale);el.height=Math.max(1,h*scale);
     const ctx=el.getContext('2d')!;ctx.imageSmoothingEnabled=false;
     setSize(image.width+' × '+image.height+' · '+(rows*cols)+' frames');
     let n=0;
     const draw=()=>{
        ctx.clearRect(0,0,el.width,el.height);
        ctx.drawImage(image,n%cols*w,Math.floor(n/cols)*h,w,h,0,0,el.width,el.height);
        n=(n+1)%(cols*rows);
     };
     draw();if(play&&cols*rows>1)timer=window.setInterval(draw,1000/fps);
   };
   image.src=url;
   return ()=>{image.onload=null;image.onerror=null;URL.revokeObjectURL(url);clearInterval(timer)};
 },[data,cols,rows,play,fps]);
 return <div className="local-asset"><div className="game-actions">
  <strong>{size}</strong>
  {([['Columns',cols,setCols],['Rows',rows,setRows],['FPS',fps,setFps]] as const).map(([label,v,set])=><label key={label}>{label}<input type="number" min="1" max="64" value={v} onChange={e=>set(Math.max(1,Math.min(64,Math.floor(Number(e.target.value)))))}/></label>)}
  <button className="deck-btn" onClick={()=>setPlay(!play)}>{play?'Pause':'Play'}</button>
 </div><div className="sheet-view"><canvas ref={canvas}/></div></div>
}

function dispose(root:THREE.Object3D){
 const mats=new Set<THREE.Material>();
 root.traverse(o=>{
   const m=o as THREE.Mesh;
   if(m.geometry)m.geometry.dispose();
   if(m.material)for(const mat of Array.isArray(m.material)?m.material:[m.material])mats.add(mat);
   if((m as THREE.SkinnedMesh).skeleton)(m as THREE.SkinnedMesh).skeleton.dispose();
 });
 for(const mat of mats){
   for(const value of Object.values(mat))if(value instanceof THREE.Texture)value.dispose();
   mat.dispose();
 }
}
function LocalModel({data,rig}:{data:ArrayBuffer;rig:boolean}){
 const host=useRef<HTMLDivElement>(null);
 const [info,setInfo]=useState('Parsing GLB…');
 const [clips,setClips]=useState<string[]>([]);
 const [clip,setClip]=useState(0),[play,setPlay]=useState(true),[wire,setWire]=useState(false);
 const live=useRef({clip,play,wire});live.current={clip,play,wire};
 const scrub=useRef<HTMLInputElement>(null);
 const jump=useRef<number|null>(null);
 useEffect(()=>{
   const el=host.current!;
   let closed=false,cleanup=()=>{};
   const manager=new THREE.LoadingManager();
   manager.setURLModifier(url=>{
     if(url.startsWith('blob:')||url.startsWith('data:'))return url;
     throw Error('This GLB references external files. Embed its resources first.');
   });
   async function load(){
     const header=new DataView(data);
     if(header.getUint32(0,true)!==0x46546c67||header.getUint32(4,true)!==2)throw Error('Expected a GLB 2.0 file.');
     const gltf=await new GLTFLoader(manager).parseAsync(data,'');
     if(closed){dispose(gltf.scene);return;}
     const renderer=new THREE.WebGLRenderer({antialias:true});
     renderer.setPixelRatio(Math.min(devicePixelRatio,2));
     el.appendChild(renderer.domElement);
     const scene=new THREE.Scene(),asset=gltf.scene;
     scene.background=new THREE.Color(0x10111c);
     const box=new THREE.Box3().setFromObject(asset);
     const size=box.getSize(new THREE.Vector3());
     const span=Math.max(size.x,size.y,size.z);
     const group=new THREE.Group();
     group.add(asset);scene.add(group);
     group.scale.setScalar(span>0?2/span:1);
     group.position.copy(box.getCenter(new THREE.Vector3())).multiplyScalar(-group.scale.x);
     const key=new THREE.DirectionalLight(0xffffff,2.2);key.position.set(3,4,2);
     scene.add(key,new THREE.HemisphereLight(0xe1e6ff,0x867eb6,2));
     const grid=new THREE.GridHelper(8,24,0x555369,0x252740);grid.position.y=-size.y*group.scale.y/2;scene.add(grid);
     const cam=new THREE.PerspectiveCamera(40,1,.01,100);cam.position.set(2,1.1,3.3);
     const controls=new OrbitControls(cam,renderer.domElement);controls.enableDamping=true;
     const mats=new Set<THREE.MeshStandardMaterial>();
     let bones=0,tris=0,meshes=0;
     asset.traverse(o=>{
       if((o as THREE.Bone).isBone)bones++;
       const m=o as THREE.Mesh;
       if(!m.isMesh)return;
       meshes++;tris+=Math.floor((m.geometry.index?.count??m.geometry.getAttribute('position')?.count??0)/3);
       for(const mat of Array.isArray(m.material)?m.material:[m.material])mats.add(mat as THREE.MeshStandardMaterial);
     });
     if(rig&&bones){
       const helper=new THREE.SkeletonHelper(asset);
       const mat=helper.material as THREE.LineBasicMaterial;mat.depthTest=false;mat.transparent=true;helper.renderOrder=10;scene.add(helper);
     }
     setInfo(meshes+' meshes · '+tris.toLocaleString()+' triangles · '+bones+' bones · '+gltf.animations.length+' clips · '+size.toArray().map(x=>x.toFixed(2)).join(' × '));
     setClips(gltf.animations.map((c,i)=>c.name||'Clip '+(i+1)));
     const mixer=new THREE.AnimationMixer(asset);
     const resize=()=>{const w=Math.max(el.clientWidth,1),h=Math.max(el.clientHeight,1);cam.aspect=w/h;cam.updateProjectionMatrix();renderer.setSize(w,h,false)};
     const ro=new ResizeObserver(resize);ro.observe(el);resize();
     let last=performance.now(),frame=0,active=-1,action:THREE.AnimationAction|undefined;
     function draw(t:number){
       const {clip,play,wire}=live.current;
       if(clip!==active){
         mixer.stopAllAction();active=clip;
         if(gltf.animations[clip])action=mixer.clipAction(gltf.animations[clip]).play();
       }
       if(action){
         const duration=action.getClip().duration||1;
         if(jump.current!==null){action.time=jump.current*duration;jump.current=null;mixer.update(0)}
         if(play)mixer.update(Math.min(.05,(t-last)/1000));
         if(scrub.current)scrub.current.value=String(action.time/duration);
       }
       last=t;for(const m of mats)m.wireframe=wire;
       controls.update();renderer.render(scene,cam);
       el.dataset.ready='1';frame=requestAnimationFrame(draw);
     }
     frame=requestAnimationFrame(draw);
     cleanup=()=>{cancelAnimationFrame(frame);ro.disconnect();controls.dispose();mixer.stopAllAction();mixer.uncacheRoot(asset);dispose(scene);renderer.dispose();renderer.domElement.remove()};
   }
   load().catch(e=>{if(!closed)setInfo(String(e))});
   return ()=>{closed=true;cleanup()};
 },[data,rig]);
 return <div className="local-asset">
   <div className="game-actions"><strong>{info}</strong><button className="deck-btn" onClick={()=>setWire(!wire)}>{wire?'Solid':'Wireframe'}</button>
    {clips.length>0&&<><select value={clip} onChange={e=>setClip(Number(e.target.value))}>{clips.map((name,i)=><option key={i} value={i}>{name}</option>)}</select>
    <button className="deck-btn" onClick={()=>setPlay(!play)}>{play?'Pause':'Play'}</button>
    <input ref={scrub} type="range" min="0" max="1" step=".001" defaultValue={0} aria-label="Animation time" onInput={e=>{setPlay(false);jump.current=Number(e.currentTarget.value)}}/></>}
   </div>
   <div ref={host} className="model-view"/>
 </div>
}
