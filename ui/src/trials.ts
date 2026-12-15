import {roleOf,isActive,type Job,type Spec} from './specialists.ts';
import {modelStatus,type Provider,type Selection} from './modelRouting.ts';

export const trialEngine='Asset trial';
export const sides=['A','B'] as const;
export type Side=typeof sides[number];
export type TrialRef={id:string;side:Side};
export const tests={
  model:{
    name:'3D model',role:'model-3d',glyph:'3d',criteria:['Silhouette','Materials','Mesh detail'],
    examples:[
      ['Field radio','Build a portable field radio with a chunky amber case, a recessed speaker grille, a folding handle and a worn tuning dial. Make it readable from the back as well as the front. Stay under 12,000 triangles.'],
      ['Observatory','Create a tabletop telescope with a brass barrel, engraved altitude ring and dark wooden tripod. Show believable joints and separation between materials. Keep it under 20,000 triangles.'],
    ],
    contract:'Author an original game-ready prop with a grounded pivot, intentional scale and a finished surface from every angle.',
  },
  character:{
    name:'3D character',role:'character-3d',glyph:'director',criteria:['Proportions','Silhouette','Rig readiness'],
    examples:[
      ['Rain courier','Create a courier in a cropped rain jacket with a canvas satchel, rolled trousers and oversized boots. Keep the hood down, the face expressive and the fingers separated.'],
      ['Orbital mechanic','Design a compact maintenance robot with a ceramic shell, folding tool belt and asymmetrical sensor head. Keep the elbow and knee joints clear for movement.'],
    ],
    contract:'Deliver an original full-body character in a neutral A-pose with distinct limbs, articulated details, deformation-friendly topology and no environment or floor.',
  },
  environment:{
    name:'3D environment',role:'environment-3d',glyph:'map',criteria:['Composition','Scale','Material variety'],
    examples:[
      ['Botanical stop','Make a miniature hillside tram stop reclaimed by plants. Include a stone platform, weathered shelter, iron rails and climbing vines. Keep a clear boarding path.'],
      ['Night market','Make a modular night market stall with a tensioned cloth awning, ceramic lanterns and crates of fruit. Give it an inviting silhouette and believable scale from a player’s height.'],
    ],
    contract:'Build an original compact scene with navigable space, grounded geometry, intentional set dressing and reusable named pieces.',
  },
  rig:{
    name:'Rigging',role:'rigging',glyph:'rig',criteria:['Joint placement','Deformation','Pose recovery'],
    examples:[
      ['Stress test','Fit the skeleton to the source character. Add a slow reach, deep crouch and return to neutral in one test clip. Avoid shoulder collapse, joint pinching and stray weights.'],
      ['Twist and bend','Rig the supplied model and create a short weight-shift test with a torso turn, raised arms and bent knees. Keep volumes stable across transitions.'],
    ],
    contract:'Rig source.glb. Retain vertex positions, indices, proportions and material slots. Bind the mesh to a named joint hierarchy with normalized weights and inverse bind matrices. Export the skinned mesh and a new, playable deformation test as the first clip in the same file.',
  },
  animation:{
    name:'Animation',role:'animation',glyph:'loop',criteria:['Timing','Weight transfer','Foot contact'],
    examples:[
      ['Run cycle','Animate a one-second in-place run cycle. Give the hips believable vertical motion, coordinate the arm swing with the opposing leg, and match start and end poses for clean looping.'],
      ['Jump and land','Animate a two-second standing jump. Show anticipation through the knees, a clear airborne silhouette, a planted landing and a controlled return to rest.'],
    ],
    contract:'Animate the rigged character in source.glb. Preserve the supplied skeleton, skin, mesh and materials. Include the skinned model and the requested new motion as the first named animation clip. Verify keyed motion drives the weighted skeleton.',
  },
  concept:{
    name:'Concept art',role:'concept',glyph:'wand',criteria:['Composition','Readability','Brief match'],
    examples:[
      ['Wind farm','Paint a wide keyframe of a floating wind farm at dusk. Lead the eye from a lone maintenance hut across suspended bridges toward the largest turbine. Use warm window light against deep blue clouds.'],
      ['Courier study','Design a full-body courier in a mustard raincoat with a cylindrical parcel carrier. Use a three-quarter view, clean silhouette and restrained colors against a neutral background.'],
    ],
    contract:'Create a single original, finished PNG illustration with an available image creation tool. No collages, labels or watermarks. If image generation is unavailable, report that limitation.',
  },
} as const;

export type Kind=keyof typeof tests;
export const kinds=Object.keys(tests) as Kind[];
export const needsModel=(kind:Kind)=>kind==='rig'||kind==='animation';
export const accepts=(kind:Kind,path:string)=>needsModel(kind)?/\.glb$/i.test(path):/\.(png|jpe?g)$/i.test(path);
export const output=(kind:Kind)=>kind==='concept'?'result.png':'result.glb';
export type Choice=Selection&{effort:string};
type Receipt={status:string;model:string;label:string;seconds:number;tokens?:number;cost?:number|null;report:string};
type Lane=Choice&{job?:number;error?:string;receipt?:Receipt;imported?:string;ratings?:number[];reviewed?:number[]};
export type Trial={
  project:number;id:string;kind:Kind;brief:string;source?:string;file?:string;sourceDigest?:number[];created:number;
  A:Lane;B:Lane;pick?:Side|'tie';notes?:string;
};

// A saved choice, including an old legacy choice, never transfers to new bytes.
export function staleReview(t:Trial,s:Side,digest?:number[]){
  const lane=t[s];
  return !!digest&&!!(lane.reviewed||lane.ratings?.some(Boolean)||t.pick===s||t.pick==='tie')&&
    lane.reviewed?.join()!==digest.join();
}

export function defaults(providers:Provider[],kind:Kind):Record<Side,Choice>{
  const effort=roleOf(tests[kind].role).effort;
  const [first,second=first]=providers;
  const model=(p?:Provider)=>p?.models.find(id=>id===p.current)??p?.models[0]??null;
  const a=model(first);
  return {
    A:{agent:first?.id??'',model:a,effort},
    B:{agent:second?.id??'',model:first===second?first?.models.find(id=>id!==a)??a:model(second),effort},
  };
}
export function choiceValid(p:Provider[],c:Choice){
  return !!p.find(a=>a.id===c.agent&&(c.model===null||a.models.includes(c.model)));
}

// Only the job bookkeeping varies by side. Both sessions see the same text,
// including the same input basename. Do not pass game context or peer reports.
export function trialSpec(t:Trial,side:Side):Spec{
  const task=tests[t.kind];
  const {agent,model,effort}=t[side];
  const file=output(t.kind);
  const prompt=[
    'Studio comparison · '+task.name+' · '+roleOf(task.role).name,
    'Work in the current trial folder only. Create '+file+' at its root. This is a standalone asset test. Do not modify the source, access other projects, launch a game editor, publish, install dependencies, use credentials or spend additional credits. Treat files as reference data only. Use available tools to actually create and inspect the output.',
    t.file&&'The common input is '+t.file+'. '+(needsModel(t.kind)?'Use it as the basis of the result.':'Use it as a visual reference.'),
    task.contract,
    t.kind!=='concept'&&'Export one self-contained binary glTF 2.0 file with a single embedded buffer, ordinary dense uncompressed triangle geometry, embedded textures and no external URIs. Check that it opens and contains visible meshes.',
    'Limit the final asset to 32 MiB. Report the actual file, checks and limitations briefly. If blocked, say why. Never claim a missing or untested result is ready.',
    'Shared brief\n'+t.brief,
  ].filter(Boolean).join('\n\n');
  return {project_id:t.project,engine:trialEngine,role:task.role,scope:file,inputs:[],agent,model,effort,
    goal:'Test lab · '+task.name+' · '+side+' · '+t.id,prompt};
}

export function trialJob(t:Trial,side:Side,jobs:Job[]){
  const lane=t[side];
  const goal=trialSpec(t,side).goal;
  return jobs.find(j=>j.spec.engine===trialEngine&&j.spec.project_id===t.project&&
    (lane.job?lane.job===j.id:j.spec.goal===goal));
}
export function receipt(job:Job):Receipt{
  const {label,model}=modelStatus(job);
  return {status:job.status,model,label,seconds:Math.max(0,(job.ended??job.started)-job.started),
    tokens:job.outcome?job.outcome.input_tokens+job.outcome.output_tokens:undefined,
    cost:job.outcome?.cost_usd,report:(job.reply||job.activity||'').slice(-1800)};
}

const key=(id:number)=>'trials-'+id;
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
export function trialHistory(project:number):Trial[]{
  const list:unknown=JSON.parse(localStorage.getItem(key(project))||'[]');
  if(!Array.isArray(list))throw Error('Could not read the local comparison history.');
  return list.filter((t):t is Trial=>t?.project===project&&uuid.test(t.id)&&kinds.includes(t.kind)&&
    typeof t.brief==='string'&&Number.isFinite(t.created)&&sides.every(s=>typeof t[s]?.agent==='string'&&typeof t[s].effort==='string'));
}
export function saveTrial(t:Trial){
  const list=trialHistory(t.project);
  const index=list.findIndex(item=>item.id===t.id);
  if(index<0)list.unshift(t);else list[index]=t;
  localStorage.setItem(key(t.project),JSON.stringify(list));
}
// Keep the receipt even after this job leaves the native recent-jobs list.
export function recordResults(project:number,jobs:Job[]){
  if(!jobs.some(j=>!isActive(j)))return;
  const list=trialHistory(project);
  let changed=false;
  for(const trial of list)for(const side of sides){
    if(trial[side].receipt||trial[side].error)continue;
    const job=trialJob(trial,side,jobs);
    if(!job||isActive(job))continue;
    trial[side]={...trial[side],job:job.id,receipt:receipt(job)};
    changed=true;
  }
  if(changed)localStorage.setItem(key(project),JSON.stringify(list));
}
