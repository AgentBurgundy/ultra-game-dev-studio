import {test} from 'node:test';
import assert from 'node:assert/strict';
import {briefConflicts,importBrief,parseTeamBrief,reviewDiff,selectedProfile,sharedBrief} from '../ui/src/team.ts';
import {getDetails} from '../ui/src/design.ts';
import {assignmentFiles,checkoutIssue,motionCredit} from '../ui/src/teamDispatch.ts';
import {motionPacks,motionPath} from '../ui/src/motionLibraryData.ts';
import {parsePlan} from '../ui/src/specialists.ts';
const id='a18ec4f6-60aa-4ccd-b341-942b95c446a7';
const refs=['Art/References/Provided/sky.png'];
const sample=()=>sharedBrief(id,'Unity',{
  title:'Sky',notes:'private',gameEntry:'skip.js',
  planning:{goal:'Reach the rooftop',release:'Web',portal:'CrazyGames',sdk:'Rewarded ads'},
  decisions:[{id:12,state:'pinned',rule:'Keep the skyline visible',reason:'private',scope:'Camera'},
    {id:13,state:'retired',rule:'private',reason:'',scope:'All'}]
},refs);
test('shared direction includes only reviewed public fields and approved relative references',()=>{
  const brief=sample();
  assert.equal(brief.pins[0].id,12);
  assert.deepEqual(brief.constraints,{goal:'Reach the rooftop'});
  assert.deepEqual(parseTeamBrief(JSON.stringify({...brief,access:'private',chat:'private',provider:'private'})),brief);
  assert.doesNotMatch(JSON.stringify(brief),/private|skip\.js|Rewarded ads|CrazyGames/);
  for(const pitch of ['See C:\\tmp\\private','See /Users/demo/game','file:///etc/etc'])assert.throws(()=>sharedBrief(id,'Unity',{pitch},[]));
  for(const name of ['../image.png','Art/References/Provided/../sample.jpg','Art/References/Provided/C:\\private.png']){
    assert.throws(()=>sharedBrief(id,'Unity',{},[name]));
  }
});
test('brief conflicts are visible before applying a local copy and mixed roots use the chosen engine',t=>{
  const state=new Map([['direction-3','local notes']]);
  const original={storage:globalThis.localStorage,win:globalThis.window};
  globalThis.localStorage={getItem:key=>state.get(key)??null,setItem:(k,v)=>state.set(k,v),removeItem:k=>state.delete(k)};
  globalThis.window=new EventTarget();
  t.after(()=>{globalThis.localStorage=original.storage;globalThis.window=original.win});
  const incoming=sample();
  assert.deepEqual(briefConflicts({title:'Old'},'Unreal',[],incoming),['Game title','Engine']);
  importBrief(3,incoming,refs);
  importBrief(3,incoming,refs);
  assert.equal(getDetails(3).title,'Sky');
  assert.equal(getDetails(3).notes,'local notes');
  assert.deepEqual(getDetails(3).decisions,incoming.pins);
  assert.deepEqual(JSON.parse(state.get('provided-3')),refs);
  assert.throws(()=>importBrief(3,{...incoming,id:'different'},refs));
  const profile={engine:'Unreal',markers:['ProjectSettings/ProjectVersion.txt','Demo.uproject'],checks:['Seeded smoke','Unreal Automation']};
  assert.deepEqual(selectedProfile(3,profile).checks,['Seeded smoke','Unity EditMode','Unity PlayMode']);
  assert.equal(selectedProfile(4,profile).engine,'Unreal');
});
test('review hunk excludes untouched sections and rejects unexpectedly large excerpts',()=>{
  assert.equal(reviewDiff('earlier\nold\nlater','earlier\nnew\nlater'),'@@ -2,1 +2,1 @@\n-old\n+new');
  assert.equal(reviewDiff('one\r\ntwo','one\ntwo'),'No text changes.');
  assert.throws(()=>reviewDiff('old','x'.repeat(32000)));
});
test('assignment preflight uses explicit inputs and linked outputs without parsing arbitrary text',()=>{
  const task={role:'rigging',scope:'Art/Rig.glb',goal:'Leave other.glb alone.'};
  const parse=reads=>parsePlan(JSON.stringify({tasks:[{...task,reads}]}));
  assert.deepEqual(parse(['../outside.glb']),[]);
  const [step]=parse(['Art/Skin.fbx','Models/Hero','Art/Skin.fbx']);
  const context={references:['Art/unused.png'],deliveries:{12:{path:'Art/Models/Hero.glb'}}};
  const result=assignmentFiles(step,[{id:12,spec:{role:'character-3d',scope:'Art/Models'}}],context);
  assert.deepEqual(result,{reads:['Art/Skin.fbx','Models/Hero','Art/Models/Hero.glb'],writes:['Art/Rig.glb']});
  const report=checkoutIssue('Rigger',{pointers:['Art/Skin.fbx'],missing:['Models'],conflicts:[],reserved:result.writes});
  for(const detail of ['Git LFS','submodules','reservation','Team handoff','Continue build'])assert.ok(report.includes(detail));
});
test('retarget credit suggestion needs a linked output, one known take and matching bytes',()=>{
  const pack=motionPacks[0],clip=pack.clips[0].name,output='Assets/Hero.anim',digest='a'.repeat(64);
  const state={motionOrigin:{pack:pack.id,clips:[clip]},links:{1:3},deliveries:{3:{path:output,motionDigest:digest,result:'newly created'}}};
  const jobs=[{id:1,spec:{role:'orchestrator',project_id:9},run_state:{state}},
    {id:3,spec:{role:'animation',project_id:9},status:'review'}];
  assert.deepEqual(motionCredit(jobs,9,output,digest),{pack,clip,source:motionPath(pack)});
  assert.equal(motionCredit(jobs,8,output,digest),undefined);
  assert.equal(motionCredit(jobs,9,output,'b'.repeat(64)),undefined);
  assert.equal(motionCredit(jobs,9,'Assets/unrelated.glb',digest),undefined);
  state.motionOrigin.clips.push('Ambiguous');
  assert.equal(motionCredit(jobs,9,output,digest),undefined);
  state.motionOrigin.clips.pop();
  state.links={};
  assert.equal(motionCredit(jobs,9,output,digest),undefined);
});
