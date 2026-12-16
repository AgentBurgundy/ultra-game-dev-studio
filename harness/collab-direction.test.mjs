import {test} from 'node:test';
import assert from 'node:assert/strict';
import {addItems,amend,newSpace,snapshot} from '../ui/src/collab/board.ts';
import {changeDirection,previewDirection,synced} from '../ui/src/collab/directionReview.ts';
import {readCustomAgents,writeCustomAgents} from '../ui/src/customAgents.ts';
import {getDetails} from '../ui/src/design.ts';

const scout={id:'custom-scout',name:'Path scout',description:'Find shortcuts across the rooftops.',
  role:'world',prompt:'Measure landing distances.',enabled:true};
function setup(t){
  const storage=new Map();
  const original=Object.getOwnPropertyDescriptor(globalThis,'localStorage'),win=globalThis.window;
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)
  }});
  globalThis.window=new EventTarget();
  t.after(()=>{
    if(original)Object.defineProperty(globalThis,'localStorage',original);else delete globalThis.localStorage;
    globalThis.window=win;
  });
  const space=newSpace('Harbor','Unreal');
  const source={space,repo:'studio/harbor',project:{id:7},index:{entries:[],profile:{engine:'Auto'}}};
  return {storage,source,space};
}

test('Board briefs keep the project ID and omit local chats, notes, and files',t=>{
  const {storage,source}=setup(t);
  const id='85558987-eb90-4d01-85a7-e3389b3934fc';
  storage.set('team-id-7',id);
  storage.set('design-7',JSON.stringify({title:'Harbor',gameEntry:'private.js',planning:{goal:'Catch the ferry'}}));
  storage.set('direction-7','private notes');
  storage.set('provided-7',JSON.stringify(['Art/References/Provided/Pier.png']));
  const report=previewDirection(source);
  assert.equal(source.space.brief,null);
  const board=amend(source.space,'maya','Share brief',space=>changeDirection({...source,space},report,'share'));
  assert.equal(board.brief.id,id);
  assert.equal(board.brief.engine,'Unreal');
  assert.equal(board.brief.constraints.goal,'Catch the ferry');
  assert.doesNotMatch(snapshot(board),/private/);
  const second={...source,project:{id:12},space:board};
  const apply=previewDirection(second);
  assert.deepEqual(apply.missing,['Art/References/Provided/Pier.png']);
  changeDirection(second,apply,'apply');
  assert.equal(storage.get('team-id-12'),id);
  assert.equal(storage.get('provided-12'),undefined);
  assert.equal(getDetails(12).title,'Harbor');
  assert.equal(getDetails(7).notes,'private notes');
});

test('Publishing rechecks engine, project identity and the exact preview at confirmation',t=>{
  const {storage,source,space}=setup(t);
  const review=previewDirection(source);
  assert.throws(()=>changeDirection({...source,repo:'other/board'},review,'share'),/comparison changed/);
  storage.set('engine-7','Unity');
  assert.throws(()=>changeDirection(source,review,'share'),/comparison changed/);
  assert.throws(()=>changeDirection(source,previewDirection(source),'share'),/engines/);
  space.engine='Auto';
  changeDirection(source,previewDirection(source),'share');
  assert.equal(space.brief.engine,'Unity');
  storage.set('team-id-7',crypto.randomUUID());
  assert.throws(()=>changeDirection(source,previewDirection(source),'share'),/different project/);
  assert.throws(()=>changeDirection(source,previewDirection(source),'apply'),/ID does not match/);
});

test('Each teammate reviews the template and opts into Director assignment locally',t=>{
  const {source,space}=setup(t);
  writeCustomAgents(7,[scout]);
  changeDirection(source,previewDirection(source,scout.id),'share');
  assert.deepEqual(space.templates,[{...scout,enabled:false}]);
  assert.deepEqual(readCustomAgents(7),[scout]);
  const teammate={...source,project:{id:8}};
  const install=previewDirection(teammate,scout.id);
  assert.deepEqual(readCustomAgents(8),[]);
  changeDirection(teammate,install,'apply');
  assert.deepEqual(readCustomAgents(8),space.templates);
  assert.ok(synced(previewDirection(source,scout.id)));
  const reviewed=previewDirection(teammate,scout.id);
  space.templates[0].prompt='Use platform speed.';
  assert.throws(()=>changeDirection(teammate,reviewed,'apply'),/comparison changed/);
  changeDirection(source,previewDirection(source,scout.id),'remove');
  assert.deepEqual(space.templates,[]);
  assert.deepEqual(readCustomAgents(7),[scout]);
  assert.deepEqual(readCustomAgents(8),[{...scout,enabled:false}]);
});

test('Templates referenced by assignments are pinned and conflicting profiles never merge by name',t=>{
  const {source,space}=setup(t);
  space.templates=[{...scout,enabled:false}];
  addItems(space,[{id:'first',title:'Jump',role:scout.id,goal:'Measure',scope:'Art',acceptance:'Report',depends:[]}]);
  writeCustomAgents(7,[{...scout,prompt:'New prompt'}]);
  const preview=previewDirection(source,scout.id);
  for(const op of ['share','remove'])assert.throws(()=>changeDirection(source,preview,op),/Tasks use/);
  assert.equal(space.templates[0].prompt,scout.prompt);
  const other={...scout,id:'custom-other'};
  writeCustomAgents(7,[other]);
  assert.throws(()=>changeDirection(source,previewDirection(source,scout.id),'apply'),/already/);
  assert.deepEqual(readCustomAgents(7),[other]);
  assert.equal(space.tasks[0].role,scout.id);
});

test('Installing a shared template leaves an unreadable roster intact',t=>{
  const {storage,source,space}=setup(t);
  space.templates=[{...scout,enabled:false}];
  storage.set('custom-agents-7','{');
  const review=previewDirection(source,scout.id);
  assert.throws(()=>changeDirection(source,review,'apply'),/local roster/);
  assert.equal(storage.get('custom-agents-7'),'{');
});
