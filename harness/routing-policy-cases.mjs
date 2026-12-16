import test from 'node:test';
import assert from 'node:assert/strict';
import {chooseModel,checkRoutes,providers,optionId,savedSelection} from '../ui/src/modelRouting.ts';

const agents=['a','cloud','ollama'].map(id=>({id,name:id,installed:true,auth:'signed in',drivable:true}));
const director={agent:'a',model:'writer'};
const endpoint='http://127.0.0.1:11434';
const access={allowed:['ollama'],endpoints:{ollama:endpoint},configured:{ollama:endpoint}};
const live={a:{models:['writer']},cloud:{models:['brain'],model_hints:{brain:'flagship coding'}},ollama:{models:['private']}};
const choices=providers(agents,live,[],'a');

test('cached successful jobs never qualify for automatic provider ranking',()=>{
  const cached=providers(agents,{a:live.a},[{spec:{agent:'cloud'},outcome:{},session_model:'brain',...live.cloud}],'a');
  assert.equal(cached.find(p=>p.id==='cloud').connected,false);
  assert.equal(chooseModel('code',{},cached,director).agent,'a');
  const policy={code:optionId('cloud','brain')};
  assert.match(chooseModel('code',policy,cached,director).warning,/Cached/);
  const current=providers(agents,{cloud:{models:['other']}},[],'a');
  const expired=chooseModel('code',policy,current,director);
  assert.equal(expired.blocked,true);
  assert.equal(expired.model,'brain');
  assert.deepEqual(savedSelection(policy.code),{agent:'cloud',model:'brain'});
  assert.equal(chooseModel('code',{team:'director'},choices,{agent:'a',model:'removed'}).blocked,true);
});
test('local access blocks old overrides, excludes cloud ranking and pins an exact endpoint',()=>{
  assert.equal(chooseModel('code',{team:'best'},choices,director,access).agent,'ollama');
  assert.equal(chooseModel('code',{code:optionId('cloud','brain')},choices,director,access).blocked,true);
  assert.equal(chooseModel('code',{team:'director'},choices,director,access).blocked,true);
  assert.equal(chooseModel('code',{team:'best'},choices,director,{...access,allowed:[]}).blocked,true);
  const moved=chooseModel('code',{team:optionId('ollama','private')},choices,director,{...access,configured:{ollama:endpoint+'0'}});
  assert.equal(moved.blocked,true);
  assert.match(moved.reason,/address changed/);
});
test('plan review reports a missing animator and image reader together before dispatch',()=>{
  const policy={animation:optionId('a','expired'),concept:optionId('cloud','brain')};
  for(const image_generation of [undefined,false]){
    const catalog=providers(agents,{...live,cloud:{...live.cloud,image_input:true,image_generation}},[],'a');
    const pick=role=>chooseModel(role,policy,catalog,director);
    const generation=pick('concept');
    if(image_generation===false)assert.equal(generation.blocked,true);
    else assert.match(generation.warning,/Image input supported.*generation unverified/);
    assert.throws(()=>checkRoutes([{role:'code'},{role:'concept'},{role:'animation'}],pick),e=>
      e.message.includes('animation')&&e.message.includes('Image generation'));
  }
});
