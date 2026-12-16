import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planningBoundary} from '../ui/src/briefContext.ts';
import {nativeStudioTurn,readTool,studioMarker,studioInstructions,toolResult} from '../ui/src/directorTools.ts';
import {motionCommand} from '../ui/src/motionLibraryData.ts';
import {prototypeDraft,prototypeIdeas,prototypeOrder} from '../ui/src/starterDraft.ts';
import {searchStarters,starterBrief,starterEvidence,starterFiles,starterPacks,starterSelection} from '../ui/src/starterLibrary.ts';
import {schedule,stepSpec} from '../ui/src/workflow.ts';

test('Director can find bundled models by scene and distinguish clips requiring retargeting',()=>{
  assert.equal(motionCommand('Find free 3D model packs and animations for a forest game'),undefined);
  assert.equal(motionCommand('Find free running animations').query,'running');
  const ids=q=>searchStarters(q).map(p=>p.id);
  assert.deepEqual(ids('market merchant with a cart'),['market']);
  assert.deepEqual(ids('knight in a forest without slimes'),['adventurer','nature']);
  assert.deepEqual(ids('slimes'),['creature']);
  assert.ok(ids('running').includes('adventurer'));
  assert.deepEqual(ids('alien spaceships'),[]);
  const evidence=starterEvidence('forest knight jumping');
  assert.deepEqual(evidence.bundled.packs.map(p=>p.id),['adventurer','nature']);
  assert.ok(evidence.bundled.packs[0].clips.includes('run'));
  assert.equal(evidence.bundled.packs[0].clips.includes('jump'),false);
  assert.ok(evidence.separateMotionSources.some(p=>p.rig&&p.license&&p.samples.some(c=>/jump/i.test(c.name))));
  const all=starterEvidence('');
  assert.equal(all.bundled.packs.length,starterPacks.length);
  assert.ok(toolResult(all).includes(JSON.stringify(all)));
});

test('The Studio robot keeps its own source, license and clips in search and mixed build briefs',()=>{
  assert.equal(motionCommand('Find robot animations'),undefined);
  const [robot]=starterEvidence('studio robot').bundled.packs;
  assert.equal(robot.id,'robot');
  assert.equal(robot.license,'Studio sample');
  assert.match(robot.source,/Ultra Studio/);
  assert.deepEqual(robot.clips,['walk','idle']);
  assert.deepEqual(searchStarters('CC0 robot'),[]);
  const world=starterEvidence('World Kit').bundled.packs;
  assert.equal(world.length,5);
  assert.ok(world.every(p=>p.license==='CC0-1.0'&&p.source.endsWith('/world-kit')));
  assert.deepEqual(searchStarters('CC0').map(p=>p.id),world.map(p=>p.id));
  assert.deepEqual(starterFiles(['robot']).paths,['Art/Prototype/robot.glb']);
  assert.doesNotMatch(starterBrief(['robot']),/CC0|World Kit/);
  const brief=starterBrief(['robot','nature']);
  assert.match(brief,/Studio robot .*Studio sample .*robot\.glb.*walk, idle/);
  assert.match(brief,/Woodland path .*World Kit .*CC0-1\.0/);
});

test('Native and text Director tools offer read-only discovery before project creation and reject invalid selections',async()=>{
  for(const project of [0,12]){
    const ctx={project,plan:0,turn:'now'};
    const read=(tool,fields)=>readTool(studioMarker+JSON.stringify({turn:'now',plan:0,tool,...fields}),ctx);
    assert.match(studioInstructions(ctx),/inspect starters/);
    const inspect=read('inspect',{source:'starters',query:'slime'});
    assert.equal(inspect.source,'starters');
    const native=nativeStudioTurn(ctx,()=>true,async t=>starterEvidence(t.query));
    const result=await native.request('studio_inspect',{source:'starters',query:'slime'});
    assert.equal(result.error,false);
    assert.match(result.result,/Bog slime/);
    assert.equal(native.finish(true).tool,undefined);
    const selection={packIds:starterPacks.map(p=>p.id),engine:'three.js'};
    assert.ok(selection.packIds.includes('robot'));
    for(const ids of [[],[1],['../nature'],['adventurer','adventurer'],['quaternius-ual1'],null,'market']){
      assert.throws(()=>read('build',{packIds:ids}));
      const invalid=nativeStudioTurn(ctx,()=>true,async()=>{});
      assert.ok((await invalid.request('studio_build',{packIds:ids})).error);
      assert.equal(invalid.finish(true).tool,undefined);
    }
    for(const tool of ['plan','test','resume','inspect'])assert.throws(()=>read(tool,selection));
    const build=nativeStudioTurn(ctx,()=>true,async()=>{});
    assert.equal((await build.request('studio_build',selection)).error,false);
    assert.deepEqual(build.finish(true).tool,read('build',selection));
  }
});

test('Only intact picker drafts offer the direct build shortcut',()=>{
  for(const {ids,idea} of prototypeIdeas){
    const draft=prototypeDraft(idea,ids,{adventurer:'run',creature:'walk'});
    assert.deepEqual(prototypeOrder(draft),ids);
    assert.equal(prototypeOrder(draft+'\nPlease only plan.'),undefined);
    assert.equal(prototypeOrder(draft.replace(idea,'Do not build yet.')),undefined);
    assert.equal(starterSelection('Explain this draft\n'+draft),undefined);
    assert.equal(starterSelection(draft.replace(ids.join(', '),'../untrusted')),undefined);
  }
  assert.throws(()=>starterFiles(['../street']));
});

test('Prototype planning reuses the shipped character and its separate clip library through integration and QA',()=>{
  const starterIds=['nature','adventurer'];
  const {manifest,paths}=starterFiles(starterIds);
  assert.equal(manifest,'Art/Prototype/adventurer-nature.json');
  assert.ok(paths.includes('Art/Prototype/figure_anims_humanoid.glb'));
  const input=prototypeDraft('Collect berries',starterIds,{adventurer:'run'});
  const plan={id:23,spec:{project_id:2,role:'orchestrator',engine:'three.js',goal:'Prototype',
    prompt:'Assignment\nCurrent developer request\n'+input+planningBoundary+starterBrief(starterIds)},
    reply:JSON.stringify({delivery:'game',tasks:[
      {role:'concept',goal:'Draw a hero',scope:'Art'},
      {role:'character-3d',goal:'Build a hero',scope:'Actors',dependsOn:[1]},
      {role:'rigging',goal:'Create a rig',scope:'Rigs',dependsOn:[2]},
      {role:'animation',goal:'Create clips',scope:'Clips',dependsOn:[3]},
      {role:'code',goal:'Integrate gameplay',scope:'src',dependsOn:[4]},
    ]})};
  const index={profile:{engine:'three.js',markers:[],checks:[]},entries:[{path:'index.html',bytes:100}]};
  const tasks=schedule(plan,false,[],{starterIds,reuseActors:true,deliveryAware:true,staff:{automatic:true}});
  assert.ok(tasks.some(t=>t.integration));
  assert.ok(tasks.some(t=>t.role==='review'));
  for(const task of tasks){
    assert.ok(!['concept','model-3d','character-3d','rigging','animation'].includes(task.role));
    const spec=stepSpec(plan,task,[],'Game',index,'',[],undefined,undefined,false,'',undefined,{starterIds});
    assert.ok(spec.prompt.includes(manifest));
    assert.match(spec.prompt,/figure_anims_humanoid\.glb/);
    assert.match(spec.prompt,/existing characters/);
    assert.match(spec.prompt,/Use the run clip/);
    if(task.role==='review')assert.ok(spec.qa.motion);
  }
});
