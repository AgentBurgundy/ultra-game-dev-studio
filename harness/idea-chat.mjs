import {test} from 'node:test';
import assert from 'node:assert/strict';
import {directorAction} from '../ui/src/directorAction.ts';
import {changesConcept} from '../ui/src/designIntent.ts';
import {conversation,parseReply} from '../ui/src/design.ts';

const idea={project:false,active:false,pending:false,paused:false,started:false,planned:false};
const emptyProject={...idea,project:true};

test('a pitch and a change of concept stay in chat even with feature instructions',()=>{
  const pitch='I want to make a new, visually impressive game in unreal engine 5.9 with beautiful animations and action, help me come up with ideas';
  const pivot='Actually I know what I want, I want a sci-fi action game where you play as a guardian fighting waves of enemies. Real simple demo but I want beautiful characters and fabric effects. Build destructible environments and add force powers. Find good models to use. Also let me control the light effects and make NPCs do that too.';
  for(const state of [idea,emptyProject,{...emptyProject,started:true}]){
    for(const input of [pitch,pivot,'I want a game about running a farm. Build a village and create a trading game inside it.',
      'I actually want a sci-fi game. Build the game world using ruins and remote islands.',
      'I’d like a physics puzzle game. Add a rope and make a treasure chest.','Help me design a new game']){
      const action=directorAction(input,state);
      assert.equal(action.mode,'chat',input);
      assert.equal(action.interview,false,input);
      assert.equal(action.label,'Send',input);
      assert.ok(!action.control&&!action.mayResume,input);
    }
  }
  assert.equal(changesConcept(pitch),false);
  assert.equal(changesConcept(pivot),true);
});

test('a change of game is distinct from an edit to the existing idea',()=>{
  for(const input of ['Actually, I want a puzzle game instead.', 'I changed my mind. Let’s make a racing game.',
    'Forget that idea. How about a cozy fishing game?', 'Let’s switch to a different game concept.',
    'Actually, I want a new, visually impressive game. Build a castle.']){
    assert.equal(changesConcept(input),true,input);
  }
  for(const input of ['I want a game about surfing.', 'Actually I want a new character for the game.',
    'Actually I want a game mode with one life.', 'Actually I want a game menu.', 'What if we tried a new game?', 'Build it.',
    'Switch to a different game engine', 'Drop the concept artist.']){
    assert.equal(changesConcept(input),false,input);
  }
});

test('explicit production requests still work after a design discussion',()=>{
  for(const state of [idea,emptyProject,{...emptyProject,started:true}]){
    for(const input of ['Build it','Start the build','Build this demo now','I want you to build this game',
      'I want a cozy fishing game. Build this demo now.', 'I want a cozy fishing game. Build it.']){
      assert.ok(['build','resume'].includes(directorAction(input,state).mode),input);
      assert.equal(directorAction(input,state,true).mode,'chat',input);
    }
  }
  for(const state of [{...emptyProject,started:true},{...emptyProject,started:true,active:true}]){
    assert.equal(directorAction('Build destructible environments and add force powers.',state).mode,'build');
    assert.equal(directorAction('Add fog',state).mode,'build');
  }
});

test('new game ideas and creative replies stay in the Director conversation',()=>{
  for(const state of [idea,emptyProject])for(const input of [
    'Help me design a game from scratch. Ask one question at a time and give me a few choices.',
    'Suggest two unusual things a player could do in a game. Let me pick one to explore.',
    'I want to make a cozy game about a lighthouse', 'Help me design a puzzle game',
    'I want to plan a game together', 'Help me plan a game', 'What if players build a ship?',
    'Build bridges', 'Make it cozy', 'Make the game peaceful', 'Add fog', 'Create a village', 'Continue',
    'How would we build it?', 'Let’s build a prototype later, not now'
  ]){
    const action=directorAction(input,state);
    assert.equal(action.mode,'chat',input);
    assert.equal(action.interview,false,input);
    assert.equal(action.label,'Send',input);
  }
  assert.equal(directorAction('Add fog',{...idea,project:true,started:true}).mode,'build');
});

test('an explicit order can take an idea into planning or project setup',()=>{
  for(const input of ['Build it','Create a playable prototype','Make this into a prototype','Make a 2D platformer in Unity','I love it, let’s build it!']){
    const action=directorAction(input,idea);
    assert.equal(action.mode,'build',input);
    assert.ok(action.interview,input);
    assert.equal(directorAction(input,{...idea,planned:true}).label,'Choose folder',input);
  }
  for(const input of ['Build it. Skip the questions.', 'Execute the plan','Start development','Ship it']){
    assert.equal(directorAction(input,idea).label,'Choose folder',input);
  }
  const plan=directorAction('Plan a prototype, no code',idea);
  assert.equal(plan.mode,'plan');
  assert.ok(plan.interview);
  assert.ok(directorAction('Plan a new game',idea).interview);
  for(const input of ['Build it', 'Execute the plan','Plan a game']){
    const chat=directorAction(input,idea,true);
    assert.equal(chat.mode,'chat',input);
    assert.ok(!chat.interview&&!chat.mayResume,input);
  }
  assert.equal(directorAction('/no-prose Build it',idea).label,'Preview only');
});

test('the Director guides an untitled idea using the current decisions and discussion',()=>{
  const prompt=conversation('Keep it peaceful.',{loop:'Guide ships through fog'},'Auto',
    [{who:'you',text:'A lighthouse on a cliff'}]);
  assert.match(prompt,/one relevant question at a time/);
  assert.match(prompt,/Do not ask for or invent a title/);
  assert.doesNotMatch(prompt,/Use a working title/);
  assert.match(prompt,/Guide ships through fog/);
  assert.match(prompt,/A lighthouse on a cliff/);
  assert.ok(prompt.endsWith('Keep it peaceful.'));
  assert.match(prompt,/<<<DETAILS>>>/);
  const reply=parseReply('How does the signal work?\n<<<DETAILS>>>{"loop":"Guide ships through fog"}');
  assert.equal(reply.text,'How does the signal work?');
  assert.deepEqual(reply.suggestions,{loop:'Guide ships through fog'});
  assert.doesNotMatch(conversation('What next?',{},'Auto',[],'Current game'),/Studio already asked/);
});
