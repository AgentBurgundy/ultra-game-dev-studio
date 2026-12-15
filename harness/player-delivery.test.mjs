import test from 'node:test';
import assert from 'node:assert/strict';
import {displayChecks,displayProfiles,settingsBrief} from '../ui/src/gameSettings.ts';
import {reviewFacts} from '../ui/src/quality.ts';
import {productionAssets,schedule,stepSpec,testContext} from '../ui/src/workflow.ts';

const profile={engine:'Unreal',markers:[],checks:[]};
const index={profile,entries:[{path:'Sky.uproject',kind:'Scene',bytes:15,links:[]}]};
const target='Builds/Windows/Sky.exe';
const plan={id:1,started:1,reply:'',spec:{role:'orchestrator',project_id:4,engine:'Unreal',model:null,agent:'codex',goal:'Deliver a game',prompt:''}};
const display=displayChecks('Unreal','desktop');

test('full game defaults are visible to UI, integration and QA while isolated jobs stay narrow',()=>{
  const build=(role,production={display,starter:'StudioInputs/Settings/plan-1.h.txt'})=>stepSpec(plan,
    {role,integration:role==='code',scope:role==='review'?'':'Source/Sky',goal:'Finish this game'},
    [],'Game',index,'',[],undefined,undefined,false,'',target,production);
  const ui=build('interface'),integration=build('code'),qa=build('review');
  assert.match(ui.prompt,/Keep \/ Revert/);
  assert.match(ui.prompt,/StudioInputs\/Settings\/plan-1\.h\.txt/);
  assert.match(integration.prompt,/UGameUserSettings/);
  assert.match(integration.prompt,/StudioSmoke/);
  assert.doesNotMatch(ui.prompt,/StudioSmoke/);
  assert.deepEqual(qa.qa.display,display);
  assert.match(qa.prompt,/15 seconds without input/);
  assert.doesNotMatch(build('code',{}).prompt,/StudioSmoke|Keep \/ Revert/);
  assert.doesNotMatch(build('shaders').prompt,/StudioSmoke|Keep \/ Revert/);
  for(const spec of [ui,integration,qa])assert.ok(Buffer.byteLength(spec.prompt)<40000);
});

test('current game frames must match the declared resolution and task, with observed settings, restart and rollback',()=>{
  const folder='Playtests/Captures/task-7/';
  const evidence_meta=display.sizes.map((s,i)=>{
    const [width,height]=s.split('x').map(Number);
    return {task:7,path:folder+i+'.png',width,height,sha256:String(i).repeat(64)};
  });
  const job={id:7,spec:{engine:'Unreal',qa:{display,target},prompt:''},evidence:evidence_meta.map(f=>f.path),evidence_meta};
  const report=['PASS: cleared one room','Build: '+target,'Inputs: forward then jump','Loop: bell sounded on arrival',
    'Retry: fell and respawned','Feel: clear cue','Next: measure reset time','Captures: 0.png 1.png 2.png',
    ...display.sizes.map((s,i)=>'Display '+s+': observed | '+i+'.png | full HUD and pause menu readable'),
    'Settings: observed | music stayed muted after returning to play and restarting',
    'Revert: observed | the 15 second timeout restored my previous 1280x720 window, Keep saved 1920x1080'].join('\n');
  assert.equal(reviewFacts(report,job).verdict,'QA passed');
  for(const change of [{height:719},{task:1}]){
    const altered={...job,evidence_meta:[{...evidence_meta[0],...change},...evidence_meta.slice(1)]};
    assert.equal(reviewFacts(report,altered).verdict,'Untested');
  }
  for(const header of ['Settings','Revert','Display 1920x1080']){
    assert.equal(reviewFacts(report.replace(header+': observed',header+': untested'),job).verdict,'Untested');
    assert.equal(reviewFacts(report.replace(header+': observed',header+': failed'),job).verdict,'Needs fixes');
  }
  assert.equal(reviewFacts(report,{...job,spec:{...job.spec,qa:{display:{sizes:'invalid'}}}}).verdict,'Untested');
});

test('device profiles avoid desktop requirements on mobile and Roblox',()=>{
  for(const key of Object.keys(displayProfiles))assert.equal(new Set(displayChecks('Unity',key).sizes).size,3);
  for(const [engine,key] of [['Roblox','desktop'],['Unity Web','desktop'],['Unity','mobile']]){
    const checks=displayChecks(engine,key);
    assert.equal(checks.videoModes,false);
    assert.doesNotMatch(settingsBrief(engine,checks,'review'),/Report Revert/);
  }
});

test('typed game and update plans always get an integration task independent of the goal wording',()=>{
  const tasks=[{role:'code',scope:'Source/Sky',goal:'Populate the hall',dependsOn:[]}];
  const items=(delivery,deliveryAware=true)=>schedule({...plan,reply:JSON.stringify({delivery,tasks})},false,[],{deliveryAware,ui:false,post:false});
  for(const delivery of ['game','update']){
    const ordered=items(delivery);
    assert.equal(ordered.filter(t=>t.integration).length,1);
    assert.equal(ordered.some(t=>t.role==='interface'),delivery==='game');
    assert.equal(ordered.at(-1).role,'review');
  }
  assert.equal(items('component').some(t=>t.integration),false);
  assert.equal(items('game',false).some(t=>t.integration),false);
});

test('an interface-only playable change packages Settings before QA without changing legacy plans',()=>{
  const tasks=[{role:'interface',scope:'Assets/UI',goal:'Add Settings to the start and pause menus'}];
  const items=(delivery,deliveryAware=true)=>schedule({...plan,spec:{...plan.spec,engine:'Unity'},
    reply:JSON.stringify({delivery,tasks})},false,[],{deliveryAware,ui:false,post:false});
  for(const delivery of ['game','update']){
    const ordered=items(delivery);
    assert.deepEqual(ordered.map(t=>t.role),['interface','code','review']);
    assert.equal(ordered[1].integration,true);
    assert.deepEqual(ordered[1].dependsOn,[1]);
    assert.ok(ordered[2].dependsOn.includes(2));
  }
  for(const legacy of [items('update',false),items(undefined)])
    assert.deepEqual(legacy.map(t=>t.role),['interface','review']);
});

test('component plans keep inferred game assets, integration and automatic playtests out of scope',()=>{
  const goal='Build a 3D spaceship for my game';
  const inferred=productionAssets(goal,'',index);
  assert.deepEqual(inferred,['model-3d']);
  const items=(tasks,deliveryAware=true,requestedRoles=[])=>schedule({...plan,reply:JSON.stringify({delivery:'component',tasks})},
    true,inferred,{deliveryAware,ui:true,post:true,staff:{automatic:true},requestedRoles});
  const model={role:'model-3d',scope:'Art/Ships',goal};
  assert.deepEqual(items([model]).map(t=>t.role),['concept','model-3d']);
  const component={role:'code',scope:'Source/Ship',goal:'Connect the local steering events'};
  const ordered=items([component]);
  assert.deepEqual(ordered.map(t=>t.role),['code']);
  assert.ok(!ordered[0].integration);
  const amended=items([component],true,['audio']);
  assert.ok(amended.some(t=>t.role==='audio'));
  assert.ok(!amended.some(t=>t.integration));
  assert.deepEqual(items([component,{role:'review',scope:'',goal:'Check steering'}]).map(t=>t.role),['code','review']);
  assert.ok(items([model],false).some(t=>t.integration));
});

test('Unity package ownership uses an exact folder boundary even with Windows separators',()=>{
  const unity={profile:{...profile,engine:'Unity'},entries:[{path:'Assets/Scenes/Start.unity',kind:'Scene',bytes:4,links:[]}]};
  const writers=[{spec:{role:'code',scope:'Builds\\Windows'}}];
  const check=path=>testContext('game',unity,writers,'Unity',path);
  assert.match(check('Builds\\Windows\\Sky.exe'),/Packaged game verified/);
  for(const path of [undefined,'Builds/WindowsOther/Sky.exe','Assets/Scenes/Start.unity'])assert.throws(()=>check(path),/No project files/);
});
