import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ShaderMaterial} from '../ui/node_modules/three/build/three.module.js';
import {loadAsset,release} from '../ui/src/world/assets.ts';
import {bindModel,skinVertex} from '../ui/src/shaderModel.ts';
import {shaderControls,bindingValues} from '../ui/src/shaderControls.ts';
import {freshShader,parseShader,findTemplate} from '../ui/src/shaderDraft.ts';
import {clipped,measureExposure} from '../ui/src/postScopes.ts';
import {looks,serializePost,parsePost} from '../ui/src/postStudioData.ts';
import {newPiece,revise,latest} from '../ui/src/pieces.ts';
import {readPackage,packagePiece,receivePiece,updateAllowed} from '../ui/src/pieceTransfer.ts';
import {starterCue} from '../ui/src/eventDesign.ts';

test('material audition keeps a project rig moving while only the chosen slot changes',async t=>{
  const file=new URL('../ui/public/world-kit/figures/figure_anims_humanoid.glb',import.meta.url);
  const bytes=readFileSync(file);
  // Node has no image decoder. Keep the actual GLB, joints, keys, UVs and
  // Three loader. Only the embedded palette's bitmap is a stand-in.
  for(const [key,value] of [['self',globalThis],['createImageBitmap',async()=>({close(){}})]]){
    const old=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,value});
    t.after(()=>{if(old)Object.defineProperty(globalThis,key,old);else delete globalThis[key]});
  }
  const {model}=await loadAsset(new Blob([bytes]));
  const body=model.scene.getObjectByProperty('isSkinnedMesh',true);
  const jacket=body.clone();
  jacket.name='Jacket';jacket.material=body.material.clone();
  body.parent.add(jacket);
  const base=body.material,cloth=jacket.material;
  const shader=new ShaderMaterial();
  const binding=bindModel(model.scene,model.animations,shader);
  const slot=binding.slots.findIndex(s=>s.startsWith('Jacket'));
  assert.ok(slot>=0);
  binding.play(binding.clips.indexOf('walk'),0);
  binding.select(slot);
  assert.equal(body.material,base);
  assert.equal(jacket.material,shader);
  const pose=()=>body.skeleton.bones.map(b=>b.quaternion.toArray());
  const start=pose();
  binding.mixer.update(.2);
  assert.notDeepEqual(pose(),start);
  const at=pose();
  binding.select(null);
  assert.deepEqual(pose(),at);
  assert.equal(jacket.material,cloth);
  assert.equal(binding.mixer.time,.2);
  assert.equal(jacket.skeleton,body.skeleton);
  assert.match(skinVertex(freshShader(findTemplate('toon')).vertex),/skinning_vertex/);
  binding.dispose();release(model);shader.dispose();
  assert.deepEqual(readFileSync(file),bytes);
});

test('custom floats, color, sampler and project target survive a shader package round trip',()=>{
  const shader=freshShader(findTemplate('toon'));
  const src='uniform float gloss; // @range(-1, 2, 0.5, 0.01)\nuniform float bias;\nuniform vec3 accent; // @color(#ee9966)\nuniform sampler2D glitter;\n/* uniform float fake; */';
  const controls=shaderControls('uniform float gloss; // @range(-1, 2, 0.5, 0.01)',src);
  assert.deepEqual(controls.map(c=>c.kind),['float','float','color','texture']);
  assert.deepEqual(bindingValues(controls),{gloss:.5,bias:0,accent:'#ee9966',glitter:''});
  const bindings={gloss:1.5,bias:.3,accent:'#113355',glitter:'Art/Noise.png'};
  Object.assign(shader,{model:'Art/Runner.glb',slot:2,clip:5,bindings,fragment:src+'\n'+shader.fragment});
  const loaded=parseShader(JSON.stringify(shader));
  assert.deepEqual(loaded,shader);
  assert.deepEqual(bindingValues(shaderControls(loaded.vertex,loaded.fragment,loaded.bindings)),bindings);
  assert.equal(parseShader(JSON.stringify({...shader,model:'../bad.glb'})),undefined);
  assert.equal(parseShader(JSON.stringify({...shader,bindings:{glitter:'https://x/a.png'}})),undefined);
  const pkg=packagePiece(newPiece('shader',shader.name,JSON.stringify(shader)));
  assert.deepEqual(pkg.dependencies,['Art/Noise.png','Art/Runner.glb']);
  assert.deepEqual(parseShader(pkg.versions[0].content),shader);
});

test('only the overexposed capture is flagged and the clipping mask selects bright pixels',()=>{
  const mask=new Uint8ClampedArray(8);
  const frames=[55,124,255].map(value=>measureExposure(new Uint8ClampedArray([value,value,value,255,120,120,120,255]),mask));
  assert.deepEqual(frames.map(clipped),[false,false,true]);
  assert.equal(frames[2].bins[63],1);
  assert.equal(frames[2].high,.5);
  assert.deepEqual([...mask],[255,42,75,200,0,0,0,0]);
});

test('share v3, fork a collaborator grade and fast-forward without disclosing or overwriting local work',()=>{
  const piece=looks.slice(1,3).reduce((p,l)=>revise(p,serializePost(l)),newPiece('post','Gate',serializePost(looks[0])));
  piece.draft='private draft';
  piece.lines.push({who:'you',text:'private chat',version:1});
  piece.jobs.push({id:234,project:8,version:1});
  const transfer=JSON.stringify(packagePiece(piece));
  assert.doesNotMatch(transfer,/private|jobs|lines|draft/);
  const copy=receivePiece(readPackage(transfer),'import');
  assert.equal(copy.versions.length,3);
  assert.equal(copy.id,piece.id);
  assert.deepEqual(copy.lines,[]);
  const variant=revise(copy,serializePost(looks[4]));
  const pkg=readPackage(JSON.stringify(packagePiece(variant)));
  const fork=receivePiece(pkg,'fork',piece);
  assert.notEqual(fork.id,piece.id);
  assert.equal(fork.versions.length,4);
  assert.equal(piece.versions.length,3);
  assert.deepEqual(parsePost(latest(piece).content),looks[2]);
  assert.deepEqual(parsePost(latest(fork).content),looks[4]);
  assert.equal(updateAllowed(pkg,piece),true);
  const next=receivePiece(pkg,'update',piece);
  assert.deepEqual(next.lines,piece.lines);
  assert.deepEqual(next.versions,variant.versions);
  assert.throws(()=>receivePiece(pkg,'update',revise(piece,serializePost(looks[3]))));
  assert.throws(()=>receivePiece(pkg,'update',{...piece,brief:'local edits'}));
  assert.throws(()=>readPackage(JSON.stringify({...pkg,dependencies:['../bad']})));
  assert.throws(()=>readPackage(JSON.stringify({...pkg,version:99})));
  assert.throws(()=>readPackage(JSON.stringify({...pkg,versions:[{...latest(copy),content:'{}'}]})));
});

test('audio dependencies travel as project references, never unknown editor data',()=>{
  const cue=starterCue();
  Object.assign(cue.layers[0],{source:'file',path:'Audio/Cue.wav',draft:'private'});
  const pkg=packagePiece(newPiece('audio','Step',JSON.stringify(cue)));
  assert.deepEqual(pkg.dependencies,['Audio/Cue.wav']);
  assert.doesNotMatch(JSON.stringify(pkg),/private/);
});
