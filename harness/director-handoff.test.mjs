import {test} from 'node:test';
import assert from 'node:assert/strict';
import {nativeStudioTurn,readTool,studioInstructions,studioMarker} from '../ui/src/directorTools.ts';

const action=(context,args)=>studioMarker+JSON.stringify({turn:context.turn,plan:context.plan,...args});
const idea={turn:'new',project:0,plan:0};
const game={turn:'live',project:34,plan:12};

test('build and plan carry the chosen idea in either transport with or without a folder',async()=>{
  const direction='Keep the arc. A bell signals a clean landing. Replay the narrow ledge at dusk.';
  for(const context of [idea,game])for(const tool of ['build','plan']){
    const args={engine:'Unreal',direction:' '+direction+' '};
    const turn=nativeStudioTurn(context,()=>true,async()=>assert.fail('No extra inspection needed'));
    assert.equal((await turn.request('studio_'+tool,args)).error,false);
    const expected={tool,engine:'Unreal',direction};
    assert.deepEqual(turn.finish(true).tool,expected);
    assert.deepEqual(readTool(action(context,{tool,...args}),context),expected);
    assert.deepEqual(readTool(action(context,{tool,engine:'Unity'}),context),{tool,engine:'Unity'});
    for(const native of [true,false])assert.match(studioInstructions(context,native),/optional direction.*short approvals.*design context only/);
  }
});

test('direction is optional, bounded and never a standalone action or scope override',async()=>{
  for(const args of [
    {tool:'play',direction:'Launch'},{tool:'resume',direction:'Continue'},
    {tool:'engine',engine:'Unity',direction:'Choose it'},
    {tool:'edit',roles:['animation'],brief:'Landing',direction:'More'},
    {tool:'build',scope:'Other',direction:'Keep the camera'},
    ...['  ',null,42,{},['read me'],'<<<STUDIO>>>','🌀'.repeat(601)].map(direction=>({tool:'plan',direction})),
  ]){
    const {tool,...payload}=args;
    assert.throws(()=>readTool(action(game,args),game),/invalid Studio action/);
    const turn=nativeStudioTurn(game,()=>true,async()=>assert.fail());
    assert.equal((await turn.request('studio_'+tool,payload)).error,true);
    assert.equal(turn.finish(true).tool,undefined);
  }
  const direction='🌀'.repeat(600);
  assert.equal(readTool(action(game,{tool:'plan',direction}),game).direction,direction);
  assert.equal(readTool('Keep the arc and bell.',game),undefined);
});

test('an inspection informs the same turn without changing its action or authority',async()=>{
  const direction='Assets/Routes/Ledge.unity exists. Verify whether the bell sounds once on landing.';
  const turn=nativeStudioTurn(game,()=>true,async()=>['Assets/Routes/Ledge.unity']);
  const result=await turn.request('studio_inspect',{source:'files',query:'Ledge'});
  assert.match(result.result,/Ledge\.unity/);
  assert.equal((await turn.request('studio_plan',{direction})).error,false);
  assert.deepEqual(turn.finish(true).tool,{tool:'plan',engine:undefined,direction});
  const fallback=action(game,{tool:'plan',direction});
  assert.throws(()=>readTool(fallback,{...game,turn:'later'}),/earlier turn/);
  const interrupted=nativeStudioTurn(game,()=>true,async()=>[]);
  await interrupted.request('studio_build',{direction});
  assert.ok(interrupted.finish(false).issue);
});
