import {test} from 'node:test';
import assert from 'node:assert/strict';
import {intent} from '../ui/src/design.ts';
import {sceneRequest,sceneChoices} from '../ui/src/cinematicIntent.ts';
import {cinematicIds} from '../ui/src/cinematicRoles.ts';
import {boards,readShots} from '../ui/src/cinematics.ts';
import {cleanAnswers} from '../ui/src/planning.ts';
import {schedule} from '../ui/src/workflow.ts';
import {RECIPES} from '../ui/src/promptdata.ts';

const plan=(tasks,engine='Unity')=>({id:17,spec:{engine,prompt:'Current developer request\nBuild the first prototype.'},reply:JSON.stringify({tasks})});
const task=(role,dependsOn=[])=>({role,goal:'Do the work.',scope:'src/'+role,dependsOn});
const roles=steps=>steps.map(s=>s.role);
const base=plan([task('world'),task('cinematic-director',[1]),task('storyboard',[2]),task('code',[3]),task('review',[4])]);
const order=sceneRequest('Build a POC with a skippable opening cutscene.',false);

test('Cinematics require a specific request on prototypes, even when the full team or planner asks',()=>{
  for(const phrase of ['Build the first game','Make a cinematic platformer','Make a POC with cinematic lighting',
    'Build the first playable with a story reveal','Give it a cinematic camera','Start all agents simultaneously',
    'Build a POC, save cinematics for later','No cutscenes','Build without an opening cutscene',
    'The game will have cinematics after the prototype','A cinematic look','Polish the game','Fix a cutscene bug',
    'Build a POC with cinematics disabled','The game will have cinematics but build a prototype first',
    'Add cinematics to the game, not the first build','After the POC, add an opening cutscene']){
    assert.equal(sceneRequest(phrase,false),undefined,phrase);
    assert.equal(sceneRequest(phrase,true),undefined,phrase);
  }
  const team=schedule(base,false,[],{staff:{full:true,parallel:true}});
  assert.ok(!roles(team).some(r=>cinematicIds.includes(r)));
  const ordinary=schedule(base,false,[],{ui:false});
  assert.deepEqual(roles(ordinary),['world','code','review']);
  assert.deepEqual(ordinary[1].dependsOn,[1]);
  assert.deepEqual(schedule(plan([task('storyboard')]),false),[]);
  assert.equal(intent('Can we add a cinematic opening?'),'chat');
  assert.equal(intent('Do we have agents for cinematics?'),'chat');
});

test('A saved opt-in covers the first game, a specific story milestone can opt in later',()=>{
  const choice=cleanAnswers({cinematics:sceneChoices[1]}).cinematics;
  assert.ok(sceneRequest('Build the game',false,choice));
  assert.ok(!sceneRequest('Build the game without cinematics',false,choice));
  assert.ok(!sceneRequest('Build another level',true,choice));
  assert.ok(sceneRequest('Create a campaign finale',true));
  assert.ok(!sceneRequest('Create a campaign finale',true,sceneChoices[2]));
  for(const request of ['Build a POC with cinematics','Add a boss introduction','Create a cinematic','Add a cutscene',
    'Spin up a cinematic director','Add a dialogue sequence','Include a cutscene in the first build']){
    assert.ok(sceneRequest(request,false),request);
    assert.equal(intent(request),'build',request);
  }
});

test('Scene staff are unique, scoped by engine, parallel after boards and upstream of integration and QA',()=>{
  assert.deepEqual(RECIPES.filter(r=>r.category==='cinematics').map(r=>r.id),cinematicIds);
  for(const [engine,folder] of [['Unity','Assets'],['Unity Web','Assets'],['three.js','src/game'],['Roblox','src/client']]){
    const steps=schedule({...base,spec:{...base.spec,engine}},false,[],{cinematics:order});
    assert.deepEqual(roles(steps).filter(r=>cinematicIds.includes(r)),cinematicIds);
    assert.equal(new Set(steps.map(t=>t.slot)).size,steps.length);
    for(const [i,t] of steps.entries())assert.ok(t.dependsOn.every(n=>n>=1&&n<=i));
    const parents=role=>steps.find(t=>t.role===role).dependsOn.map(i=>steps[i-1].role);
    for(const r of ['cinematography','cinematic-animation']){
      assert.ok(parents(r).includes('storyboard'));
      assert.ok(!parents(r).includes('cinematography'));
      assert.ok(steps.find(t=>t.role===r).scope.startsWith(folder+'/Cinematics/plan-17/'));
      assert.ok(parents('cinematic-engineering').includes(r));
    }
    assert.equal(steps.at(-2).integration,true);
    assert.equal(steps.at(-1).role,'review');
    assert.match(steps.at(-1).goal,/skip/);
    assert.ok(steps.at(-1).dependsOn.includes(steps.length-1));
    const removed=schedule(base,false,[],{cinematics:order,skipped:[133,steps.at(-2).slot,steps.at(-1).slot]});
    assert.ok(!removed.some(t=>t.integration||t.role==='review'||t.slot===133));
  }
  assert.deepEqual(schedule({...base,reply:'invalid'},false,[],{cinematics:order}),[]);
});

test('Board-only commands stop before runtime work and an existing board bypasses image generation',()=>{
  for(const text of ['Create a storyboard only for an opening scene','Revise the storyboard only. Change shot-001 as follows. Hold on her face.']){
    assert.equal(intent(text),'build');
    const options={cinematics:sceneRequest(text,true)};
    assert.deepEqual(roles(schedule(base,true,['model-3d'],options)),cinematicIds.slice(0,3));
  }
  const text='Implement a skippable cutscene from the storyboard in Cinematics/plan-12/Storyboard.';
  const runtime=schedule(base,false,[],{cinematics:sceneRequest(text,true)});
  assert.deepEqual(roles(runtime).filter(r=>cinematicIds.includes(r)),cinematicIds.slice(3));
  assert.ok(runtime.find(t=>t.role==='cinematography').goal.includes('plan-12/Direction'));
});

test('Storyboard player accepts bounded timings and only displays indexed project panels',()=>{
  const panel=path=>({path,bytes:123,kind:'Image'});
  const one=panel('Cinematics/plan-1/Storyboard/shot-001.png');
  const two=panel('Cinematics/plan-1/Storyboard/shot-002.png');
  const files=[two,panel('other/shot-002.png'),one,panel('Cinematics/plan-9/Storyboard/shot-001.png')];
  assert.deepEqual(boards(files).map(s=>s.plan),[9,1]);
  assert.deepEqual(boards(files)[1].files,[one,two]);
  const good={id:'shot-001',seconds:2,caption:'Reveal'};
  const parse=shot=>readShots(JSON.stringify({shots:[shot]}));
  assert.deepEqual(parse(good),[good]);
  for(const bad of [{seconds:-1},{seconds:600},{seconds:'3'},{id:'../file'},{caption:''}]){
    assert.deepEqual(parse({...good,...bad}),[]);
  }
  assert.deepEqual(readShots('{'),[]);
});
