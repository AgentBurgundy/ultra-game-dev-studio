import {useEffect,useRef,useState} from 'react';
import * as THREE from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js';
import {call} from './game';
import {SpriteAtlas} from './SpriteAtlas';
import {WeightInspector,type RigView} from './WeightInspector';
import {proposeMotion,type Projection} from './retarget';
import {modelIssue} from './modelQuality';

type AssetProps={projectId:number;path:string;mode:'3d'|'rig'|'sprite'};
export function AssetPreview({projectId,path,mode}:AssetProps){
 const [data,setData]=useState<ArrayBuffer>();
 const [error,setError]=useState('');
 useEffect(()=>{
   let live=true;
   setData(undefined);setError('');
   call<ArrayBuffer>('read_asset',{projectId,path}).then(bytes=>{if(live)setData(bytes)}).catch(e=>{if(live)setError(String(e))});
   return ()=>{live=false};
 },[projectId,path]);
 if(error)return <p className="deck-error">{error}</p>;
 if(!data)return <div className="previewloading">Loading local asset…</div>;
 return mode==='sprite'?<SpriteAtlas key={path} projectId={projectId} path={path} data={data}/>:<LocalModel data={data} rig={mode==='rig'}/>;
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
export function LocalModel({data,rig,clipName,projection,matchingClips}:{data:ArrayBuffer;rig:boolean;clipName?:string;projection?:Projection;matchingClips?:ArrayBuffer}){
 const host=useRef<HTMLDivElement>(null);
 const [rigView,setRigView]=useState<RigView>();
 const [info,setInfo]=useState('Parsing GLB…');
 const [clips,setClips]=useState<{name:string;duration:number}[]>([]);
 const [selected,setClip]=useState(0),[play,setPlay]=useState(true),[wire,setWire]=useState(false);
 const [bonesOn,setBones]=useState(false);
 const library=clipName!==undefined;
 const clip=library?clips.findIndex(c=>c.name===clipName):selected;
 const [speed,setSpeed]=useState(1),[shade,setShade]=useState('Studio');
 const [gridOn,setGrid]=useState(true),[rotate,setRotate]=useState(false);
 const view=useRef(''),clock=useRef<HTMLOutputElement>(null);
 const live=useRef({clip,play,wire,speed,shade,gridOn,rotate,rig});
 live.current={clip,play,wire,speed,shade,gridOn,rotate,rig:library?bonesOn:rig};
 const scrub=useRef<HTMLInputElement>(null);
 const jump=useRef<number|null>(null);
 const previewClip=projection?clipName:undefined;
 useEffect(()=>{
   const el=host.current!;
   setRigView(undefined);setInfo('Parsing GLB…');setClips([]);
   delete el.dataset.ready;delete el.dataset.clip;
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
     cleanup=()=>dispose(gltf.scene);
     let result;
     // World Kit stores the matching humanoid tracks separately. Their
     // target names already match the bundled character's skeleton.
     if(matchingClips){
       const source=await new GLTFLoader(manager).parseAsync(matchingClips,'');
       dispose(source.scene);
       if(closed)return;
       gltf.animations=source.animations;
     }else if(projection){
       const source=await new GLTFLoader(manager).parseAsync(projection.source,'');
       try{
         if(closed)return;
         const take=source.animations.find(c=>c.name===previewClip);
         if(!take)throw Error('This clip is missing from the pack.');
         result=proposeMotion(source.scene,gltf.scene,take,projection.path,projection.root);
         gltf.animations=[result.clip];
       }finally{dispose(source.scene)}
     }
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
     const fill=new THREE.HemisphereLight(0xe1e6ff,0x867eb6,2);
     const silhouette=new THREE.MeshBasicMaterial({color:0x181628,side:THREE.DoubleSide});
     const bg=scene.background;
     scene.add(key,fill);
     const grid=new THREE.GridHelper(8,24,0x555369,0x252740);grid.position.y=-size.y*group.scale.y/2;scene.add(grid);
     const cam=new THREE.PerspectiveCamera(40,1,.01,100);cam.position.set(2,1.1,3.3);
     if(rig&&!library){
       const multiple=gltf.parser.json.meshes?.some((m:any)=>m.primitives.some((p:any)=>p.attributes.JOINTS_1!=null));
       const unsupported=multiple?'More than four weights per vertex.':modelIssue(data,'rigging');
       setRigView({asset,cam,canvas:renderer.domElement,unsupported});
     }
     const controls=new OrbitControls(cam,renderer.domElement);controls.enableDamping=true;
     const mats=new Set<THREE.MeshStandardMaterial>();
     const joints:THREE.Object3D[]=[];
     let tris=0,meshes=0;
     asset.traverse(o=>{
       if((o as THREE.Bone).isBone)joints.push(o);
       const m=o as THREE.Mesh;
       if(!m.isMesh)return;
       meshes++;tris+=Math.floor((m.geometry.index?.count??m.geometry.getAttribute('position')?.count??0)/3);
       for(const mat of Array.isArray(m.material)?m.material:[m.material])mats.add(mat as THREE.MeshStandardMaterial);
     });
     const bones=joints.length;
     const helper=bones?new THREE.SkeletonHelper(asset):null;
     if(helper){
       const mat=helper.material as THREE.LineBasicMaterial;mat.depthTest=false;mat.transparent=true;helper.renderOrder=10;scene.add(helper);
     }
     setInfo(meshes+' meshes · '+tris.toLocaleString()+' triangles · '+mats.size+' materials · '+bones+' bones · '+gltf.animations.length+' clips · '+size.toArray().map(x=>x.toFixed(2)).join(' × '));
     setClips(gltf.animations.map((c,i)=>({name:c.name||'Clip '+(i+1),duration:c.duration})));
     const mixer=new THREE.AnimationMixer(asset);
     const resize=()=>{const w=Math.max(el.clientWidth,1),h=Math.max(el.clientHeight,1);cam.aspect=w/h;cam.updateProjectionMatrix();renderer.setSize(w,h,false)};
     const ro=new ResizeObserver(resize);ro.observe(el);resize();
     // The rest pose does not include travel. Fit a single steady camera to
     // the whole motion, including forward rolls, dashes and changes in height.
     function frameMotion(anim:THREE.AnimationAction){
       const bounds=new THREE.Box3(),point=new THREE.Vector3();
       for(let i=0;i<=16;i++){
         anim.time=anim.getClip().duration*Math.min(i/16,.9999);
         mixer.update(0);
         group.updateMatrixWorld(true);
         for(const joint of joints)bounds.expandByPoint(point.setFromMatrixPosition(joint.matrixWorld));
       }
       const {center,radius}=bounds.getBoundingSphere(new THREE.Sphere());
       const distance=Math.max(4,(radius+.15)/Math.sin(THREE.MathUtils.degToRad(cam.fov/2)));
       cam.position.sub(controls.target).setLength(distance).add(center);
       controls.target.copy(center);
       grid.position.set(center.x,grid.position.y,center.z);
     }
     let last=performance.now(),frame=0,active=-1,action:THREE.AnimationAction|undefined;
     function draw(t:number){
       const {clip,play,wire,speed,shade,gridOn,rotate,rig}=live.current;
       if(view.current){
         controls.reset();
         const angle=view.current;view.current='';
         if(angle==='Front')cam.position.set(0,0,3.8);
         if(angle==='Side')cam.position.set(3.8,0,0);
         if(angle==='Back')cam.position.set(0,0,-3.8);
       }
       const flat=shade==='Silhouette';
       scene.overrideMaterial=flat?silhouette:null;
       bg.setHex(flat?0xeae7ff:0x10111c);
       key.intensity=shade==='Dusk'?.55:2.2;
       fill.intensity=shade==='Dusk'?.45:2;
       if(helper)helper.visible=rig&&!flat;
       grid.visible=gridOn&&!flat;
       controls.autoRotate=rotate;
       if(clip!==active){
         mixer.stopAllAction();active=clip;
         action=gltf.animations[clip]?mixer.clipAction(gltf.animations[clip]).play():undefined;
         if(library&&action&&bones)frameMotion(action);
         jump.current=0;
         el.dataset.clip=action?.getClip().name??'';
       }
       if(action){
         const duration=action.getClip().duration||1;
         if(jump.current!==null){action.time=Math.min(jump.current*duration,Math.max(0,duration-1e-6));jump.current=null;mixer.update(0)}
         if(play)mixer.update(Math.min(.05,(t-last)/1000)*speed);
         if(clock.current)clock.current.value=action.time.toFixed(2)+' / '+duration.toFixed(2)+' s';
         if(scrub.current)scrub.current.value=String(action.time/duration);
       }
       last=t;for(const m of mats)m.wireframe=wire;
       controls.update();renderer.render(scene,cam);
       el.dataset.ready='1';frame=requestAnimationFrame(draw);
     }
     frame=requestAnimationFrame(draw);
     cleanup=()=>{cancelAnimationFrame(frame);ro.disconnect();controls.dispose();mixer.stopAllAction();mixer.uncacheRoot(asset);dispose(scene);silhouette.dispose();renderer.dispose();renderer.forceContextLoss();renderer.domElement.remove()};
     if(result)projection!.ready(result.proposal);
   }
   load().catch(e=>{
     if(closed)return;
     cleanup();cleanup=()=>{};setRigView(undefined);setInfo(String(e));
   });
   return ()=>{closed=true;cleanup()};
 },[data,library,rig,projection?.source,projection?.root,projection?.path,previewClip,matchingClips]);
 function step(direction:number){
   setPlay(false);
   jump.current=Math.min(1,Math.max(0,(jump.current??Number(scrub.current?.value||0))+direction/(30*(clips[clip]?.duration||1))));
 }
 return <div className="local-asset">
   <div className="game-actions">
    {library&&clip<0&&<strong role="status">{clips.length?'This clip is missing from the pack.':info}</strong>}
    {library&&clip>=0&&<button className="deck-btn" aria-pressed={bonesOn} onClick={()=>setBones(!bonesOn)}>Skeleton</button>}
    {!library&&<>
    <strong>{info}</strong>
    <select aria-label="Model lighting" value={shade} onChange={e=>setShade(e.target.value)}>{['Studio','Dusk','Silhouette'].map(s=><option key={s}>{s}</option>)}</select>
    <button className="deck-btn" disabled={shade==='Silhouette'} onClick={()=>setWire(!wire)}>{wire?'Solid':'Wireframe'}</button>
    <button className="deck-btn" aria-pressed={rotate} onClick={()=>setRotate(!rotate)}>{rotate?'Stop spin':'Turntable'}</button>
    <button className="deck-btn" aria-pressed={gridOn} disabled={shade==='Silhouette'} onClick={()=>setGrid(!gridOn)}>{gridOn?'Hide grid':'Show grid'}</button>
    {['Front','Side','Back','Reset view'].map(v=><button key={v} className="deck-btn" onClick={()=>{setRotate(false);view.current=v}}>{v}</button>)}
    {clips.length>0&&<select aria-label="Animation clip" value={clip} onChange={e=>setClip(Number(e.target.value))}>{clips.map(({name,duration},i)=><option key={i} value={i}>{name} · {duration.toFixed(2)} s</option>)}</select>}
    </>}
    {clips[clip]&&<>
    <select aria-label="Playback speed" value={speed} onChange={e=>setSpeed(Number(e.target.value))}>{[.1,.25,.5,1,1.5,2].map(v=><option key={v} value={v}>{v}×</option>)}</select>
    <button className="deck-btn" onClick={()=>setPlay(!play)}>{play?'Pause':'Play'}</button>
    <button className="deck-btn" onClick={()=>{jump.current=0}}>Restart</button>
    {!library&&<><button className="deck-btn" aria-label="Back one thirtieth of a second" onClick={()=>step(-1)}>−1/30 s</button>
    <button className="deck-btn" aria-label="Advance one thirtieth of a second" onClick={()=>step(1)}>+1/30 s</button></>}
    <output ref={clock} aria-live="off"/>
    <input ref={scrub} type="range" min="0" max="1" step=".001" defaultValue={0} aria-label="Animation time" onInput={e=>{setPlay(false);jump.current=Number(e.currentTarget.value)}}/></>}
    {!library&&rig&&rigView&&<WeightInspector key={rigView.asset.uuid} view={rigView} flat={shade==='Silhouette'}/>}
   </div>
   <div ref={host} className="model-view"/>
 </div>
}
