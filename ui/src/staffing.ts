import type {Job} from './specialists';
import type {Step} from './workflow';
import {cinematicIds} from './cinematicRoles.ts';

// A staffing request can only select known production tasks. No model reply,
// past conversation or project file can supply a command, path or permission.
const requests:[string,RegExp][]=[
  ['rigging',/\b(riggers?|rigging|skeletons?)\b/],
  ['animation',/\b(animators?|animation)\b/],
  ['technical-art',/\btechnical artists?\b/],
  ['materials',/\b(materials?|texture) artists?\b/],
  ['character-3d',/\bcharacter (artists?|modelers?)\b/],
  ['environment-3d',/\benvironment (artists?|modelers?)\b/],
  ['shaders',/\b(vfx|effects?) artists?\b/],
  ['audio',/\b(sound designers?|audio (specialists?|engineers?))\b/],
  ['world',/\b(level designers?|world builders?)\b/],
  ['interface',/\b(ui designers?|interface designers?)\b/],
  ['post-process',/\bpost[- ]?processing (experts?|artists?|specialists?)\b/],
];
export function staffingOrder(input:string){
  const s=input.trim().toLowerCase().replace(/\s+/g,' ').replace(/[?.!]+$/,'');
  if(/["\x60<>?]|\b(?:not|no|don.t|dont|never|without|if|unless|until|when|before|after|instead|should|maybe|would it|whether|example|discuss|plan|list|explain|tell me|status|possible|hypothetical|hold|wait|pause|stop|later|cost|how|why|what|yet|avoid|except|only if|someday)\b/.test(s))return;
  const cmd=s.replace(/^(?:(?:ok(?:ay)?|please|yes|now|director|go ahead(?: and)?|let['’]?s|(?:can|could|would) (?:you|we)|i (?:need|want) you to)[,!.: ]+)+/,'');
  const parallel=/\b(?:in parallel|simultaneously|at (?:the )?same time|all at once|concurrently)\b/.test(cmd);
  const team=/\b(?:agents|team|specialists|everyone|crew)\b/.test(cmd);
  const all=team&&/\b(?:all|every|everyone|whole|full|entire|missing)\b/.test(cmd);
  const directive=/^(?:set (?:these|them|those|it|that|this) up(?: and )?|set up |spin up |start |run |launch |dispatch |assign |deploy |add |hire |bring in |activate |get |put |have )/.test(cmd);
  if(!directive)return;
  const roles=requests.filter(([,pattern])=>pattern.test(cmd)).map(([role])=>role);
  if(/^get |^put |^have /.test(cmd)&&!/\b(?:started|working|going|running|to work|on (?:this|it|the team)|set up|involved)\b/.test(cmd))return;
  if(!roles.length&&!(team&&(all||parallel)&&/\b(?:spin up|start|launch|assign|dispatch|run|activate|working|going|started|running|to work|set up)\b/.test(cmd)))return;
  return {roles,parallel,full:all||team&&parallel};
}

export type Staff={automatic?:boolean;full?:boolean;parallel?:boolean;roles?:string[]};
export function staffFor(previous:Staff|undefined,input:string):Staff{
  const order=staffingOrder(input);
  return {automatic:!!previous?.automatic||!order?.roles.length,full:!!(previous?.full||order?.full),parallel:!!(previous?.parallel||order?.parallel),
    roles:[...new Set([...(previous?.roles||[]),...order?.roles||[]])]};
}
export const modelRoles=['model-3d','character-3d','environment-3d'];
export const motionRoles=['rigging','animation','technical-art'];
// A handoff must contain the geometry it advertises. Check ordinary embedded
// accessors without creating a WebGL context or requesting external resources.
// This is a production preflight, not a full glTF conformance or visual test.
export function validModel(bytes:ArrayBuffer,role:string){
  try{
    const v=new DataView(bytes);
    const u32=(i:number)=>v.getUint32(i,true);
    if(u32(0)!==0x46546c67||u32(4)!==2||u32(8)!==v.byteLength||u32(16)!==0x4e4f534a)return false;
    const bin=20+u32(12);
    if(bin%4||u32(bin+4)!==0x004e4942||bin+8+u32(bin)>v.byteLength)return false;
    const doc=JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,20,u32(12))));
    const length=doc.buffers?.[0]?.byteLength;
    if(doc.asset?.version!=='2.0'||!Number.isInteger(length)||length<=0||length>u32(bin)||u32(bin)-length>3||
       doc.buffers.some((b:any)=>b.uri)||doc.images?.some((i:any)=>i.uri&&!i.uri.startsWith('data:')))return false;
    const uint=(n:number)=>Number.isSafeInteger(n)&&n>=0;
    const data=(index:number,type:'SCALAR'|'VEC3'|'VEC4')=>{
      const a=doc.accessors?.[index];
      const view=doc.bufferViews?.[a?.bufferView];
      if(!uint(index)||a?.type!==type||!uint(a.count)||!a.count||!uint(a.bufferView)||view?.buffer!==0)return false;
      const size=({5120:1,5121:1,5122:2,5123:2,5125:4,5126:4} as Record<number,number>)[a.componentType];
      const width=size*({SCALAR:1,VEC3:3,VEC4:4})[type];
      const stride=view.byteStride??width,offset=a.byteOffset??0,start=view.byteOffset??0;
      return !!size&&uint(start)&&uint(view.byteLength)&&start+view.byteLength<=length&&
        uint(offset)&&uint(stride)&&stride>=width&&offset+(a.count-1)*stride+width<=view.byteLength;
    };
    return !!doc.nodes?.some((node:any)=>{
      if(!uint(node.mesh))return false;
      const skin=['rigging','animation'].includes(role);
      const bound=doc.meshes?.[node.mesh]?.primitives?.some((p:any)=>{
        const attr=p.attributes;
        if(!data(attr?.POSITION,'VEC3'))return false;
        const count=doc.accessors[attr.POSITION].count;
        return count>=3&&(!skin||data(attr.JOINTS_0,'VEC4')&&data(attr.WEIGHTS_0,'VEC4')&&
          doc.accessors[attr.JOINTS_0].count===count&&doc.accessors[attr.WEIGHTS_0].count===count);
      });
      if(!bound||!skin)return !!bound;
      const bones=doc.skins?.[node.skin]?.joints;
      if(!uint(node.skin)||!bones?.length||!bones.every((id:number)=>uint(id)&&doc.nodes[id]))return false;
      if(role==='rigging')return true;
      return doc.animations?.some((clip:any)=>clip.channels?.some((track:any)=>{
        const sampler=clip.samplers?.[track.sampler];
        const path=track.target?.path;
        if(!bones.includes(track.target?.node)||!['translation','rotation','scale'].includes(path)||
           !data(sampler?.input,'SCALAR')||!data(sampler?.output,path==='rotation'?'VEC4':'VEC3'))return false;
        const frames=doc.accessors[sampler.input].count;
        return frames>1&&doc.accessors[sampler.output].count===frames*(sampler.interpolation==='CUBICSPLINE'?3:1);
      }));
    });
  }catch{return false}
}
export const productionRoles=[...modelRoles,...motionRoles,'materials','world','interface','audio','shaders','post-process',...cinematicIds];
export type Assignment=Step&{slot:number;integration?:boolean};
const tasks:Record<string,[number,string,string,string]>={
  'character-3d':[110,'Characters','Build the playable character in a neutral pose for rigging.',
    'Deliver the playable hero as a separate full-body character GLB. Inspect existing player geometry and reuse it where possible. Preserve existing enemy and prop models. Match the approved reference and game scale. Name each movable part and include a neutral pose.'],
  'environment-3d':[111,'Environment','Model scenery and landmarks that make the playable route easy to read.',
    'Build a small kit of modular GLB scenery for the actual playable route, using the game scale and existing traversal dimensions. Reuse existing props. Give the level designer and integration engineer placement guidance.'],
  materials:[112,'Materials','Give characters and scenery distinct surfaces under game lighting.',
    'Build a reusable material library and a mapping for the named surfaces on the approved sheets. Supply real material files or an engine module, including a low-cost path. Leave the meshes intact.'],
  rigging:[113,'Rigs','Rig the player and articulated enemies for movement and combat.',
    'Rig the supplied playable character and any required articulated cast. Deliver skinned GLBs in your directory. Test the joints through the poses the game needs. Describe bind axes, attachment sockets and any IK targets for the animator.'],
  animation:[114,'Animations','Animate movement, traversal, attacks and reactions on the finished rigs.',
    'Use the supplied rigged characters. Export animated GLBs with the same skin and named clips. Prioritize the signature action, locomotion, transitions and recovery used in the playable slice. Include readable windups and left/right variants where the mechanics require them. Test clip playback and report clip names, durations and transition rules.'],
  'technical-art':[115,'CharacterRuntime','Connect the animated characters to gameplay with smooth transitions.',
    'Deliver a tested runtime module that loads the final animated models, applies the material mapping and drives their clips from gameplay events. Check attachments, root offsets, blending and teardown. Document the exact API, file paths and sample states. Leave shared game files for integration.'],
  world:[116,'Levels','Lay out the playable route, encounters and checkpoints.',
    'Inspect the existing layout and encounter definitions. Supply level data and placement code with tested traversal distances, camera space and a reachable goal. Extend existing content without duplicating the game simulation.'],
  shaders:[117,'Effects','Add readable effects for movement, impacts and world events.',
    'Build an engine-ready effects module for the most important events in this game. Reuse existing effects and keep silhouettes legible. Provide trigger names, quality controls and resource disposal.'],
  audio:[118,'Sound','Add responsive sound cues and environmental ambience.',
    'Deliver an audio module for the actual gameplay actions, feedback and environmental sound. Provide event names and a mute control.'],
  interface:[119,'Interface','Connect menus and player feedback to live game state.',
    'Implement the game HUD and start, pause and retry flows as an isolated module with a documented event API.'],
  'post-process':[120,'PostFX','Tune the final image for readability and performance.',
    'Implement a final frame pass with an inexpensive fallback and provide setup and resize instructions.'],
};
const wireGoal='Integrate the completed specialist outputs into the playable game. Load the actual assets, connect the new modules to live game state and verify startup, controls, animation, progression and reset. Preserve existing work.';
const coversHero=(s:string)=>/\b(?:hero|protagonist|main (?:playable )?character|player (?:model|mesh|character|avatar)|playable (?:character|avatar)|robot ninja|avatar)\b/i.test(s);
const characterGame=(s:string)=>coversHero(s)||/\b(?:humanoid|biped|parkour|wall[- ]run\w*|guardian|(?:animated|3d) characters?|rigged|platformer|walk cycle|ninja|character controller)\b/i.test(s);

// Work in persistent slot IDs here. Translate back to human step numbers only
// after inserting missing specialists, so a resumed job never changes owners.
export function withStaff(base:Assignment[],plan:Job,staff:Staff|undefined,is3d:boolean,playable:boolean,skipped:number[]=[],reuseActors=false):Assignment[]{
  if(!staff||!base.length||base.every(t=>['concept','branding','review'].includes(t.role)))return base;
  const brief=plan.spec.prompt.split('Assignment\n').pop()||'';
  const prompt=brief.split('Current developer request\n')[1]?.split('\n')[0]||'';
  const context=brief.split('Current developer request\n')[0]+' '+prompt+' '+(plan.spec.prompt.split('Game direction - ')[1]?.split('Assignment\n')[0]||'');
  const character=is3d&&(base.some(t=>t.role==='character-3d')||characterGame(context+' '+plan.reply));
  const full=staff.full||!reuseActors&&staff.automatic&&playable&&character&&!/\b(?:code only|gameplay only|no art|no models|static (?:models|characters)|no animation|no rigging)\b/i.test(prompt);
  const wanted=new Set(staff.roles);
  if(full&&playable){
    for(const role of ['world','audio','shaders'])wanted.add(role);
    if(is3d){
      wanted.add('environment-3d');wanted.add('materials');
      if(character&&!reuseActors)for(const role of motionRoles)wanted.add(role);
    }
  }
  if(is3d&&playable&&!reuseActors)for(const t of base)if(motionRoles.includes(t.role))wanted.add(t.role);
  if(!is3d)for(const role of [...modelRoles,...motionRoles,'materials','post-process'])wanted.delete(role);
  if(!reuseActors){
    if(wanted.has('technical-art'))wanted.add('animation');
    if(wanted.has('animation'))wanted.add('rigging');
    if(wanted.has('rigging'))wanted.add('character-3d');
  }
  if(!wanted.size)return base;
  const models=base.filter(t=>t.role==='model-3d');
  if(models.some(t=>coversHero(t.goal)&&!/\b(?:preserve|retain|keep|exclude|skip|leave) (?:the )?(?:existing )?(?:animated )?(?:hero|player|avatar|protagonist)\b/i.test(t.goal)))wanted.delete('character-3d');
  if(models.some(t=>/\b(?:environments?|buildings?|scenery|architecture|modular rooftops?)\b/i.test(t.goal)))wanted.delete('environment-3d');
  // User omissions take priority over the full-team defaults.
  for(const [role,re] of Object.entries({
    audio:/\b(?:no|skip|without) (?:the )?(?:sound|audio|music)\b/i,
    shaders:/\b(?:no|skip|without) (?:the )?(?:vfx|effects|shaders)\b/i,
    rigging:/\b(?:no|skip|without) (?:the )?(?:rigging|rigs?|riggers?)\b/i,
    animation:/\b(?:no|skip|without) (?:the )?(?:animations?|animators?)\b/i,
  }))if(re.test(prompt))wanted.delete(role);
  const review=base.find(t=>t.role==='review');
  const last=base.filter(t=>t.role!=='review').pop();
  const wire=last?.role==='code'&&(last.integration||/\b(wire|integrate|connect|assemble|hook up)\b/i.test(last.goal))?last:undefined;
  const jobs=base.filter(t=>t!==review&&t!==wire);
  const deps=new Map(jobs.map(t=>[t.slot,new Set(t.dependsOn.map(n=>base[n-1].slot))]));
  const byRole=(role:string)=>jobs.filter(t=>t.role===role);
  const folder=plan.spec.engine==='three.js'?'src/game':['Unity','Unity Web'].includes(plan.spec.engine)?'Assets':plan.spec.engine==='Roblox'?'src/shared':'Production';
  for(const [role,[slot,path,summary,goal]] of Object.entries(tasks)){
    if(!wanted.has(role)||byRole(role).length||skipped.includes(slot)||base.some(t=>t.slot===slot))continue;
    if(!reuseActors&&(role==='animation'&&!byRole('rigging').length||role==='technical-art'&&!byRole('animation').length))continue;
    if(!reuseActors&&role==='rigging'&&!byRole('character-3d').length&&!models.length)continue;
    jobs.push({role,slot,scope:folder+'/'+path,summary,goal,dependsOn:[]});
    deps.set(slot,new Set(byRole('concept').map(t=>t.slot)));
  }
  const requireRoles=(role:string,inputs:string[])=>{
    for(const t of byRole(role))for(const input of inputs)for(const parent of byRole(input))deps.get(t.slot)!.add(parent.slot);
  };
  requireRoles('rigging',['model-3d','character-3d']);
  requireRoles('animation',['rigging']);
  requireRoles('technical-art',['rigging','animation','materials']);
  const ordered:Assignment[]=[];
  const position=new Map<number,number>();
  while(jobs.length){
    const next=jobs.findIndex(t=>[...deps.get(t.slot)!].every(slot=>position.has(slot)));
    if(next<0)return []; // conflicting prerequisites from a proposed plan
    const [item]=jobs.splice(next,1);
    ordered.push({...item,dependsOn:[...deps.get(item.slot)!].map(slot=>position.get(slot)!).sort((a,b)=>a-b)});
    position.set(item.slot,ordered.length);
  }
  const all=()=>ordered.map((_,i)=>i+1);
  if(wire||playable&&!skipped.includes(102)){
    ordered.push({...wire??{role:'code',slot:102,scope:'',goal:wireGoal},integration:true,
      summary:wire?.summary||'Connect the finished modules and assets to gameplay and verify a full run.',dependsOn:all()});
  }
  if(review)ordered.push({...review,dependsOn:all()});
  return ordered;
}
