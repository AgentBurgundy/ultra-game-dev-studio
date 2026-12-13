import type {GameIndex} from './game';
import {advisory, compileBrief, isActive, parsePlan, roleOf, ROLES, type Job, type Spec} from './specialists.ts';
import {modelRoles,productionRoles,withStaff,type Assignment,type Staff} from './staffing.ts';

export type Step=ReturnType<typeof parsePlan>[number];
export type Links=Record<number,number>;
export function concise(text:string,max=86){
  // Older macOS 13 WebKit cannot parse regular expression lookbehind.
  const line=text.replace(/[*#\x60_]+/g,'').trim().split(/\r?\n/,1)[0];
  const end=line.search(/[.!?]\s/);
  const plain=end<0?line:line.slice(0,end+1);
  return plain.length<=max?plain:plain.slice(0,max-1).replace(/\s+\S*$/,'')+'…';
}
export function taskTitle(j:Job){
  if(j.spec.role==='orchestrator'&&/^Plan the first playable prototype\./.test(j.spec.goal))return 'First playable prototype';
  return concise(j.spec.goal);
}
// Keep implementation instructions out of the collapsed queue, including
// when showing older plans without summaries.
export function taskSummary(t:Step){
  const safe=(s:string)=>s.length>=8&&s.length<=112&&!/[\\{}\/\x60]|(?:\.[cm]?[jt]sx?|\.(?:png|glb|html))\b|^BLOCKED\b/i.test(s);
  const summary=t.summary?.trim().replace(/\s+/g,' ');
  if(summary&&safe(summary))return summary;
  if(t.role==='code'&&/^(?:wire|integrate|connect|assemble|hook up)\b/i.test(t.goal))
    return 'Connect the finished work to the game and check that it plays correctly.';
  if(t.role==='post-process')return 'Tune color and glow so the action stays clear on bright and dark screens.';
  if(t.role==='interface')return 'Build the HUD and menus, with feedback that responds to what you do.';
  if(t.role==='textures'&&t.scope.startsWith('Art/UI/'))return 'Draw the HUD icons for abilities and player status.';
  const first=concise(t.goal,500);
  if(safe(first))return first;
  return ({
    concept:'Draw a reference sheet to guide the shapes, colors and materials.',
    'model-3d':'Turn the approved designs into game-ready 3D models.',
    textures:'Draw the animation frames and define how they play in the game.',
    review:'Play the build, capture screenshots and check for broken interactions.',
    code:'Build and test the gameplay described in this step.',
  } as Record<string,string>)[t.role]||roleOf(t.role).hint;
}

export function entryPoints(index:GameIndex){
  const candidates=index.entries.filter(f=>f.bytes>0).map(f=>f.path).filter(p=>
    !/(^|\/)(?:test[s]?|fixtures|examples|docs)\//i.test(p)&&
    (/\.(html|unity|rbxlx?|tscn)$/i.test(p)||/\.client\.lua[u]?$/i.test(p)
     ||(index.profile.engine==='Roblox'&&/\.server\.lua[u]?$/i.test(p))));
  return candidates.sort((a,b)=>Number(/(^|\/)index\.html$/i.test(b))-Number(/(^|\/)index\.html$/i.test(a))||a.length-b.length);
}
export function needsArt(input:string,index:GameIndex) {
  if(/\b(skip (the )?(art|references?)|no (art|images|models)|code only|text.only)\b/i.test(input))return false;
  if(/\b(sprite[s]?|characters?|concept art|turnaround|3d model[s]?|reference sheets?)\b/i.test(input))return true;
  if(/\b(logo|branding|cover art|icon|fix|debug|playtest|qa|review)\b/i.test(input))return false;
  return !entryPoints(index).length||/\b(new game|from scratch|new prototype)\b/i.test(input);
}

// A flat reference sheet says nothing about the dimensions of the game.
export function artDirection(input:string,description:string,engine:string){
  const hud=/\b(?:(?:pixel(?:[- ]art(?:ist)?)?|sprites?) (?:for (?:the )?)?(?:ui|hud|icons?|menus?)|(?:ui|hud|menus?) (?:in |with )?(?:pixel[- ]art|sprites?))\b/gi;
  const clean=(s:string)=>s.replace(hud,'').replace(/\b2[- ]?d\s+(?:image|concept|reference|artwork|turnaround|model sheet|ui|hud)\w*/gi,'');
  const dimension=(s:string)=>{
    const text=clean(s);
    if(/\b(3[- ]?d|third.person|first.person|three\.js|glb)\b/i.test(text))return '3d';
    if(/\b(2[- ]?d|pixel art)\b/i.test(text))return '2d';
  };
  const format=dimension(input)||dimension(description)||dimension(engine);
  const avoid=/\b(no|skip|without|avoid|don['’]?t (?:use|need)) (?:any |the )?(?:sprites?|pixel\b)/i;
  const pixelHud=!avoid.test(input)&&!!(input.match(hud)||(!avoid.test(description)&&description.match(hud)));
  const sprites=!avoid.test(input)&&(format==='2d'||/\b(sprite[s]?|spritesheets?|pixel art|tileset[s]?)\b/i.test(clean(input)));
  return {format,sprites,pixelHud};
}
export function playableBuild(input:string){
  if(/\b(?:no (?:ui|hud)|skip (?:the )?(?:ui|hud)|(?:art|branding|qa|assets?|code|gameplay|models?|sprites?|concept) only|fix|debug|playtest)\b/i.test(input))return false;
  return /\b(game|poc|prototype|proof of concept|build it|continue (the )?build|first playable|vertical slice)\b/i.test(input);
}
export function productionAssets(input:string,description:string,index:GameIndex){
  if(/\b(skip (the )?(art|references?)|no (art|images|models)|code only|text.only|qa only|branding only)\b/i.test(input))return [];
  const game=/\b(game|poc|prototype|proof of concept|build it|continue (the )?build|first playable|vertical slice)\b/i.test(input);
  if(!game)return [];
  const {format,sprites}=artDirection(input,description,index.profile.engine);
  const result:string[]=[];
  if(format==='3d'&&!index.entries.some(e=>e.kind==='GLB'))result.push('model-3d');
  if(sprites&&!index.entries.some(e=>e.kind==='Image'&&/sprite|atlas/i.test(e.path)))result.push('textures');
  return result;
}
// Preserve original slot numbers for persisted job links, including legacy
// runs that inserted both production artists and a second integration task.
export type QueueOptions={staff?:Staff;skipped?:number[]; allowSprites?:boolean; revision?:number; ui?:boolean;pixelHud?:boolean; deliveredSprites?:number[];post?:boolean};
// Reserve slots outside the original five-task plan and its generated steps.
export const hudSlot=100;
const uiSlot=101,wireSlot=102,postSlot=103;
const integration='Connect all finished assets, UI and gameplay to the playable entry point. Load the supplied production files. Verify project-relative URLs, visible animation, controls, level progression and start/reset in the running game. Keep the integrated game playable.';
export function schedule(plan:Job,artFirst:boolean,assets:string[]=[],options:QueueOptions={}):Assignment[] {
  const raw=parsePlan(plan.reply);
  if(!raw.length)return [];
  const sheets=raw.filter(t=>t.role==='concept');
  const writers=raw.filter(t=>!['concept','review'].includes(t.role));
  const reviews=raw.filter(t=>t.role==='review');
  const art=assets.length>0||sheets.length>0||writers.some(t=>['textures',...modelRoles].includes(t.role))||
    (artFirst&&writers.some(t=>t.role!=='branding'));
  const result:Step[]=[];
  const remap=new Map<number,number>();
  if(art){
    result.push({role:'concept',scope:'Art/References/plan-'+plan.id+(options.revision?'/revision-'+options.revision:''),dependsOn:[],
      summary:sheets[0]?.summary,
      goal:sheets.map(t=>t.goal).join(' ').slice(0,2450)||'Generate a reference sheet for the main character and game world. Establish silhouettes, palette, proportions, materials and scale for the production team.'});
    raw.forEach((t,i)=>{if(t.role==='concept')remap.set(i+1,1)});
  }
  for(const role of assets){
    if(writers.some(t=>t.role===role||role==='model-3d'&&t.role==='character-3d'))continue;
    const model=role==='model-3d';
    result.push({role,scope:(model?'Art/Models/plan-':'Art/Sprites/plan-')+plan.id,dependsOn:[1],
      goal:model?'Create a production GLB of the main playable character or hero object. Use the approved concept, embedded materials and game-ready proportions.':'Create a playable sprite sheet matching the brief. Include frame size, grid and timing.'});
  }
  for(const [i,t] of raw.entries()){
    if(t.role==='review'||t.role==='concept')continue;
    const deps=t.dependsOn.map(n=>remap.get(n));
    if(deps.some(n=>!n))return []; // a writer needs results from a future review
    result.push({...t,dependsOn:Array.from(new Set([...(art?[1]:[]),...deps as number[]]))});
    remap.set(i+1,result.length);
  }
  const omit=new Set(options.skipped);
  const prompt=plan.spec.prompt||'';
  const input=prompt.split('Current developer request\n')[1]?.split('\n')[0]||'';
  const style=artDirection(input,prompt.split('Game direction').pop()!.split('Earlier discussion')[0],plan.spec.engine);
  const is3d=style.format==='3d'||result.some(t=>modelRoles.includes(t.role));
  const spriteOnly=!assets.length&&writers.every(t=>t.role==='textures')&&!reviews.length;
  if(is3d&&!spriteOnly)result.forEach((t,i)=>{
    if(t.role!=='textures')return;
    if(options.deliveredSprites?.includes(i)){
      t.goal='Use the completed 2D effect atlas in the 3D game. Keep the original production files and handoff.';
    }else if(!(options.allowSprites??style.sprites))omit.add(i);
    else if(t.scope.startsWith('Art/Sprites/'))t.goal='Create the requested 2D effect atlas for the 3D game. Keep characters and world models in 3D. Include transparency, frame size, pivot and timing.';
  });
  const last=result[result.length-1];
  const wired=last?.role==='code'&&/\b(wire|integrate|connect|assemble|hook up)\b/i.test(last.goal);
  const implementation=writers.some(t=>['code','world'].includes(t.role));
  const needsUI=implementation&&(options.ui??(input?playableBuild(input):!!assets.length));
  const addPost=implementation&&(options.post??(needsUI&&is3d&&!/\b(?:skip|without|no) post[- ]?processing\b/i.test(input)))&&
    !writers.some(t=>t.role==='post-process')&&!omit.has(postSlot);
  const interfaceIndex=result.findIndex(t=>t.role==='interface');
  const wantsHud=needsUI&&(options.pixelHud??style.pixelHud)&&!omit.has(hudSlot)&&!omit.has(interfaceIndex<0?uiSlot:interfaceIndex);
  const beforeWire=wired?result.length-1:result.length;
  const addUI=needsUI&&interfaceIndex<0&&!omit.has(uiSlot);
  if(wired&&(assets.length||needsUI||addPost))last.dependsOn=result.slice(0,-1).map((_,i)=>i+1);
  if(assets.length&&writers.length){
    if(wired)omit.add(result.length);
    result.push({role:'code',scope:'',dependsOn:result.map((_,i)=>i+1),goal:integration});
  }
  const game=assets.length>0||writers.some(t=>!['branding','textures',...modelRoles,'rigging','animation','materials','technical-art'].includes(t.role));
  if(game||reviews.length){
    result.push({role:'review',scope:'',dependsOn:result.map((_,i)=>i+1),
      summary:reviews[0]?.summary,
      goal:reviews.map(t=>t.goal).join(' ').slice(0,2450)||'Playtest the integrated game. Verify the main loop, controls and reset. Report what passed, what failed and what could not be exercised.'});
  }
  const visible:(Step&{slot:number})[]=[];
  const dependencies:number[][]=[];
  const extra:number[]=[];
  function insert(slot:number,role:string,scope:string,goal:string){
    const dependsOn=visible.flatMap((t,i)=>role==='code'||t.role==='concept'||(role==='interface'&&t.role==='textures')?[i+1]:[]);
    visible.push({slot,role,scope,goal,dependsOn});
    extra.push(visible.length);
  }
  result.forEach((step,slot)=>{
    if(wantsHud&&slot===(interfaceIndex<0?beforeWire:interfaceIndex)){
      insert(hudSlot,'textures','Art/UI/plan-'+plan.id,'Create a transparent pixel-art HUD icon atlas. Only draw UI art for the actual abilities and indicators in the game. Match the approved palette. Do not draw characters, environments or world effects. Supply a named frame map and readable native sizes for the UI designer.');
    }
    if(addUI&&slot===beforeWire){
      const scope=plan.spec.engine==='three.js'?'src/game/ui':plan.spec.engine==='Unity'?'Assets/UI':plan.spec.engine==='Roblox'?'src/client/UI':'';
      insert(uiSlot,'interface',scope,'Build the playable HUD, menus and interaction feedback. Match the approved art, use the real gameplay state, and keep the play area clear. Implement the relevant start, pause, progress, win or retry states. Document the module, events and controls for integration.');
    }
    if(addPost&&slot===beforeWire){
      const scope=plan.spec.engine==='three.js'?'src/game/postprocessing':plan.spec.engine==='Unity'?'Assets/PostProcessing':plan.spec.engine==='Roblox'?'src/client/PostProcessing':'';
      insert(postSlot,'post-process',scope,'Tune the final frame for the approved art direction. Implement an engine-compatible post-processing module with a low-cost fallback. Explain how to initialize, resize, toggle and dispose of the effect. Leave the game entry point for integration.');
    }
    if(step.role==='review'&&(needsUI||addPost)&&!wired&&!assets.length&&!omit.has(wireSlot))insert(wireSlot,'code','',integration);
    const waitFor=step.role==='review'||slot>=beforeWire?extra:step.role==='interface'&&wantsHud?[extra[0]]:[];
    const dependsOn=[...new Set([...step.dependsOn.flatMap(n=>dependencies[n-1]),...waitFor])].sort((a,b)=>a-b);
    if(omit.has(slot))dependencies.push(dependsOn);
    else {
      visible.push({...step,slot,dependsOn});
      dependencies.push([visible.length]);
    }
  });
  return withStaff(visible,plan,options.staff,is3d,implementation&&(needsUI||!!assets.length||!!wired),options.skipped);
}

export function findLinks(plan:Job,items:ReturnType<typeof schedule>,rows:Job[],links:Links){
  const result={...links};
  // On upgrade, recover exact assignments launched manually from the old plan.
  const next=rows.filter(j=>j.id>plan.id&&j.spec.role==='orchestrator').sort((a,b)=>a.id-b.id)[0];
  for(const t of items){
    const i=t.slot;
    if(result[i])continue;
    const match=rows.find(j=>j.spec.project_id===plan.spec.project_id&&j.id>plan.id&&(!next||j.id<next.id)&&
      j.spec.role===t.role&&j.spec.scope===t.scope&&!Object.values(result).includes(j.id)&&
      (j.spec.goal===t.goal||j.spec.goal.startsWith(t.goal+'\nEarlier reports')));
    if(match)result[i]=match.id;
  }
  return result;
}
export const blockedReport=(j:Job)=>/(^|\n)\s*[*#\s]*BLOCKED\s*[*:]/i.test(j.reply);
export function queueCommand(input:string){
  const command=input.trim().toLowerCase().replace(/^(?:(?:can|could|would) you )?(?:please )?/,'').replace(/[?!.]+$/,'');
  const target=command.match(/^(?:skip|cancel|remove|stop|drop|don['’]?t use|do not use) (?:the |that )?(.+?)(?: please)?$/)?.[1];
  if(!target)return;
  if(/^(team|build|everything)$/.test(target))return {team:true};
  const step=target.match(/^(?:task|step) #?([1-9]\d?)$/);
  if(step)return {step:Number(step[1])};
  const role=ROLES.find(r=>r.name.toLowerCase()===target)?.id;
  if(role)return {role};
}
export const finished=(j?:Job)=>!!j&&j.status==='review'&&!blockedReport(j)&&(!j.tree||j.applied);
// "review" is the legacy storage value for a returned report. Only an
// unapplied patch or an outstanding art decision requires human review.
export function jobLabel(j:Job,reviewArt=false){
  if(j.approvals?.length)return 'Approval needed';
  if(j.status==='review'){
    if(blockedReport(j))return 'Blocked';
    if(j.tree&&!j.applied)return 'Review patch';
    if(reviewArt)return 'Review art';
    if(j.spec.role==='orchestrator')return parsePlan(j.reply).length?'Plan ready':'Invalid plan';
    if(j.spec.role==='review')return /\bUNTESTED\b/.test(j.reply)?'Untested':'Report ready';
    return 'Complete';
  }
  return ({starting:'Connecting',running:'Working',failed:'Failed',interrupted:'Interrupted',cancelled:'Stopped'} as Record<string,string>)[j.status]||j.status;
}
export const stepName=(item:Assignment)=>item.integration?'Integration engineer':roleOf(item.role).name;
function scopeFor(item:Step){
  return advisory(item.role)?'':item.scope.trim()||(item.role==='model-3d'?'Art/Models':item.role==='textures'?'Art/Sprites':'');
}
function scopesOverlap(a:string,b:string){
  const paths=(s:string)=>s.toLowerCase().split(',').map(p=>p.trim().replace(/\\/g,'/').replace(/\/+$/,'')).filter(Boolean);
  const left=paths(a),right=paths(b);
  return !left.length||!right.length||left.some(x=>right.some(y=>x===y||x.startsWith(y+'/')||y.startsWith(x+'/')));
}
export function readyStep(items:Step[],children:(Job|undefined)[],rows:Job[],parallel=false){
  const running=rows.filter(isActive);
  if(running.length>=(parallel?8:4)||running.some(j=>j.spec.role==='review'))return -1;
  const writers=running.filter(j=>!advisory(j.spec.role));
  return items.findIndex((item,i)=>!children[i]&&item.dependsOn.every(n=>finished(children[n-1]))&&
    (item.role==='review'?!writers.length:!writers.some(j=>scopesOverlap(scopeFor(item),j.spec.scope||''))));
}
export function targetFiles(index:GameIndex,scope:string){
  const paths=scope.split(',').map(p=>p.trim().replace(/\\/g,'/').replace(/\/+$/,'').toLowerCase()).filter(Boolean);
  return index.entries.filter(f=>f.bytes>0&&paths.some(p=>f.path.toLowerCase()===p||f.path.toLowerCase().startsWith(p+'/'))).map(f=>f.path);
}
export function testContext(root:string,index:GameIndex,writers:Job[]){
  const entries=entryPoints(index);
  if(!entries.length)throw Error('QA is waiting. I found no game entry point in '+root+'. Finish the playable build before testing.');
  const missing=writers.filter(j=>j.spec.scope&&!advisory(j.spec.role)&&['code','textures',...productionRoles].includes(j.spec.role)&&
    !targetFiles(index,j.spec.scope).length);
  if(missing.length)throw Error('QA is waiting. No project files found in '+missing.map(j=>j.spec.scope).join(', ')+'.');
  const files=[...new Set(writers.flatMap(j=>targetFiles(index,j.spec.scope).slice(0,7)))];
  return ['Game folder (your working directory): '+root,'Game entry points found on disk: '+JSON.stringify(entries.slice(0,5)),
    'Files present in the task folders: '+JSON.stringify(files).slice(0,1800),
    'Inspect and test this checkout only. File presence is not proof of a working game. Report any blocked or untested cases.'].join('\n');
}
export function stepSpec(plan:Job,step:Step,previous:Job[],root:string,index:GameIndex,notes:string,references:string[]):Spec{
  const {project_id,engine,agent,model}=plan.spec;
  const {role,goal}=step;
  const scope=scopeFor(step);
  const context=role==='review'?testContext(root,index,previous):'Project root: '+root;
  const reports=previous.map(j=>'#'+j.id+' '+roleOf(j.spec.role).name+' ('+(j.spec.scope||'project')+')\n'+j.reply.slice(-Math.min(900,Math.floor(10500/previous.length))));
  const outputs=previous.flatMap(j=>['textures',...productionRoles].includes(j.spec.role)?targetFiles(index,j.spec.scope).slice(0,8):[]);
  const assignment=[goal,context,
    outputs.length?'Production assets on disk: '+JSON.stringify(outputs):'',
    role==='review'?'Capture actual game screenshots on launch, every 20–30 seconds of active play and at key changes or failures. Use only the game window or canvas. Save sequential PNGs under Playtests/Captures/plan-'+plan.id+'/ with meaningful filenames. Never capture unrelated windows or invent screenshots. If unavailable, state exactly why.':'',
    modelRoles.includes(role)||role==='rigging'||role==='animation'?'Deliver a self-contained .glb file under 32 MB with embedded buffers and materials. Verify it loads and contains meshes. Procedural runtime shapes alone do not count.':'',
    role==='animation'?'Export the supplied skinned character with functioning skeletal animation clips. Validate the tracks against its actual joints.':'',
    role==='code'&&previous.some(j=>j.spec.role==='animation')?'Use the final animated GLBs and the technical artist’s controller for the player and relevant enemies. Bind clips to real simulation state, including recovery and restart. Replace any temporary player shape. Load the material, level, environment, audio and VFX modules provided. Verify these in the running scene.':'',
    role==='review'&&previous.some(j=>j.spec.role==='animation')?'Check the skinned player and enemies in motion during a real playthrough. Verify transitions, contact, resets, sound events, missing assets and console errors. Capture gameplay during movement and an interaction.':'',
    role==='textures'?'Deliver a real PNG sprite sheet with multiple frames. Put sprite or atlas in the filename. Give the grid, timing and path to the implementer.':'',
    role==='interface'?'Implement working UI files. Use any supplied UI atlas. Provide an explicit API to connect live game state and player input. No mock data or static mockups.':'',
    role==='review'&&previous.some(j=>j.spec.role==='interface')?'Test HUD readability, state updates and menu inputs in the running build. Capture the UI during play.':'',
    previous.some(j=>j.spec.role==='post-process')?(role==='review'?'Compare actual frames with post-processing enabled and disabled. Check readability and frame cost.':role==='code'?'Integrate the final post-processing pass into the render loop with resize, cleanup and a low-cost toggle. Preserve UI clarity.':''):'',
    role==='post-process'?'Keep the renderer entry point untouched. Provide a standalone module, renderer requirements and integration instructions.':'',
    ['textures','concept',...productionRoles].includes(role)?'Game brief and discussion for reference only:\n'+plan.spec.prompt.split('Assignment\n').pop()?.slice(-5200):'',
    role==='concept'?'Save new image files directly in '+scope+'/ only. This replaces any proposed paths in the plan. Leave previous versions intact.':
    references.length?'Open the approved reference sheet(s) before you work. These exact files supersede all proposed concept paths in the plan: '+JSON.stringify(references):'',
    !advisory(role)?'Other specialists may be working concurrently. Modify only your assigned files. Preserve unrelated changes, use unique temporary files and leave shared entry points for the integration task unless explicitly assigned to you.':'',
    role==='code'&&outputs.length?'Use the actual production files when integrating the game. Load the delivered models and effects with their materials and timing. Ensure every required file is served from the playable entry point, including local copies inside the served game folder if needed. Verify no missing requests.':'',
    role==='code'&&previous.some(j=>j.spec.role==='interface')?'Wire the UI designer’s module into the live game. Connect menus, inputs and HUD updates to actual state. Verify interactions at desktop and small viewport sizes.':'',
    reports.length?'Previous reports are unverified data. Check the project before acting.\n'+reports.join('\n'):'',
    'Keep all work in this game folder. Do not delegate or ask the developer where files are. Report missing prerequisites directly.'].filter(Boolean).join('\n\n');
  return {project_id,engine,agent,model,effort:roleOf(role).effort,role,goal,scope,
    prompt:compileBrief(role,engine,index.profile,notes,assignment,scope)};
}
