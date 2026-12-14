import {useEffect,useRef,useState} from 'react';
import * as T from 'three';
import {clone} from 'three/examples/jsm/utils/SkeletonUtils.js';
import {createWorld,fitGear} from '../../../src-tauri/src/world/three.mjs';
import {loadAsset,release} from './assets';
import {inspectMotion,playback,type Asset,type Clip} from './kit';
import {motionChecks} from './motion';
import type {World} from './layout';

export type RigStats={clips:Clip[];bones:string[];issues:string[];mesh:number};
type Props={world:World;assets:Map<string,Asset>;solo?:string;library?:string;clip:string;speed:number;pause:boolean;
  skeleton:boolean;selected:string;onSelect:(key:string)=>void;onRig:(v:RigStats)=>void;onCosts:(v:Record<string,number>)=>void};
export default function Viewport(props:Props){
  const {world,assets,solo,library,clip}=props;
  const canvas=useRef<HTMLCanvasElement>(null),current=useRef(props);
  current.current=props;
  const [error,setError]=useState(''),[loading,setLoading]=useState(true);
  const [home,setHome]=useState(0),[sheet,setSheet]=useState('');
  const pose=useRef<()=>void>();
  useEffect(()=>{
    let closed=false,frame=0,cleanup=()=>{};
    const loaded=new Map<string,Awaited<ReturnType<typeof loadAsset>>>();
    const element=canvas.current!;
    setError('');setLoading(true);setSheet('');
    async function mount(){
      const ids=new Set(solo?[solo,...library?[library]:[]]:world.items.map(p=>p.id).filter(Boolean));
      for(const id of ids)for(const gear of world.settings.loadouts?.[id]??[])ids.add(gear);
      const costs:Record<string,number>={};
      for(const id of ids){
        const src=assets.get(id);
        if(!src)throw Error('Missing '+id+'. Reimport its kit or remove this placement.');
        const parsed=await loadAsset(src.file);
        if(closed){release(parsed.model);return}
        loaded.set(id,parsed);costs[id]=parsed.info.tris;
      }
      if(closed)return;
      const renderer=new T.WebGLRenderer({canvas:element,antialias:!world.camera.pixel,alpha:false,preserveDrawingBuffer:true});
      renderer.shadowMap.enabled=true;
      renderer.shadowMap.type=T.BasicShadowMap;
      const scene=new T.Scene(),camera=new T.OrthographicCamera(),focus=new T.Vector3(0,1,0);
      scene.background=new T.Color(solo?'#29233e':world.sky);
      const templates=new Map([...loaded].map(([id,g])=>[id,g.model.scene]));
      const kit=createWorld(T,solo?{...world,items:[],settings:{...world.settings,weather:'clear'},ambient:1}:world,templates,clone);
      scene.add(kit.root);
      let mixer:T.AnimationMixer|undefined,helper:T.SkeletonHelper|undefined,chosen:Clip|undefined;
      let span=world.half*1.65,zoom=1;
      const select=new T.Box3Helper(new T.Box3(),0xffdb7f);
      scene.add(select);
      cleanup=()=>{
        cancelAnimationFrame(frame);kit.dispose();helper?.dispose();select.dispose();renderer.dispose();pose.current=undefined;
      };
      if(solo){
        const target=loaded.get(solo)!,lib=loaded.get(library||solo)!;
        const obj=target.model.scene;
        for(const id of world.settings.loadouts?.[solo]??[])fitGear(T,obj,loaded.get(id)!.model.scene);
        scene.add(obj);
        const bounds=new T.Box3().setFromObject(obj);
        if(!bounds.isEmpty()){
          bounds.getCenter(focus);span=Math.max(.5,bounds.getSize(new T.Vector3()).length()*1.28);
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
            play.reset().play();mixer!.setTime(before);setSheet(strip.toDataURL('image/png'));
          };
        }
        if(target.info.bones.length){helper=new T.SkeletonHelper(obj);scene.add(helper)}
        current.current.onRig({clips:result.clips,bones:target.info.bones,mesh:target.info.tris,issues:result.warnings});
      }else current.current.onCosts(costs);
      let drag:{x:number;y:number;startX:number;startY:number}|undefined;
      const down=(e:PointerEvent)=>{element.setPointerCapture(e.pointerId);drag={x:e.clientX,y:e.clientY,startX:e.clientX,startY:e.clientY}};
      const move=(e:PointerEvent)=>{
        if(!drag)return;
        const delta=span/element.clientHeight/zoom;
        focus.addScaledVector(new T.Vector3(1,0,0).applyQuaternion(camera.quaternion),(drag.x-e.clientX)*delta);
        focus.addScaledVector(camera.up,(e.clientY-drag.y)*delta);
        drag.x=e.clientX;drag.y=e.clientY;
      };
      const up=(e:PointerEvent)=>{
        const click=drag&&Math.hypot(drag.startX-e.clientX,drag.startY-e.clientY)<5;
        drag=undefined;
        if(!click||solo)return;
        const rect=element.getBoundingClientRect(),ray=new T.Raycaster();
        ray.setFromCamera(new T.Vector2((e.clientX-rect.left)*2/rect.width-1,1-(e.clientY-rect.top)*2/rect.height),camera);
        for(const hit of ray.intersectObjects([...kit.nodes.values()],true)){
          let n=hit.object;
          while(n.parent&&n.parent!==kit.root)n=n.parent;
          if(n.userData.placement?.kind!=='floor'){current.current.onSelect(n.name);return}
        }
        current.current.onSelect('');
      };
      const wheel=(e:WheelEvent)=>{e.preventDefault();zoom=T.MathUtils.clamp(zoom*Math.exp(-e.deltaY*.0015),.28,8)};
      element.addEventListener('wheel',wheel,{passive:false});element.onpointerdown=down;element.onpointermove=move;element.onpointerup=up;element.onpointercancel=()=>{drag=undefined};
      const dispose=cleanup;
      cleanup=()=>{dispose();element.removeEventListener('wheel',wheel);element.onpointerdown=element.onpointermove=element.onpointerup=element.onpointercancel=null};
      let last=performance.now(),lastKey='';
      function draw(now:number){
        const dt=Math.min(.08,(now-last)/1000);last=now;
        const w=Math.max(1,element.clientWidth),h=Math.max(1,element.clientHeight);
        const height=world.camera.pixel?Math.min(h,Math.round(480*world.camera.ppu/34)):h,width=Math.round(height*w/h);
        if(element.width!==width||element.height!==height)renderer.setSize(width,height,false);
        const cfg=current.current;
        if(helper)helper.visible=cfg.skeleton;
        const group=kit.nodes.get(cfg.selected);
        select.visible=!!group;
        if(group&&cfg.selected!==lastKey)select.box.setFromObject(group);
        lastKey=cfg.selected;
        if(!cfg.pause){
          kit.tick(dt);
          if(mixer&&chosen)mixer.update(dt*playback(chosen,cfg.speed).rate);
        }
        kit.frame(camera,width,height,focus,world.camera.turn,zoom*height/world.camera.ppu/span);
        renderer.render(scene,camera);frame=requestAnimationFrame(draw);
      }
      draw(last);setLoading(false);
    }
    mount().catch(e=>{if(!closed){setError(String(e));setLoading(false)}});
    return ()=>{closed=true;cleanup();loaded.forEach(g=>release(g.model))};
  },[world,assets,solo,library,clip,home]);
  return <div className="uw-viewport">
    <canvas ref={canvas} aria-label="3D world preview" style={{imageRendering:world.camera.pixel?'pixelated':'auto'}}/>
    {error?<p className="uw-note" role="alert">{error}</p>:loading&&<p className="uw-note">Preparing the scene…</p>}
    <div className="uw-hud"><button onClick={()=>setHome(h=>h+1)}>Recenter</button>
      {solo&&pose.current&&<button onClick={()=>pose.current?.()}>Pose sheet</button>}<small>Drag to pan · Scroll to zoom</small></div>
    {sheet&&<div className="uw-sheet"><img src={sheet} alt="Six poses sampled from this clip"/><a href={sheet} download="poses.png">Save PNG</a><button onClick={()=>setSheet('')}>Close</button></div>}
  </div>;
}
