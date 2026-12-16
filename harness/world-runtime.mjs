import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import {clone} from 'three/examples/jsm/utils/SkeletonUtils.js';
import {createWorld,playMotion,fitGear} from '../src-tauri/src/world/three.mjs';
import {piece} from '../ui/src/world/kit';
import {generate,defaults,audit} from '../ui/src/world/layout';
import {mapTools} from '../ui/src/world/mapTools';
import {blankRoute,trace} from '../ui/src/world/route';
import {loadAsset,release} from '../ui/src/world/assets';
import {exportWorld} from '../ui/src/world/export';
import {motionChecks} from '../ui/src/world/motion';
global.self=global;
global.createImageBitmap=async()=>({width:1,height:1});
global.document={createElement:()=>({getContext:()=>({drawImage(){},getImageData:()=>({data:[255,255,255,255]})}),toDataURL:()=> 'data:image/png;base64,'})};
global.FileReader=class {
  async readAsDataURL(blob){
    this.result='data:model/gltf-binary;base64,'+Buffer.from(await blob.arrayBuffer()).toString('base64');
    this.onload();
  }
};
async function main(){
  const root='ui/public/world-kit/',raw=JSON.parse(fs.readFileSync(root+'kit.json'));
  const assets=new Map(),templates=new Map(),loaded=new Map();
  for(const [id,m] of Object.entries(raw.pieces)){
    const file=new Blob([fs.readFileSync(root+m.file)]);
    const a={piece:piece(id,m),file,source:'Starter'};
    assets.set(id,a);
    const {model}=await loadAsset(file);
    templates.set(id,model.scene);loaded.set(id,model);
  }
  const hero='figure_vanguard_light',anim='figure_anims_humanoid';
  const body=clone(templates.get('figure_vanguard_body'));
  fitGear(T,body,clone(templates.get('figure_vanguard_head_heavy')));
  const joints=[];
  body.traverse(n=>{if(n.isSkinnedMesh)joints.push(n.skeleton.bones[0])});
  assert.ok(joints.length>=2&&joints.every(b=>b===joints[0]));
  const actor=templates.get(hero),attack=loaded.get(anim).animations.find(c=>c.name==='attack');
  const meta=assets.get(anim).piece.clips.find(c=>c.name==='attack');
  assert.deepEqual(motionChecks(actor,attack,meta),[]);
  const beats=[];
  const motion=playMotion(new T.AnimationMixer(actor),attack,meta,1,T,name=>beats.push(name));
  motion.update(.28);assert.equal(beats.length,0);motion.update(.02);assert.equal(beats[0],'impact');
  const start=trace(blankRoute,'path','',{x:2,z:13});
  const goal=trace(start.route,'objective',start.cursor,{x:4,z:-11});
  const {route}=trace(goal.route,'reserve','',{x:8,z:8},5);
  const world=generate({...defaults,route},new Map([...assets].map(([id,a])=>[id,a.piece])));
  const scene=createWorld(T,world,templates,clone);
  assert.equal(scene.nodes.size,world.items.length);assert.deepEqual(scene.missing,[]);
  const camera=new T.OrthographicCamera();
  for(let k=0;k<8;k++){scene.frame(camera,800,480,new T.Vector3(),k);assert.ok(camera.matrixWorld.elements.every(Number.isFinite))}
  const listeners=new Map();
  const element={clientHeight:480,style:{},addEventListener(type,fn){listeners.set(type,fn)},removeEventListener(type){listeners.delete(type)},focus(){},setPointerCapture(){},
    getBoundingClientRect(){return {left:80,top:20,right:880,bottom:500,width:800,height:480}}};
  const drops=[],setup={mode:'Layout',kit:new Map([...assets].map(([id,a])=>[id,a.piece])),grid:'Free',
    placing:'',cursor:'',palette:{},survey:audit(world,{},true),selection:[],coverage:true,view:{walk:false},
    place(id,at){drops.push(at)}};
  const stage=new T.Scene();
  stage.add(scene.root);
  let tools=setup;
  const state={focus:new T.Vector3(),zoom:1};
  const controls=mapTools(element,stage,camera,world,scene.nodes,()=>tools,state,false,32);
  controls.frame(.02,800/480);
  for(const point of [[-3,1],[4,0],[2,3]]){
    const v=new T.Vector3(point[0],0,point[1]).project(camera);
    setup.palette.current('crate_a',80+(v.x+1)*400,20+(1-v.y)*240,true);
    const hit=drops.at(-1);
    assert.ok(Math.hypot(point[0]-hit.x,point[1]-hit.z)<1e-6);
  }
  // Grid visibility is independent of snapping. Turning on snap alone keeps
  // the overview clean. The cursor still follows the snapped placement.
  const grids=()=>stage.getObjectsByProperty('type','GridHelper');
  tools={...setup,grid:'0.5 m'};
  controls.frame(.02,800/480);
  assert.equal(grids().length,0);
  tools={...tools,gridVisible:true};
  controls.frame(.02,800/480);
  assert.equal(grids().length,1);
  const cursor=stage.children.find(n=>n instanceof T.Box3Helper);
  const mouse={clientX:583,clientY:325};
  setup.palette.current('crate_a',mouse.clientX,mouse.clientY,false);
  assert.ok(cursor.visible);
  const center=cursor.box.getCenter(new T.Vector3());
  assert.ok(Number.isInteger(center.x*2)&&Number.isInteger(center.z*2));
  element.onpointerleave();
  assert.equal(cursor.visible,false);
  // Use the same fitted span as the editor. Pixel views round to a whole
  // device pixel, so allow at most one pixel of drift around the pointer.
  const fit=()=>scene.frame(camera,800,480,state.focus,world.camera.turn,state.zoom*480/world.camera.ppu/32);
  fit();
  setup.palette.current('crate_a',mouse.clientX,mouse.clientY,true);
  const anchor=drops.at(-1);
  listeners.get('wheel')({...mouse,deltaY:-100,deltaMode:0,preventDefault(){}});
  fit();
  assert.ok(state.zoom>1&&Math.abs(state.focus.y)<1e-6);
  const projected=new T.Vector3(anchor.x,0,anchor.z).project(camera);
  assert.ok(Math.abs(80+(projected.x+1)*400-mouse.clientX)<1);
  assert.ok(Math.abs(20+(1-projected.y)*240-mouse.clientY)<1);
  // Export supports navigation without allowing a placement or selecting a model.
  tools={...tools,mode:'Overview',placing:'crate_a'};
  controls.frame(.02,800/480);
  assert.equal(grids().length,0);
  const count=drops.length,focus=state.focus.clone();
  const ev={...mouse,button:0,pointerId:3};
  element.onpointerdown(ev);element.onpointerup({...ev,type:'pointerup'});
  setup.palette.current('crate_a',mouse.clientX,mouse.clientY,true);
  assert.equal(drops.length,count);
  element.onpointerdown(ev);
  element.onpointermove({...ev,clientY:ev.clientY+40});
  element.onpointerup({...ev,type:'pointerup',clientY:ev.clientY+40});
  assert.ok(focus.distanceTo(state.focus)>0&&Math.abs(state.focus.y-focus.y)<1e-6);
  controls.zoomBy(.0001);assert.equal(state.zoom,.28);
  controls.zoomBy(100);assert.equal(state.zoom,10);
  tools={...setup,mode:'Checks',view:{walk:true}};
  const view=controls.frame(.03,800/480);
  assert.equal(grids().length,0);
  assert.equal(view.position.y,1.6);
  const startZ=view.position.z;
  element.onkeydown({type:'keydown',code:'KeyW',preventDefault(){},stopPropagation(){}});
  controls.frame(.03,800/480);assert.ok(view.position.z<startZ);
  controls.dispose();assert.equal(setup.palette.current,undefined);assert.equal(listeners.size,0);
  scene.dispose();
  global.window={__TAURI__:{core:{invoke(cmd,args){
    assert.equal(cmd,'export_world');
    const manifest=JSON.parse(args.world);
    assert.deepEqual(manifest.settings.route,route);
    assert.equal(manifest.markers[1].id,goal.cursor);
    assert.ok(manifest.items.some(p=>p.key.startsWith('lane_')&&!Number.isInteger(p.turn)));
    assert.equal(manifest.report.coverage,undefined);
    assert.equal(manifest.report.reachable,manifest.report.goals);
    assert.ok(manifest.report.triangles>1000);
    assert.ok(manifest.assets.find(a=>a.id===anim).clips.length>=47);
    for(const asset of manifest.assets){
      assert.ok(args.models[asset.id].startsWith('Z2xURg'));
      if(args.engine==='Unity')assert.ok(asset.meshes.some(m=>m.positions.length>=9&&m.triangles.length%3===0));
      if(args.engine==='Roblox')assert.ok(asset.boxes.length>0);
    }
    if(args.engine==='Roblox'&&process.env.ULTRA_WORLD_FIXTURE==='1'){
      fs.mkdirSync('dist/WorldRojoTest',{recursive:true});
      fs.writeFileSync('dist/WorldRojoTest/world.json',args.world);
    }
    if(args.engine==='Unreal'&&process.env.ULTRA_WORLD_FIXTURE==='1'){
      const root='dist/WorldEditorTest',dir=root+'/UltraWorlds/W2048_1234567891011';
      fs.mkdirSync(root+'/Content',{recursive:true});
      fs.mkdirSync(dir+'/Models',{recursive:true});
      fs.writeFileSync(root+'/UltraPreview.uproject',JSON.stringify({FileVersion:3,EngineAssociation:'5.9',
        Plugins:['PythonScriptPlugin','EditorScriptingUtilities','Interchange'].map(Name=>({Name,Enabled:true}))}));
      fs.copyFileSync('src-tauri/src/world/import_world.py',dir+'/import_world.py');
      fs.writeFileSync(dir+'/world.json',args.world);
      for(const [id,b64] of Object.entries(args.models))fs.writeFileSync(dir+'/Models/'+id+'.glb',Buffer.from(b64,'base64'));
    }
    return 'exported';
  }}}};
  for(const engine of ['Roblox','Unity','Unreal','three.js'])assert.equal(await exportWorld(1,engine,world,assets,[hero],()=>{}),'exported');
  for(const model of loaded.values())release(model);
}
main().catch(e=>{console.error(String(e).slice(0,400));process.exitCode=1});
