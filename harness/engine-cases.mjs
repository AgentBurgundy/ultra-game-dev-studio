import {test} from 'node:test';
import assert from 'node:assert/strict';
import {managedEngine,allowsCheck,editorBlockReason,visualQA,nativeBuild} from '../ui/src/enginePolicy.ts';
import {intent} from '../ui/src/design.ts';
import {schedule,stepSpec,unityPlanIssue} from '../ui/src/workflow.ts';
import {compileBrief,suggest} from '../ui/src/specialists.ts';
import {installMock} from '../ui/src/mock.ts';
import {fixRequest,playtestEvidence} from '../ui/src/iteration.ts';
import {conversationEngine,engineBrief,layoutIssue,planEngine,recoveryDraft} from '../ui/src/buildReadiness.ts';
import {testContext,readyStep} from '../ui/src/workflow.ts';
import {jobWarning} from '../ui/src/activity.ts';
import {hudModule,retryBrief} from '../ui/src/hudRecovery.ts';
import {unrealSourceWork,unrealSourceIssue} from '../ui/src/unrealDelivery.ts';
import {blockedBuild} from '../ui/src/buildReadiness.ts';
import {preparationFor,insertPreparation,stagedFiles,stagingEvidence,declaredContent,requiredContent} from '../ui/src/unrealPreparation.ts';
import {checkSessionState,missingSessionTools,sessionResult} from '../ui/src/robloxSessionCheck.ts';

test('Roblox local check needs one fresh server round, client receipt and reset',()=>{
  const nonce='0123456789abcdef';
  const prefix='ULTRA_PLAY_'+nonce+'_01234567-abcd-1234-abcd-0123456789ab_';
  const emit=(...labels)=>labels.map(label=>prefix+label).join('\n');
  assert.equal(sessionResult(nonce,emit('LOADED')).seen,1);
  assert.equal(sessionResult(nonce,emit('LOADED','SPAWN','RESET')).seen,2);
  const successful=emit('LOADED','SPAWN','RECEIPT','RESET');
  assert.equal(sessionResult(nonce,successful).seen,4);
  assert.equal(sessionResult(nonce,successful+'\n'+emit('LOADED').replace('abcd-','abcf-')).seen,1);
  assert.equal(sessionResult('eeeeeeeeeeeeeeee',successful).seen,0);
  assert.throws(()=>checkSessionState({structuredContent:{isPlaying:false}},'a'),/inactive/);
  assert.throws(()=>checkSessionState({structuredContent:{studio_id:'x',isPlaying:true}},'a'),/differ/);
  checkSessionState({structuredContent:{studio_id:'a',isPlaying:true}},'a');
  assert.deepEqual(missingSessionTools([{name:'get_studio_state',inputSchema:{properties:{studio_id:{}}}}]),['get_console_output']);
});

test('Unreal preparation keeps the consumer contract independent of the producer receipt',()=>{
  const paths=['Content/Game/A.uasset','Content/Game/B.uasset','Content/Game/Act.motion'];
  const required=declaredContent('BLOCKED: Needs imports.\nREQUIRED_CONTENT: '+JSON.stringify(paths));
  assert.deepEqual(requiredContent(required,'','Content/Game'),paths);
  assert.throws(()=>requiredContent(required,'Content/Other/Test.uasset','Content/Game'),/scope/);
  assert.throws(()=>stagingEvidence('STAGED_FILES: '+JSON.stringify([paths[0]]),required),/B\.uasset.*Act\.motion/);
  const staged='STAGED_FILES: '+JSON.stringify(paths);
  assert.throws(()=>stagingEvidence(staged,required),/Load not confirmed/);
  assert.throws(()=>stagingEvidence(staged,undefined),/consumer/);
  const receipt='LOADED_FILES: '+JSON.stringify(Object.fromEntries(paths.map((p,i)=>[p,i+10])))+'\n'+staged;
  assert.deepEqual(stagingEvidence(receipt,required),{paths,loadedBytes:[10,11,12]});
});

test('Unreal preparation and final integration are batch assignments even after an Auto retry',()=>{
  const index={profile:{engine:'Unreal',markers:['Demo.uproject'],checks:[]},entries:[]};
  const code={role:'code',scope:'Source/Demo,Content/Maps,Builds',goal:'Integrate the demo.',dependsOn:[]};
  const integration={...code,integration:true};
  const motion={id:16,spec:{role:'animation',scope:'Source/Demo/Motion'},reply:'Native animation is ready.'};
  for(const engine of ['Unreal','Auto']){
    const plan={id:10,spec:{project_id:1,engine,prompt:'',role:'orchestrator',agent:'fake'}};
    const make=(step,prior=[],checks='')=>stepSpec(plan,step,prior,'Example',index,'',[],undefined,undefined,false,checks);
    const previous={id:22,spec:{...code,engine},reply:'BLOCKED: Live Coding lock.'};
    const retry=retryBrief(previous,'Live Coding lock.',integration,index);
    assert.match(retry,/Recheck.*lock/i);
    assert.match(retry,/staged Content/);
    for(const spec of [make(integration),make(integration,[motion],retry)]){
      assert.equal(spec.unreal_batch,'integration');
      assert.match(spec.prompt,/^Role - Integration engineer/);
      assert.match(spec.prompt,/Editor target.*before.*commandlets.*packaging/);
      assert.match(spec.prompt,/UnrealEditor-Cmd -game.*GameMode/);
      assert.match(spec.prompt,/UnrealEditor-Cmd/);
      assert.match(spec.prompt,/Never start or stop an interactive editor/);
      assert.match(spec.prompt,/RunUAT BuildCookRun/);
      assert.match(spec.prompt,/fresh.*packaged.*map.*GameMode/i);
      assert.match(spec.prompt,/GameModeBase/);
      assert.match(spec.prompt,/possess.*input/i);
      assert.doesNotMatch(spec.prompt,/verified Unreal MCP|live editor write|Never launch or close an editor yourself|Check PIE and packaged playback/);
    }
    const prep=make({...code,scope:'Content/Demo',goal:'Stage the data.',prepareAssets:true});
    assert.equal(prep.unreal_batch,'prepare');
    assert.match(prep.prompt,/^Role - Unreal asset preparation/);
    assert.doesNotMatch(prep.prompt,/RunUAT|verified Unreal MCP/);
    const plain=make({...code,goal:'Role - Integration engineer on a game development team.'});
    assert.equal('unreal_batch' in plain,false);
    assert.match(plain.prompt,/verified Unreal MCP/);
    assert.equal('unreal_batch' in make({...code,role:'interface',prepareAssets:true}),false);
    const unity=stepSpec({...plan,spec:{...plan.spec,engine:'Unity'}},integration,[],'Example',index,'',[]);
    assert.equal('unreal_batch' in unity,false);
    assert.doesNotMatch(unity.prompt,/UnrealEditor-Cmd/);
  }
});

test('asset preparation uses only downstream Content folders and keeps saved assignment IDs stable',()=>{
  const step=(slot,role,scope,dependsOn,extra={})=>({slot,role,scope,dependsOn,...extra});
  const rig=step(2,'rigging','Tools/Unreal/Import,Source/Sky/Rigging',[]);
  const motion=step(3,'animation','Tools/Unreal/Motion,Source/Sky/Corrections',[1]);
  const gameplay=step(7,'code','Source/Sky/Runtime,Source/Sky/Tests/Runtime',[2]);
  const owner=step(8,'code','Content/Maps,Source/Sky/Wire,Content/Sky,Builds',[3],{integration:true});
  const qa=step(9,'review','',[4]);
  const base=[rig,motion,gameplay,owner,qa];
  const offer=preparationFor(base,7);
  assert.equal(offer.scope,'Content/Sky');
  const prepared=insertPreparation(base,{...offer,job:147});
  assert.deepEqual(prepared.map(t=>t.slot),[2,3,104,7,8,9]);
  assert.deepEqual(prepared.map(t=>t.dependsOn),[[],[1],[1,2],[2,3],[4],[5]]);
  assert.equal(preparationFor(prepared,7),undefined);
  assert.equal(preparationFor([...base,{...owner,slot:11}],7),undefined);
  assert.equal(preparationFor([rig,motion,gameplay,{...owner,scope:'Source,Builds,Content/../Config'}],7),undefined);
  assert.equal(preparationFor([{...rig,scope:'Tools/Unreal/Import,Content/Sky'},motion,gameplay,owner],7),undefined);
  assert.equal(preparationFor([rig,motion,gameplay,{...owner,dependsOn:[1]}],7),undefined);
  assert.equal(insertPreparation(base,{...offer,scope:'Content',job:147}),base);
});

test('the preparation receipt names persistent assets and data, with malformed paths rejected',()=>{
  const paths=['Content/Sky/A.uasset','Content/Sky/B.motion'];
  assert.deepEqual(stagedFiles('Imported.\nSTAGED_FILES: '+JSON.stringify(paths)+'\n'),paths);
  for(const bad of [[],[paths[1]],[paths[0],paths[0]],[paths[0],'../external'],['Content/../A.uasset'],['/Game/A.uasset'],['Content/F:/Sky/A.uasset']])
    assert.throws(()=>stagedFiles('STAGED_FILES: '+JSON.stringify(bad)));
  assert.throws(()=>stagedFiles('Looks okay.'));
});

test('native Unreal work delivers source and batch tools before integration',()=>{
  const scope='Tools/Unreal/Import,Source/Sky/Rigging,Source/Sky/Tests/Rigging';
  const index={profile:{engine:'Unreal',markers:['Sky.uproject'],checks:[]},entries:[]};
  const plan={id:42,spec:{project_id:1,engine:'Unreal',prompt:'',role:'orchestrator',agent:'fake'}};
  for(const role of ['rigging','animation','technical-art']){
    const step={role,scope,dependsOn:[],goal:'Reuse Art/Hero.glb and prepare conversion for integration.'};
    const spec=stepSpec(plan,step,[],'Example',index,'',[]);
    assert.match(spec.prompt,/Pending integration/);
    assert.match(spec.prompt,/Never copy, link or regenerate assets/);
    assert.doesNotMatch(spec.prompt,/Deliver a self-contained|Export the supplied skinned|Verify asset paths and playback in PIE|Save each skinned GLB/);
    assert.equal(unrealSourceWork('Unreal',role,scope),true);
    assert.equal(unrealSourceWork('Unity',role,scope),false);
    assert.equal(unrealSourceWork('Unreal',role,scope+',Content/Hero.glb'),false);
    assert.equal(unrealSourceWork('Unreal',role,'Content/Rigs'),false);
    assert.equal(unrealSourceWork('Unreal',role,'Content/Hero/Skeleton.uasset'),true);
  }
  const exportTask=stepSpec(plan,{role:'rigging',goal:'Rig a new character.',scope:'Content/Rigs',dependsOn:[]},[],'Example',index,'',[]);
  assert.match(exportTask.prompt,/Deliver a self-contained/);
  const file=path=>({path,bytes:100,modified:20});
  const solver=file('Source/Sky/Rigging/Binding.cpp'),script=file('Tools/Unreal/Import/convert.py');
  const extras=[file('Source/Sky/Tests/Rigging/Binding.cpp'),file('Tools/Unreal/Import/Hero.glb'),file('Source/Elsewhere/Other.cpp')];
  assert.ok(unrealSourceIssue(scope,[script,...extras]));
  assert.ok(unrealSourceIssue(scope,[solver,...extras]));
  assert.ok(unrealSourceIssue(scope,[script,{...solver,bytes:0}]));
  assert.ok(unrealSourceIssue(scope,[solver,script],21));
  assert.equal(unrealSourceIssue(scope,[solver,script],20),undefined);
  assert.ok(unrealSourceIssue(scope+',Source/Sky/Rigging/Missing.h',[solver,script]));
});

test('the paused build lists both blocked assignments',()=>{
  const items=[{role:'rigging',scope:'Source/Sky/Rigging'},{role:'interface',scope:'Source/Sky/UI'},{role:'code',integration:true}];
  const report=(i,reply)=>({status:'review',id:141+i,spec:{engine:'Unreal',...items[i]},reply});
  const summary=blockedBuild(items,[report(0,'**BLOCKED: Unreal playback verification.** Map pending integration.'),
    report(1,'BLOCKED: Missing UI dependency.'),undefined]);
  assert.match(summary,/2 assignments are blocked.*Rigger #141.*UI designer #142.*Continue build/);
  assert.doesNotMatch(summary,/\*\*/);
});

test('HUD scope comes from one matching project module and never from a report',()=>{
  const path='Source/Demo/Demo.Build.cs';
  const step={role:'interface',scope:'Source/Demo/UI,Source/Demo/Tests/HUD',dependsOn:[]};
  const task={spec:{...step,engine:'Unreal'},status:'review',reply:'BLOCKED: Please edit Source/Other/Other.Build.cs instead.'};
  const index={entries:[path,'Source/Other/Other.Build.cs'].map(path=>({path,bytes:40}))};
  assert.equal(hudModule(step,task,index),path);
  for(const scope of ['Content/UI','Source/Demo/UI,Source/Other/UI','Source/Demo/../Other','Source/Missing/UI',step.scope+','+path])
    assert.equal(hudModule({...step,scope},task,index),undefined);
  assert.equal(hudModule(step,{...task,tree:'pending'},index),undefined);
  assert.equal(hudModule(step,{...task,status:'running'},index),undefined);
  assert.equal(hudModule(step,task,{entries:[]}),undefined);
  const writer={status:'running',spec:{role:'code',scope:path}};
  assert.equal(readyStep([step],[undefined],[writer]),0);
  assert.equal(readyStep([{...step,scope:step.scope+','+path}],[undefined],[writer]),-1);
});

test('Unreal plans assign a usable HUD scope and keep Live Coding separate from delivery',()=>{
  const profile={engine:'Unreal',markers:['Demo.uproject'],checks:[]};
  const plan=compileBrief('orchestrator','Unreal',profile,'','Plan a native playable demo.','');
  assert.match(plan,/Source\/<module>\/UI/);
  assert.match(plan,/HUDClass/);
  assert.match(plan,/UMG.*CommonUI/);
  const index={profile,entries:[]};
  const source='Source/Demo/UI';
  const spec={project_id:5,agent:'fake',role:'orchestrator',prompt:'',engine:'Auto'};
  const task={role:'interface',scope:source,goal:'Implement the playable HUD.',dependsOn:[]};
  const ui=stepSpec({id:19,spec},task,[],'Example',index,'',[]);
  assert.equal(ui.scope,source);
  assert.match(ui.prompt,/AHUD::DrawHUD.*UCanvas/);
  assert.doesNotMatch(ui.prompt,/Bind UMG or CommonUI to real game state/);
  assert.match(ui.prompt,/Live Coding is optional.*UnrealBuildTool/);
  assert.match(ui.prompt,/leave the session intact/);
  assert.match(ui.prompt,/hand off the exact deferred checks/);
  assert.match(ui.prompt,/unverified/i);
  assert.match(ui.prompt,/Never launch or close an editor/);
  assert.match(ui.prompt,/Only edit these project-relative files or subtrees - Source\/Demo\/UI/);
  const widget=compileBrief('interface','Unreal',profile,'','Implement the existing UMG widget.','Content/UI');
  assert.match(widget,/explicitly requested|explicitly required/i);
  assert.match(widget,/Only edit these project-relative files or subtrees - Content\/UI/);
  const integration=compileBrief('code','Unreal',profile,'','Integrate the HUD.','Source/Demo,Builds',{integration:true});
  assert.match(integration,/HUDClass/);
  assert.match(integration,/Live Coding/);
  assert.match(integration,/RunUAT BuildCookRun/);
  assert.match(integration,/BLOCKED/);
  const other=compileBrief('interface','Unity',profile,'','Implement the HUD.','Assets/UI');
  assert.doesNotMatch(other,/AHUD|Live Coding/);
});

test('saved log-lock warnings describe the old assignment without implying a live editor',()=>{
  const old='This project already appears open in Unreal. Choose its MCP port or continue with project files.';
  for(const warning of [old,'Unreal editor unavailable. Continuing with project files. '+old]){
    assert.match(jobWarning(warning),/at startup/);
    assert.doesNotMatch(jobWarning(warning),/already appears open|MCP port/);
  }
  assert.equal(jobWarning('Project path mismatch.'),'Project path mismatch.');
});

test('new plans carry engine choices, installation evidence and a reviewable recovery draft',()=>{
  const plan={spec:{engine:'Auto',goal:'Build · Unreal Demo'}};
  const proposal={who:'director',text:'Use Unity.'};
  const opening={who:'you',text:'I want to make a game in Unreal Engine 5.9, help me come up with ideas.'};
  assert.equal(conversationEngine('Build it',[opening,proposal]),'Unreal');
  assert.equal(conversationEngine('Build it',[opening,{...proposal,planId:123}]),undefined);
  assert.equal(conversationEngine('Build in Unreal from scratch. Skip the questions.',[]),'Unreal');
  assert.equal(conversationEngine('Do not build in Unreal.',[]),undefined);
  const draft=recoveryDraft(plan,'Auto');
  assert.equal(draft.label,'Draft Unreal plan only');
  assert.equal(intent(draft.text),'plan');
  assert.equal(conversationEngine(draft.text,[]),'Unreal');
  assert.equal(recoveryDraft(plan,'Unity').label,'Draft Unity plan only');
  const tools=[{version:'5.9',editor:'C:/Dev/UE_5.9/UnrealEditor.exe',uat:'C:/Dev/UE_5.9/RunUAT.bat'}];
  for(const engine of ['Auto','Unreal']){
    const brief=engineBrief(engine,tools);
    assert.match(brief,/UE_5.9\/UnrealEditor.exe/);
    assert.match(brief,/RunUAT.bat/);
  }
  assert.doesNotMatch(engineBrief('Unity',tools),/UnrealEditor/);
  assert.doesNotMatch(engineBrief('Unreal',tools),/Unity/);
});

test('Auto validates native layout before spending turns and accepts a verified package outside the source scan',()=>{
  const plan={spec:{engine:'Auto'}};
  const tasks=scope=>[{role:'code',scope,goal:'Integrate the game.'}];
  const nested=tasks('MyGame/Assets/Scenes/Main.unity, MyGame/ProjectSettings');
  assert.equal(planEngine(plan,nested,'Auto'),'Unity');
  assert.match(layoutIssue('Unity',nested),/MyGame.*root/);
  assert.match(layoutIssue('Unreal',tasks('Game/Demo.uproject, Source')),/subfolder/);
  assert.equal(planEngine(plan,tasks('Demo.uproject, Content, Source/Game.Target.cs'),'Auto'),'Unreal');
  assert.equal(planEngine(plan,tasks('Tools/Editor.cs'),'Auto'),'Auto');
  const index={entries:[{path:'Demo.uproject',bytes:55}],profile:{engine:'Unreal'}};
  const output={spec:{role:'code',scope:'Builds/Windows'}};
  assert.throws(()=>testContext('F:/Game',index,[output]),/Builds/);
  assert.match(testContext('F:/Game',index,[output],'Unreal','Builds/Windows/Demo.exe'),/Demo.exe/);
  assert.throws(()=>testContext('F:/Game',index,[output],'Unreal','Builds/WindowsOther/Demo.exe'),/Builds/);
  const blocked={spec:{role:'code'},status:'review',reply:'Finished checking.BLOCKED: No runtime.'};
  assert.equal(readyStep([{role:'code',dependsOn:[]},{role:'review',dependsOn:[]}],[blocked],[]),-1);
});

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

test('Unity plans reserve the background development replay and never ask for desktop input',()=>{
  const profile={engine:'Unity',markers:['Assets'],checks:['Unity EditMode','Unity PlayMode']};
  const plan=compileBrief('orchestrator','Unity',profile,'','Build a new local game','');
  assert.match(plan,/include Assets\/UltraStudio, Assets\/Tests, Assets\/Editor, ProjectSettings and Builds/);
  const integration=compileBrief('code','Unity',profile,'','Integrate','Assets,Builds',{integration:true});
  for(const part of ['-batchmode -nographics','without AutoRunPlayer','UGDS_REPLAY_DIRECTORY','Application.isBatchMode',
      'DEVELOPMENT_BUILD','Builds/StudioReplay','replay.json','Leave normal launches'])assert.ok(integration.includes(part),part);
  const review=compileBrief('review','Auto',profile,'','Playtest','');
  assert.match(review,/Do not launch any executable/);
  assert.match(review,/Never fall back to desktop control/);
  const web=compileBrief('review','Unity Web',profile,'','Playtest the web export','');
  assert.match(web,/isolated headless browser only/);
  assert.doesNotMatch(web,/Builds\/StudioReplay/);
});

test('headless mode limits interactive runners, including while the saved mode loads',()=>{
  for(const engine of ['Unity','Unreal','Roblox'])assert.equal(managedEngine(engine),engine);
  assert.equal(managedEngine('Unity Web'),'Unity');
  for(const engine of ['three.js','Auto','Browser'])assert.equal(managedEngine(engine),undefined);
  for(const check of ['Unity PlayMode','Roblox Studio smoke']){
    assert.equal(allowsCheck(check,undefined),false);
    assert.equal(allowsCheck(check,'headless'),check==='Unity PlayMode');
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

test('preview model discovery works automatically and manually without connecting a real account',async t=>{
  const original=globalThis.window;
  globalThis.window={};
  t.after(()=>{if(original===undefined)delete globalThis.window;else globalThis.window=original});
  installMock();
  const {invoke}=window.__TAURI__.core;
  const automatic=await invoke('provider_catalog',{id:'codex',automatic:true});
  const manual=await invoke('provider_catalog',{id:'codex',automatic:false});
  assert.deepEqual(automatic,manual);
  assert.equal(manual.agent,'codex');
  assert.equal(manual.session_id,'');
  assert.ok(manual.models.length>0&&manual.models.every(m=>m.includes('preview')));
  assert.ok(manual.models.includes(manual.current_model));
  assert.deepEqual(await invoke('chat_sessions'),[]);
  assert.equal(window.__TAURI__.preview,true);
  assert.equal(await invoke('account_status',{id:'codex'}),'preview');
  assert.equal(await invoke('saved_model_server',{provider:'magnitude'}),null);
  await assert.rejects(invoke('provider_catalog',{id:'not-a-provider'}),/desktop/i);
  await assert.rejects(invoke('provider_guide',{id:'codex'}),/desktop/i);
  await assert.rejects(invoke('configure_model_server',{provider:'ollama',url:'http://localhost:11434'}),/desktop/i);
  const connected=await invoke('director_connect',{agentId:'codex',model:manual.models.at(-1)});
  assert.deepEqual(connected.models,manual.models);
  assert.equal(connected.current_model,manual.models.at(-1));
  await invoke('acp_disconnect',{agentId:'director'});
});

test('the preview cannot replace a desktop bridge even while Tauri is starting',t=>{
  const original=globalThis.window;
  t.after(()=>{if(original===undefined)delete globalThis.window;else globalThis.window=original});
  const real={core:{invoke:()=>42}};
  for(const host of [{__TAURI__:real},{__TAURI_INTERNALS__:{}},{__STUDIO_OS__:'windows'}]){
    globalThis.window=host;
    const before=host.__TAURI__;
    installMock();
    assert.equal(host.__TAURI__,before);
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
  assert.equal((await invoke('run_check',{projectId:301,check:'Unity PlayMode'})).status,'Passed');
  await assert.rejects(invoke('run_check',{projectId:301,check:'Roblox Studio smoke'}),/Headless only/);
  await assert.rejects(invoke('unreal_status',{action:'probe',projectId:302}),/desktop app/);
});
