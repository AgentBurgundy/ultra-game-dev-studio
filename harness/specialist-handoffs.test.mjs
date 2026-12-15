import test from 'node:test';
import assert from 'node:assert/strict';
import {finalReport,handoffs,rankDeliverables} from '../ui/src/briefContext.ts';
import {stepSpec,testContext} from '../ui/src/workflow.ts';

function producer(id,report,files=[]){
  const updates=('Inspecting Art/Old.glb… 調査中 🐾\n').repeat(120)+'\n';
  return {id,started:120,ended:150,spec:{role:'rigging',scope:'Art'},
    reply:updates+report,reply_start:Buffer.byteLength(updates),
    progress:{note:'…'+report.slice(-200),files}};
}

test('a full crew hands off final APIs and limitations within its shared byte budget',()=>{
  const crew=Array.from({length:20},(_,i)=>producer(i,
    'Rig'+i+'.socket("L") is in centimetres.\n'+'姿勢 🐾 '.repeat(400)+'\nGap '+i+' retest in motion.'));
  const text=handoffs(crew,10500);
  assert.ok(Buffer.byteLength(text)<=10500);
  for(const job of crew){
    assert.ok(text.includes('Rig'+job.id+'.socket("L")'));
    assert.ok(text.includes('Gap '+job.id+' retest in motion.'));
  }
  assert.doesNotMatch(text,/Inspecting|\uFFFD/);
});

test('legacy jobs use only an intact final note already present on its own line',()=>{
  const reply='Opening the mesh.\n\nAttach it here.\nCheck reset.';
  const legacy=note=>finalReport({reply,progress:{note}});
  assert.equal(legacy('Attach it here.\nCheck reset.'),'Attach it here.\nCheck reset.');
  for(const note of ['An unrelated message','…Check reset.','reset.',''])assert.equal(legacy(note),reply);
  assert.equal(finalReport({reply}),reply);
  assert.equal(finalReport({progress:{note:'No transcript'}}),'');
  for(const n of [-1,0,1,1.5,1000])assert.equal(finalReport({reply:'🐾 root',reply_start:n}),'🐾 root');
});

test('prefer the named output and recent files without accepting unindexed paths',()=>{
  const stale=Array.from({length:12},(_,i)=>'Art/'+i+'.glb');
  const paths=[...stale,'Art/Old.glb','Art/Fresh.glb','Art/Reuse.glb','Art/Final Rig.glb'];
  const observed=(path,modified=130,bytes=100)=>({path,modified,bytes});
  const job=producer(1,'Used ./Art/Reuse.glb. Saved `art\\Final Rig.glb` and Outside/file.glb.',[
    observed('Art/Final Rig.glb'),observed('Art/Fresh.glb'),observed('Outside/file.glb'),
    observed(stale[1],119),observed(stale[2],151),observed(stale[3],125,0)]);
  assert.deepEqual(rankDeliverables(Object.freeze(paths),job),[
    'Art/Final Rig.glb','Art/Reuse.glb','Art/Fresh.glb',...stale,'Art/Old.glb']);
});

test('partial names, backup paths and progress chatter cannot promote a stale output',()=>{
  const paths=['Art/Default.glb','Art/Old.glb','Art/Test.glb','Art/Partial.glb','Art/Unused.glb'];
  const job=producer(2,'Backup/Art/Test.glb and Art/Partial.glb.backup and ../Art/Unused.glb');
  assert.deepEqual(rankDeliverables(paths,job),paths);
});

test('integration and QA both see the current rig before old exports fill their path lists',()=>{
  const paths=['index.html',...Array.from({length:14},(_,i)=>'Art/'+i+'.glb'),'Art/Runner.glb'];
  const index={profile:{engine:'three.js',markers:[],checks:[]},
    entries:paths.map(path=>({path,kind:path==='index.html'?'Web':'GLB',bytes:100,links:[]}))};
  const plan={spec:{project_id:3,engine:'three.js',prompt:''},reply:'{}'};
  const step={role:'code',scope:'index.html',goal:'Integrate the rig',integration:true};
  const job=producer(5,'Art/Runner.glb owns HipRoot.\n'+'Numeric results '.repeat(100)+'\nCheck camera clearance.');
  const spec=stepSpec(plan,step,[job],'/test',index,'',[]);
  assert.match(spec.prompt,/Dependency files on disk [^\n]*"Art\/Runner.glb"/);
  assert.match(spec.prompt,/owns HipRoot/);
  assert.doesNotMatch(spec.prompt,/Inspecting Art\/Old/);
  assert.match(testContext('/test',index,[job]),/Art\/Runner.glb/);
});
