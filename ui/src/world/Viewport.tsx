import {useEffect,useRef,useState} from 'react';
import * as T from 'three';
import {clone} from 'three/examples/jsm/utils/SkeletonUtils.js';
import {createWorld,fitGear} from '../../../src-tauri/src/world/three.mjs';
import {loadAsset,release} from './assets';
import {inspectMotion,playback,type Asset,type Clip} from './kit';
import {motionChecks} from './motion';
import type {World} from './layout';
import {mapTools,type MapTools,type MapState} from './mapTools';

export type RigStats={clips:Clip[];bones:string[];issues:string[];mesh:number};
type Props={world:World;assets:Map<string,Asset>;solo?:string;library?:string;clip:string;speed:number;pause:boolean;
  skeleton:boolean;tools:MapTools;onRig:(v:RigStats)=>void;onCosts:(v:Record<string,number>)=>void};
export default function Viewport(props:Props){
  const {world,assets,solo,library,clip}=props;
  const canvas=useRef<HTMLCanvasElement>(null),current=useRef(props);
  current.current=props;
  const [error,setError]=useState(''),[loading,setLoading]=useState(true);
  const [home,setHome]=useState(0),[sheet,setSheet]=useState('');
  const pose=useRef<()=>void>();
  const map=useRef<MapState>({focus:new T.Vector3(0,1,0),zoom:1});
  const {mode,placing,view}=props.tools,walking=mode==='Checks'&&view.walk;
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
      const scene=new T.Scene(),camera=new T.OrthographicCamera();
      const navigation=solo?{focus:new T.Vector3(),zoom:1}:map.current;
      scene.background=new T.Color(solo?'#29233e':world.sky);
      const templates=new Map([...loaded].map(([id,g])=>[id,g.model.scene]));
      const kit=createWorld(T,solo?{...world,items:[],settings:{...world.settings,weather:'clear'},ambient:1}:world,templates,clone);
      scene.add(kit.root);
      let mixer:T.AnimationMixer|undefined,helper:T.SkeletonHelper|undefined,chosen:Clip|undefined;
      let span=world.half*1.65;
      cleanup=()=>{
        cancelAnimationFrame(frame);kit.dispose();helper?.dispose();renderer.dispose();pose.current=undefined;
      };
      if(solo){
        const target=loaded.get(solo)!,lib=loaded.get(library||solo)!;
        const obj=target.model.scene;
        for(const id of world.settings.loadouts?.[solo]??[])fitGear(T,obj,loaded.get(id)!.model.scene);
        scene.add(obj);
        const bounds=new T.Box3().setFromObject(obj);
        if(!bounds.isEmpty()){
          bounds.getCenter(navigation.focus);span=Math.max(.5,bounds.getSize(new T.Vector3()).length()*1.28);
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
      const tools=mapTools(element,scene,camera,world,kit.nodes,()=>current.current.tools,navigation,!!solo,span);
      const dispose=cleanup;
      cleanup=()=>{tools.dispose();dispose()};
      let last=performance.now();
      function draw(now:number){
        const dt=Math.min(.08,(now-last)/1000);last=now;
        const w=Math.max(1,element.clientWidth),h=Math.max(1,element.clientHeight);
        const height=world.camera.pixel?Math.min(h,Math.round(480*world.camera.ppu/34)):h,width=Math.round(height*w/h);
        if(element.width!==width||element.height!==height)renderer.setSize(width,height,false);
        const cfg=current.current;
        if(helper)helper.visible=cfg.skeleton;
        if(!cfg.pause){
          kit.tick(dt);
          if(mixer&&chosen)mixer.update(dt*playback(chosen,cfg.speed).rate);
        }
        const player=tools.frame(dt,w/h);
        kit.frame(camera,width,height,navigation.focus,world.camera.turn,navigation.zoom*height/world.camera.ppu/span);
        renderer.render(scene,player??camera);frame=requestAnimationFrame(draw);
      }
      draw(last);setLoading(false);
    }
    mount().catch(e=>{if(!closed){setError(String(e));setLoading(false)}});
    return ()=>{closed=true;cleanup();loaded.forEach(g=>release(g.model))};
  },[world,assets,solo,library,clip,home]);
  return <div className="uw-viewport">
    <canvas ref={canvas} tabIndex={0} aria-label="3D world preview" style={{imageRendering:world.camera.pixel?'pixelated':'auto',
      cursor:!solo&&(mode==='Route'||placing)?'crosshair':undefined}}/>
    {error?<p className="uw-note" role="alert">{error}</p>:loading&&<p className="uw-note">Preparing the scene…</p>}
    <div className="uw-hud">{!walking&&<button onClick={()=>{
      if(solo)setHome(h=>h+1);else{map.current.focus.set(0,1,0);map.current.zoom=1}
    }}>Recenter</button>}
      {solo&&pose.current&&<button onClick={()=>pose.current?.()}>Pose sheet</button>}
      <small>{walking?'1.6 m estimate · WASD to walk · Drag to look':mode==='Route'?'Click to draw · Drag to pan':placing?'Click to place · Esc to stop':
        solo||mode==='Checks'?'Drag to pan · Scroll to zoom':'Drag to move · Shift-click to group · Alt-drag to pan'}</small></div>
    {sheet&&<div className="uw-sheet"><img src={sheet} alt="Six poses sampled from this clip"/><a href={sheet} download="poses.png">Save PNG</a><button onClick={()=>setSheet('')}>Close</button></div>}
  </div>;
}
