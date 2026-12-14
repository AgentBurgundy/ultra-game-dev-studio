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
   setData(undefined);setError('');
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
 const [cell,setCell]=useState(0);
 const [light,setLight]=useState(false);
 const [row,setRow]=useState(-1);
 const frame=useRef(0);
 useEffect(()=>{
   const image=new Image(),url=URL.createObjectURL(new Blob([data]));
   let timer=0;
   image.onerror=()=>setSize('Unsupported image');
   image.onload=()=>{
     if(image.width%cols||image.height%rows){
       setSize('Grid does not divide '+image.width+' × '+image.height+' evenly.');
       if(canvas.current)canvas.current.width=0;
       return;
     }
     const w=image.width/cols,h=image.height/rows;
     const scale=Math.min(1,4096/w,4096/h);
     const el=canvas.current;if(!el)return;
     el.width=Math.max(1,w*scale);el.height=Math.max(1,h*scale);
     const ctx=el.getContext('2d')!;ctx.imageSmoothingEnabled=false;
     setSize(w+' × '+h+' px per cell · '+(rows*cols)+' frames');
     const start=row<0?0:row*cols,count=row<0?rows*cols:cols;
     let n=frame.current>=start&&frame.current<start+count?frame.current:start;
     const draw=()=>{
        ctx.clearRect(0,0,el.width,el.height);
        ctx.drawImage(image,n%cols*w,Math.floor(n/cols)*h,w,h,0,0,el.width,el.height);
        frame.current=n;setCell(n);n=start+(n+1-start)%count;
     };
     draw();if(play&&cols*rows>1)timer=window.setInterval(draw,1000/fps);
   };
   image.src=url;
   return ()=>{image.onload=null;image.onerror=null;URL.revokeObjectURL(url);clearInterval(timer)};
 },[data,cols,rows,play,fps,row,play?-1:cell]);
 return <div className="local-asset"><div className="game-actions">
  <strong>{size}</strong>
  {([['Columns',cols,setCols],['Rows',rows,setRows],['FPS',fps,setFps]] as const).map(([label,v,set])=><label key={label}>{label}<input type="number" min="1" max="64" value={v} onChange={e=>{if(label==='Rows')setRow(-1);set(Math.max(1,Math.min(64,Math.floor(Number(e.target.value)))));}}/></label>)}
  {rows>1&&<select aria-label="Sprite animation row" value={row} onChange={e=>setRow(Number(e.target.value))}>
    <option value={-1}>All rows</option>{Array.from({length:rows},(_,i)=><option key={i} value={i}>Row {i+1}</option>)}
  </select>}
  <button className="deck-btn" onClick={()=>setPlay(!play)}>{play?'Pause':'Play'}</button>
  <button className="deck-btn" onClick={()=>setLight(!light)}>{light?'Dark backdrop':'Light backdrop'}</button>
  {rows*cols>1&&<label>Cell {cell+1}<input aria-label="Sprite frame" type="range" min={row<0?0:row*cols} max={(row<0?rows:row+1)*cols-1} value={cell} onChange={e=>{setPlay(false);setCell(frame.current=Number(e.target.value))}}/></label>}
 </div><div className="sheet-view" style={light?{background:'#f2f0ea'}:undefined}><canvas ref={canvas}/></div></div>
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
export function LocalModel({data,rig,clipName}:{data:ArrayBuffer;rig:boolean;clipName?:string}){
 const host=useRef<HTMLDivElement>(null);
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
     const fill=new THREE.HemisphereLight(0xe1e6ff,0x867eb6,2);
     const silhouette=new THREE.MeshBasicMaterial({color:0x181628,side:THREE.DoubleSide});
     const bg=scene.background;
     scene.add(key,fill);
     const grid=new THREE.GridHelper(8,24,0x555369,0x252740);grid.position.y=-size.y*group.scale.y/2;scene.add(grid);
     const cam=new THREE.PerspectiveCamera(40,1,.01,100);cam.position.set(2,1.1,3.3);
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
     cleanup=()=>{cancelAnimationFrame(frame);ro.disconnect();controls.dispose();mixer.stopAllAction();mixer.uncacheRoot(asset);dispose(scene);silhouette.dispose();renderer.dispose();renderer.domElement.remove()};
   }
   load().catch(e=>{if(!closed)setInfo(String(e))});
   return ()=>{closed=true;cleanup()};
 },[data,library]);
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
   </div>
   <div ref={host} className="model-view"/>
 </div>
}
