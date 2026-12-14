import {test} from 'node:test';
import assert from 'node:assert/strict';
import {managedEngine,allowsCheck,editorBlockReason,visualQA,nativeBuild} from '../ui/src/enginePolicy.ts';
import {intent} from '../ui/src/design.ts';
import {schedule,stepSpec,unityPlanIssue} from '../ui/src/workflow.ts';
import {suggest} from '../ui/src/specialists.ts';
import {installMock} from '../ui/src/mock.ts';
import {fixRequest,playtestEvidence} from '../ui/src/iteration.ts';

test('Unreal build rules are valid C# files inside a native integration scope',()=>{
  const paths=['Demo.uproject','Config','Source/Demo.Target.cs','Source/DemoEditor.Target.cs',
    'Source/Demo/Demo.Build.cs','Source/Demo/Demo.cpp','Source/Demo/Demo.h','Content','Tools/Integration','Builds'];
  for(const scope of [paths.join(','),paths.join(', '),'Source/Demo.Target.cs','Plugins/Fog/Source/Fog/Fog.build.cs','Source\\GameEditor.TARGET.CS']){
    assert.equal(unityPlanIssue('Unreal',[{role:'code',scope}]),undefined,scope);
  }
  for(const path of ['Demo.cs','Main.unity','index.html','src/play.ts','game.luau','Assets/Scripts','Assets\\Scenes','Game.Target.cs.js']){
    const issue=unityPlanIssue('Unreal',[{role:'code',scope:'Source/Demo.Target.cs, '+path+', Source/Demo/Demo.Build.cs'}]);
    assert.ok(issue?.includes(path),path);
  }
});

test('headless mode limits interactive runners, including while the saved mode loads',()=>{
  for(const engine of ['Unity','Unreal','Roblox'])assert.equal(managedEngine(engine),engine);
  assert.equal(managedEngine('Unity Web'),'Unity');
  for(const engine of ['three.js','Auto','Browser'])assert.equal(managedEngine(engine),undefined);
  for(const check of ['Unity PlayMode','Roblox Studio smoke']){
    assert.equal(allowsCheck(check,undefined),false);
    assert.equal(allowsCheck(check,'headless'),false);
    assert.equal(allowsCheck(check,'manual'),true);
    assert.equal(allowsCheck(check,'auto'),true);
  }
  for(const check of ['Unity EditMode','Rojo build','Unreal Automation','Seeded smoke'])assert.equal(allowsCheck(check,'headless'),true);
});

test('live Unreal edits require a verified folder and a known idle play state',()=>{
  const ready={verified:true,browser:false,playing:false};
  assert.equal(editorBlockReason(ready),undefined);
  for(const other of [{verified:false},{browser:true},{playing:true},{playing:null}])assert.ok(editorBlockReason({...ready,...other}));
});

test('visual QA opens a read-only playtest for the startup view only',()=>{
  assert.equal(intent(nativeBuild),'build');
  assert.equal(visualQA.role,'review');
  assert.equal(visualQA.engine,'Unreal');
  assert.match(visualQA.goal,/visual qa.*screenshot/i);
  for(const request of ['Run visual QA on my map','Capture a screenshot of the gameplay','Take an offscreen screenshot']){
    assert.equal(intent(request),'test');
    assert.equal(suggest(request),'review');
  }
  for(const request of ['Should I run visual QA?','How can I capture a screenshot?', 'Do not take screenshots.','Discuss visual QA'])assert.equal(intent(request),'chat');
  assert.match(visualQA.goal,/excludes the HUD/);
});

test('draft fixes preserve failed engine checks when the agent claimed a pass',()=>{
  const review={id:21,spec:{role:'review',project_id:55},status:'review',reply:'PASS: all good.',
    native_checks:[{check:'Unity PlayMode',status:'Failed',detail:'A required test failed.'}]};
  const evidence=playtestEvidence(fixRequest(review.id),55,[review]);
  assert.ok(evidence.includes('Unity PlayMode'));
  assert.ok(evidence.indexOf('Failed')<evidence.indexOf('PASS'));
  assert.match(evidence,/A required test failed/);
});

test('native Playtester gets explicit launch and headless restrictions despite planner paraphrases',()=>{
  for(const [engine,path,request,planned] of [
    ['Unreal','Game.uproject','Run visual QA on my map.','Playtest.'],
    ['Unreal','Game.uproject','Playtest headless only.','Take screenshots.'],
    ['Unity','Assets/Main.unity','Playtest headless only.','Run PlayMode.'],
    ['Unity Web','Assets/Main.unity','Playtest headless only.','Inspect the browser export.'],
    ['Roblox','Place.rbxl','Playtest headless only.','Start Studio and play.'],
    ['Roblox','Place.rbxl','Playtest with files only.','Open a Studio session.']
  ]){
    const index={profile:{engine,checks:[],markers:[path]},entries:[{path,bytes:512,kind:'Scene'}]};
    const plan={id:41,spec:{project_id:5,agent:'demo',role:'orchestrator',prompt:'',engine},reply:JSON.stringify({tasks:[{role:'review',goal:planned,scope:''}]})};
    assert.equal(intent(request),'test');
    const [step]=schedule(plan,false,[],{nativeReview:request});
    const spec=stepSpec(plan,step,[],'Example',index,'',[]);
    assert.equal(spec.goal,request);
    assert.equal(spec.role,'review');
    assert.equal(spec.engine,engine);
    assert.ok(spec.prompt.includes(request));
    assert.ok(!spec.prompt.includes(planned));
    if(engine==='Unreal')assert.match(spec.prompt,/screenshot alone cannot prove gameplay/i);
  }
});

test('preview engine mode stays project-specific and never pretends an editor is connected',async t=>{
  const original=globalThis.window;
  globalThis.window={};
  t.after(()=>{if(original===undefined)delete globalThis.window;else globalThis.window=original});
  installMock();
  const {invoke}=window.__TAURI__.core;
  const mode=async(projectId,action='status')=>(await invoke('engine_control',{projectId,action})).mode;
  assert.equal(await mode(301),'auto');
  assert.equal(await mode(301,'headless'),'headless');
  assert.equal(await mode(302,'manual'),'manual');
  assert.equal(await mode(301),'headless');
  await assert.rejects(invoke('run_check',{projectId:301,check:'Unity PlayMode'}),/Headless only/);
  await assert.rejects(invoke('unreal_status',{action:'probe',projectId:302}),/desktop app/);
});
