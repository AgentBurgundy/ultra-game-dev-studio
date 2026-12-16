import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {previewClip,prototypeDraft,prototypeIdeas,prototypeOrder} from '../ui/src/starterDraft.ts';
import {starterPacks,starterSelection} from '../ui/src/starterLibrary.ts';
import {directorAction} from '../ui/src/directorAction.ts';
import {motionForBuild} from '../ui/src/motionLibraryData.ts';
import {results} from '../ui/src/searchIndex.ts';
import {glbInfo} from '../ui/src/world/kit.ts';

test('Prototype examples reach the Director build flow with or without a project',()=>{
  for(const project of [false,true]){
    for(const q of ['free 3D models','starter packs','prototype assets'])
      assert.equal(results(q,project?1:null,[],null)[0].page,'rig');
    for(const {ids,idea} of prototypeIdeas){
      const draft=prototypeDraft(idea,ids,{});
      assert.ok(draft.includes(idea));
      assert.deepEqual(starterSelection(draft),ids);
      assert.deepEqual(prototypeOrder(draft),ids);
      const action=directorAction(draft,{project,active:false,pending:false,paused:false,started:false,planned:false});
      assert.equal(action.mode,'build');
      assert.equal(action.interview,false);
      assert.equal(motionForBuild(draft),undefined);
    }
  }
});

test('Edited or conditional game ideas stay available for review',()=>{
  const draft=prototypeDraft('Collect seeds',['creature'],{creature:'walk'});
  assert.deepEqual(prototypeOrder(draft),['creature']);
  for(const edit of [draft+'\nHold off for now.',draft.replace('walk clip','wave clip'),
    draft.replace('Collect seeds','Should we collect seeds?'),draft.replace('Collect seeds','Do not build yet.')])
    assert.equal(prototypeOrder(edit),undefined);
});

test('Draft includes only valid clip preferences for the selected packs',()=>{
  assert.equal(prototypeDraft(' ',['creature'],{}),undefined);
  assert.equal(prototypeDraft('Race',[],{}),undefined);
  const draft=prototypeDraft('Race\nStarter packs: nature',['creature','market'],{
    adventurer:'wave',creature:'fidget',market:'run',
  });
  assert.deepEqual(starterSelection(draft),['creature','market']);
  assert.match(draft,/fidget clip on Bog slime/);
  assert.doesNotMatch(draft,/wave|run clip/);
});

test('Picker thumbnails have meshes and every preview clip targets its bundled model',()=>{
  const folder=new URL('../ui/public/world-kit/',import.meta.url);
  const kit=JSON.parse(readFileSync(new URL('kit.json',folder)));
  const paths=new Set(Object.values(kit.pieces).map(p=>p.file));
  for(const pack of starterPacks){
    const [model,source]=pack.files.map(file=>{
      if(pack.base==='world-kit/')assert.ok(paths.has(file),file);
      return glbInfo(new Uint8Array(readFileSync(new URL('../'+pack.base+file,folder))).buffer);
    });
    assert.ok(model.tris>0,pack.name);
    if(!pack.clips.length)continue;
    const {tracks}=source??model;
    assert.ok(pack.clips.includes(previewClip(pack)));
    assert.deepEqual(new Set(tracks.map(t=>t.name)),new Set(pack.clips));
    assert.ok(tracks.every(t=>t.targets.every(node=>model.nodes.has(node))));
  }
});

test('The Studio sample robot previews its own walk and idle clips',()=>{
  const robot=starterPacks.find(p=>p.id==='robot');
  assert.ok(robot);
  assert.doesNotMatch(robot.license,/cc0/i);
  assert.doesNotMatch(robot.source,/world-kit/i);
  assert.equal(previewClip(robot),'walk');
  assert.deepEqual(new Set(robot.clips),new Set(['walk','idle']));
  const draft=prototypeDraft('Collect batteries',['robot'],{robot:'idle'});
  assert.deepEqual(prototypeOrder(draft),['robot']);
  assert.match(draft,/idle clip/);
});
