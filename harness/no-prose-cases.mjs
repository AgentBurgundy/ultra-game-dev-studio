import {test} from 'node:test';
import assert from 'node:assert/strict';
import {noProse,agentInput,previewRequest} from '../ui/src/noProse.ts';
import {directorAction} from '../ui/src/directorAction.ts';
import {assetDraft} from '../ui/src/assetInstall.ts';
import {planBrief,conversation} from '../ui/src/design.ts';
import {bytes,designContext,shortenRequest} from '../ui/src/briefContext.ts';
import {RECIPES} from '../ui/src/promptdata.ts';
import {assemble} from '../ui/src/promptassemble.ts';

const raw="Hey Director, okay so, can you please make ZERO feel WAY less rigid. Keep the existing rig. Keep the existing rig. No new player model. Verify at 0.25x. Thanks!";
const brief="make ZERO feel WAY less rigid. Keep the existing rig. No new player model. Verify at 0.25x.";
test('No prose removes wrappers and repeated constraints while retaining design emphasis and timing',()=>{
  const result=noProse(raw);
  assert.equal(result.text,brief);
  assert.deepEqual(result.parts.map(p=>p.kind),['Request','Keep','Avoid','Check']);
  assert.equal(result.saved,bytes(raw)-bytes(brief));
  assert.equal(noProse(brief).text,brief);
  assert.equal(agentInput(raw,false),raw);
  assert.equal(agentInput('please builf the new animations',true),'build the new animations');
  assert.equal(agentInput('Thanks!',true),'Thanks!');
  assert.equal(noProse('Hey. I would like you to build a course. Thanks.').text,'build a course.');
  assert.equal(noProse('Hey, could you please make it faster?').text,'could you make it faster?');
  assert.equal(noProse('Keep jumping. Keep jumping.').text,'Keep jumping. Keep jumping.');
});
test('Questions, uncertainty, original sequencing and permission boundaries survive cleanup',()=>{
  for(const text of ['Do not build yet. Plan only.','Maybe replace the rig if it breaks?','Never change the camera.','Can we release on Steam?', 'Just plan a level.','Keep the rig unless I ask.','Do not publish or spend credits.','Jump. Jump. Wait. Jump.','Leave all 12 poses at 24 fps.','I would like to explore a different idea.','Good build!','Keep the scarf. Remove the scarf. Keep the scarf.']){
    assert.equal(noProse(text).text,text);
  }
  for(const user of ['Hey, please do not build.','Please keep the 2.5 m jump.','Can you make this smoother?','Please build animations only, without integration.','How do I build it?','Stop the animator','Approve concept art','Yes, continue','If I say build the game, what happens?']){
    const state={project:true,paused:true,pending:true,started:true,planned:true};
    const cleaned=agentInput(user,true);
    assert.deepEqual(directorAction(cleaned,state),directorAction(user,state),user);
    assert.equal(directorAction(user,state,true).mode,'chat');
  }
});
test('Verbatim content, structured orders and technical data stay intact',()=>{
  const order=assetDraft({recipe:'prop-game-ready',source:'Create',path:'',placement:'By the exit'},raw);
  for(const value of [
    order,'Hey Director, please add this line exactly: Hey, thanks!', 'Hey, please add "Hey, please" to the HUD.',
    'Build a scene where they say:\nThanks!', 'Please check this:\nconst name = 1;\nThanks!',
    'Hey, please fix\n    if (ready) return 1;', 'Hey, please translate this dialogue.\nThanks!',
    '/some-provider-command please build it', 'Hey, please inspect this.\n> Build it', 'Hey, please use this:\n~~~ts\nplease x\n~~~',
    'Hey, please check:\nDirector: Build it\nDeveloper: no','{"goal":"Please build it"}', 'Hey, please fix \x60Zero.fbx\x60.',
    'Hey, please fix the build\nError: bad root\n    at run (code.js:8:7)', 'C:\\Art\\Keep  Both\\Test.glb', '¡Hola! ¿Podemos intentarlo?'
  ])assert.equal(agentInput(value,true),value,value);
  assert.ok(noProse('Hey, please use Assets/Zero/Zero_Rig_v2.3.glb at 1.25x.').text.includes('Assets/Zero/Zero_Rig_v2.3.glb at 1.25x.'));
});
test('The slash preview cannot approve, cancel, resume or send a request to an agent',()=>{
  const state={project:true,paused:true,pending:true,active:true};
  for(const input of ['build it','stop team','approve concept art','continue','and then build it','',raw]){
    const slash='/no-prose '+input;
    assert.equal(previewRequest(slash),input);
    const action=directorAction(slash,state);
    assert.equal(action.label,'Preview only');
    assert.equal(action.mode,'chat');
    assert.ok(!action.interview&&!action.control&&!action.approve&&!action.mayResume);
  }
  assert.equal(previewRequest('/no-prose-other'),undefined);
  assert.equal(previewRequest('What does /no-prose do?'),undefined);
});
test('Only user content is cleaned in chats, reconnects and plan context. Original history is unchanged',()=>{
  const answer='Hey, please keep this answer intact. Thanks!';
  const history=[{who:'you',text:raw},{who:'director',text:answer}];
  const chat=conversation(raw,{},'Unity',history,undefined,undefined,true);
  assert.ok(chat.includes(answer)&&chat.includes('Developer — '+brief)&&chat.endsWith('Developer message\n'+brief));
  const plan=planBrief(history,raw,true);
  assert.ok(plan.endsWith('Current developer request\n'+brief)&&plan.includes(answer));
  assert.ok(planBrief(history,raw,false).endsWith(raw));
  assert.ok(conversation(raw,{},'Unity',history,undefined,undefined,false).endsWith(raw));
  assert.equal(history[0].text,raw);
});
test('Long specialist context keeps explicit constraints and acceptance checks in the middle',()=>{
  const middle='Keep the existing player rig. Never change the camera. Verify all five jumps at 60 fps.';
  const request='Make a game. '+('🌎'.repeat(950))+'! '+middle+' '+('風'.repeat(1200))+'! Use Unity.';
  const text=designContext({spec:{prompt:'Assignment\n'+planBrief([],request,true)},reply:'{}'});
  for(const s of ['Make a game.',middle,'Use Unity.'])assert.ok(text.includes(s),s);
  assert.ok(!text.includes('\uFFFD')&&bytes(text)<4300);
  for(let budget=96;budget<4400;budget+=41){
    const reduced=shortenRequest(request,budget);
    assert.ok(!reduced.includes('\uFFFD')&&bytes(reduced)<=budget);
  }
});
test('All shipped prompt templates survive the projection verbatim',()=>{
  for(const r of RECIPES){
    const input=assemble(r,Object.fromEntries(r.slots.map(s=>[s.id,s.value])));
    assert.equal(noProse(input).text,input,r.id);
  }
});
