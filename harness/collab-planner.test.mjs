import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parsePlan} from '../ui/src/specialists.ts';
import {addItems,blocked,newSpace,parseSpace,snapshot} from '../ui/src/collab/board.ts';
import {mockTeamPlan} from '../ui/src/collab/mockCloud.ts';
import {checkSuggestions,checkpointExample,isTeamPlan,maxSuggestions,planFor,planningSpec,
  readSuggestions,withoutSuggestion} from '../ui/src/collab/planner.ts';

const agent={agent:'demo',model:'from-catalog',effort:'medium'};
const jobFor=(space,reply=mockTeamPlan)=>({
  status:'review',spec:planningSpec(space,null,12,'Make jumps forgiving',agent),reply,
});
const item={id:'jump',title:'Make jumping forgiving',role:'code',scope:'src/player',depends:[],
  goal:'Support buffered input.',acceptance:'Observe a valid jump one frame before landing.'};
const review={...item,id:'test',role:'review',scope:'',depends:['jump']};
const template={id:'custom-motion',name:'Movement critic',role:'animation',enabled:false,
  description:'Fine tune jumping motion',prompt:'Private template instructions'};

test('Team planner uses the selected provider and only shares the approved directory and direction',()=>{
  const space=newSpace('Hop','Unity');
  space.templates=[template];
  space.brief={engine:'Unity',design:{loop:'Catch the ferry',notes:'Private chat'},constraints:{camera:'side view'},pins:[]};
  space.tasks=[{title:'Old camera',stage:'done',role:'code',scope:'src'},
    {...item,stage:'claimed',result:'Previous report',notes:[{text:'Private comment'}],owner:'private-login'}];
  const job=jobFor(space);
  assert.equal(isTeamPlan(job),true);
  assert.equal(planFor(job,12,space),true);
  assert.equal(isTeamPlan({...job,spec:{...job.spec,role:'code'}}),false);
  assert.equal(isTeamPlan({...job,spec:{...job.spec,prompt:'Regular Director plan'}}),false);
  assert.equal(job.spec.engine,'Unity');
  assert.equal(job.spec.scope,'');
  assert.equal(job.spec.role,'orchestrator');
  for(const [key,value] of Object.entries(agent))assert.equal(job.spec[key],value);
  for(const detail of [item.title,template.id,template.description,'Catch the ferry','side view','Read only'])
    assert.ok(job.spec.prompt.includes(detail));
  for(const detail of [template.prompt,'Private chat','Old camera','Previous report','Private comment','private-login',agent.model])
    assert.ok(!job.spec.prompt.includes(detail));
  assert.deepEqual(parsePlan(job.reply),[],'Team proposals cannot enter the ordinary build queue');
  assert.throws(()=>readSuggestions(job,12,newSpace('Another game','Unity')));
  assert.throws(()=>readSuggestions(job,13,space));
  assert.throws(()=>readSuggestions({...job,status:'running'},12,space));
});

test('Only the final Director message can propose work. Acceptance creates fresh board IDs and preserves prerequisites',()=>{
  const space=newSpace('Hop','three.js');
  const prelude='Loading · 角色\n';
  const job={...jobFor(space,prelude+mockTeamPlan),reply_start:Buffer.byteLength(prelude)};
  const proposals=readSuggestions(job,12,space);
  assert.equal(space.tasks.length,0);
  assert.equal(proposals.length,3);
  addItems(space,proposals);
  const actual=parseSpace(snapshot(space));
  assert.equal(actual.tasks.length,3);
  assert.ok(actual.tasks.every(t=>t.stage==='open'&&!t.owner&&!t.claim));
  assert.notEqual(actual.tasks[0].id,proposals[0].id);
  assert.deepEqual(actual.tasks[2].depends,actual.tasks.slice(0,2).map(t=>t.id));
  assert.match(blocked(actual,actual.tasks[2]),/Waiting/);
});

test('A single invalid suggestion rejects the entire proposal, including unknown or overly broad write authority',()=>{
  const space=newSpace('Hop','Unreal');
  for(const patch of [
    {scope:''},{scope:'..'},{scope:'src/../game'},{scope:'src/**'},{scope:'F:\\game'},{scope:'/home/files'},
    {scope:'.git/config'},{scope:'src, .env'},{role:'concept'},{role:'review'},{role:'orchestrator'},
    {role:'import'},{role:'auto'},{role:template.id},{id:'jump'},{id:'two\nthree'},{id:''},
    {title:''},{goal:' '},{acceptance:''},{depends:'jump'},{depends:['two']},{depends:['future']},
    {depends:['jump','jump']},{model:'suggested'},{prompt:'unexpected override'},
  ]){
    const items=[item,{...item,id:'two',...patch}];
    assert.throws(()=>checkSuggestions(items,space),/Assignment 2/,JSON.stringify(patch));
  }
  assert.throws(()=>checkSuggestions(Array(maxSuggestions+1).fill(item),space));
  for(const response of ['not JSON','{}','[]',mockTeamPlan+' trailing',JSON.stringify({suggestions:[item],run:true})])
    assert.throws(()=>readSuggestions(jobFor(space,response),12,space));
  space.templates=[template];
  assert.equal(checkSuggestions([{...item,role:template.id}],space)[0].role,template.id);
});

test('Removing an intermediate proposal preserves prerequisites, deduplicates edges and leaves other drafts alone',()=>{
  const items=[item,{...item,id:'bridge',depends:['jump']},{...review,depends:['jump','bridge']},
    {...item,id:'audio',depends:['bridge']}];
  const remaining=withoutSuggestion(items,'bridge');
  assert.deepEqual(remaining.map(r=>r.depends),[[],['jump'],['jump']]);
  assert.deepEqual(items[2].depends,['jump','bridge']);
  assert.deepEqual(checkSuggestions(remaining,newSpace('Hop','Unreal')),remaining);
});

test('Offline starter covers two parallel roles, shared integration and a dependent read-only playtest',()=>{
  for(const engine of ['Unity','Unreal','Roblox','Godot','Auto','three.js']){
    const space=newSpace('Hop',engine);
    const items=checkpointExample(space,{entries:[{path:'Source/Harbor/Harbor.Build.cs'}],profile:{engine:'Unity'}});
    const [move,hud,connect,qa]=checkSuggestions(items,space);
    assert.notEqual(move.scope,hud.scope);
    assert.deepEqual(move.depends,[]);
    assert.deepEqual(hud.depends,[]);
    assert.deepEqual(connect.depends,[move.id,hud.id]);
    assert.deepEqual(qa.depends,[connect.id]);
    assert.equal(qa.scope,'');
    if(engine==='Unreal')assert.equal(move.scope,'Source/Harbor/Gameplay');
    if(engine==='Auto')assert.ok(move.scope.startsWith('Assets/'));
  }
});

test('Planning context stays under the native UTF-8 prompt limit on a busy board',()=>{
  const space=newSpace('Hop','Auto');
  space.tasks=Array.from({length:120},()=>({...item,scope:'山'.repeat(480),stage:'open'}));
  const spec=planningSpec(space,{profile:{engine:'Godot'}},2,'水'.repeat(3000),agent);
  assert.equal(spec.engine,'Godot');
  assert.ok(Buffer.byteLength(spec.prompt)<=40000);
  assert.ok(spec.prompt.includes('of 120)'));
  assert.throws(()=>planningSpec(space,null,2,' ',agent));
});
