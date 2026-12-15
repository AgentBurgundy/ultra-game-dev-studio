import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compileBrief} from '../ui/src/specialists.ts';
import {planningBoundary} from '../ui/src/briefContext.ts';
import {intent,planBrief} from '../ui/src/design.ts';
import {polishRequest} from '../ui/src/iteration.ts';
import {playBeats,requestedBaseline,withPlanningContext} from '../ui/src/playDirection.ts';
import {schedule,stepSpec} from '../ui/src/workflow.ts';

const engine='three.js';
const profile={engine,markers:['package.json'],checks:[]};
const index={profile,entries:['index.html','src/controller.ts','src/hero.glb','src/sound.ts'].map(path=>({path,kind:'Script',bytes:1,links:[]}))};
const prior={id:43,status:'review',spec:{project_id:6,role:'review',engine,prompt:''},
  reply:'FAIL: reward plays too soon\nInputs: miss the third roof then retry\nFeel: the chime sounds before contact'};
const direction='Keep the courier silent until a successful landing.';
const beats=[
  {trigger:'TouchDown(roofId)',response:'Tuck and play one bell note',check:'One note on the contact frame'},
  {trigger:'Miss the ledge',response:'Wind continues',check:'No bell before the retry'},
];
const tasks=[
  {role:'code',scope:'src/controller.ts',goal:'Emit TouchDown',dependsOn:[]},
  {role:'audio',scope:'src/sound.ts',goal:'Play the landing cue',dependsOn:[]},
  {role:'code',scope:'index.html',goal:'Integrate the files',dependsOn:[1,2]},
  {role:'review',scope:'',goal:'Play and retry',dependsOn:[3]},
];
const context={direction,baseline:prior,team:tasks};
const input=polishRequest(43);
const request=compileBrief('orchestrator',engine,profile,'',planBrief([],input)+planningBoundary+'Internal routing example','');
const plan={id:44,spec:{project_id:6,role:'orchestrator',engine,prompt:withPlanningContext(request,index,6,engine,context)},
  reply:JSON.stringify({slice:{beats,contract:'Only the controller emits TouchDown.'},tasks})};
const worker=(t,c=context,j=plan)=>stepSpec(j,t,[],'/Game',index,'',[],'polish',undefined,false,'',undefined,c);

test('the selected feedback and same-turn decision survive dispatch, including independent audio and QA',()=>{
  assert.equal(intent(input),'build');
  assert.equal(requestedBaseline([prior,{...prior,id:48}],6,engine,input,true)?.id,43);
  assert.equal(requestedBaseline([prior],6,engine,'Build the game',false),undefined);
  assert.match(plan.spec.prompt,/src\/controller.ts/);
  assert.match(plan.spec.prompt,/miss the third roof/);
  assert.ok(plan.spec.prompt.includes(direction));
  const queue=schedule(plan,false,[],{iteration:'polish',ui:false,post:false});
  assert.equal(queue.length,4);
  for(const t of queue){
    const result=worker(t);
    assert.equal(result.scope,t.scope);
    assert.ok(result.prompt.includes(direction));
    assert.match(result.prompt,/No bell before the retry/);
    assert.match(result.prompt,/miss the third roof/);
    assert.doesNotMatch(result.prompt,/Internal routing example/);
  }
  const audio=worker(queue[1]);
  assert.match(audio.prompt,/Planned gameplay producers .*src\/controller.ts/s);
  assert.match(worker(queue[2]).prompt,/assembled build/);
  assert.match(worker(queue[3]).prompt,/Never count earlier captures/);
});

test('comparison context cannot move to a different project or engine or silently change reports',()=>{
  for(const baseline of [{...prior,id:45},...['engine','project_id'].map(key=>({...prior,spec:{...prior.spec,[key]:'elsewhere'}}))]){
    assert.throws(()=>requestedBaseline([baseline],6,engine,input,true),/unavailable/);
    if(baseline.id!==prior.id)continue;
    assert.doesNotMatch(withPlanningContext(request,index,6,engine,{baseline}),/third roof/);
    assert.doesNotMatch(worker(tasks[0],{baseline}).prompt,/third roof/);
  }
  const crowded='夜'.repeat(12799);
  assert.equal(withPlanningContext(crowded,index,6,engine,context),crowded);
});

test('creative beats never authorize extra work or put invalid segments into the brief',()=>{
  for(const data of [null,{},beats.slice(0,1),beats.concat(beats,beats),[...beats,null],[beats[0],{...beats[1],check:'x'.repeat(181)}]])
    assert.deepEqual(playBeats(JSON.stringify({slice:{beats:data}})),[]);
  const reply=JSON.stringify({tasks,slice:{beats:beats.map(b=>({...b,scope:'intruder',permissions:'intruder'}))}});
  assert.deepEqual(playBeats(reply),beats);
  const result=worker(tasks[1],context,{...plan,reply});
  assert.doesNotMatch(result.prompt,/intruder/);
  assert.equal(result.scope,'src/sound.ts');
});
