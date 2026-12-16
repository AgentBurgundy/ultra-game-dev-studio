import {useEffect,useRef,useState} from 'react';
import * as T from 'three';
import {clone} from 'three/examples/jsm/utils/SkeletonUtils.js';
import {createWorld,fitGear} from '../../../src-tauri/src/world/three.mjs';
import {Icon,ICONS} from '../kit';
import {loadAsset,release} from './assets';
import {inspectMotion,playback,type Asset,type Clip} from './kit';
import {motionChecks} from './motion';
import type {World} from './layout';
import {mapTools,type MapTools,type MapState} from './mapTools';

export type RigStats={clips:Clip[];bones:string[];issues:string[];mesh:number};
type Props={world:World;assets:Map<string,Asset>;solo?:string;library?:string;clip:string;speed:number;pause:boolean;
  skeleton:boolean;tools:MapTools;onRig:(v:RigStats)=>void;onCosts:(v:Record<string,number>)=>void};

// The studio backdrop and the cut edge under the map are outside the exported scene.
function backdrop(world:World,solo:boolean){
  const surface=document.createElement('canvas');
  surface.width=surface.height=256;
  const ctx=surface.getContext('2d')!;
  const glow=ctx.createRadialGradient(128,56,0,128,56,210);
  const tone=solo?'#574976':{day:'#587e96',sunset:'#865f71',night:'#35446d'}[world.settings.time];
  glow.addColorStop(0,tone);glow.addColorStop(1,'#131528');
  ctx.fillStyle=glow;ctx.fillRect(0,0,256,256);
  const texture=new T.CanvasTexture(surface);
  texture.colorSpace=T.SRGBColorSpace;
  const shadow=document.createElement('canvas');
  shadow.width=shadow.height=256;
  const ink=shadow.getContext('2d')!;
  ink.shadowColor='#0d0c1f';ink.shadowBlur=25;ink.fillStyle='#0d0c1f';
  if(solo){ink.beginPath();ink.arc(128,128,68,0,Math.PI*2);ink.fill()}
  else ink.fillRect(38,38,180,180);
  const shade=new T.CanvasTexture(shadow);
  shade.colorSpace=T.SRGBColorSpace;
  const base=new T.Group(),contact=new T.Mesh(new T.PlaneGeometry(),new T.MeshBasicMaterial({
    map:shade,transparent:true,opacity:solo?.38:.55,depthWrite:false
  }));
  contact.rotation.x=-Math.PI/2;
  base.add(contact);
  if(!solo){
    const side=world.half*2;
    const edge=new T.Mesh(new T.BoxGeometry(side,.74,side),new T.MeshStandardMaterial({color:'#785448'}));
    edge.position.y=-.58;
    const foot=new T.Mesh(new T.BoxGeometry(side-.3,.24,side-.3),new T.MeshStandardMaterial({color:'#483543'}));
    foot.position.y=-1.06;
    contact.scale.setScalar(side*1.42);contact.position.y=-1.24;
    base.add(edge,foot);
  }
  return {texture,base,contact,dispose(){
    texture.dispose();shade.dispose();
    for(const m of base.children)if(m instanceof T.Mesh){m.geometry.dispose();m.material.dispose()}
  }};
}

type Loaded=Awaited<ReturnType<typeof loadAsset>>;
export default function Viewport(props:Props){
  const {world,assets,solo,library,clip}=props;
  const canvas=useRef<HTMLCanvasElement>(null),current=useRef(props);
  current.current=props;
  const [error,setError]=useState(''),[loading,setLoading]=useState(true);
  const [sheet,setSheet]=useState('');
  const pose=useRef<()=>void>();
  const map=useRef<MapState>({focus:new T.Vector3(0,1.6,0),zoom:1});
  const navigate=useRef<(factor:number)=>void>();
  const rendererRef=useRef<T.WebGLRenderer>();
  const cache=useRef(new Map<Blob,Loaded>());
  const {mode,view}=props.tools,walking=mode==='Checks'&&view.walk;
  // Scene instances may be rebuilt on each edit. Keep the WebGL context and parsed
  // world templates alive, but reload when the look changes texture or shader setup.
  useEffect(()=>()=>{rendererRef.current?.dispose();rendererRef.current=undefined},[]);
  useEffect(()=>()=>{
    cache.current.forEach(g=>release(g.model));cache.current.clear();
  },[world.settings.look,assets,solo]);
  useEffect(()=>{
    let closed=false,frame=0,cleanup=()=>{};
    const loaded=new Map<string,Loaded>();
    const element=canvas.current!;
    setError('');setLoading(true);setSheet('');
    async function mount(){
      const ids=new Set(solo?[solo,...library?[library]:[]]:world.items.map(p=>p.id).filter(Boolean));
      for(const id of ids)for(const gear of world.settings.loadouts?.[id]??[])ids.add(gear);
      const needed=new Set([...ids].map(id=>assets.get(id)?.file));
      cache.current.forEach((g,file)=>{
        if(!needed.has(file)){release(g.model);cache.current.delete(file)}
      });
      const costs:Record<string,number>={};
      for(const id of ids){
        const src=assets.get(id);
        if(!src)throw Error('Missing '+id+'. Reimport its kit or remove this placement.');
        const parsed=cache.current.get(src.file)??await loadAsset(src.file);
        if(closed){release(parsed.model);return}
        if(!solo)cache.current.set(src.file,parsed);
        loaded.set(id,parsed);costs[id]=parsed.info.tris;
      }
      if(closed)return;
      const renderer=rendererRef.current??=new T.WebGLRenderer({canvas:element,antialias:true,preserveDrawingBuffer:true});
      renderer.shadowMap.enabled=true;
      renderer.shadowMap.type=T.PCFShadowMap;
      renderer.shadowMap.autoUpdate=false;
      renderer.shadowMap.needsUpdate=true;
      const scene=new T.Scene(),camera=new T.OrthographicCamera();
      const navigation=solo?{focus:new T.Vector3(),zoom:1}:map.current;
      const studio=backdrop(world,!!solo),sky=new T.Color(world.sky);
      scene.add(studio.base);
      const templates=new Map([...loaded].map(([id,g])=>[id,g.model.scene]));
      const kit=createWorld(T,solo?{...world,items:[],settings:{...world.settings,weather:'clear'},ambient:1}:world,templates,clone);
      scene.add(kit.root);
      for(const light of kit.root.children)if(light instanceof T.DirectionalLight){
        light.shadow.normalBias=.035;
        light.shadow.radius=2;
      }
      let mixer:T.AnimationMixer|undefined,helper:T.SkeletonHelper|undefined,chosen:Clip|undefined;
      const tilt=world.camera.elevation*Math.PI/180,turn=world.camera.turn*Math.PI/4;
      const sin=Math.abs(Math.sin(turn)),cos=Math.abs(Math.cos(turn));
      // Reserve room for the far row of roofs and the near edge of the plinth.
      // Base the fit on the lot grid so dragging a tall model never changes zoom.
      const roof=world.items.reduce((max,p)=>p.kind==='building'&&!p.id?Math.max(max,p.h):max,0);
      const top=(world.half-1.7)*(sin+cos)*Math.sin(tilt)+(roof-1.6)*Math.cos(tilt);
      let across=world.half*2*(sin+cos),vertical=Math.max(top*2,across*Math.sin(tilt)+6*Math.cos(tilt));
      cleanup=()=>{
        cancelAnimationFrame(frame);
        kit.root.traverse(n=>{if(n instanceof T.SkinnedMesh)n.skeleton.dispose()});
        kit.dispose();studio.dispose();helper?.dispose();pose.current=undefined;navigate.current=undefined;
      };
      if(solo){
        const target=loaded.get(solo)!,lib=loaded.get(library||solo)!;
        const obj=target.model.scene;
        for(const id of world.settings.loadouts?.[solo]??[])fitGear(T,obj,loaded.get(id)!.model.scene);
        scene.add(obj);
        const bounds=new T.Box3().setFromObject(obj);
        studio.contact.visible=!bounds.isEmpty();
        if(!bounds.isEmpty()){
          bounds.getCenter(navigation.focus);
          const size=bounds.getSize(new T.Vector3());
          studio.contact.position.copy(navigation.focus);studio.contact.position.y=bounds.min.y-.01;
          studio.contact.scale.set(size.x*1.6,Math.max(size.z,size.x*.5)*1.6,1);
          across=cos*size.x+sin*size.z;
          vertical=Math.cos(tilt)*size.y+Math.sin(tilt)*(sin*size.x+cos*size.z);
        }
        const result=inspectMotion(assets.get(solo)!.piece,target.info,assets.get(library||solo)!.piece,lib.info);
        chosen=result.clips.find(c=>c.name===clip)??result.clips[0];
        const action=lib.model.animations.find(c=>c.name===chosen?.name);
        if(chosen&&action&&!result.missing.length){
          result.warnings.push(...motionChecks(obj,action,chosen));
          mixer=new T.AnimationMixer(obj);
          const play=mixer.clipAction(action);
          play.setLoop(chosen.loop?T.LoopRepeat:T.LoopOnce,chosen.loop?Infinity:1);
          play.clampWhenFinished=true;play.play();
          pose.current=()=>{
            const strip=document.createElement('canvas'),ctx=strip.getContext('2d')!;
            const h=200,w=Math.round(h*element.width/element.height);
            strip.width=w*3;strip.height=h*2;
            const before=play.time;
            for(let i=0;i<6;i++){
              play.reset().play();mixer!.setTime(action.duration*i/6);
              renderer.render(scene,camera);ctx.drawImage(element,w*(i%3),h*Math.floor(i/3),w,h);
            }
            play.reset().play();mixer!.setTime(before);redraw();setSheet(strip.toDataURL('image/png'));
          };
        }
        if(target.info.bones.length){helper=new T.SkeletonHelper(obj);scene.add(helper)}
        current.current.onRig({clips:result.clips,bones:target.info.bones,mesh:target.info.tris,issues:result.warnings});
      }else current.current.onCosts(costs);
      let dirty=true;
      function redraw(shadows=false){
        dirty=true;
        if(shadows)renderer.shadowMap.needsUpdate=true;
      }
      const tools=mapTools(element,scene,camera,world,kit.nodes,()=>current.current.tools,navigation,!!solo,vertical,redraw);
      const center=solo?navigation.focus.clone():new T.Vector3(0,1.6,0);
      navigate.current=factor=>{
        if(factor)tools.zoomBy(factor);
        else{navigation.focus.copy(center);navigation.zoom=1;redraw()}
      };
      const dispose=cleanup;
      cleanup=()=>{tools.dispose();dispose()};
      let last=performance.now();
      function draw(now:number){
        const dt=Math.min(.08,(now-last)/1000);last=now;
        const w=Math.max(1,element.clientWidth),h=Math.max(1,element.clientHeight);
        const height=world.camera.pixel&&!solo?Math.min(h,Math.round(480*world.camera.ppu/34)):Math.round(h*Math.min(devicePixelRatio,2));
        const width=Math.max(1,Math.round(height*w/h));
        if(element.width!==width||element.height!==height){renderer.setSize(width,height,false);redraw()}
        const span=Math.max(.25,vertical,across*h/w)*(solo?1.32:1.06);
        const cfg=current.current;
        if(helper&&helper.visible!==cfg.skeleton){helper.visible=cfg.skeleton;redraw()}
        if(!cfg.pause){
          if(!solo&&world.settings.weather!=='clear'){kit.tick(dt);redraw()}
          if(mixer&&chosen){mixer.update(dt*playback(chosen,cfg.speed).rate);redraw()}
        }
        const player=tools.frame(dt,w/h,span);
        if(dirty||player){
          dirty=false;
          scene.background=player?sky:studio.texture;
          studio.base.visible=!player;
          kit.frame(camera,width,height,navigation.focus,world.camera.turn,navigation.zoom*height/world.camera.ppu/span);
          renderer.render(scene,player??camera);
        }
        frame=requestAnimationFrame(draw);
      }
      draw(last);setLoading(false);
    }
    mount().catch(e=>{if(!closed){setError(String(e));setLoading(false)}});
    return ()=>{closed=true;cleanup();if(solo)loaded.forEach(g=>release(g.model))};
  },[world,assets,solo,library,clip]);
  return <div className="uw-viewport">
    <canvas ref={canvas} tabIndex={0} aria-label={solo?'3D model preview':'3D world preview'}
      style={{imageRendering:world.camera.pixel&&!solo?'pixelated':'auto'}}/>
    {error?<p className="uw-note" role="alert">{error}</p>:loading&&<p className="uw-note">Preparing the scene…</p>}
    {!walking&&!loading&&!error&&<div className="uw-hud" role="group" aria-label="Camera controls">
      <button title="Zoom out" aria-label="Zoom out" onClick={()=>navigate.current?.(.8)}><Icon d="M5 12h14" size={18}/></button>
      <button title="Recenter" aria-label="Recenter" onClick={()=>navigate.current?.(0)}><Icon d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5M9 12h6m-3-3v6" size={18}/></button>
      <button title="Zoom in" aria-label="Zoom in" onClick={()=>navigate.current?.(1.25)}><Icon d={ICONS.plus} size={18}/></button>
      {solo&&pose.current&&<button onClick={()=>pose.current?.()}>Pose sheet</button>}
    </div>}
    {sheet&&<div className="uw-sheet"><img src={sheet} alt="Six poses sampled from this clip"/><a href={sheet} download="poses.png">Save PNG</a><button onClick={()=>setSheet('')}>Close</button></div>}
  </div>;
}
