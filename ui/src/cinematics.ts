import {cinematicIds} from './cinematicRoles.ts';
import type {SceneRequest} from './cinematicIntent';
import {unityEngine} from './planning.ts';
import type {Job} from './specialists';
import type {Step} from './workflow';
import type {Assignment} from './staffing';
import type {Entry} from './game';

// The queue owns cinematic assignments and their scopes. Preserve transitive
// dependencies when a planner also proposes a scene specialist.
export function withoutSceneRoles(steps:Step[]){
  const result:Step[]=[], positions:number[][]=[];
  for(const task of steps){
    const dependsOn=[...new Set(task.dependsOn.flatMap(n=>positions[n-1]))];
    if(cinematicIds.includes(task.role))positions.push(dependsOn);
    else positions.push([result.push({...task,dependsOn})]);
  }
  return result;
}
export const sceneRoot=(id:number)=>'Cinematics/plan-'+id;
export function withCinematics(base:Assignment[],plan:Job,order:SceneRequest,skipped:number[]=[]){
  const tasks=order.boardsOnly?[]:[...base];
  // Only final integration and QA move. All surviving task positions stay stable.
  const review=tasks[tasks.length-1]?.role==='review'?tasks.pop():undefined;
  const wire=tasks[tasks.length-1]?.integration?tasks.pop():undefined;
  const folder=sceneRoot(order.sourcePlan??plan.id), engine=plan.spec.engine;
  const runtime=(unityEngine(engine)?'Assets/':engine==='Roblox'?'src/client/':'src/game/')+sceneRoot(plan.id);
  const all=()=>tasks.map((_,i)=>i+1);
  const needs=(...roles:string[])=>tasks.flatMap((task,i)=>roles.includes(task.role)?[i+1]:[]);
  function add(slot:number,role:string,scope:string,summary:string,goal:string,dependsOn:number[]){
    if(order.sourcePlan&&slot<=132)return;
    if(!skipped.includes(slot))tasks.push({slot,role,scope,summary,dependsOn,goal:goal+'\nScene brief: '+order.brief});
  }
  add(130,'narrative',folder+'/Script','Script the story beat and the next playable action.',
    'Save script.json in your folder as a JSON object with a title, trigger, non-empty beats array, dialogue and return to play. Preserve existing story decisions.',[]);
  add(131,'cinematic-director',folder+'/Direction','Set the shot order, pacing and sound cues.',
    'Read '+folder+'/Script/script.json. Save shots.json in your folder as {"title":"Scene title","shots":[{"id":"shot-001","seconds":3,"caption":"Visible action"}]}. Add staging and cue fields per shot. Use 1 to 12 sequential IDs, starting at shot-001, and 0.5 to 30 seconds per panel.',
    needs('narrative','concept'));
  add(132,'storyboard',folder+'/Storyboard','Draw each shot for a timed storyboard preview.',
    'Read '+folder+'/Direction/shots.json and the script. Generate one distinct PNG per shot in your folder, named exactly by ID (shot-001.png etc.). Each panel must be at least 256 pixels on each side. Keep every prior version intact.',
    needs('narrative','cinematic-director','concept'));
  if(order.boardsOnly)return tasks;
  const panels='Follow '+folder+'/Direction/shots.json and '+folder+'/Storyboard. ';
  add(133,'cinematography',runtime+'/Camera','Stage the camera moves and lighting for each shot.',
    panels+'Deliver reusable shot tracks in your folder with documented bindings. Leave playback to the sequence engineer.',
    needs('concept','cinematic-director','storyboard','world','environment-3d','post-process'));
  add(134,'cinematic-animation',runtime+'/Performance','Animate the performances against the timed panels.',
    panels+'Deliver reusable performance clips or tracks in your folder. Document actor bindings and cue IDs.',
    needs('concept','cinematic-director','storyboard','character-3d','model-3d','rigging','animation','technical-art','textures'));
  add(135,'cinematic-engineering',runtime+'/Sequence','Build skippable playback with captions and audio.',
    panels+'Bind tracks under '+runtime+' and the script in '+folder+'/Script. Supply a callable sequence module with sound and lighting cues. Hand the gameplay trigger to integration.',
    needs(...cinematicIds,'audio','interface'));
  if(!skipped.includes(102)&&needs('cinematic-engineering').length){
    tasks.push({role:'code',scope:'',slot:102,...wire,integration:true,dependsOn:all(),
      summary:'Connect the sequence to gameplay and restore control on every exit.',
      goal:((wire?.goal||'Integrate the finished work into the playable entry point.')+
        '\nConnect the sequence at '+runtime+'/Sequence to its trigger. Verify the opening and closing frames and an immediate skip. Restore input and camera without advancing progression twice.').slice(0,3000)});
  }else if(wire)tasks.push({...wire,dependsOn:all()});
  if(review||!skipped.includes(136)&&!skipped.includes(102)&&needs('cinematic-engineering').length){
    tasks.push({role:'review',scope:'',slot:136,...review,dependsOn:all(),
      goal:(review?.goal||'Playtest the integrated sequence.')+
        '\nTest normal playback, subtitles and audio sync, early and late skip, interruption, replay and checkpoint reload. Check framing, input, camera, HUD and progression on every path. Report actual evidence and any untested paths.'});
  }
  return tasks;
}

export type Shot={id:string;seconds:number;caption:string};
export function readShots(text:string):Shot[]{
  try{
    const list=JSON.parse(text.replace(/^\uFEFF/,'')).shots;
    if(!Array.isArray(list)||!list.length||list.length>12)return [];
    const shots:Shot[]=[];
    for(const [i,s] of list.entries()){
      if(s?.id!=='shot-'+String(i+1).padStart(3,'0')||!Number.isFinite(s.seconds)||s.seconds<0.5||s.seconds>30||
        typeof s.caption!=='string'||!s.caption.trim())return [];
      shots.push({id:s.id,seconds:s.seconds,caption:s.caption.trim().slice(0,400)});
    }
    return shots;
  }catch{return []}
}
export function boards(entries:Entry[]){
  const result=new Map<number,Entry[]>();
  for(const file of entries){
    const match=/^Cinematics\/plan-([1-9]\d*)\/Storyboard\/shot-\d{3}\.png$/.exec(file.path);
    if(!match||file.kind!=='Image'||!file.bytes)continue;
    const key=Number(match[1]);
    if(!result.has(key))result.set(key,[]);
    result.get(key)!.push(file);
  }
  return [...result].sort(([a],[b])=>b-a).map(([plan,files])=>({plan,files:files.sort((a,b)=>a.path.localeCompare(b.path))}));
}
