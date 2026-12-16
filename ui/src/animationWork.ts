import {wantsClips} from './commands.ts';
import {unityEngine} from './planning.ts';
import type {Step} from './workflow';
import type {Entry} from './game';
import type {Job} from './specialists';

export type ClipOrder={brief:string;assetsOnly:boolean};

export function clipOrder(input:string):ClipOrder|undefined{
  if(!wantsClips(input))return;
  return {brief:input.trim().slice(0,1500),assetsOnly:/\b(?:(?:assets?|animations?|clips?) only|only (?:the )?(?:animations?|clips?)|no integration|without integration)\b/i.test(input)};
}

export const clipBoundary='This is a request for original playable animation clips on the existing rig. Assign the Animator to author the actual motion. Reuse existing character meshes, rig, sockets, bindings and imports. Never replace the player or order a new model, rig or concept sheet. Tuning the old controller or renaming old clips alone is insufficient. Specify the requested clip names, timing, contacts, root motion and transition points in the shared slice.';

export function clipFolder(engine:string,id:number){
  const root=unityEngine(engine)?'Assets':engine==='Roblox'?'src/shared':engine==='Unreal'?'Content':'src/game';
  return root+'/Animations/plan-'+id;
}

// Keep an existing export pipeline, dependencies and timing notes intact.
// Fill a missing authoring step if the planner only assigned controller work.
export function clipSteps(plan:Job,steps:Step[],order:ClipOrder):Step[]{
  const unity=unityEngine(plan.spec.engine);
  const folder=clipFolder(plan.spec.engine,plan.id);
  const delivery=unity?'Save new native Unity .anim clips in your assigned folder. Use the existing skeleton paths and avatar. Verify non-empty curves against the imported rig. Keep existing source meshes intact.':
    'Deliver new engine-compatible animation tracks in your assigned folder using the existing rig and animation system. Verify actual playback and named tracks.';
  const authored=steps.filter(t=>t.role==='animation'&&t.scope.split(',').some(path=>
    /\.(?:glb|fbx|anim|gltf|rbxm|rbxmx)$/i.test(path.trim())||/(?:^|[\\/])(?:clips|animations?)(?:[\\/]|$)/i.test(path.trim())&&!/\.\w+$/.test(path.trim())));
  const animator:Step={role:'animation',customAgentId:steps.find(t=>t.role==='animation')?.customAgentId,scope:folder,dependsOn:[],
    summary:'Author new motion clips on the current character rig and check transitions.',
    goal:[delivery,'Follow the developer’s requested moves and the agreed clip list. Check weight transfer, contact, anticipation, follow-through and recovery at normal and quarter speed. Give integration the actual paths, names, durations and event times.',
      'Request: '+order.brief].join('\n')};
  if(order.assetsOnly)return authored.length?authored.map(t=>({...t,dependsOn:[]})):[animator];
  const result=authored.length?[]:[animator];
  const last=steps.filter(t=>t.role!=='review').pop();
  const wire=last?.role==='code'&&/\b(?:integrat\w*|connect|wire|hook up|rebuild|export|build the player)\b/i.test(last.goal)?last:undefined;
  const positions:number[][]=[];
  for(const step of steps){
    const parents=[...new Set(step.dependsOn.flatMap(n=>positions[n-1]))];
    if(step===wire||['rigging','character-3d','review'].includes(step.role)||step.role==='concept'&&!authored.length){
      positions.push(parents);
      continue;
    }
    const controller=step.role==='animation'&&!authored.includes(step);
    const dependsOn=!authored.length&&(controller||step.role==='technical-art')?[...new Set([1,...parents])]:parents;
    positions.push([result.push({...step,...(controller?{role:'code',customAgentId:undefined}:{}),dependsOn})]);
  }
  const all=()=>result.map((_,i)=>i+1);
  result.push({role:'code',customAgentId:wire?.customAgentId,scope:wire?.scope||'',dependsOn:all(),
    summary:'Bind the new clips to live gameplay and rebuild the player.',
    goal:'Integrate the new clips from the Animator’s handoff into the existing game. Trigger each clip from actual gameplay and verify transitions. Preserve unrelated behavior. Produce a fresh playable build containing the new animations and current source. Verify the build output before handing it to QA. '+(wire?.goal||'')});
  result.push({role:'review',scope:'',dependsOn:all(),
    summary:'Play the updated build and check every new move in motion.',
    goal:'Verify the build contains the newly delivered clips and current gameplay code before testing. Play through each new move. Check blending, input responsiveness, clipping, contacts and recovery. Record evidence from this build. If the build is stale or motion cannot be exercised, report UNTESTED. '+(steps.find(t=>t.role==='review')?.goal||'')});
  return result;
}

export function freshClips(entries:Entry[],job:Job){
  const unity=unityEngine(job.spec.engine);
  const extension=unity?/\.(?:anim|fbx|glb|gltf)$/i:job.spec.engine==='Unreal'?/\.(?:uasset|fbx|glb)$/i:/\.(?:glb|gltf|[cm]?[jt]sx?|luau?|rbxm|rbxmx)$/i;
  const paths=job.spec.scope.split(',').map(p=>p.trim().toLowerCase().replace(/\\/g,'/').replace(/\/+$/,'')).filter(Boolean);
  return entries.filter(f=>{
    const path=f.path.toLowerCase();
    return extension.test(path)&&f.bytes>0&&f.modified!=null&&f.modified>=job.started&&
      paths.some(p=>path===p||path.startsWith(p+'/'));
  });
}
export function clipProblem(files:Entry[],job:Job){
  if(!files.length)return 'No new animation files found in the Animator’s assigned paths. Integration is paused.';
  const tiny=files.find(f=>/\.(?:anim|fbx|gltf|glb|uasset)$/i.test(f.path)&&f.bytes<32);
  if(tiny)return 'Truncated animation file · '+tiny.path;
  const expected=job.spec.scope.split(',').map(p=>p.trim().replace(/\\/g,'/')).filter(p=>/\.(?:anim|glb|fbx|gltf)$/i.test(p));
  const missing=expected.find(p=>!files.some(f=>f.path.toLowerCase()===p.toLowerCase()));
  if(missing)return 'The Animator did not refresh '+missing+'. Integration is paused.';
}

export type UnityTarget={kind:string;path:string;assets_at?:number|null;code_at?:number|null};
export function newerGameplay(entries:Entry[],target:UnityTarget,since=0){
  return entries.find(f=>/^Assets\/.*\.cs$/i.test(f.path)&&!/\/(?:Editor|Tests?|Plugins|ThirdParty)\//i.test(f.path)&&
    f.modified!=null&&f.modified>=since&&target.code_at!=null&&f.modified>target.code_at);
}
export function animationBuildProblem(entries:Entry[],animators:Job[],target:UnityTarget,started:number){
  const files=animators.flatMap(job=>freshClips(entries,job));
  const newest=Math.max(started,...files.map(f=>f.modified!));
  if(!target.assets_at||target.assets_at<newest)
    return 'Unity player data is missing or older than this animation update. Rebuild the player before playtesting.';
  const source=newerGameplay(entries,target,started);
  if(source)return 'The shipped gameplay code predates '+source.path+'. Rebuild the player before playtesting.';
}
