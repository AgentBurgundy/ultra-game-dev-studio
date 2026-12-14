import { useEffect, useReducer, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Icon, ICONS } from './kit';
import './trial-viewer.css';

type Side = 'left'|'right';
type Clip = {name:string;duration:number};
type Stats = {meshes:number;triangles:number;bones:number;materials:number;clips:Clip[]};
type Frame = {
  stats:Stats;
  selected:number;
  choose:(index:number)=>void;
  draw:(phase:number,wire:boolean,skeleton:boolean)=>void;
};
type Sync = {
  camera:THREE.PerspectiveCamera;
  frames:Map<Side,Frame>;
  phase:number;
  dirty:boolean;
};

function resetView(sync:Sync) {
  sync.camera.position.set(1.55,0.98,3.65);
  sync.camera.lookAt(0,0,0);
  sync.dirty=true;
}

// GLTFLoader can recover from missing images by logging a warning. Inspect the
// manifest first so referencing an external file fails visibly for that lane.
async function embeddedModel(data:ArrayBuffer) {
  const h=new DataView(data);
  if(data.byteLength<20 || h.getUint32(0,true)!==0x46546c67 || h.getUint32(4,true)!==2 ||
      h.getUint32(8,true)!==data.byteLength || h.getUint32(16,true)!==0x4e4f534a ||
      h.getUint32(12,true)>data.byteLength-20)throw Error('Expected a complete GLB 2.0 file.');
  const manifest=JSON.parse(new TextDecoder().decode(new Uint8Array(data,20,h.getUint32(12,true))));
  const inline=/^data:(?:image\/(?:png|jpeg|webp|avif)|application\/(?:octet-stream|gltf-buffer));base64,/i;
  for(const item of [...(manifest.buffers??[]),...(manifest.images??[])]) {
    if(item.uri!==undefined && !inline.test(item.uri))throw Error('Embed all textures and buffers in the GLB to preview it.');
  }
  const manager=new THREE.LoadingManager();
  // GLTFLoader creates local blob URLs for textures stored in buffer views.
  manager.setURLModifier(url=>{
    if(url.startsWith('blob:')||inline.test(url))return url;
    throw Error('External resources cannot be previewed.');
  });
  let missing=false;
  manager.onError=()=>{missing=true};
  const gltf=await new GLTFLoader(manager).parseAsync(data,'');
  if(missing){
    dispose(gltf.scenes);
    throw Error('An embedded resource could not be loaded.');
  }
  return gltf;
}

function dispose(roots:THREE.Object3D[]) {
  const resources=new Set<THREE.BufferGeometry|THREE.Material|THREE.Skeleton|THREE.Texture>();
  for(const root of roots)root.traverse(o=>{
    const mesh=o as THREE.SkinnedMesh;
    if(mesh.geometry)resources.add(mesh.geometry);
    if(mesh.skeleton)resources.add(mesh.skeleton);
    if(mesh.material)for(const m of Array.isArray(mesh.material)?mesh.material:[mesh.material]){
      if(resources.has(m))continue;
      resources.add(m);
      for(const value of Object.values(m))if(value instanceof THREE.Texture)resources.add(value);
    }
  });
  for(const item of resources){
    if(item instanceof THREE.Texture&&typeof ImageBitmap!=='undefined'&&item.image instanceof ImageBitmap)item.image.close();
    item.dispose();
  }
}

function TrialPane({side,data,sync,changed}:{side:Side;data?:ArrayBuffer;sync:Sync;changed:()=>void}) {
  const host=useRef<HTMLDivElement>(null);
  const [error,setError]=useState('');
  const [ready,setReady]=useState(false);
  const frame=sync.frames.get(side);
  const stats=frame?.stats;
  useEffect(()=>{
    const el=host.current!;
    setReady(false);
    setError('');
    if(!data)return;
    let closed=false;
    let renderer:THREE.WebGLRenderer|undefined;
    let controls:OrbitControls|undefined;
    let observer:ResizeObserver|undefined;
    let mixer:THREE.AnimationMixer|undefined;
    const resources:THREE.Object3D[]=[];
    function cleanup(){
      if(closed)return;
      closed=true;
      sync.frames.delete(side);
      observer?.disconnect();
      controls?.dispose();
      mixer?.stopAllAction();
      if(mixer)mixer.uncacheRoot(mixer.getRoot() as THREE.Object3D);
      dispose(resources);
      renderer?.dispose();
      renderer?.forceContextLoss();
      renderer?.domElement.remove();
      changed();
    }
    function fail(reason:unknown){
      if(closed)return;
      cleanup();
      setReady(false);
      setError(reason instanceof Error?reason.message:'Could not render this model.');
    }
    async function load(bytes:ArrayBuffer) {
      const gltf=await embeddedModel(bytes);
      if(closed){dispose(gltf.scenes);return}
      const scene=new THREE.Scene(),asset=gltf.scene;
      resources.push(...gltf.scenes,scene);
      const materials=new Set<THREE.MeshStandardMaterial>();
      let meshes=0,triangles=0;
      asset.traverse(o=>{
        const mesh=o as THREE.Mesh;
        if(!mesh.isMesh)return;
        meshes++;
        const g=mesh.geometry;
        const count=g.index?.count??g.getAttribute('position')?.count??0;
        triangles+=Math.floor(count/3)*((mesh as THREE.InstancedMesh).count??1);
        for(const mat of Array.isArray(mesh.material)?mesh.material:[mesh.material])materials.add(mat as THREE.MeshStandardMaterial);
      });
      if(!meshes||!triangles)throw Error('This scene has no triangle mesh to compare.');

      const group=new THREE.Group();
      group.add(asset);
      const key=new THREE.DirectionalLight(0xfff4ee,2.1);
      key.position.set(3,4,4);
      const rim=new THREE.DirectionalLight(0xb1b4ff,1.8);
      rim.position.set(-3,2,-3);
      const grid=new THREE.GridHelper(10,30,0x594975,0x443c60);
      grid.material.opacity=0.45;
      grid.material.transparent=true;
      scene.add(group,grid,key,rim,new THREE.HemisphereLight(0xf4f4ff,0x9a96bd,1.8));

      const skeleton=new THREE.SkeletonHelper(asset);
      skeleton.setColors(new THREE.Color(0x83fff2),new THREE.Color(0x57c8ff));
      skeleton.renderOrder=10;
      skeleton.frustumCulled=false;
      const bones=skeleton.bones;
      const joints=new THREE.BufferAttribute(new Float32Array(3*bones.length),3);
      const points=new THREE.Points(new THREE.BufferGeometry().setAttribute('position',joints),
        new THREE.PointsMaterial({size:4,sizeAttenuation:false,color:0xffcf88,transparent:true,depthTest:false,depthWrite:false}));
      points.frustumCulled=false;
      points.renderOrder=11;
      scene.add(skeleton,points);
      const clips=gltf.animations.map((c,i)=>({name:c.name||'Clip '+(i+1),duration:c.duration}));
      const stats={meshes,triangles,bones:bones.length,materials:materials.size,clips};
      const animator=mixer=new THREE.AnimationMixer(asset);
      let action:THREE.AnimationAction|undefined;
      const position=new THREE.Vector3();
      function seek(phase:number){
        if(!action)return;
        action.time=phase*action.getClip().duration;
        animator.update(0);
      }
      // Fit the full movement once per selection. Unrelated asset scales and
      // translating roots should both remain in frame during a shared orbit.
      function fit(index:number){
        animator.stopAllAction();
        group.scale.setScalar(1);
        group.position.set(0,0,0);
        group.updateMatrixWorld(true);
        const bounds=new THREE.Box3().setFromObject(asset);
        action=gltf.animations[index]?animator.clipAction(gltf.animations[index]).reset().play():undefined;
        if(action)for(let n=0;n<=12;n++){
          seek(n/12);
          group.updateMatrixWorld(true);
          bounds.expandByObject(asset);
          for(const bone of bones)bounds.expandByPoint(position.setFromMatrixPosition(bone.matrixWorld));
        }
        const size=bounds.getSize(new THREE.Vector3());
        // Leave room for a box's diagonal when the camera orbits a corner.
        const span=Math.max(size.x,size.y,size.z,0.82*size.length());
        if(!Number.isFinite(span)||span<=0)throw Error('This model has no measurable bounds.');
        group.scale.setScalar(2/span);
        group.position.copy(bounds.getCenter(position)).multiplyScalar(-group.scale.x);
        grid.position.y=-size.y/span;
      }
      fit(0);
      const webgl=renderer=new THREE.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true});
      webgl.setPixelRatio(Math.min(devicePixelRatio,2));
      el.appendChild(webgl.domElement);
      const camera=sync.camera;
      controls=new OrbitControls(camera,webgl.domElement);
      controls.enablePan=false;
      controls.minDistance=0.25;
      controls.maxDistance=20;
      controls.addEventListener('change',()=>{sync.dirty=true});
      function resize(){
        webgl.setSize(Math.max(1,el.clientWidth),Math.max(1,el.clientHeight),false);
        sync.dirty=true;
      }
      observer=new ResizeObserver(resize);
      observer.observe(el);
      resize();
      let first=true;
      const lane:Frame={
        stats,selected:0,
        choose(index){
          try {
            fit(index);
            lane.selected=index;
            sync.dirty=true;
            changed();
          } catch(e){fail(e)}
        },
        draw(phase,wire,rig){
          try {
            seek(phase);
            skeleton.visible=points.visible=rig;
            if(rig){
              group.updateMatrixWorld(true);
              bones.forEach((b,i)=>{
                position.setFromMatrixPosition(b.matrixWorld);
                joints.setXYZ(i,position.x,position.y,position.z);
              });
              joints.needsUpdate=true;
            }
            for(const material of materials)material.wireframe=wire;
            camera.aspect=webgl.domElement.width/webgl.domElement.height;
            camera.fov=2*THREE.MathUtils.radToDeg(Math.atan(0.339/Math.min(1,camera.aspect)));
            camera.updateProjectionMatrix();
            webgl.render(scene,camera);
            const pane=el.parentElement!;
            pane.dataset.phase=phase.toFixed(4);
            pane.dataset.wire=wire?'1':'0';
            pane.dataset.skeleton=rig?'1':'0';
            pane.dataset.clip=clips[lane.selected]?.name??'';
            if(first){first=false;setReady(true)}
          } catch(e){fail(e)}
        }
      };
      sync.frames.set(side,lane);
      changed();
    }
    load(data).catch(fail);
    return cleanup;
  },[side,data,sync,changed]);

  return <section className="trial-pane" data-side={side} data-ready={ready?'1':'0'} aria-label={side+' model'}>
    <div className="trial-viewport" ref={host} title={ready?'Drag to orbit both models. Scroll to zoom.':undefined}/>
    {!ready&&<div className={error?'trial-error':'trial-waiting'} role="status">
      {error||(data?'Opening model…':'Waiting for a model')}
    </div>}
    {stats&&frame&&<div className="trial-readout">
      <div className="trial-stats">
        <span>{stats.meshes} {stats.meshes===1?'mesh':'meshes'}</span>
        <span>{stats.triangles.toLocaleString()} triangles</span>
        <span>{stats.materials} {stats.materials===1?'material':'materials'}</span>
        <span>{stats.bones} {stats.bones===1?'bone':'bones'}</span>
        <span>{stats.clips.length} {stats.clips.length===1?'clip':'clips'}</span>
      </div>
      {!!stats.clips.length&&<select aria-label={side+' animation clip'} value={frame.selected} onChange={e=>frame.choose(Number(e.target.value))}>
        {stats.clips.map((c,i)=><option key={i} value={i}>{c.name} · {c.duration.toFixed(2)} s</option>)}
      </select>}
    </div>}
  </section>;
}

export function TrialViewer({left,right}:{left?:ArrayBuffer;right?:ArrayBuffer}) {
  const [sync]=useState<Sync>(()=>{
    const s={camera:new THREE.PerspectiveCamera(38,1,0.01,100),frames:new Map<Side,Frame>(),phase:0,dirty:true};
    resetView(s);
    return s;
  });
  const [version,changed]=useReducer(n=>n+1,0);
  const [wire,setWire]=useState(false);
  const [rig,setRig]=useState(false);
  const [playing,setPlaying]=useState(true);
  const [speed,setSpeed]=useState(1);
  const slider=useRef<HTMLInputElement>(null);
  const progress=useRef<HTMLOutputElement>(null);
  const models=Array.from(sync.frames.values());
  const loaded=models.length>0;
  const hasRig=models.some(f=>f.stats.bones>0);
  // Both clips hit corresponding poses together. The longer clip defines the
  // cycle length, even if a shorter take finishes in less real time.
  const duration=Math.max(0,...models.map(f=>f.stats.clips[f.selected]?.duration??0));
  useEffect(()=>{
    let raf=0,last=performance.now();
    sync.dirty=true;
    if(!duration)sync.phase=0;
    function tick(now:number){
      if(playing&&duration){
        sync.phase=(sync.phase+(now-last)*speed/(duration*1000))%1;
        sync.dirty=true;
      }
      last=now;
      if(sync.dirty){
        sync.dirty=false;
        for(const frame of sync.frames.values())frame.draw(sync.phase,wire,rig);
        if(slider.current)slider.current.value=String(sync.phase);
        if(progress.current)progress.current.value=Math.round(sync.phase*100)+'%';
      }
      if(sync.frames.size)raf=requestAnimationFrame(tick);
    }
    raf=requestAnimationFrame(tick);
    return ()=>cancelAnimationFrame(raf);
  },[version,sync,wire,rig,duration,speed,playing]);

  return <div className="trial-viewer">
    <div className="trial-grid">
      <TrialPane side="left" data={left} sync={sync} changed={changed}/>
      <TrialPane side="right" data={right} sync={sync} changed={changed}/>
    </div>
    <div className="trial-controls">
      <button type="button" disabled={!loaded} onClick={()=>resetView(sync)}><Icon d={ICONS.refresh}/>Reset view</button>
      <button type="button" aria-pressed={wire} disabled={!loaded} onClick={()=>setWire(!wire)}>Wireframe</button>
      <button type="button" aria-pressed={rig} disabled={!hasRig} onClick={()=>setRig(!rig)}>Skeleton</button>
      {duration>0?<div className="trial-timeline" title="Both clips follow the same progress. The longer clip sets the cycle length.">
        <button type="button" onClick={()=>setPlaying(!playing)}>{playing?'Pause':'Play'}</button>
        <select aria-label="Playback speed" value={speed} onChange={e=>setSpeed(Number(e.target.value))}>
          {[0.25,0.5,1,1.5,2].map(rate=><option key={rate} value={rate}>{rate}×</option>)}
        </select>
        <input aria-label="Animation progress" type="range" ref={slider} min="0" max="1" step="0.001" defaultValue="0"
          onInput={e=>{setPlaying(false);sync.phase=Number(e.currentTarget.value);sync.dirty=true}}/>
        <output ref={progress} aria-live="off"/>
      </div>:loaded&&<small>Drag to orbit both models · Scroll to zoom</small>}
    </div>
  </div>;
}
