import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blockedReason,blockedReport,finished,jobLabel,readyStep} from '../ui/src/workflow.ts';
import {blockedBuild} from '../ui/src/buildReadiness.ts';

const returned=reply=>({status:'review',spec:{role:'code'},reply});

test('legacy Unreal integration failures explain the offline retry without requiring an edit',()=>{
  const step={role:'code',integration:true,scope:'Content/Maps,Source/Sky,Builds',dependsOn:[]};
  const job={...returned('BLOCKED: The editor module is in use.'),id:152,spec:{engine:'Unreal',role:'code'}};
  const issue=blockedBuild([step],[job]);
  assert.match(issue,/Integration engineer #152.*Continue build.*editor/i);
  assert.doesNotMatch(issue,/Edit & retry/);
  assert.doesNotMatch(blockedBuild([step],[{...job,spec:{...job.spec,engine:'Unity'}}]),/Unreal/);
});

test('integration waits for unrelated active writers and reserves the project until it finishes',()=>{
  const step={role:'code',integration:true,scope:'Content/Maps,Source/Sky,Builds',dependsOn:[]};
  const other={role:'code',scope:'Source/Lobby',dependsOn:[]};
  const active=spec=>({status:'running',spec});
  assert.equal(readyStep([step],[undefined],[active(other)],true,undefined,'Unreal'),-1);
  assert.equal(readyStep([step],[undefined],[active(other)],true,undefined,'Unity'),0);
  assert.equal(readyStep([other],[undefined],[active({...step,unreal_batch:'integration'})],true),-1);
  assert.equal(readyStep([other],[undefined],[active({...step,integration:false})],true),0);
});

test('a final blocker survives historical progress and Markdown with or without a line break',()=>{
  const reason='Missing runtime files.';
  for(const reply of [
    'BLOCKED: '+reason,
    'I’ll verify the input.BLOCKED: '+reason,
    'I’ll verify the input.**BLOCKED:** '+reason,
    'Checked the output. **BLOCKED**: '+reason,
    'Checked the output.\r\n### **Blocked:**\r\n'+reason,
    'Checked the output.\n- __BLOCKED__: '+reason,
    '**BLOCKED** '+reason,
  ]){
    const job=returned(reply);
    assert.equal(blockedReason(job),reason,reply);
    assert.equal(blockedReport(job),true,reply);
    assert.equal(finished(job),false,reply);
    assert.equal(jobLabel(job),'Blocked',reply);
  }
  assert.equal(blockedReason(returned('Checked.**BLOCKED:** Missing \x60Content/Maps\x60.\n\nNext steps')), 'Missing \x60Content/Maps\x60.');
  assert.ok(blockedReport(returned('BLOCKED:')));
});

test('quoting the required status in prose, code or a prompt is not a blocker',()=>{
  for(const reply of [
    'All checks passed.',
    'The door is blocked: collision is working.',
    'No longer BLOCKED: all checks passed.',
    'UNBLOCKED: ready.',
    'Report BLOCKED: if the runtime is missing.',
    'Use the status label, e.g. BLOCKED: missing runtime.',
    'If necessary, start with\nBLOCKED: and give the exact reason.',
    'Example:\n**BLOCKED:** Missing package.',
    'BLOCKED: <reason>',
    'Blocked: none.',
    '> BLOCKED: stale warning',
    '"BLOCKED: example"',
    'Checked the sample \x60build.BLOCKED: false\x60.',
    'const message = "BLOCKED: missing";',
    'Example output\n\x60\x60\x60text\nBLOCKED: mock failure\n\x60\x60\x60\nAll tests passed.',
    '~~~text\nBLOCKED: mock failure\n~~~',
  ]){
    const job=returned(reply);
    assert.equal(blockedReason(job),'',reply);
    assert.equal(blockedReport(job),false,reply);
    assert.equal(finished(job),true,reply);
    assert.equal(jobLabel(job),'Complete',reply);
  }
});
