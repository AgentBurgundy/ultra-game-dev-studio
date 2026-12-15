import test from 'node:test';
import assert from 'node:assert/strict';
import {advance,moveCourier,newAttempt,mergePitch,pitchDraft,planText} from '../ui/src/tourRoom.ts';
import {providerProof} from '../ui/src/providerProof.ts';
import {classify,snapshot,verifyOutput,failureKey,repairProposal} from '../ui/src/assignmentEvidence.ts';

function play(move,when,length=4,state={...newAttempt(),phase:'air'}){
  for(let i=0;i<180&&state.phase==='air';i++){
    if(when.includes(i))moveCourier(state,move,length);
    advance(state,move);
  }
  return state;
}
test('Rooftop starts clean, supports a miss, restart and tunable landing',()=>{
  assert.equal(play(0,[]).phase,'miss');
  assert.equal(play(0,[20],2).phase,'miss');
  const first=play(0,[20]),second=play(0,[20],6);
  assert.equal(first.phase,'landed');
  assert.equal(second.phase,'landed');
  assert.equal(second.x-first.x,24);
  assert.equal(newAttempt().phase,'ready');
  assert.match(pitchDraft(planText(0,6,'Neon')),/6 m dash/);
});
test('Flip and rewind are playable choices',()=>{
  assert.equal(play(1,[25,70]).phase,'landed');
  const attempt=play(2,[]);
  assert.equal(attempt.phase,'gate');
  moveCourier(attempt,2,4);
  assert.equal(play(2,[],4,attempt).phase,'landed');
});
test('Merge updates each unchanged choice once and preserves custom lines',()=>{
  const before=planText(0,5,'Neon'),after=planText(2,5,'Warm lights');
  const merged=mergePitch(pitchDraft(before)+'\nStay at dusk.',before,after);
  assert.equal(merged,pitchDraft(after)+'\nStay at dusk.');
  assert.equal(mergePitch(merged,before,after),merged);
  assert.equal(mergePitch('Stay at dusk.',before,after),'Stay at dusk.\n'+after.hook+'\n'+after.palette);
});
test('A discovered provider needs a real reply for successful turn evidence',()=>{
  assert.equal(providerProof('a',1,[]).last,'None recorded here');
  const job={spec:{agent:'a',project_id:1},status:'review',id:20,reply:'Returned',ended:20};
  const proof=providerProof('a',1,[job],'Failed');
  assert.match(proof.failure,/failed.*model access/);
  assert.match(proof.last,/Task #20/);
  assert.equal(providerProof('a',2,[job]).last,'None recorded here');
});

test('Scoped output needs real changed bytes or independent proof that the component still works',()=>{
  const job={started:20,ended:45,spec:{goal:'Verify movement'},reply:'Unity PlayMode passed.'};
  const paths={'UI/label.png':'abc'};
  const delivery={expected:'UI',before:paths};
  const check={check:'Unity PlayMode',at:24,status:'Passed',detail:'Verified UI/label.png in game'};
  const result=(after,history=[])=>classify(delivery,job,after,history).result;
  assert.equal(result(paths),'still missing');
  assert.equal(result(paths,[{...check,at:19}]),'still missing');
  assert.equal(result(paths,[{...check,at:47}]),'still missing');
  assert.equal(result(paths,[{...check,status:'Failed'},check]),'still missing');
  assert.equal(result(paths,[{...check,detail:'ok'}]),'still missing');
  assert.equal(result(paths,[check]),'verified reuse');
  assert.equal(result({'UI/label.png':'def'}),'changed');
  assert.equal(result({...paths,'UI/new.png':'abc'}),'newly created');
  assert.equal(classify({...delivery,expected:'UI/missing.png'},job,{'UI/new.png':'abc'},[]).result,'still missing');
});
test('Real assignment verification snapshots scoped files and ignores unrelated edits and timestamps',async()=>{
  const spec={role:'interface',project_id:1,agent:'demo',engine:'three.js',scope:'UI',goal:'New HUD'};
  const job={spec,started:50,ended:52,reply:'Done'};
  const step={...spec,slot:2};
  const index={profile:{engine:spec.engine,markers:[],checks:[]},entries:[
    {path:'UI/old.png',bytes:100,modified:20},{path:'Other/music.js',bytes:100,modified:18}]};
  const old=globalThis.window;
  let bytes='old';
  try{
    globalThis.window={__TAURI__:{core:{invoke:async(cmd,args)=>{
      if(cmd==='check_history')return [];
      assert.equal(cmd,'output_digests');
      assert.deepEqual(args.paths,['UI/old.png']);
      return {'UI/old.png':bytes};
    }}}};
    const delivery=await snapshot(spec,step,index,[]);
    const retry=structuredClone(delivery);
    index.entries[0].modified=51;
    assert.match(await verifyOutput(delivery,job,step,index),/No verified new/);
    bytes='new';
    assert.equal(await verifyOutput(retry,job,step,index),undefined);
    assert.equal(retry.result,'changed');
  }finally{globalThis.window=old}
});
test('Repeated failures pause the original task and require a new approach without affecting sibling receipts',()=>{
  const candidate={slot:3,expected:'UI',inputs:'abc',setup:'old'};
  const left={...candidate,failure:failureKey('Task #89 Missing mesh')};
  const sibling={...candidate,slot:2,result:'changed'};
  const records={89:left,90:sibling};
  assert.equal(repairProposal(records,candidate,'Artist',[60]),undefined);
  records[91]={...candidate,failure:failureKey('Task #91 missing mesh')};
  assert.match(repairProposal(records,candidate,'Artist',[60]),/#89 and #91.*#60.*Edit & retry.*Team models/);
  assert.equal(repairProposal(records,{...candidate,inputs:'new'},'Artist',[60]),undefined);
  assert.equal(repairProposal(records,{...candidate,setup:'new'},'Artist',[60]),undefined);
  assert.equal(sibling.result,'changed');
});
