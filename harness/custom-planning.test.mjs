import {test} from 'node:test';
import assert from 'node:assert/strict';
import {writeCustomAgents,customIdentity} from '../ui/src/customAgents.ts';
import {checkCustomPlan,withCustomRoster} from '../ui/src/customPlanning.ts';
import {parsePlan,planProblem,roleOf} from '../ui/src/specialists.ts';
import {findLinks,schedule,stepName,stepSpec} from '../ui/src/workflow.ts';
import {revisedTasks} from '../ui/src/planEdits.ts';

const mapper={id:'custom-a',role:'world',name:'Route scout',description:'Use for escape routes.',prompt:'Measure turns at sprint speed.',enabled:true};
const painter={id:'custom-b',role:'concept',name:'Gouache',description:'For cozy reference sheets.',prompt:'Keep paint edges visible.',enabled:true};
const builder={id:'custom-c',role:'code',name:'Bridge',description:'Connect route modules.',prompt:'Verify the scene bindings.',enabled:true};
const index={profile:{engine:'three.js',markers:[],checks:[]},entries:[]};
const task={role:mapper.role,customAgentId:mapper.id,scope:'src/world',goal:'Add a bend.',dependsOn:[]};
const plan=(tasks=[task])=>({id:15,spec:{project_id:7,role:'orchestrator',engine:'three.js',agent:'demo',model:null,
  prompt:withCustomRoster('Assignment\nPlan a route.',7)},reply:JSON.stringify({delivery:'component',tasks})});
const compile=(job,item,notes='')=>stepSpec(job,item,[],'/game',index,notes,[]);

function roster(t){
  const previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  const data=new Map();
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:key=>data.get(key)??null,setItem:(k,v)=>data.set(k,v)}});
  t.after(()=>{if(previous)Object.defineProperty(globalThis,'localStorage',previous);else delete globalThis.localStorage});
  writeCustomAgents(7,[mapper,painter,builder]);
}

test('a selected agent keeps its original scope and base model policy through revisions and resume',t=>{
  roster(t);
  const plain={...task,scope:'src/other',customAgentId:undefined};
  const job=plan([task,plain]);
  const items=schedule(JSON.parse(JSON.stringify(job)),false,[],{deliveryAware:true});
  checkCustomPlan(job,items,{});
  assert.ok(stepName(items[0]).includes(mapper.name));
  const [revised]=revisedTasks(items,{mechanics:[{before:'bend',after:'fork'}]});
  const spec=compile(job,revised);
  assert.equal(spec.role,mapper.role);
  assert.equal(spec.effort,roleOf(mapper.role).effort);
  assert.equal(spec.scope,task.scope);
  assert.equal(spec.goal,'Add a fork.');
  assert.ok(spec.prompt.includes(mapper.prompt)&&spec.prompt.includes('Only edit these project-relative files or subtrees - '+task.scope));
  assert.equal(customIdentity(spec.prompt).id,mapper.id);
  const other=compile(job,items[1]);
  assert.ok(!other.prompt.includes(mapper.prompt)&&!other.prompt.includes(mapper.description));
  const child=compile(job,items[0]);
  const rows=[{id:16,spec:{...child,prompt:other.prompt}},{id:17,spec:child}];
  assert.deepEqual(findLinks(job,items,rows,{}),{0:17});
  writeCustomAgents(7,[{...mapper,prompt:'Use a new test on retry.'}]);
  assert.match(compile(job,revised).prompt,/new test on retry/);
  writeCustomAgents(7,[{...mapper,enabled:false}]);
  assert.throws(()=>compile(job,revised),/manual only/i);
  assert.throws(()=>checkCustomPlan(job,items,{}),/manual only/i);
  assert.doesNotThrow(()=>checkCustomPlan(job,items,{0:17}));
});

test('invalid custom assignments cannot turn into ordinary jobs or select another project’s agents',t=>{
  roster(t);
  for(const customAgentId of [null,'',false,7,{},'custom-','custom-a\n','a'.repeat(300)]){
    const bad=plan([task,{...task,customAgentId}]);
    assert.deepEqual(parsePlan(bad.reply),[]);
    assert.match(planProblem(bad.reply),/Step 2.*custom agent/);
  }
  for(const role of ['review','orchestrator','import','storyboard'])assert.deepEqual(parsePlan(plan([{...task,role}]).reply),[]);
  const job=plan();
  assert.throws(()=>compile({...job,spec:{...job.spec,project_id:8}},task),/unavailable/);
  assert.throws(()=>compile(job,{...task,customAgentId:'custom-unknown'}),/unavailable/);
  assert.throws(()=>compile(job,{...task,role:'code'}),/different base/);
  assert.throws(()=>checkCustomPlan(job,[{...task,customAgentId:undefined}],{}),/does not fit/);
  writeCustomAgents(7,[]);
  assert.throws(()=>compile(job,task),/unavailable/);
});

test('concept aggregation and asset integration preserve the selected specialists',t=>{
  roster(t);
  const job=plan([{...task,role:'concept',customAgentId:painter.id,subjects:['Gate']},
    {...task,role:'code',customAgentId:builder.id,goal:'Integrate the model.'}]);
  const items=schedule(job,true,[],{install:{recipe:'prop-game-ready',source:'Create',placement:'Gate'}});
  checkCustomPlan(job,items,{});
  assert.equal(items[0].customAgentId,painter.id);
  assert.match(compile(job,items[0]).prompt,/Keep paint edges visible/);
  const wire=items.find(t=>t.integration);
  assert.equal(wire.customAgentId,builder.id);
  assert.match(compile(job,wire).prompt,/Role - Integration engineer/);
  assert.match(compile(job,wire).prompt,/Verify the scene bindings/);
});

test('custom instructions count toward the UTF-8 budget before optional context',t=>{
  roster(t);
  const prompt='山'.repeat(4000);
  writeCustomAgents(7,[{...mapper,prompt}]);
  const job=plan();
  assert.ok(!job.spec.prompt.includes(prompt));
  const worker=compile(job,task,'水'.repeat(7100));
  assert.ok(worker.prompt.includes(prompt));
  assert.ok(Buffer.byteLength(worker.prompt)<40000);
  assert.throws(()=>compile(job,task,'水'.repeat(10000)),/too long/);
  assert.throws(()=>withCustomRoster('水'.repeat(12800),7),/brief limit/);
});
