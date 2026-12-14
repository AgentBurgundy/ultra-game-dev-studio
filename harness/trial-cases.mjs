import {test} from 'node:test';
import assert from 'node:assert/strict';
import {accepts,choiceValid,defaults,kinds,output,recordResults,saveTrial,tests,trialHistory,trialJob,trialSpec} from '../ui/src/trials.ts';

const providers=[
  {id:'one',models:['m1','m2'],current:'m2'},
  {id:'two',models:[]},
];
const trial={id:'18cecab8-68f6-4c29-ae04-1bb51cfedaa9',kind:'model',project:6,created:1234,
  ...defaults(providers,'model'),brief:'Make an angular blue lantern.'};

test('Test lab uses advertised choices and supports repeatability with one provider',()=>{
  const {A,B}=defaults(providers,'rig');
  assert.equal(A.model,'m2');
  assert.equal(B.model,null);
  assert.equal(choiceValid(providers,{...B,model:'invented'}),false);
  assert.equal(choiceValid(providers,{...A,agent:'missing'}),false);
  assert.equal(defaults([providers[0]],'character').B.model,'m1');
  const single=defaults([providers[1]],'model');
  assert.deepEqual(single.A,single.B);
  assert.equal(choiceValid([],defaults([],'model').A),false);
});

test('all six tests use one shared brief, a dedicated engine and a fixed output',()=>{
  assert.equal(kinds.length,6);
  for(const kind of kinds){
    const file=['rig','animation'].includes(kind)?'source.glb':'source.png';
    assert.ok(accepts(kind,file));
    assert.equal(accepts(kind,'source.txt'),false);
    const t={...trial,kind,file,source:'Art/Inputs/private-name.png',notes:'do not leak',pick:'A'};
    const a=trialSpec(t,'A'),b=trialSpec(t,'B');
    assert.equal(a.prompt,b.prompt);
    assert.equal(a.role,tests[kind].role);
    assert.equal(a.engine,'Asset trial');
    assert.equal(a.scope,output(kind));
    assert.equal(a.scope,kind==='concept'?'result.png':'result.glb');
    assert.deepEqual(a.inputs,[]);
    assert.ok(a.prompt.includes(t.brief)&&a.prompt.includes(file));
    assert.doesNotMatch(a.prompt,/private-name|do not leak|18cecab8/);
    assert.notEqual(a.goal,b.goal);
  }
});

test('test receipts survive board eviction without crossing sides, projects or regular jobs',()=>{
  const prior=globalThis.localStorage,data=new Map();
  globalThis.localStorage={getItem:key=>data.get(key)??null,setItem:(k,v)=>data.set(k,v)};
  try{
    const spec=trialSpec(trial,'A');
    const job={id:55,spec,started:112,ended:122,status:'review',outcome:{model:'resolved',cost_usd:null,input_tokens:400,output_tokens:80},
      reply:'Result checked.'};
    assert.equal(trialJob(trial,'B',[job]),undefined);
    assert.equal(trialJob(trial,'A',[{...job,spec:{...spec,project_id:7}}]),undefined);
    assert.equal(trialJob(trial,'A',[{...job,spec:{...spec,engine:'Unity'}}]),undefined);
    saveTrial({...trial,pick:'A',notes:'Keep the silhouette.'});
    recordResults(6,[{...job,status:'running'}]);
    assert.equal(trialHistory(6)[0].A.receipt,undefined);
    recordResults(6,[job]);
    const saved=trialHistory(6)[0];
    assert.deepEqual(saved.A.receipt,{status:'review',model:'resolved',label:'Session',seconds:10,cost:null,tokens:480,report:job.reply});
    assert.equal(saved.A.job,55);
    assert.equal(saved.notes,'Keep the silhouette.');
    assert.equal(saved.B.receipt,undefined);
    assert.deepEqual(trialHistory(7),[]);
    assert.equal(trialJob(saved,'A',[{...job,id:88}]),undefined);
    data.set('trials-6',JSON.stringify([null,{...trial,project:7},{...trial,id:'../elsewhere'},saved]));
    assert.deepEqual(trialHistory(6),[saved]);
  }finally{globalThis.localStorage=prior}
});
