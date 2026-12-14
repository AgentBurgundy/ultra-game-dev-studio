import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkFiles,fileQuestion,isArt,providedName,providedPrefix} from '../ui/src/attachments.ts';
import {intent} from '../ui/src/design.ts';
import {schedule,stepSpec} from '../ui/src/workflow.ts';

test('attachment-only turns discuss files and enforce supported formats and limits',()=>{
  assert.equal(intent(fileQuestion),'chat');
  assert.equal(isArt({name:'My hero.JPEG'}),true);
  assert.equal(isArt({name:'shape.svg'}),false);
  const file=(name,size=12)=>({name,size});
  checkFiles(['hero.png','world.glb','rules.md','music.ogg','sfx.wav','script.cs'].map(name=>file(name)));
  for(const bad of ['../evil.lua','data.exe','.env','no-extension'])assert.throws(()=>checkFiles([file(bad)]));
  assert.throws(()=>checkFiles([file('blank.txt',0)]));
  assert.throws(()=>checkFiles([file('doc.md',256*1024+1)]));
  assert.throws(()=>checkFiles([file('doc.pdf',8*1024*1024+1)]));
  assert.throws(()=>checkFiles([file('a.png',8*1024*1024),file('b.glb',5*1024*1024)]));
  assert.throws(()=>checkFiles(Array(7).fill(file('a.mp3'))));
});

test('provided images replace explicit and implicit concept tasks without orphaning a dependency',()=>{
  const path=providedPrefix+'a'.repeat(64)+'-hero.png';
  assert.equal(providedName(path),'hero.png');
  const plan={id:88,spec:{project_id:33,agent:'demo',engine:'three.js',prompt:'Current developer request\nBuild a 2D platformer',inputs:[path,'StudioInputs/design.md']}};
  for(const explicit of [true,false]){
    const tasks=[
      ...explicit?[{role:'concept',goal:'Make a new concept sheet',scope:'Art/References'}]:[],
      {role:'textures',goal:'Draw the hero sprites',scope:'Art/Sprites',dependsOn:explicit?[1]:[]},
      {role:'code',goal:'Use the hero sprite in the stand-alone demo.',scope:'game',dependsOn:[explicit?2:1]},
    ];
    plan.reply=JSON.stringify({tasks});
    const steps=schedule(plan,true,['textures']);
    assert.equal(steps[0].role,'textures');
    assert.deepEqual(steps[0].dependsOn,[]);
    assert.ok(steps[1].dependsOn.includes(1));
    assert.ok(steps.every((s,i)=>s.role!=='concept'&&s.dependsOn.every(n=>n>=1&&n<=i)));
    const spec=stepSpec(plan,steps[0],[],'/game',{profile:{engine:'three.js',markers:[],checks:[]},entries:[]},'',[path]);
    assert.deepEqual(spec.inputs,plan.spec.inputs);
    assert.ok(spec.prompt.includes(path));
    const ordinary={...plan,spec:{...plan.spec,inputs:['StudioInputs/mood.png']}};
    assert.equal(schedule(ordinary,true,['textures'])[0].role,'concept');
  }
});
