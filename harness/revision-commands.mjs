import {test} from 'node:test';
import assert from 'node:assert/strict';
import {directorAction} from '../ui/src/directorAction.ts';
import {cancelAndWait,revisionGoal,revisionSlots,revisionTargets} from '../ui/src/buildRevision.ts';
import {readyStep,schedule,stepSpec} from '../ui/src/workflow.ts';

const active={project:true,active:true,paused:false,pending:false,started:true,planned:false};
const route=(text,state=active)=>directorAction(text,state);

const jobs=[
  {role:'rigging',slot:110,scope:'Art/Rig',dependsOn:[]},
  {role:'animation',slot:0,scope:'Art/Clips',goal:'Animate a walk cycle.',dependsOn:[1]},
  {role:'audio',slot:8,scope:'Audio',dependsOn:[]},
  {role:'technical-art',slot:115,scope:'Controller',dependsOn:[2]},
  {role:'code',slot:102,scope:'',integration:true,dependsOn:[3,4]},
  {role:'review',slot:136,scope:'',dependsOn:[5]},
];
test('revising a completed Animator replaces only the task and its transitive dependents',()=>{
  assert.deepEqual([...revisionSlots(jobs,0)],[0,115,102,136]);
  assert.deepEqual([...revisionSlots(jobs,136)],[136]);
  const plan={id:21,spec:{project_id:13,engine:'Unity',prompt:'',goal:'New animations',agent:'test',model:null},
    reply:JSON.stringify({tasks:[{role:'code',scope:'Assets',goal:'Integrate the new clips.'}]})};
  const steps=schedule(plan,false,[],{clips:{brief:'Make new animations',assetsOnly:false}});
  const [animator,wire,qa]=steps;
  assert.equal(wire.integration,true);
  assert.equal(qa.role,'review');
  const [target]=revisionTargets(steps,{[wire.slot]:41},[{id:41,status:'running'}],route('Try again').control,true);
  assert.equal(target.role,'animation');
  assert.deepEqual([...revisionSlots(steps,target.slot)],steps.map(t=>t.slot));
  const feedback='Plant the left foot through frame 12.';
  const revised={...animator,goal:revisionGoal(animator,feedback)};
  const next=stepSpec(plan,revised,[],'Game',{entries:[],profile:{engine:'Unity',markers:[],checks:[]}},'',[],undefined,undefined,true);
  assert.equal(next.scope,animator.scope);
  assert.ok(next.prompt.includes(feedback)&&next.goal.includes(feedback)&&next.goal.includes(animator.goal));
  assert.throws(()=>revisionGoal(animator,'a'.repeat(2001)),/2,000/);
  assert.throws(()=>revisionGoal({...animator,goal:'🦉'.repeat(2450)},'修正'.repeat(150)),/too long/);
});

test('retry selection stays unambiguous, respects dependencies and cannot bypass a file reservation',()=>{
  const two=[...jobs,{...jobs[1],slot:42}];
  assert.equal(revisionTargets(two,{},[],route('Redo the animations').control,false).length,2);
  assert.deepEqual(revisionTargets(two,{42:123},[],{job:123},false),[two.at(-1)]);
  assert.deepEqual(revisionTargets(two,{},[],{step:2},false),[jobs[1]]);
  assert.deepEqual(revisionTargets(two,{},[],{step:22},false),[]);
  assert.equal(readyStep(jobs,[],[],false,0),0);
  const rows=[{status:'running',spec:{role:'animation',scope:'Art/Clips/walk.glb'}}];
  assert.equal(readyStep(jobs,[{status:'review'}],rows,false,0),2);
  assert.equal(readyStep(jobs,[{status:'review'}],[],false,0),1);
});

test('a replacement waits for terminal state and ignores other plans and projects',async()=>{
  const signal=[];
  let polls=0;
  const list=async()=>[
    {id:1,spec:{project_id:7},status:++polls>3?'cancelled':'running'},
    {id:2,spec:{project_id:7},status:'review'},
    {id:3,spec:{project_id:7},status:'running'},
    {id:4,spec:{project_id:8},status:'starting'},
  ];
  await cancelAndWait(7,[1,2,4],list,async id=>signal.push(id),async()=>{});
  assert.equal(polls,4);
  assert.deepEqual(signal,[1]);
  const stuck=async()=>[{id:1,spec:{project_id:7},status:'starting'}];
  await assert.rejects(cancelAndWait(7,[1],stuck,async()=>{},async()=>{}),/Still waiting/);
  await assert.rejects(cancelAndWait(7,[1],stuck,async()=>{throw Error('unavailable')}),/Could not stop job #1/);
  await assert.rejects(cancelAndWait(7,[1],async()=>undefined,async()=>{}),/Could not verify/);
  let complete=false;
  await cancelAndWait(7,[1],async()=>complete?[]:stuck(),async()=>{complete=true;throw Error('no longer active')});
});

test('Director routes animation feedback to the current Animator with the original wording',()=>{
  for(const text of [
    'Redo the animations. Keep the feet planted.',
    'those animations suck, try again',
    'These animations suck can you try again?',
    'I don’t like the animations. Try again.',
    'Try the walk cycle again with less bounce.',
    'Try again on the animations.',
    'The animations sucked. Please try again with more weight.',
    'I hate these animations, redo them!',
    'Tell the animator to try again, keep ZERO on the same rig.',
    'Can you tell the Animator to redo the walk cycle?',
    'Please make the animations smoother.\nDon’t change the rig.',
    'Improve the run cycle and fix the contacts.',
    'Retry the animation step.',
  ]){
    const action=route('  '+text+'  ');
    assert.deepEqual(action.control,{role:'animation',revise:text},text);
    assert.equal(action.label,'Revise task');
    assert.ok(!action.interview&&!action.approve&&!action.mayResume);
  }
});

test('revision selectors distinguish numbered steps, job IDs, assigned roles and contextual feedback',()=>{
  for(const [text,target] of [
    ['Retry step 2, add anticipation.',{step:2}],
    ['Try again on step 2 with longer anticipation.',{step:2}],
    ['Edit task 4: move the goalposts to the left.',{step:4}],
    ['Redo job #12345 with better timing.',{job:12345}],
    ['Revise task #73. Use the original model.',{job:73}],
    ['Tell the character artist to try again.',{role:'character-3d'}],
    ['Retry the playtester.',{role:'review'}],
    ['Can you try again?',{}],
    ['Try again, keep the current rig.',{}],
    ['Change this build to use a faster run speed.',{}],
  ]){
    for(const state of [active,{...active,active:false,paused:true},{...active,active:false,pending:true}]){
      assert.deepEqual(route(text,state).control,{...target,revise:text},text);
    }
  }
});

test('explicit full cancellation works during planning, work, pause and art review',()=>{
  for(const text of ['Cancel this build','Stop the current build','Please cancel my build now','Stop the team','Cancel it','Stop building']){
    for(const state of [active,{...active,active:false,paused:true},{...active,active:false,pending:true}]){
      assert.deepEqual(route(text,state).control,{team:true},text);
      assert.equal(route(text,state).label,'Cancel build');
    }
  }
  const offer={plan:42,slot:3,job:83,role:'character-3d'};
  assert.deepEqual(route('Cancel it',{...active,offer}).control,{role:offer.role,offer});
  assert.deepEqual(route('Stop the animator').control,{role:'animation'});
  assert.deepEqual(route('Remove task 4').control,{step:4});
});

test('edits require an unfinished project, explicit direction and permission to work',()=>{
  const finished={...active,active:false};
  const text='Redo the animations';
  assert.equal(route(text,finished).label,'Build animations');
  for(const msg of [text,'try again','cancel it','edit step 1']){
    assert.equal(route(msg,finished).control,undefined);
    assert.equal(route(msg,{...active,project:false}).control,undefined);
    assert.equal(directorAction(msg,active,true).control,undefined);
    assert.equal(directorAction(msg,active,true).mode,'chat');
  }
  for(const msg of [
    'Can we retry step 4?', 'Should I try again?', 'Why redo the animations?',
    'Explain how to cancel this build', 'Could you explain why those animations suck, try again?',
    'The animations are bad.', 'What if the animations suck, try again?',
    'If the animations suck, try again.', 'Do not retry the animator', 'Don’t cancel this build.',
    'Redo the animations if the player approves', 'Retry step 2 later', 'Try again when ready',
    'The prompt says “retry the animator”', '“Try again”', 'Try again?', 'Try again, or wait?',
    'Edit the game description', 'Change the build instructions', 'Stop building when the timer runs out.',
    'Redo step 0', 'Redo step 2 and step 3', 'Retry step 2-4', 'Retry job #7 or #8',
    'Try to jump again', 'Build new animations', 'Make a new game',
    '/no-prose redo the animations', 'Continue', 'Approve concept art'
  ])assert.equal(route(msg).control,undefined,msg);
});
