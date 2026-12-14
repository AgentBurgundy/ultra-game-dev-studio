import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import {clone} from 'three/examples/jsm/utils/SkeletonUtils.js';
import {createWorld,playMotion,fitGear} from '../src-tauri/src/world/three.mjs';
import {piece} from '../ui/src/world/kit';
import {generate,defaults} from '../ui/src/world/layout';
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
  const world=generate(defaults,new Map([...assets].map(([id,a])=>[id,a.piece])));
  const scene=createWorld(T,world,templates,clone);
  assert.equal(scene.nodes.size,world.items.length);assert.deepEqual(scene.missing,[]);
  const camera=new T.OrthographicCamera();
  for(let k=0;k<8;k++){scene.frame(camera,800,480,new T.Vector3(),k);assert.ok(camera.matrixWorld.elements.every(Number.isFinite))}
  scene.dispose();
  global.window={__TAURI__:{core:{invoke(cmd,args){
    assert.equal(cmd,'export_world');
    const manifest=JSON.parse(args.world);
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
