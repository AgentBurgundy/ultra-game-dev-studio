import { useEffect, useReducer, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Icon, ICONS } from './kit';
import {clamp,comparisonClock,measureDrift,type Alignment,type DriftMode} from './compareMotion';
import './trial-viewer.css';

type Side = 'left'|'right';
type Clip = {name:string;duration:number};
type Stats = {meshes:number;triangles:number;bones:number;materials:number;clips:Clip[]};
type Frame = {
  stats:Stats;
  selected:number;
  bounds:THREE.Box3;
  restPivots:THREE.Box3;
  nodes:string[];
  measure:(mode:DriftMode,point:number,support:number,start:number,end:number,fps:number)=>ReturnType<typeof measureDrift>;
  choose:(index:number)=>void;
  draw:(phase:number,wire:boolean,skeleton:boolean,world?:THREE.Box3)=>void;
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
  const clock=useRef<HTMLOutputElement>(null);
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
      const nodes:THREE.Object3D[]=[];
      asset.traverse(o=>{if(o!==asset)nodes.push(o)});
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
      const axes=new THREE.AxesHelper(1);
      const axisMaterial=axes.material as THREE.LineBasicMaterial;
      axisMaterial.depthTest=false;axisMaterial.transparent=true;axes.renderOrder=6;
      const pivot=new THREE.Mesh(new THREE.SphereGeometry(.025,12,8),
        new THREE.MeshBasicMaterial({color:0xffc971,depthTest:false,transparent:true}));
      pivot.renderOrder=7;
      scene.add(axes,pivot);
      const roots=asset.children;
      const restPivots=new THREE.Box3();
      for(const root of roots)restPivots.expandByPoint(root.getWorldPosition(new THREE.Vector3()));
      const offsets=new THREE.BufferAttribute(new Float32Array(3*roots.length),3);
      const originDots=new THREE.Points(new THREE.BufferGeometry().setAttribute('position',offsets),
        new THREE.PointsMaterial({size:7,sizeAttenuation:false,color:0x80ffeb,depthTest:false,transparent:true}));
      originDots.frustumCulled=false;originDots.renderOrder=6;scene.add(originDots);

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
        // A repeating mixer wraps at exactly duration. Hold the last sample instead.
        action.time=clamp(phase)*Math.max(0,action.getClip().duration-1e-7);
        animator.update(0);
      }
      // Fit the full movement once per selection. Unrelated asset scales and
      // translating roots should both remain in frame during a shared orbit.
      const bounds=new THREE.Box3();
      function fit(index:number){
        animator.stopAllAction();
        group.scale.setScalar(1);
        group.position.set(0,0,0);
        group.updateMatrixWorld(true);
        bounds.setFromObject(asset);
        action=gltf.animations[index]?animator.clipAction(gltf.animations[index]).reset().play():undefined;
        if(action)for(let n=0;n<=12;n++){
          seek(n/12);
          group.updateMatrixWorld(true);
          bounds.expandByObject(asset);
          for(const bone of bones)bounds.expandByPoint(position.setFromMatrixPosition(bone.matrixWorld));
        }
        setScale();
      }
      function setScale(world?:THREE.Box3){
        const box=world??bounds;
        const size=box.getSize(new THREE.Vector3());
        // Leave room for a box's diagonal when the camera orbits a corner.
        const span=Math.max(size.x,size.y,size.z,0.82*size.length());
        if(!Number.isFinite(span)||span<=0)throw Error('This model has no measurable bounds.');
        group.scale.setScalar(2/span);
        group.position.copy(box.getCenter(position)).multiplyScalar(-group.scale.x);
        axes.visible=pivot.visible=originDots.visible=!!world;
        axes.position.copy(group.position);
        pivot.position.copy(group.position);
        axes.scale.setScalar(Math.min(group.scale.x,0.36));
        grid.position.copy(world?group.position:new THREE.Vector3(0,-size.y/span,0));
        grid.scale.setScalar(world?group.scale.x*3:1);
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
      let previousWorld:THREE.Box3|undefined;
      const lane:Frame={
        stats,selected:0,bounds,restPivots,nodes:nodes.map((o,i)=>o.name||'Node '+(i+1)),
        measure(mode,node,support,start,end,fps){
          if(!action||!nodes[node]||(mode==='socket'&&!nodes[support])||node===support)return;
          const duration=action.getClip().duration,prior=action.time;
          const scale=group.scale.x,offset=group.position.clone();
          group.scale.setScalar(1);group.position.set(0,0,0);
          try{
            return measureDrift(mode,start,end,fps,time=>{
              seek(time/duration);
              nodes[node].getWorldPosition(position);
              const ref=nodes[support];
              if(ref){
                ref.updateWorldMatrix(true,false);
                position.sub(new THREE.Vector3().setFromMatrixPosition(ref.matrixWorld));
                position.applyQuaternion(ref.getWorldQuaternion(new THREE.Quaternion()).invert());
              }
              return position;
            });
          }finally{
            group.scale.setScalar(scale);group.position.copy(offset);
            action.time=prior;animator.update(0);sync.dirty=true;
          }
        },
        choose(index){
          try {
            fit(index);
            previousWorld=undefined;
            lane.selected=index;
            sync.dirty=true;
            changed();
          } catch(e){fail(e)}
        },
        draw(phase,wire,rig,world){
          if(closed)return;
          try {
            if(world!==previousWorld){setScale(world);previousWorld=world}
            seek(phase);
            if(clock.current)clock.current.value=(phase*(clips[lane.selected]?.duration??0)).toFixed(3)+' s · '+Math.round(phase*100)+'%';
            skeleton.visible=points.visible=rig;
            if(world){
              roots.forEach((root,i)=>{
                root.getWorldPosition(position);
                offsets.setXYZ(i,position.x,position.y,position.z);
              });
              offsets.needsUpdate=true;
            }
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
            pane.dataset.scale=String(group.scale.x);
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
        <span title="Motion bounds in scene units">{frame.bounds.getSize(new THREE.Vector3()).toArray().map(n=>n.toFixed(2)).join(' × ')} m</span>
        {!!stats.clips.length&&<output ref={clock}/>}
      </div>
      {!!stats.clips.length&&<select aria-label={side+' animation clip'} value={frame.selected} onChange={e=>frame.choose(Number(e.target.value))}>
        {stats.clips.map((c,i)=><option key={i} value={i}>{c.name} · {c.duration.toFixed(2)} s</option>)}
      </select>}
    </div>}
  </section>;
}

function ContactCheck({lane,seconds,jump,fps}:{lane:Frame;seconds:()=>number;jump:(t:number)=>void;fps:number}){
  const length=lane.stats.clips[lane.selected].duration;
  const [mode,kind]=useState<DriftMode>('plant');
  const [joint,pick]=useState(-1),[reference,relative]=useState(-1);
  const [start,markStart]=useState(0),[end,markEnd]=useState(length);
  const [result,show]=useState<ReturnType<typeof measureDrift>>();
  const [error,fail]=useState('');
  const options=lane.nodes.map((label,i)=><option key={i} value={i}>{label} · #{i+1}</option>);
  return <fieldset className="trial-measure" onChange={()=>{show(undefined);fail('')}}>
    <legend>{mode==='plant'?'Planted foot':'Hand to socket'}</legend>
    <select aria-label="Measurement" value={mode} onChange={e=>{kind(e.target.value as DriftMode);pick(-1);relative(-1)}}>
      <option value="plant">Plant drift</option><option value="socket">Socket distance</option>
    </select>
    <select aria-label="Measured joint" value={joint} onChange={e=>pick(Number(e.target.value))}>
      <option value={-1}>{mode==='plant'?'Choose foot':'Choose hand'}</option>{options}
    </select>
    <select aria-label="Moving support or socket" value={reference} onChange={e=>relative(Number(e.target.value))}>
      <option value={-1}>{mode==='plant'?'Fixed ground':'Choose prop socket'}</option>{options}
    </select>
    <div>
      <button type="button" onClick={()=>{markStart(seconds());show(undefined);fail('')}}>In · {start.toFixed(3)} s</button>
      <button type="button" onClick={()=>{markEnd(seconds());show(undefined);fail('')}}>Out · {end.toFixed(3)} s</button>
      <button type="button" onClick={()=>{
        fail('');show(undefined);
        try{
          const measured=lane.measure(mode,joint,reference,start,end,fps);
          if(!measured)fail('Unknown · choose two distinct, valid points or a foot and fixed ground.');
          else show(measured);
        }catch(e){fail(String(e))}
      }}>Measure</button>
    </div>
    {error&&<span role="alert">{error}</span>}
    {result&&<button type="button" onClick={()=>jump(result.at)}>Worst · {result.cm.toFixed(2)} cm at {result.at.toFixed(3)} s ↗</button>}
  </fieldset>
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
  const [world,setWorld]=useState(false);
  const [alignment,align]=useState<Alignment>('phase');
  const [hold,setHold]=useState(false);
  const [fps,rate]=useState(30);
  const [contacts,mark]=useState([0,0]);
  const slider=useRef<HTMLInputElement>(null);
  const progress=useRef<HTMLOutputElement>(null);
  const lanes=[sync.frames.get('left'),sync.frames.get('right')];
  const models=lanes.filter((f):f is Frame=>!!f);
  const loaded=models.length>0;
  const hasRig=models.some(f=>f.stats.bones>0);
  const lengths=lanes.map(f=>f?.stats.clips[f.selected]?.duration??0);
  const timing=comparisonClock(alignment,lengths,contacts);
  const {duration}=timing;
  const jump=(p:number)=>{setPlaying(false);sync.phase=clamp(p);sync.dirty=true};
  useEffect(()=>{mark([0,0])},[version]);
  useEffect(()=>{
    let raf=0,last=performance.now();
    sync.dirty=true;
    if(!duration)sync.phase=0;
    const shared=world?new THREE.Box3().expandByPoint(new THREE.Vector3()):undefined;
    if(shared)for(const lane of models)shared.union(lane.bounds).union(lane.restPivots);
    function tick(now:number){
      if(playing&&duration){
        const next=sync.phase+Math.max(0,now-last)*speed/(duration*1000);
        sync.phase=hold?clamp(next):next%1;
        if(hold&&next>=1)setPlaying(false);
        sync.dirty=true;
      }
      last=now;
      if(sync.dirty){
        sync.dirty=false;
        lanes.forEach((lane,i)=>lane?.draw(lengths[i]?timing.time(i,sync.phase)/lengths[i]:0,wire,rig,shared));
        if(slider.current)slider.current.value=String(sync.phase);
        if(progress.current)progress.current.value=alignment==='phase'?Math.round(sync.phase*100)+'%':(sync.phase*duration).toFixed(3)+' s';
      }
      if(sync.frames.size)raf=requestAnimationFrame(tick);
    }
    raf=requestAnimationFrame(tick);
    return ()=>cancelAnimationFrame(raf);
  },[version,sync,wire,rig,duration,speed,playing,hold,world,contacts,alignment]);

  return <div className="trial-viewer">
    <div className="trial-grid">
      <TrialPane side="left" data={left} sync={sync} changed={changed}/>
      <TrialPane side="right" data={right} sync={sync} changed={changed}/>
    </div>
    <div className="trial-controls">
      <button type="button" disabled={!loaded} onClick={()=>resetView(sync)}><Icon d={ICONS.refresh}/>Reset view</button>
      <button type="button" aria-pressed={world} disabled={!loaded} onClick={()=>setWorld(!world)}>True scale</button>
      <button type="button" aria-pressed={wire} disabled={!loaded} onClick={()=>setWire(!wire)}>Wireframe</button>
      <button type="button" aria-pressed={rig} disabled={!hasRig} onClick={()=>setRig(!rig)}>Skeleton</button>
      {duration>0?<div className="trial-timeline">
        <button type="button" onClick={()=>{if(!playing&&sync.phase>=1)sync.phase=0;setPlaying(!playing)}}>{playing?'Pause':'Play'}</button>
        <select aria-label="Playback speed" value={speed} onChange={e=>setSpeed(Number(e.target.value))}>
          {[0.25,0.5,1,1.5,2].map(rate=><option key={rate} value={rate}>{rate}×</option>)}
        </select>
        <input aria-label="Animation progress" type="range" ref={slider} min="0" max="1" step="0.001" defaultValue="0"
          onInput={e=>{setPlaying(false);sync.phase=Number(e.currentTarget.value);sync.dirty=true}}/>
        <output ref={progress} aria-live="off"/>
      </div>:loaded&&<small>Drag to orbit both models · Scroll to zoom</small>}
      {world&&<small>Gold origin · mint root pivots · X red, Y green, Z blue · 1 m grid</small>}
    </div>
    {duration>0&&<>
      <div className="trial-controls">
        <select aria-label="Align clips" value={alignment} onChange={e=>align(e.target.value as Alignment)}>
          <option value="phase">Match phase</option><option value="elapsed">Elapsed time</option><option value="contact">Align contacts</option>
        </select>
        <select aria-label="Comparison frame rate" value={fps} onChange={e=>rate(Number(e.target.value))}>
          {[24,25,30,48,60,120].map(n=><option key={n} value={n}>{n} fps</option>)}
        </select>
        <button type="button" onClick={()=>jump(sync.phase-1/(fps*duration))}>−1 frame</button>
        <button type="button" onClick={()=>jump(sync.phase+1/(fps*duration))}>+1 frame</button>
        <button type="button" aria-pressed={hold} onClick={()=>setHold(!hold)}>Hold at end</button>
        {lanes.map((f,i)=>!!lengths[i]&&<button type="button" key={i} title="Scrub to contact, then mark this lane"
          onClick={()=>{setPlaying(false);const next=[...contacts];next[i]=timing.time(i,sync.phase);mark(next)}}>
          Mark {i?'B':'A'} · {contacts[i].toFixed(3)} s</button>)}
        {alignment==='contact'&&<button type="button" onClick={()=>jump(timing.sync/duration)}>Go to contact</button>}
      </div>
      <details className="trial-distance">
        <summary>Measure foot drift or socket distance</summary>
        <p>Pause and scrub to mark In and Out. Choose a foot and its support, or a hand and its prop socket. Sampled at {fps} fps in original metres.</p>
        <div className="trial-grid">{lanes.map((lane,i)=><div key={i}>
          {lane&&lengths[i]?<ContactCheck key={version+'-'+fps} lane={lane} fps={fps}
            seconds={()=>timing.time(i,sync.phase)} jump={time=>jump(timing.progress(i,time))}/>:<p>No animation to measure.</p>}
        </div>)}</div>
      </details>
    </>}
  </div>;
}
