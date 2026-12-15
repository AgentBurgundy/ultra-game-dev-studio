import {test} from 'node:test';
import assert from 'node:assert/strict';
import {nativeStudioTurn,studioMarker,studioInstructions,studioResponse} from '../ui/src/directorTools.ts';

const ctx={turn:'one',plan:12,project:4};
const action=a=>studioMarker+JSON.stringify({turn:ctx.turn,plan:ctx.plan,...a});
test('native Director answers, reads evidence and stages an action without writing a text envelope',async()=>{
  const instructions=studioInstructions(ctx,true);
  assert.doesNotMatch(instructions,/<<<STUDIO>>>|Tool context/);
  const seen=[];
  const turn=nativeStudioTurn(ctx,()=>true,async t=>{seen.push(t.source);return ['no Unity editor']});
  for(const source of ['files','jobs','blender','prerequisites']){
    const response=await turn.request('studio_inspect',{source});
    assert.equal(response.error,false);
    assert.match(response.result,/no Unity editor/);
  }
  assert.equal((await turn.request('studio_inspect',{source:'jobs'})).error,true);
  assert.equal(seen.length,4);
  assert.equal((await turn.request('studio_edit',{roles:['animation'],brief:'Repair clips.'})).error,false);
  assert.deepEqual(turn.finish(true).tool,{tool:'edit',roles:['animation'],brief:'Repair clips.'});
  assert.ok(turn.finish(true).issue);
  assert.ok((await turn.request('studio_resume',{})).error);
});
test('native Director guards action scope, cancellation, duplicate requests and plan changes',async()=>{
  for(const cause of ['cancel','changed','duplicate']){
    let current=true;
    const turn=nativeStudioTurn(ctx,()=>current,()=>{throw Error()});
    for(const [name,args] of [['studio_build',{project:6}],['studio_inspect',{source:'secret'}],['studio_shell',{}]])
      assert.ok((await turn.request(name,args)).error);
    assert.equal((await turn.request('studio_resume',{})).error,false);
    if(cause==='changed')current=false;
    if(cause==='duplicate')assert.ok((await turn.request('studio_build',{})).error);
    assert.ok(turn.finish(cause!=='cancel').issue);
  }
});
test('a malformed text response has one chance to recover while old and conflicting calls stay inert',()=>{
  const raw=action({tool:'open',page:'post'});
  const malformed=raw.slice(0,-1);
  assert.equal(studioResponse(malformed,ctx).repair,'');
  assert.ok(studioResponse(malformed,ctx,'').issue);
  assert.ok(studioResponse(raw,{...ctx,turn:'later'}).issue);
  assert.equal(studioResponse(raw,ctx,'open').tool.page,'post');
  assert.ok(studioResponse(raw,ctx,'build').issue);
  assert.ok(studioResponse(raw+'\n'+raw,ctx).issue);
  assert.equal(studioResponse('I would check the editor.\n'+studioMarker+'null',ctx).tool,undefined);
});
