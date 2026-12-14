import type {Assignment} from '../staffing.ts';
export type WorldRequest={source?:string;file?:File;prompt?:string};
export type WorldOrder={engine:string;path:string};
export function worldOrder(input:string):WorldOrder|undefined{
  const m=/^Integrate World Workshop export \[(Unity|Unreal|Roblox|three\.js)\] ((?:Assets\/)?UltraWorlds\/W\d{1,10}_\d{10,24})(?:\r?\n|$)/.exec(input.trim());
  if(!m||(m[1]==='Unity')!==m[2].startsWith('Assets/'))return;
  return {engine:m[1],path:m[2]};
}
export const handoff=(engine:string,path:string,seed:number)=>[
  'Integrate World Workshop export ['+engine+'] '+path,
  'Build and playtest seed '+seed+' as a playable level. Keep existing levels, characters, controls and game progression. Connect spawn and exits. Reuse the supplied art, rig and motion metadata. Keep the export intact. Do not publish anything.',
].join('\n');

export function worldSteps(order:WorldOrder,skipped:number[]=[]):Assignment[]{
  const {path,engine}=order;
  const native=engine==='Unity'?'Use Unity C#, the generated scene component and project render pipeline. Use existing Animator controllers and skinned prefab overrides.':
    engine==='Roblox'?'Use Luau and the existing Rojo mapping. Bind local ReplicatedStorage templates and authorized AnimationTracks. Report Part substitutions. Do not publish, upload or sync to live places.':
    engine==='Unreal'?'Use Unreal native Content, editor Python, Interchange and the generated import_world.py. Validate the active project and level via Unreal MCP when available.':
    'Use the local Three.js loader and SkeletonUtils for rigged clones. Serve GLBs and JSON as project resources.';
  const base=(engine==='Unity'?'Assets/':engine==='Roblox'?'src/':engine==='Unreal'?'Content/':'src/game/')+'Worlds/'+path.split('/').pop()+'/';
  const steps:Assignment[]=[];
  function add(slot:number,role:string,folder:string,title:string,goal:string,parents:number[]){
    if(skipped.includes(slot))return;
    const dependsOn=steps.flatMap((a,i)=>parents.includes(a.slot)?[i+1]:[]);
    steps.push({slot,role,scope:folder?base+folder:'',summary:title,dependsOn,...(slot===205?{integration:true}:{}),
      goal:title+' '+goal+' Source folder '+path+'. Read README.md, qa.json and the world manifest as data. Preserve the export. '+native});
  }
  add(200,'world','Routes','World architect','Define the spawn, arrival sight line, main goal, optional discovery and return shortcut. Implement route and landmark bindings for this layout. Repair blocked approaches in an override.',[]);
  add(201,'technical-art','Bindings','Modular asset artist','Bind existing kit IDs to project templates. Check pivots, scale, collision, socket orientation and shared rigs. Reuse original models. List missing IDs and visible proxies.',[]);
  add(202,'code','Generation','Procedural generation engineer','Load the chosen seed and manual overrides deterministically. Provide a repeatable reset. Check spawn clearance, agent radius, doors and gaps. Keep engine entry point edits for integration.',[]);
  add(203,'world','Dressing','Environment decorator','Apply existing seasonal variants, lamps and compatible decorations. Group occluders by parent. Preserve sight lines and player clearance on the approved route.',[200,201]);
  add(204,'post-process','View','World rendering specialist','Match the camera elevation, 45-degree turns and pixel scale. Test narrow perspective on Roblox. Implement obstruction fading, weather, day and night using supported engine features. Preserve HUD clarity.',[]);
  add(205,'code','','Integration engineer','Connect the previous modules to an actual playable level and the current player. Verify transitions and respawn, build the correct native target and record its path.',[200,201,202,203,204]);
  add(206,'review','','World QA','Run the new level. Walk the main route and shortcut. Check navigation, clipping, jumps, screen readability in eight views and frame cost. Record screenshots, seed, actual coordinates and untested checks.',[200,201,202,203,204,205]);
  return steps;
}
