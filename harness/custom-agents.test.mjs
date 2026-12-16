import {test} from 'node:test';
import assert from 'node:assert/strict';
import {customBrief,customIdentity,customLimits,directorRoster,readCustomAgents,resolveCustomAgent,writeCustomAgents} from '../ui/src/customAgents.ts';

const scout={id:'custom-scout',name:'Ridge scout',description:'Find shortcuts through high passes.',
  role:'world',prompt:'Measure slopes in degrees.\nKeep a map of the path.',enabled:true};
const task={role:'world',customAgentId:scout.id};
function storage(t){
  const data=new Map();
  const previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value),
  }});
  t.after(()=>{if(previous)Object.defineProperty(globalThis,'localStorage',previous);else delete globalThis.localStorage});
  return data;
}

test('rosters persist per game and remove surrounding whitespace without altering instructions',t=>{
  storage(t);
  writeCustomAgents(7,[{...scout,name:' Ridge scout ',prompt:' '+scout.prompt+' ',extra:'ignored'}]);
  assert.deepEqual(readCustomAgents(7),[scout]);
  assert.deepEqual(readCustomAgents(8),[]);
  assert.throws(()=>writeCustomAgents(0,[scout]),/Open a game/);
  writeCustomAgents(8,[{...scout,name:'Other scout'}]);
  writeCustomAgents(7,[]);
  assert.deepEqual(readCustomAgents(7),[]);
  assert.equal(readCustomAgents(8)[0].name,'Other scout');
});

test('Director receives only the enabled directory, never prompts or manual-only records',t=>{
  storage(t);
  const manual={...scout,id:'custom-walk',name:'Walking coach',enabled:false};
  writeCustomAgents(4,[manual]);
  assert.equal(directorRoster(4),'');
  assert.match(customBrief(manual),/Measure slopes/);
  writeCustomAgents(4,[manual,scout]);
  const {id,name,role,description}=scout;
  assert.deepEqual(JSON.parse(directorRoster(4)),[{id,name,role,description}]);
  assert.equal(directorRoster(5),'');
});

test('dispatch rechecks project, role, identity and current opt-in',t=>{
  storage(t);
  writeCustomAgents(4,[scout]);
  assert.equal(resolveCustomAgent(4,{role:'world'}),undefined);
  assert.deepEqual(resolveCustomAgent(4,task),scout);
  assert.throws(()=>resolveCustomAgent(5,task),/unavailable/);
  assert.throws(()=>resolveCustomAgent(4,{...task,role:'code'}),/different base/);
  writeCustomAgents(4,[{...scout,enabled:false}]);
  assert.throws(()=>resolveCustomAgent(4,task),/manual only/);
  writeCustomAgents(4,[]);
  assert.throws(()=>resolveCustomAgent(4,task),/unavailable/);
});

test('invalid, ambiguous and unsupported profiles cannot enter a roster',t=>{
  storage(t);
  writeCustomAgents(1,[scout]);
  for(const role of ['orchestrator','import','review','cinematic-director','integration','unknown','__proto__'])
    assert.throws(()=>writeCustomAgents(1,[{...scout,role}]),/base specialist/);
  for(const patch of [{id:'world'},{enabled:'yes'},{name:'Director'},{name:'gamePLAY'},{name:'a\nb'},
    {description:'  '},{description:'x'.repeat(customLimits.description+1)},{prompt:'\n'},{prompt:'x'.repeat(customLimits.prompt+1)}])
    assert.throws(()=>writeCustomAgents(1,[{...scout,...patch}]));
  assert.throws(()=>writeCustomAgents(1,[scout,{...scout,id:'custom-next',name:' RIDGE  SCOUT '}]),/already/);
  assert.throws(()=>writeCustomAgents(1,[scout,{...scout,name:'Scout two'}]),/record/);
  assert.throws(()=>writeCustomAgents(1,Array(customLimits.agents+1).fill(scout)),/per game/);
  assert.deepEqual(readCustomAgents(1),[scout]);
});

test('corrupt local data fails closed and storage write failures are reported',t=>{
  const data=storage(t);
  for(const raw of ['{','null','{}',JSON.stringify([scout,scout]),JSON.stringify([{...scout,role:'review'}])]){
    data.set('custom-agents-3',raw);
    assert.equal(directorRoster(3),'');
    assert.throws(()=>resolveCustomAgent(3,task),/unavailable/);
  }
  localStorage.setItem=()=>{throw Error('quota')};
  assert.throws(()=>writeCustomAgents(3,[scout]),/Could not save/);
});

test('history keeps the original identity and ignores markers embedded in assignments',t=>{
  storage(t);
  const prompt=customBrief(scout)+'\n\nRole - World builder';
  writeCustomAgents(3,[{...scout,name:'Renamed'}]);
  assert.deepEqual(customIdentity(prompt),{id:scout.id,name:scout.name});
  assert.equal(customIdentity('Assignment\n'+prompt),undefined);
  assert.equal(customIdentity('Custom agent - Imposter [code]\n'),undefined);
});
