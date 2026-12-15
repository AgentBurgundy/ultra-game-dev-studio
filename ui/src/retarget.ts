import * as THREE from 'three';

export type RootMode='in-place'|'travel';
export type Proposal={path:string;root:RootMode;links:[string,string][];scale:number;unmapped:string[]};
export type Projection={source:ArrayBuffer;root:RootMode;path:string;ready:(result:Proposal)=>void};

// Recognize a small set of common naming conventions. Do not guess between
// ambiguous names or use the root control as a substitute for the pelvis.
function key(name:string){
  let id=name.toLowerCase().replace(/[^a-z0-9]/g,'').replace(/^(mixamorig\d*|bip0*1|def)/,'');
  id=id.replace(/^left/,'').replace(/^right/,'')+(id.startsWith('left')?'l':id.startsWith('right')?'r':'');
  return id.replace(/^pelvis$|^hip$/,'hips').replace(/^upperarm([lr])$/,'arm$1').replace(/^lowerarm([lr])$/,'forearm$1')
    .replace(/^thigh([lr])$/,'upleg$1').replace(/^(calf|shin)([lr])$/,'leg$2').replace(/^spine0+/,'spine');
}

function skeleton(scene:THREE.Object3D,source=false){
  const bones=new Set<THREE.Bone>();
  scene.updateMatrixWorld(true);
  scene.traverse(o=>{if(o instanceof THREE.SkinnedMesh)for(const b of o.skeleton.bones)bones.add(b)});
  if(source&&!bones.size)scene.traverse(o=>{if(o instanceof THREE.Bone)bones.add(o)});
  const named=new Map<string,THREE.Bone|null>(),bounds=new THREE.Box3();
  for(const b of bones){
    const id=key(b.name);
    if(id)named.set(id,named.has(id)?null:b);
    bounds.expandByPoint(b.getWorldPosition(new THREE.Vector3()));
  }
  return {named,height:bounds.getSize(new THREE.Vector3()).y};
}
const world=(bone:THREE.Object3D|null)=>bone?.getWorldQuaternion(new THREE.Quaternion())??new THREE.Quaternion();

// Build a disposable take on a newly loaded target. All values are derived
// from the source take and both rest poses. Neither GLB is modified on disk.
export function proposeMotion(source:THREE.Object3D,target:THREE.Object3D,clip:THREE.AnimationClip,path:string,root:RootMode){
  const from=skeleton(source,true),to=skeleton(target);
  const hips=from.named.get('hips'),dest=to.named.get('hips');
  if(!hips||!dest)throw Error('No unique hips or pelvis joint on the '+(!hips?'source':'target')+' rig. Choose a skinned GLB with named hips.');
  if(!(clip.duration>0&&clip.duration<=120))throw Error('Choose a clip up to two minutes long.');
  const ratio=from.height>0&&to.height>0?to.height/from.height:1;
  const links:[string,string][]=[];
  const unmapped:string[]=[];
  const tracks:THREE.KeyframeTrack[]=[];
  const map=new Map<string,[THREE.Bone,THREE.Bone]>();
  for(const [id,bone] of from.named){
    if(!bone)continue;
    const match=to.named.get(id);
    if(!match){unmapped.push(bone.name);continue}
    links.push([bone.name,match.name]);
    map.set(bone.name,[bone,match]);
  }
  for(const track of clip.tracks){
    const {nodeName,propertyName}=THREE.PropertyBinding.parseTrackName(track.name);
    const pair=map.get(nodeName);
    if(!pair||propertyName!=='quaternion')continue;
    if(track.getValueSize()!==4)throw Error('Cubic rotation keys require engine retargeting.');
    const [a,b]=pair;
    const pre=world(b.parent).invert().multiply(world(a.parent));
    const post=world(a).invert().multiply(world(b));
    const values=new Float32Array(track.values.length);
    const q=new THREE.Quaternion();
    for(let i=0;i<values.length;i+=4)q.fromArray(track.values,i).premultiply(pre).multiply(post).normalize().toArray(values,i);
    tracks.push(new THREE.QuaternionKeyframeTrack(b.uuid+'.quaternion',track.times,values,track.getInterpolation()));
  }
  // Root travel may live above the hips. Sample both hierarchies together
  // so turns on the target parent do not rotate the displacement twice.
  const mixer=new THREE.AnimationMixer(source);
  const action=mixer.clipAction(clip).setLoop(THREE.LoopOnce,1).play();
  action.clampWhenFinished=true;
  const pose=new THREE.AnimationMixer(target);
  const rotations=new THREE.AnimationClip('Preview pose',clip.duration,[...tracks]);
  pose.clipAction(rotations).setLoop(THREE.LoopOnce,1).play().clampWhenFinished=true;
  const count=Math.ceil(clip.duration*60);
  const times=[],positions=[];
  const origin=new THREE.Vector3(),position=new THREE.Vector3();
  const rest=dest.getWorldPosition(new THREE.Vector3());
  try{
    for(let i=0;i<=count;i++){
      const time=i*clip.duration/count;
      mixer.setTime(time);hips.getWorldPosition(position);
      if(i===0)origin.copy(position);
      position.sub(origin).multiplyScalar(ratio);
      if(root==='in-place')position.x=position.z=0;
      pose.setTime(time);
      position.add(rest);
      dest.parent?.worldToLocal(position);
      if(!Number.isFinite(position.lengthSq()))throw Error('The preview produced invalid hip positions.');
      positions.push(position.x,position.y,position.z);times.push(time);
    }
  }finally{
    mixer.stopAllAction();mixer.uncacheRoot(source);
    pose.stopAllAction();pose.uncacheRoot(target);
    target.updateMatrixWorld(true);
  }
  tracks.push(new THREE.VectorKeyframeTrack(dest.uuid+'.position',times,positions));
  if(!tracks.some(t=>t.values.some((v,i)=>Math.abs(v-t.values[i%t.getValueSize()])>1e-6)))
    throw Error('No changing motion maps to this rig with the selected root mode. Check the joint names or try travel.');
  return {clip:new THREE.AnimationClip(clip.name,clip.duration,tracks),proposal:{path,root,links,scale:ratio,unmapped}};
}
