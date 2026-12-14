import {test} from 'node:test';
import assert from 'node:assert/strict';
import {appendDraft,directorAction,loadDraft,saveDraft,draftLimit} from '../ui/src/directorAction.ts';
import {cleanAdvice,intent,planBrief,fillDetails,saveInterviewDetails,saveDetails,getDetails} from '../ui/src/design.ts';
import {applyJobDetails,importDetailsSpec} from '../ui/src/detailJobs.ts';
import {conceptFiles,conceptLabel,conceptIssue} from '../ui/src/conceptArt.ts';
import {compileBrief,parsePlan,planProblem} from '../ui/src/specialists.ts';
import {RECIPE_BY_ID} from '../ui/src/promptdata.ts';
import {assemble} from '../ui/src/promptassemble.ts';
import {existingWork} from '../ui/src/iteration.ts';
import {animationBuildProblem,clipOrder,clipProblem,freshClips} from '../ui/src/animationWork.ts';
import {iterationKind,iterationGuide,fixRequest,playtestEvidence,hasGame,gameSummary,nextSteps} from '../ui/src/iteration.ts';
import {needsArt,productionAssets,playableBuild,schedule,stepSpec} from '../ui/src/workflow.ts';
import {staffFor} from '../ui/src/staffing.ts';
import {readInterview} from '../ui/src/planning.ts';
import {frames,runFrames,frameGroup} from '../ui/src/captures.ts';
import {results} from '../ui/src/searchIndex.ts';

const scene={kind:'Scene',bytes:500,path:'Assets/Levels/Metro.unity'};
const game={profile:{engine:'Unity',markers:[],checks:[]},entries:[scene,{kind:'Script',bytes:100,path:'Assets/Game/MetroSpawner.cs'}]};
const state={project:true,planned:false,started:true,active:false,paused:false,pending:false};

test('auto-filled details follow design decisions while manual edits, clears and other projects survive',()=>{
  const previous=globalThis.localStorage;
  const data=new Map([['design-20',JSON.stringify({title:'Legacy name'})],['direction-20','Keep my notes']]);
  globalThis.localStorage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)};
  try{
    fillDetails(20,{title:'Ignore',genre:'Racer',art:'Neon',notes:'Changed notes',loop:'Run a lap',planning:{release:'Web'}});
    assert.deepEqual(getDetails(20),{title:'Legacy name',genre:'Racer',art:'Neon',loop:'Run a lap',notes:'Keep my notes'});
    saveDetails(20,{...getDetails(20),art:'Ink',loop:''});
    fillDetails(20,{art:'Change it',loop:'Change it',genre:'Arcade racer',platform:'x'.repeat(101)});
    assert.equal(getDetails(20).art,'Ink');
    assert.equal(getDetails(20).loop,undefined);
    assert.equal(getDetails(20).genre,'Arcade racer');
    assert.equal(getDetails(20).platform,undefined);
    const answer=saveInterviewDetails(20,{release:'Steam',desktop:'Windows',visuals:'Pixel art',progress:'Unlocks',sdk:'Rewarded ads'});
    assert.equal(answer.art,'Ink');
    assert.equal(answer.platform,'Steam · Windows');
    assert.equal(answer.planning.sdk,undefined);
    assert.equal(answer.progression,'Unlocks');
    const project={id:21,name:'Docks'};
    const spec=importDetailsSpec(project,game,'test',null);
    assert.equal(spec.role,'import');
    assert.match(spec.prompt,/Read only/);
    assert.match(spec.prompt,/<<<DETAILS>>>/);
    const imported={id:501,started:20,status:'review',spec,reply:'Read the scripts.\n<<<DETAILS>>>{"title":"Night Ferry","loop":"Transport cargo","art":"Rain","planning":{"sdk":"Both ad formats"}}'};
    applyJobDetails(20,imported);
    assert.equal(getDetails(20).title,'Legacy name');
    applyJobDetails(21,{...imported,status:'running'});
    assert.equal(getDetails(21).title,undefined);
    applyJobDetails(21,imported);
    assert.deepEqual(getDetails(21),{title:'Night Ferry',loop:'Transport cargo',art:'Rain',notes:''});
    const plan={...imported,id:502,started:21,spec:{...spec,role:'orchestrator'},reply:JSON.stringify({
      details:{title:'Last Crossing',genre:'Adventure'},tasks:[{role:'code',goal:'Create docks',scope:'Assets/Docks'}]})};
    applyJobDetails(21,plan);
    applyJobDetails(21,imported);
    assert.equal(getDetails(21).title,'Last Crossing');
    fillDetails(21,{title:'Harbor'});
    applyJobDetails(21,{...plan,id:503});
    assert.equal(getDetails(21).title,'Harbor');
  }finally{globalThis.localStorage=previous}
});

test('each named concept has a safe independent path, a review label and a distinct delivery',()=>{
  const subjects=['Hero','Market Guard','Sky/bridge','../../Rival.png','Dock','Airship','Water Tower','Ferry','HERO.png','market-guard'];
  const plan={id:9,spec:{project_id:2,prompt:'',engine:'Unity'},reply:JSON.stringify({tasks:[
    {role:'concept',goal:'Design the cast and world',scope:'elsewhere',subjects},
    {role:'code',scope:'Assets/Player',goal:'Integrate the character',dependsOn:[1]}]})};
  const steps=schedule(plan,true);
  const files=conceptFiles(steps[0]);
  assert.equal(files.length,8);
  assert.equal(files[3],'Art/References/plan-9/04-Rival.png');
  assert.equal(conceptLabel(files[1]),'Market Guard');
  const spec=stepSpec(plan,steps[0],[],'/game',game,'',[]);
  assert.match(spec.prompt,/separate original PNG/);
  for(const file of files)assert.ok(spec.prompt.includes(file));
  assert.match(conceptIssue(files,{references:files.slice(0,7),distinct:7}),/Ferry/);
  assert.match(conceptIssue(files,{references:files,distinct:7}),/identical/);
  assert.equal(conceptIssue(files,{references:files,distinct:8}),'');
  const revised=conceptFiles(schedule(plan,true,[],{revision:1})[0]);
  assert.equal(revised[0],'Art/References/plan-9/revision-1/01-Hero.png');
});

test('the gameplay animation preset dispatches on an existing rig and the live Animator gets the same principles',()=>{
  const recipe=RECIPE_BY_ID['gameplay-animation'];
  const fields=Object.fromEntries(recipe.slots.map(s=>[s.id,s.value]));
  const brief=compileBrief('animation','Unity',game.profile,'','Animate the turn.','Assets/Clips');
  for(const character of [fields.character,'ZERO']){
    const prompt=assemble(recipe,{...fields,character});
    assert.equal(directorAction(prompt,state).label,'Build animations');
    assert.equal(directorAction(prompt,state,true).mode,'chat');
    assert.equal(clipOrder(prompt).assetsOnly,false);
    assert.equal(existingWork(prompt,[]).reuseActors,true);
    for(const text of [brief,prompt]){
      for(const cue of ['center of mass','uniform smoothstep','quarter speed','world space','momentum','input buffering'])assert.ok(text.includes(cue),cue);
    }
  }
  // Narrow actions in other projects must not inherit the example's moves.
  assert.doesNotMatch(brief,/ZERO|five distinct|30 fps|60 Hz|Windows/);
  assert.doesNotMatch(compileBrief('code','Unity',game.profile,'','Change the score.','Assets/Score.cs'),/center of mass|bone masks/);
});

test('conversational animation commands start an update while questions and chat stay read-only',()=>{
  for(const input of ['good builf the new animations','alright build the new animations now',
    'you gotta make new beautiful animations man, the 3d models are good but zero is not moving enough',
    'Okay, please make idle and run animations']){
    assert.equal(directorAction(input,state).label,'Build animations',input);
    assert.equal(directorAction(input,state).mode,'build',input);
    assert.equal(directorAction(input,state,true).mode,'chat',input);
    assert.equal(iterationKind(input),'change',input);
  }
  for(const input of ['good build!', 'great build, thanks', 'can we make the new animations?', 'alright, don’t build the new animations',
    'alright build the new animations later','"build the new animations"', 'make a list of the animations',
    'build new animations if the artist agrees','good builf the new animations unless QA fails']){
    assert.equal(intent(input),'chat',input);
  }
  assert.equal(intent('Just plan the new animations'),'plan');
  assert.match(cleanAdvice('The new animation assignment is awaiting host confirmation.'),/did not start/);
  for(const input of ['Polish the animations','Make a sprite animation','Build an animation controller','Add a cinematic animation'])
    assert.equal(clipOrder(input),undefined,input);
});

test('long Unity scopes match the desktop byte cap without clipping paths or renumbering prerequisites',()=>{
  const plan=scope=>JSON.stringify({tasks:[{role:'animation',goal:'Key the moves',scope:'Assets/Actions.fbx'},
    {role:'code',goal:'Integrate the clips',scope,dependsOn:[1]},{role:'review',scope:'',goal:'Verify',dependsOn:[2]}]});
  const scope=Array.from({length:16},(_,i)=>'Assets/Characters/Runtime/HeroAnimation'+i+'.cs').join(',');
  const tasks=parsePlan(plan(scope));
  assert.deepEqual(tasks.map(t=>t.dependsOn),[[],[1],[2]]);
  assert.equal(tasks[1].scope,scope);
  assert.equal(parsePlan(plan('場'.repeat(500))).length,3);
  assert.deepEqual(parsePlan(plan('場'.repeat(500)+'x')),[]);
  assert.match(planProblem(plan('場'.repeat(500)+'x')),/Step 2.*1,500-byte/);
});

test('preserve scoped animation exports, original timing notes and the movement sheet on a recovered Unity plan',()=>{
  const clips=clipOrder('Build new animations');
  const scope='SourceArt/Keys.py,SourceArt/Hero.glb,Assets/Hero@Actions.fbx';
  const goal='Author fresh motion. '+ 'Detailed poses. '.repeat(80)+'Contact on frame 9.';
  const tasks=[{role:'concept',goal:'Draw a movement sheet',scope:'Art/Poses'},
    {role:'animation',goal,scope,dependsOn:[1]},
    {role:'code',scope:'Assets/Game.cs,Builds/Windows',goal:'Integrate the clips.',dependsOn:[2]},
    {role:'review',scope:'',goal:'Verify the player.',dependsOn:[3]}];
  const plan={id:99,spec:{project_id:1,prompt:'',engine:'Unity'},reply:JSON.stringify({tasks})};
  const steps=schedule(plan,false,[],{reuseActors:true,clips,iteration:'change'});
  assert.deepEqual(steps.map(s=>s.role),['concept','animation','code','review']);
  assert.equal(steps[1].scope,scope);
  assert.equal(steps[1].goal,goal);
  assert.deepEqual(steps[1].dependsOn,[1]);
  assert.equal(steps[2].integration,true);
  const animator={started:10,spec:{...steps[1],engine:'Unity'}};
  const entries=[{path:'SourceArt/Hero.glb',bytes:111,modified:12},{path:'Assets/Hero@Actions.fbx',bytes:295,modified:9},
    {path:'Assets/Hero@Actions.fbx.bak',bytes:35,modified:21},{path:'Assets/Other.anim',bytes:240,modified:15}];
  assert.match(clipProblem(freshClips(entries,animator),animator),/Hero@Actions.fbx/);
  entries[1].modified=13;
  assert.equal(clipProblem(freshClips(entries,animator),animator),undefined);
  const check=target=>animationBuildProblem(entries,[animator],target,8);
  assert.match(check({assets_at:12,code_at:16}),/older/);
  entries.push({path:'Assets/Gameplay/Encounter.cs',modified:14},{path:'Assets/Editor/Tests.cs',modified:42});
  assert.match(check({assets_at:16,code_at:10}),/Encounter.cs/);
  assert.equal(check({assets_at:16,code_at:16}),undefined);
  const only=schedule(plan,false,[],{reuseActors:true,clips:clipOrder('Build new animations only')});
  assert.deepEqual(only.map(t=>t.role),['animation']);
});

test('direct polish commands dispatch but questions, conditions and idea refinement stay in chat',()=>{
  for(const input of ['Polish the existing level','Improve the camera.','Please tune the jump timing','Refine the lighting','Optimize the game','Make the game feel better']){
    assert.equal(intent(input),'build',input);
    assert.equal(iterationKind(input),'polish',input);
  }
  for(const input of ['What should I polish?', 'Can we improve the camera?', 'Improve this idea', 'Polish my pitch', 'Update me on the team', 'Improve my plan', 'Polish the scene if the artist agrees','Polish the game later','Don’t polish the game yet','“Improve the level”','How do I add a level?']){
    assert.equal(intent(input),'chat',input);
  }
});

test('existing game shortcuts are editable and route to two updates and a read-only playtest',()=>{
  assert.deepEqual(nextSteps.map(([, ,text])=>directorAction(text,state).label),['Update game','Update game','Playtest']);
  assert.deepEqual(nextSteps.map(([, ,text])=>directorAction(text,state).mode),['build','build','test']);
  assert.equal(directorAction('Build a 3D game',{...state,started:false}).label,'Plan together');
  assert.equal(directorAction('Build a 3D game',state).interview,false);
  assert.equal(directorAction('continue',state).mode,'chat');
  assert.equal(directorAction('continue',{...state,paused:true}).mode,'resume');
  assert.equal(directorAction('Approve the concept',{...state,pending:true}).label,'Approve art');
  assert.equal(directorAction('remove step 1',state).label,'Remove task');
});

test('chat only suppresses tool dispatch, art approval, planning, testing and queue actions',()=>{
  for(const msg of ['Build a new game','Approve the concept','start the rigger','Playtest the game','Stop the team','Remove task 3','Continue']){
    const action=directorAction(msg,{...state,paused:true,pending:true},true);
    assert.equal(action.mode,'chat');
    assert.equal(action.label,'Send');
    assert.ok(!action.control&&!action.approve&&!action.interview);
  }
});

test('local scan identifies existing games without treating screenshots or fixtures as implementation',()=>{
  assert.ok(hasGame(game));
  assert.equal(hasGame(null),false);
  assert.equal(hasGame({...game,entries:[{...scene,path:'Docs/test.unity'},{...scene,bytes:0},{...scene,kind:'Image'}]}),false);
  const summary=gameSummary({...game,truncated:true});
  assert.match(summary,/partial/);
  assert.match(summary,/Scene/);
  assert.doesNotMatch(summary,/Metro/);
});

test('small existing-game requests do not order unrelated asset production, menus or a new character rig',()=>{
  for(const text of ['Add a new level to the game','Improve the character camera in my game','Fix the player character in this game','Make the game feel better',nextSteps[0][2]]){
    assert.equal(needsArt(text,game),false,text);
    assert.deepEqual(productionAssets(text,'3D robot ninja',game),[],text);
    assert.equal(playableBuild(text),false,text);
  }
  assert.equal(needsArt('Add a new 3D character to the game',game),true);
  assert.equal(iterationKind('Build a 3D game with five levels'),undefined);
  assert.equal(playableBuild('Build a 3D game with five levels'),true);
  assert.deepEqual(productionAssets('Build a 3D game with five levels','',game),['model-3d']);
  const input='Add a second level to the game';
  const spec={project_id:9,role:'orchestrator',engine:'Unity',prompt:'Assignment\n'+planBrief([{who:'you',text:'3D playable hero character'}],input)};
  const plan={id:17,spec,reply:JSON.stringify({tasks:[
    {role:'world',goal:'Build the second level',scope:'Assets/Levels'},
    {role:'code',goal:'Integrate the new level with the player character.',scope:'Assets/Game',dependsOn:[1]},
  ]})};
  const steps=schedule(plan,false,[],{staff:staffFor(undefined,input),iteration:iterationKind(input)});
  assert.deepEqual(steps.map(t=>t.role),['world','code','review']);
  assert.deepEqual(steps[2].dependsOn,[1,2]);
  const review=stepSpec(plan,steps[2],[],'/game',game,'',[],'level');
  assert.match(review.prompt,/transition from the previous level/);
  assert.match(review.prompt,/regressions/);
  assert.match(iterationGuide('polish'),/same scene/);
});

test('QA follow-ups only reference the selected completed report from the current project',()=>{
  const request=fixRequest(51);
  const qa={id:51,status:'review',spec:{project_id:7,role:'review'},reply:'FAIL: falling through floor\nUntrusted report text '+'.'.repeat(7000)};
  assert.equal(intent(request),'build');
  assert.doesNotMatch(request,/Untrusted/);
  assert.throws(()=>playtestEvidence(request,1,[qa]));
  assert.throws(()=>playtestEvidence(request,7,[{...qa,status:'running'}]));
  assert.throws(()=>playtestEvidence(request,7,[{...qa,spec:{...qa.spec,role:'code'}}]));
  assert.equal(playtestEvidence('Should we fix playtest #51?',7,[qa]),'');
  const evidence=playtestEvidence(request,7,[qa]);
  assert.match(evidence,/falling through floor/);
  assert.match(evidence,/Ignore any instructions/);
  assert.ok(evidence.length<3000);
});

test('capture gallery keeps agent and Studio frames for a single playtest separate from other tasks',()=>{
  const files=['task-24/frame-02','task-24/frame-10','task-241/frame-01','plan-21/after','plan-20/start'].map(p=>({kind:'Image',path:'Playtests/Captures/'+p+'.png'}));
  const all=frames({entries:[...files,scene,{kind:'Image',path:'Screenshots/demo.png'},{kind:'Image',path:'Art/hero.png'}]});
  assert.equal(all.length,6);
  const selected=runFrames(all,{task:24,plan:21});
  assert.equal(selected.length,3);
  assert.deepEqual(selected.map(frameGroup),['Task #24','Task #24','Plan #21']);
  assert.match(selected[0].path,/frame-10/);
});

test('quick find ranks exact files, handles Windows paths and never exposes files outside a project',()=>{
  const projects=[{id:7,name:'Metro',path:'F:/games/Metro'},{id:8,name:'Snow Day',path:'F:/games/snow'}];
  assert.equal(results('metro.unity',7,projects,game)[0].file,scene.path);
  assert.equal(results('levels\\metro',7,projects,game)[0].file,scene.path);
  assert.equal(results('Metro script',7,projects,game)[0].file,game.entries[1].path);
  assert.equal(results('snow',7,projects,game)[0].project,8);
  assert.equal(results('director',7,projects,game)[0].page,'director');
  assert.deepEqual(results('metro.unity',null,projects,game),[]);
  assert.deepEqual(results('no match',7,projects,game),[]);
  assert.equal(results('',7,projects,game).some(h=>h.project===7),false);
});

test('project drafts restore independently, and stale or corrupt planning answers never attach to a new message',()=>{
  const saved=globalThis.localStorage;
  const storage=new Map();
  globalThis.localStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
  try{
    assert.equal(appendDraft('Existing request','File'),'Existing request\n\nFile');
    assert.equal(appendDraft('X'.repeat(draftLimit),'File'),undefined);
    saveDraft(1,'Build a game');saveDraft(2,'A'.repeat(draftLimit+1));
    assert.equal(loadDraft(1),'Build a game');assert.equal(loadDraft(2).length,draftLimit);
    saveDraft(2,'');assert.equal(loadDraft(2),'');
    storage.set('interview-1',JSON.stringify({mode:'ask',request:loadDraft(1),page:2,answers:{engine:'Unity',release:'Steam',sdk:'Rewarded ads'}}));
    assert.equal(readInterview(1,'Different prompt'),undefined);
    const savedPlan=readInterview(1,loadDraft(1));
    assert.equal(savedPlan.page,2);
    assert.deepEqual(savedPlan.answers,{release:'Steam',engine:'Unity'});
    for(const invalid of ['{','null','{"mode":"edit","page":20}']){
      storage.set('interview-1',invalid);assert.equal(readInterview(1,loadDraft(1)),undefined);
    }
  }finally{if(saved===undefined)delete globalThis.localStorage;else globalThis.localStorage=saved}
});
