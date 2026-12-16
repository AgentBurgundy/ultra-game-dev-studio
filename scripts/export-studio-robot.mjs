#!/usr/bin/env node
// node --experimental-strip-types scripts/export-studio-robot.mjs [--check]
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import * as T from '../ui/node_modules/three/build/three.module.js';
import {GLTFExporter} from '../ui/node_modules/three/examples/jsm/exporters/GLTFExporter.js';
import {mergeGeometries,mergeVertices} from '../ui/node_modules/three/examples/jsm/utils/BufferGeometryUtils.js';
import {buildSampleRig,poseWalk,resetPose} from '../ui/src/samples.ts';
import {loadAsset,release} from '../ui/src/world/assets.ts';
import {motionChecks} from '../ui/src/world/motion.ts';

// GLTFExporter's binary path calls this browser API twice, both times on a Blob.
globalThis.FileReader ??= class {
  async readAsArrayBuffer(blob){
    this.result=await blob.arrayBuffer();
    this.onloadend();
  }
};

const rig=buildSampleRig();
const {root,bones,boneByName,meshes}=rig;
root.updateMatrixWorld(true);

// Bake each piece into the common bind space. Rigid parts follow their original
// joint at full weight, with a single skin and one primitive per finish.
const finishes=new Map();
for(const mesh of meshes){
  const joint=bones.indexOf(mesh.parent);
  assert(joint>=0);
  mesh.removeFromParent();
  const geometry=mesh.geometry.applyMatrix4(mesh.matrixWorld);
  geometry.deleteAttribute('uv');
  const indexed=mergeVertices(geometry,1e-6);
  const count=indexed.attributes.position.count;
  const indices=new T.Uint8BufferAttribute(new Uint8Array(count*4),4);
  const weights=new T.Float32BufferAttribute(new Float32Array(count*4),4);
  for(let i=0;i<count;i++){
    indices.setX(i,joint);
    weights.setX(i,1);
  }
  indexed.setAttribute('skinIndex',indices);
  indexed.setAttribute('skinWeight',weights);
  if(!finishes.has(mesh.material))finishes.set(mesh.material,[]);
  finishes.get(mesh.material).push(indexed);
}
const groups=Array.from(finishes.values(),parts=>mergeGeometries(parts));
const body=new T.SkinnedMesh(mergeGeometries(groups,true),[...finishes.keys()]);
body.name='Studio Robot';
root.add(body);
body.bind(new T.Skeleton(bones));

function poseIdle(rig,phase){
  const breath=Math.sin(phase*Math.PI*2);
  rig.boneByName.chest.rotation.x=-.025*breath;
  rig.boneByName.head.rotation.y=.08*Math.cos(phase*Math.PI*2);
  rig.boneByName.armL.rotation.z=rig.restRotation.armL.z+.025*breath;
  rig.boneByName.armR.rotation.z=rig.restRotation.armR.z-.025*breath;
}

function loop(name,seconds,pose){
  const times=[],positions=[],rotations=bones.map(()=>[]);
  for(let frame=0;frame<=32;frame++){
    pose(rig,(frame%32)/32);
    times.push(seconds*frame/32);
    positions.push(...boneByName.hips.position);
    bones.forEach((bone,i)=>rotations[i].push(...bone.quaternion));
  }
  resetPose(rig);
  return new T.AnimationClip(name,seconds,[
    new T.VectorKeyframeTrack('hips.position',times,positions),
    ...bones.map((bone,i)=>new T.QuaternionKeyframeTrack(bone.name+'.quaternion',times,rotations[i])),
  ]).optimize();
}
const animations=[loop('walk',1,poseWalk),loop('idle',2,poseIdle)];
const bytes=await new GLTFExporter().parseAsync(root,{binary:true,animations});

// Exercise the same embedded-only loader and skeletal checks as World Workshop.
const {model,info}=await loadAsset(new Blob([bytes]));
assert.deepEqual(info.bones,bones.map(bone=>bone.name));
assert.deepEqual(model.animations.map(a=>[a.name,a.duration]),[['walk',1],['idle',2]]);
for(const clip of model.animations){
  assert.deepEqual(motionChecks(model.scene,clip,{loop:true,speed:clip.name==='walk'?1.6:0}),[]);
}
release(model);

const output=new URL('../ui/public/studio-robot/robot.glb',import.meta.url);
if(process.argv.includes('--check')){
  assert(readFileSync(output).equals(Buffer.from(bytes)),'Regenerate robot.glb from the sample rig.');
}else{
  mkdirSync(new URL('.',output),{recursive:true});
  writeFileSync(output,new Uint8Array(bytes));
}
console.log(`Studio robot · ${info.bones.length} joints · ${info.tris} triangles · ${bytes.byteLength} bytes`);
