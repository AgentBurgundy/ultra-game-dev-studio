import {useEffect,useRef,useState,type RefObject} from 'react';
import * as THREE from 'three';
import {call,type GameIndex} from './game';
import {useGameFrame} from './gameFrame';
import {useUnityLive} from './UnityLive';
import {decodeCapture} from './postScopes';
import {GAME_FRAME} from './shaderdata';
import {shaderControls} from './shaderControls';
import {Icon,ICONS} from './kit';

// Keep the screen pass independent of material edits. A broken mesh shader
// must never draw in place of a game frame, or vice versa.
export function createFramePass(uniforms:Record<string,THREE.IUniform>){
  const material=new THREE.ShaderMaterial({
    uniforms:{...uniforms,uGame:{value:null},uResolution:{value:new THREE.Vector2(1,1)}},
    vertexShader:GAME_FRAME.vertex!,fragmentShader:GAME_FRAME.fragment,transparent:true,
  });
  // The first frame can arrive before editor validation. Three caches
  // active uniforms on first draw, so seed the preset's sliders now.
  for(const c of shaderControls(material.vertexShader,material.fragmentShader)){
    if(c.kind==='float')material.uniforms[c.name]={value:c.value};
  }
  const original=new THREE.MeshBasicMaterial({toneMapped:false});
  const quad=new THREE.Mesh<THREE.PlaneGeometry,THREE.Material>(new THREE.PlaneGeometry(2,2),material);
  const camera=new THREE.OrthographicCamera(-1,1,1,-1,.1,2);
  camera.position.z=1;
  const size=new THREE.Vector2();
  let width=0,height=0;
  function clear(){
    original.map?.dispose();
    original.map=null;
    material.uniforms.uGame.value=null;
  }
  return {
    material,compare:false,clear,
    set(image:HTMLCanvasElement,live=false){
      // Unity updates the same canvas in place. Only signal a fresh upload
      // when it presents a frame, without rebuilding the texture or UI.
      if(original.map?.image===image&&width===image.width&&height===image.height){
        original.map.needsUpdate=true;
        return false;
      }
      const map=new THREE.CanvasTexture(image);
      map.colorSpace=THREE.SRGBColorSpace;
      if(live){map.generateMipmaps=false;map.minFilter=THREE.LinearFilter}
      width=image.width;height=image.height;
      if(!original.map)original.needsUpdate=true;
      original.map?.dispose();
      original.map=map;
      material.uniforms.uGame.value=map;
      return true;
    },
    render(renderer:THREE.WebGLRenderer){
      if(!original.map){renderer.clear();return}
      renderer.getSize(size);
      const ratio=width/height;
      const w=Math.min(size.x,size.y*ratio),h=w/ratio;
      const dpr=renderer.getPixelRatio();
      material.uniforms.uResolution.value.set(Math.round(w*dpr),Math.round(h*dpr));
      quad.material=this.compare?original:material;
      renderer.setViewport((size.x-w)/2,(size.y-h)/2,w,h);
      renderer.render(quad,camera);
      renderer.setViewport(0,0,size.x,size.y);
    },
    dispose(){
      clear();
      quad.geometry.dispose();
      original.dispose();
      material.dispose();
    },
  };
}

type Pass=ReturnType<typeof createFramePass>;
type ImageInfo={name:string;width:number;height:number;live?:boolean};
export function useShaderFrame(active:boolean,projectId:number|null,game:GameIndex|null|undefined,pass:RefObject<Pass|undefined>,open:()=>void){
  const {latest,following,follow,error,refresh,busy}=useGameFrame(active?projectId:null,active?game:null);
  const [file,setFile]=useState<File>();
  const [retry,request]=useState(0);
  const [info,show]=useState<ImageInfo>();
  const [problem,fail]=useState('');
  const [loading,wait]=useState(false);
  const [before,hold]=useState(false);
  const picker=useRef<HTMLInputElement>(null);
  const streaming=useRef(false);
  const unity=useUnityLive({
    projectId,game,
    onStart:()=>{
      streaming.current=true;
      open();follow(false);hold(false);
      pass.current?.clear();show(undefined);
    },
    onFrame:(canvas:HTMLCanvasElement|null)=>{
      // The renderer is disposed first on unmount. A cancelled launch
      // before onStart must also leave the current screenshot untouched.
      const view=pass.current;
      if(!view||!streaming.current)return;
      if(!canvas){
        streaming.current=false;
        view.clear();show(undefined);
      }else if(view.set(canvas,true)){
        show({name:'Unity WebGL',width:canvas.width,height:canvas.height,live:true});
      }
    },
  });
  const playing=unity.active;
  useEffect(()=>{setFile(undefined)},[projectId]);
  useEffect(()=>{
    if(!active)return;
    const view=pass.current;
    if(!view)return;
    const release=()=>hold(false);
    window.addEventListener('blur',release);
    return ()=>{
      window.removeEventListener('blur',release);
      if(pass.current===view){
        view.clear();show(undefined);hold(false);fail('');wait(false);
      }
    };
  },[active,projectId,pass]);

  useEffect(()=>{
    if(active&&projectId&&!playing&&!file)void refresh();
  },[active,projectId,refresh,playing,file]);

  const path=file?undefined:latest?.path;
  useEffect(()=>{
    const view=pass.current;
    if(!view||!active||playing)return;
    const name=file?.name??path;
    if(!name){wait(false);return}
    // Polling may discover a partially written file. Retain the last good
    // frame until a complete replacement is decoded, including on errors.
    let closed=false;
    wait(true);fail('');
    void decodeCapture({name,load:async()=>file??new Blob([await call<ArrayBuffer>('read_asset',{projectId,path})])},4096)
      .then(image=>{
        if(closed||streaming.current)return;
        view.set(image);
        show({name,width:image.width,height:image.height});
      }).catch(e=>{
        if(!closed)fail('Couldn’t open '+name+'. '+String(e));
      }).finally(()=>{if(!closed)wait(false)});
    return ()=>{closed=true};
  },[active,projectId,file,path,latest?.bytes,latest?.modified,pass,retry,playing]);
  useEffect(()=>{if(pass.current)pass.current.compare=before},[before,pass]);

  function pickFile(selected:File){
    follow(false);
    setFile(selected);
  }
  const refreshing=playing?!info?.live:busy||loading;
  const warning=!playing&&(problem||(!file&&error));
  const source=info?.name;
  const missing=!playing&&!file&&!latest&&!refreshing&&!warning;
  const note=warning||(missing&&info?'No recent capture found. Showing the last loaded frame.':'');
  const canCheck=!playing&&projectId!==null;
  return {
    state:info?'ready':refreshing?'loading':warning?'error':'empty',
    before,unity,
    camera:<div className="shader-camera shader-frame-camera">
      <button className="shader-frame-compare" disabled={!info} aria-pressed={before}
        onPointerDown={e=>{
          if(e.button!==0)return;
          e.currentTarget.setPointerCapture(e.pointerId);hold(true);
        }}
        onPointerUp={()=>hold(false)} onLostPointerCapture={()=>hold(false)}
        onPointerCancel={()=>hold(false)} onBlur={()=>hold(false)}
        onKeyDown={e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();hold(true)}}}
        onKeyUp={e=>{if(e.key===' '||e.key==='Enter')hold(false)}}>
        <Icon d="M3 4h18v16H3zM12 2v20M6 8l3 4-3 4M18 8l-3 4 3 4"/>Hold for original
      </button>
      {canCheck&&<button className="shader-frame-follow" aria-pressed={following}
        onClick={()=>{if(!following)setFile(undefined);follow(!following)}}>Follow latest</button>}
      {canCheck&&<button className="shader-frame-refresh" aria-label="Refresh game frame" title="Refresh game frame"
        disabled={refreshing} onClick={()=>{setFile(undefined);request(n=>n+1);void refresh()}}><Icon d={ICONS.refresh}/></button>}
    </div>,
    empty:!info&&!playing&&<div className="shader-frame-empty">
      <b>{refreshing?'Opening game frame…':following?'Waiting for a capture':'Preview a screenshot'}</b>
      <small>{canCheck?'Save a screenshot in Screenshots or Playtests/Captures, or open an image here.':'Open a screenshot here or select a game to use its latest capture.'}</small>
      <button onClick={()=>picker.current?.click()}><Icon d={ICONS.folder}/>Open screenshot</button>
    </div>,
    source:<div className="shader-frame-source">
      <span className="flabel">{playing?'Live game':file?'Local screenshot':following?'Following captures':'Game capture'}</span>
      {source&&<><strong title={source}>{source.split('/').pop()}</strong>
        <small>{info.width} × {info.height} preview · <code>uGame</code></small></>}
      {note&&<small role="alert">{note}</small>}
      <input ref={picker} type="file" disabled={playing} accept=".png,.jpg,.jpeg,.webp" hidden onChange={e=>{
        const selected=e.target.files?.[0];
        e.target.value='';
        if(selected)pickFile(selected);
      }}/>
      {playing?<small>{info?.live?'Click the game to play. Edit the code or adjust the uniforms to change the look.':'Loading Unity…'}</small>
        :info&&<button className="btn" onClick={()=>picker.current?.click()}><Icon d={ICONS.folder}/>Open screenshot</button>}
      <small>Saving exports only the shader code and settings. Frames stay local.</small>
    </div>,
  };
}
