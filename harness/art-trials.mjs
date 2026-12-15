import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../ui/node_modules/three/build/three.module.js';
import {rigExample} from './rig-fixture.mjs';
import {sourceIssue,trialModelIssue,digestOf} from '../ui/src/trialModel.ts';
import {staleReview} from '../ui/src/trials.ts';
import {comparisonClock,measureDrift} from '../ui/src/compareMotion.ts';
import {unityClipIssue} from '../ui/src/delivery.ts';
import {oppositeJoint,influences} from '../ui/src/skinWeights.ts';
import {proposeMotion} from '../ui/src/retarget.ts';
import {motionDraft,motionForBuild,motionPacks,motionPath} from '../ui/src/motionLibraryData.ts';
import {assetOrder} from '../ui/src/assetInstall.ts';

function model(change=()=>{}){
  const {doc,bin,glb}=rigExample();
  doc.nodes[0].skin=0;doc.skins=[{joints:[1]}];
  doc.animations=[{name:'Idle',samplers:[{input:3,output:4}],channels:[{sampler:0,target:{node:1,path:'rotation'}}]}];
  const extra=change(doc,bin);
  if(Buffer.isBuffer(extra))doc.buffers[0].byteLength=extra.length;
  return glb(doc,Buffer.isBuffer(extra)?extra:bin);
}
function newTake(doc,bin){
  doc.animations[0].name='Run';
  bin.writeFloatLE(.6,128);bin.writeFloatLE(.8,132);
}
test('Trial inputs must have reachable joints and each vertex must be normalized',()=>{
  assert.equal(sourceIssue(model(),'animation'),undefined);
  assert.match(sourceIssue(model(d=>d.scenes[0].nodes=[0]),'animation'),/disconnected/);
  assert.match(sourceIssue(model((d,b)=>{b.fill(0,64,80)}),'animation'),/vertex 1/);
  assert.match(sourceIssue(model((d,b)=>{b[36]=5}),'animation'),/Vertex 0 references joint 5/);
});
test('Only the new first take qualifies even if a source idle plays on the weighted skeleton',async()=>{
  const staticFirst=model((d,b)=>{
    const first=structuredClone(d.animations[0]);first.name='Run';first.samplers[0].output=5;
    d.animations.unshift(first);d.accessors.push({...d.accessors[4],bufferView:5});
    d.bufferViews.push({buffer:0,byteOffset:b.length,byteLength:32});
    return Buffer.concat([b,b.subarray(104,120),b.subarray(104,120)]);
  });
  for(const kind of ['animation','rig']){
    assert.match(await trialModelIssue(model(),staticFirst,kind),/First take/);
    assert.match(await trialModelIssue(model(),model(d=>d.animations[0].name='Run'),kind),/repeats/);
    assert.equal(await trialModelIssue(model(),model(newTake),kind),undefined);
  }
  assert.match(await trialModelIssue(model(),model((d,b)=>{newTake(d,b);delete d.animations[0].name}),'animation'),/name/);
});
test('Character comparison tolerates JSON reordering while reporting geometry, material and bind changes',async()=>{
  const reordered=model((d,b)=>{newTake(d,b);const asset=d.asset;delete d.asset;d.asset={...asset,extras:{exportDate:'today'}}});
  assert.equal(await trialModelIssue(model(),reordered,'animation'),undefined);
  const changed=(fn,kind='animation')=>trialModelIssue(model(),model((d,b)=>{newTake(d,b);fn(d,b)}),kind);
  assert.match(await changed((d,b)=>b.writeFloatLE(2,12),'rig'),/rest geometry/);
  assert.match(await changed(d=>{d.materials=[{}];d.meshes[0].primitives[0].material=0}),/material slots/);
  assert.match(await changed(d=>d.nodes[1].translation=[0,1,0]),/bind pose/);
});
test('Fresh review is required per lane, including legacy picks without a recorded digest',async()=>{
  const first=await digestOf(model()),next=await digestOf(model(newTake));
  const t={notes:'Keep the sleeve',pick:'A',A:{ratings:[5],reviewed:first},B:{ratings:[3],reviewed:next}};
  assert.equal(staleReview(t,'A',first),false);
  assert.equal(staleReview(t,'A',next),true);
  assert.equal(staleReview(t,'B',next),false);
  assert.deepEqual(t.B.ratings,[3]);assert.equal(t.notes,'Keep the sleeve');
  assert.equal(staleReview({...t,A:{}},'A',first),true);
});
test('Linked preview clocks keep elapsed time, normalized phase and independent contact marks distinct',()=>{
  const clock=mode=>comparisonClock(mode,[1,2],[.7,.3]);
  assert.deepEqual([0,1].map(i=>clock('phase').time(i,.5)),[.5,1]);
  assert.deepEqual([0,1].map(i=>clock('elapsed').time(i,.25)),[.5,.5]);
  assert.equal(clock('elapsed').time(0,1),1);
  assert.equal(clock('elapsed').time(1,1),2);
  assert.equal(clock('elapsed').time(1,1/60),1/30);
  const both=clock('contact'),p=both.progress(0,.7);
  assert.ok(Math.abs(both.time(1,p)-.3)<1e-9);
});
test('Contact measurements retain cm and worst time relative to support, with missing points unknown',()=>{
  const plant=slip=>measureDrift('plant',0,1,30,time=>({x:(time+time*slip)-time,y:0,z:0}));
  assert.ok(Math.abs(plant(.05).cm-5)<1e-8);assert.equal(plant(.05).at,1);
  assert.equal(plant(0).cm,0);
  assert.equal(measureDrift('socket',0,1,30,()=>undefined),undefined);
  assert.equal(measureDrift('socket',0,1,30,()=>({x:0,y:.03,z:.04})).cm,5);
});
test('Unity clip curves compare scalar and vector values numerically and use active Hermite tangents',()=>{
  function issue(a,b,out=0,into=0,extra=''){
    const yaml=['--- !u!74 &1','AnimationClip:','  m_FloatCurves:','  - curve:','      m_Curve:',
      '      - time: 0','        value: '+a,'        outSlope: '+out,
      '      - time: 1','        value: '+b,'        inSlope: '+into,extra].join('\n');
    return unityClipIssue(new TextEncoder().encode(yaml).buffer);
  }
  assert.match(issue('1.00','1.0'),/No changing/);
  assert.equal(issue('1.000','1e0',2,-2),undefined);
  assert.equal(issue(0,1),undefined);
  const zero='{x: 0, y: 0, z: 0}';
  assert.match(issue(zero,'{y: 0.00, x: -0, z: 0.0}',zero,zero),/No changing/);
  assert.equal(issue(zero,'{x: 0, y: 1, z: 0}',zero,zero),undefined);
  assert.match(issue(0,1,0,0,'        weightedMode: 1'),/Verify/);
});
function character(hip='Hips',height=1){
  const mesh=new THREE.SkinnedMesh(),hips=new THREE.Bone(),hand=new THREE.Bone();
  hips.name=hip;hand.name='Wrist_L';hand.position.y=height;hips.add(hand);mesh.add(hips);
  mesh.bind(new THREE.Skeleton([hips,hand]));
  return mesh;
}
test('Joint inspection reads actual vertex contributions and pairs mirrored names',()=>{
  const mesh=character();
  mesh.geometry.setAttribute('skinIndex',new THREE.Uint16BufferAttribute([1,0,1,0],4));
  mesh.geometry.setAttribute('skinWeight',new THREE.Float32BufferAttribute([.5,.25,.25,0],4));
  assert.deepEqual([...influences(mesh,0)],[[1,.75],[0,.25]]);
  assert.equal(oppositeJoint(['Wrist_L','Wrist_R'],0),1);
  assert.equal(oppositeJoint(['LeftWrist','RightWrist'],1),0);
  assert.equal(oppositeJoint(['Chest','Spine'],0),-1);
});
test('Actual target rig receives a local take and the draft includes its exact path, root handling and mapped joints',()=>{
  const source=character(),hero=character('Pelvis',2);
  const clip=new THREE.AnimationClip('Run',1,[new THREE.VectorKeyframeTrack('Hips.position',[0,1],[0,0,0,1,.5,0])]);
  const apply=(rig,path,mode)=>proposeMotion(source,rig,clip,path,mode);
  const a=apply(hero,'Art/Hero.glb','travel'),b=apply(character('Hip'),'Art/Second.glb','in-place');
  assert.equal(a.clip.tracks[0].values.at(-3),2);
  assert.equal(b.clip.tracks[0].values.at(-3),0);
  assert.equal(b.clip.tracks[0].values.at(-2),.5);
  assert.deepEqual(a.proposal.links[0],['Hips','Pelvis']);
  assert.notEqual(a.proposal.path,b.proposal.path);
  assert.throws(()=>apply(character('Chest'),'Art/Prop.glb','travel'),/hips/);
  const pack=motionPacks[0],name=pack.clips[0].name;
  const draft=motionDraft(pack,name,motionPath(pack),a.proposal);
  assert.ok(draft.includes(JSON.stringify(a.proposal)));
  assert.deepEqual(motionForBuild(draft,assetOrder(draft)).clips,[name]);
});
test('A retargeted rotation animates the selected character relative to its own rest pose',()=>{
  const source=character(),hero=character('Pelvis');
  const wrist=hero.skeleton.bones[1];
  wrist.rotation.y=.4;
  const rest=wrist.quaternion.clone();
  const clip=new THREE.AnimationClip('Reach',1,[
    new THREE.QuaternionKeyframeTrack('Wrist_L.quaternion',[0,1],[0,0,0,1,0,0,1,0]),
  ]);
  const result=proposeMotion(source,hero,clip,'Art/Hero.glb','in-place');
  assert.ok(rest.angleTo(wrist.quaternion)<1e-5);
  const mixer=new THREE.AnimationMixer(hero);
  mixer.clipAction(result.clip).play();mixer.setTime(.5);
  assert.ok(Math.abs(rest.angleTo(wrist.quaternion)-Math.PI/2)<1e-5);
});
