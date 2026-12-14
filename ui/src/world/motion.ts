import * as T from 'three';
import type {Clip} from './kit.ts';

export function motionChecks(model:T.Object3D,animation:T.AnimationClip,clip:Clip){
  const joints:T.Bone[]=[],issues:string[]=[];
  let bad=0,vertices=0;
  model.traverse(n=>{
    if(n instanceof T.Bone)joints.push(n);
    if(!(n instanceof T.SkinnedMesh))return;
    const {skinWeight:w,skinIndex:b}=n.geometry.attributes;
    if(!w||!b){issues.push('Missing skin data on '+n.name);return}
    for(let i=0;i<w.count;i++){
      let total=0,invalid=false;
      for(let k=0;k<4;k++){
        const weight=w.getComponent(i,k),index=b.getComponent(i,k);
        total+=weight;
        if(weight<0||weight>0&&(!Number.isInteger(index)||!n.skeleton.bones[index]))invalid=true;
      }
      vertices++;if(invalid||!isFinite(total)||Math.abs(total-1)>.01)bad++;
    }
  });
  if(bad)issues.push(bad+' of '+vertices+' vertices have invalid joint weights or indices');
  if(!animation.duration||!joints.length)return issues.concat('No measurable skeletal pose');
  const mixer=new T.AnimationMixer(model),act=mixer.clipAction(animation);
  act.setLoop(T.LoopOnce,1);act.clampWhenFinished=true;act.play();
  const feet=joints.filter(b=>/foot|ankle|toe/i.test(b.name)),start=joints.map(()=>new T.Vector3());
  const samples=feet.map(()=>[] as T.Vector3[]);
  let change=0,seam=0;
  for(let i=0;i<=32;i++){
    mixer.setTime(i*animation.duration/32);
    model.updateMatrixWorld(true);
    joints.forEach((bone,j)=>{
      const v=bone.getWorldPosition(new T.Vector3());
      if(!i)start[j].copy(v);
      change=Math.max(change,v.distanceTo(start[j]));
      if(i===32)seam=Math.max(seam,v.distanceTo(start[j]));
    });
    feet.forEach((bone,j)=>samples[j].push(bone.getWorldPosition(new T.Vector3())));
  }
  mixer.stopAllAction();mixer.uncacheRoot(model);
  if(!isFinite(change)||change<.001)issues.push('No measurable joint travel across 33 samples');
  if(clip.loop&&seam>.075)issues.push('Loop seam · '+seam.toFixed(2)+' units of joint displacement');
  if(clip.speed>0&&feet.length){
    const drift=samples.map(points=>{
      const floor=Math.min(...points.map(v=>v.y));
      let distance=0,frames=0;
      for(let i=1;i<points.length;i++){
        const a=points[i-1],b=points[i];
        if(Math.max(a.y,b.y)>floor+.035)continue;
        distance+=Math.hypot(a.x-b.x,b.z-a.z+clip.speed*animation.duration/32);frames++;
      }
      return frames>2?distance*32/frames/animation.duration:0;
    });
    const worst=Math.max(...drift);
    if(worst>.35*clip.speed)issues.push('Possible foot slide · '+feet[drift.indexOf(worst)].name+' · '+worst.toFixed(2)+' units/s near floor (+Z in-place estimate)');
  }
  return issues;
}
