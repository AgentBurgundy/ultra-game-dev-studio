import {test} from 'node:test';
import assert from 'node:assert/strict';
import {nativeStudioTurn,studioMarker,studioInstructions,studioResponse} from '../ui/src/directorTools.ts';
import {directorExchange} from '../ui/src/directorExchange.ts';

const ctx={turn:'one',plan:12,project:4};
const action=a=>studioMarker+JSON.stringify({turn:ctx.turn,plan:ctx.plan,...a});
test('native Director answers, reads evidence and stages an action without writing a text envelope',async()=>{
  const instructions=studioInstructions(ctx,true);
  assert.doesNotMatch(instructions,/<<<STUDIO>>>|Tool context/);
  const seen=[];
  const turn=nativeStudioTurn(ctx,()=>true,async t=>{seen.push(t.source);return ['no Unity editor']});
  for(const source of ['files','jobs','blender','prerequisites']){
    const response=await turn.request('studio_inspect',{source});
    assert.equal(response.error,false);
    assert.match(response.result,/no Unity editor/);
  }
  assert.equal((await turn.request('studio_inspect',{source:'jobs'})).error,true);
  assert.equal(seen.length,4);
  assert.equal((await turn.request('studio_edit',{roles:['animation'],brief:'Repair clips.'})).error,false);
  assert.deepEqual(turn.finish(true).tool,{tool:'edit',roles:['animation'],brief:'Repair clips.'});
  assert.ok(turn.finish(true).issue);
  assert.ok((await turn.request('studio_resume',{})).error);
});
test('native Director guards action scope, cancellation, duplicate requests and plan changes',async()=>{
  for(const cause of ['cancel','changed','duplicate']){
    let current=true;
    const turn=nativeStudioTurn(ctx,()=>current,()=>{throw Error()});
    for(const [name,args] of [['studio_build',{project:6}],['studio_inspect',{source:'secret'}],['studio_shell',{}]])
      assert.ok((await turn.request(name,args)).error);
    assert.equal((await turn.request('studio_resume',{})).error,false);
    if(cause==='changed')current=false;
    if(cause==='duplicate')assert.ok((await turn.request('studio_build',{})).error);
    assert.ok(turn.finish(cause!=='cancel').issue);
  }
});
test('a malformed text response has one chance to recover while old and conflicting calls stay inert',()=>{
  const raw=action({tool:'open',page:'post'});
  const malformed=raw.slice(0,-1);
  assert.equal(studioResponse(malformed,ctx).repair,'open');
  assert.ok(studioResponse(malformed,ctx,'').issue);
  assert.ok(studioResponse(raw,{...ctx,turn:'later'}).issue);
  assert.equal(studioResponse(raw,ctx,'open').tool.page,'post');
  assert.ok(studioResponse(raw,ctx,'build').issue);
  assert.ok(studioResponse(raw+'\n'+raw,ctx).issue);
  assert.equal(studioResponse('I would check the editor.\n'+studioMarker+'null',ctx).tool,undefined);
});

test('repair cannot substitute another operation or revive stale and duplicate fields',()=>{
  const open=action({tool:'open',page:'post'});
  const build=action({tool:'build'});
  for(const malformed of [open.slice(0,-1),open.slice(0,-1)+',}',action({tool:'open',arguments:{page:'post'}})]){
    const response=studioResponse(malformed,ctx);
    assert.equal(response.repair,'open');
    assert.ok(studioResponse(build,ctx,response.repair).issue);
    assert.ok(!response.tool);
  }
  assert.ok(studioResponse(open.slice(0,-1),{...ctx,turn:'stale'}).issue);
  assert.ok(studioResponse(open.replace('"tool":','"tool":"build","tool":'),ctx).issue);
  assert.ok(studioResponse(action({tool:'open',arguments:{page:'post',plan:0}}),ctx).issue);
  assert.ok(studioResponse(build,ctx,'').issue);
  assert.equal(studioResponse('I would check the editor.\n'+action({tool:'none'}),ctx).issue,undefined);
  assert.match(studioResponse(action({tool:'resume',plan:0}),{...ctx,plan:0}).issue,/no current plan/);
});

async function runExchange(prompt,options={}){
  const envelope={...ctx},calls=[],responses=[],listeners=new Map(),previews=[];
  let connections=0,usage=0;
  const previous=globalThis.window;
  globalThis.window={__TAURI__:{
    event:{listen:async(name,listener)=>{
      assert.ok(!listeners.has(name));
      listeners.set(name,listener);
      return ()=>listeners.delete(name);
    }},
    core:{invoke:async(name,args)=>{
      if(name==='director_tool_reply'){responses.push(args);return}
      assert.equal(name,'acp_prompt');
      calls.push(args);
      const send=(event,payload)=>listeners.get(event)({payload:{projectId:ctx.project,sessionId:args.sessionId,...payload}});
      const chunk=(text,extra)=>send('acp://update',{agentId:'director',kind:'agent_message_chunk',update:{content:{text}},...extra});
      const tool=(name,args,requestId='request')=>send('director-tool-request',{requestId,name,args});
      const command=part=>studioMarker+JSON.stringify({turn:envelope.turn,plan:envelope.plan,...part});
      const result=await prompt({args,chunk,tool,command,pass:calls.length});
      return {stop_reason:'end_turn',...result};
    }},
  }};
  try{
    const answer=await directorExchange({
      session:{session_id:'original'},envelope,live:()=>true,current:()=>true,
      initial:(_,fresh)=>fresh?'pitch and history':'pitch',
      connect:async()=>{connections++; return {session_id:'new'}},
      inspect:async()=>[],attachments:[{name:'note.txt',data:'ZmFrZQ=='}],
      preview:text=>previews.push(text),operation:()=>{},usage:()=>usage++,...options,
    });
    return {answer,calls,responses,connections,usage,previews};
  }finally{
    globalThis.window=previous;
    assert.equal(listeners.size,0);
  }
}

test('ordered host reply wins over partial WebView text or stale and duplicated events',async()=>{
  const {answer,calls,previews}=await runExchange(({chunk,command})=>{
    chunk('Other game',{projectId:90});
    chunk('Other session',{sessionId:'stale'});
    const text=command({tool:'plan'});
    chunk(text.slice(0,-1));chunk(text);
    return {director_reply:text};
  });
  assert.ok(!previews.join('').includes('Other'));
  assert.equal(answer.tool.tool,'plan');
  assert.equal(calls.length,1);
});

test('reconnect happens once only when the first prompt could not be sent',async()=>{
  const {answer,calls,connections,usage}=await runExchange(({pass,command})=>{
    if(pass===1)throw 'the agent connection is closed';
    return {director_reply:command({tool:'build',engine:'Unity'})};
  });
  assert.equal(connections,1);
  assert.equal(usage,1);
  assert.equal(answer.tool.tool,'build');
  assert.deepEqual(calls.map(c=>[c.sessionId,c.text]),[['original','pitch'],['new','pitch and history']]);
  for(const reason of ['agent closed the connection','A turn is in progress.','Project or session changed. Reconnect before sending.','network timeout']){
    let attempts=0;
    await assert.rejects(runExchange(()=>{attempts++; throw reason}),e=>e===reason);
    assert.equal(attempts,1);
  }
  let attempts=0;
  await assert.rejects(runExchange(()=>{attempts++; throw 'not connected'}),e=>e==='not connected');
  assert.equal(attempts,2);
});

test('a repaired inspection can still inform the next step, even if the optional check fails',async()=>{
  const {answer,calls,usage}=await runExchange(({pass,command})=>{
    const read=command({tool:'inspect',source:'blender'});
    return {director_reply:pass===1?read.slice(0,-1):pass===2?read:command({tool:'plan'})};
  },{inspect:async()=>{throw Error('private path')}});
  assert.equal(usage,3);
  assert.equal(answer.tool.tool,'plan');
  assert.match(calls[1].text,/correct the format of inspect/);
  assert.match(calls[2].text,/"available":false/);
  assert.doesNotMatch(calls[2].text,/private path/);
  assert.deepEqual(calls.map(c=>c.attachments.length),[1,0,0]);
});

test('neither an empty host reply nor a text-only recovery can run a change',async()=>{
  for(const native of [true,false]){
    const {answer,calls,responses}=await runExchange(async({chunk,command,tool,pass})=>{
      const build=command({tool:'build'});
      chunk(build);
      if(native&&pass===2)await tool('studio_build',{});
      return {director_reply:pass===1?'':build};
    },{session:{session_id:'original',studio_tools:native}});
    assert.equal(calls.length,2);
    assert.equal(answer.tool,undefined);
    assert.ok(answer.issue);
    if(native)assert.equal(responses[0].error,true);
  }
});

test('metadata with no visible answer gets one plain-language follow-up',async()=>{
  const {answer,calls}=await runExchange(({pass})=>({director_reply:pass===1?
    '<<<DETAILS>>>{"art":"Ink"}':'Try ink trails on the landing.'}));
  assert.equal(calls.length,2);
  assert.equal(answer.raw,'Try ink trails on the landing.');
  assert.equal(answer.repaired,true);
  assert.equal(answer.tool,undefined);
});

test('duplicate native requests yield one staged change, conflicting or interrupted requests yield none',async()=>{
  for(const mode of ['duplicate','conflict','interrupt']){
    const {answer,calls,responses}=await runExchange(async({tool})=>{
      await tool('studio_build',{},'a');
      await tool(mode==='conflict'?'studio_plan':'studio_build',{},'b');
      return {director_reply:'',stop_reason:mode==='interrupt'?'cancelled':'end_turn'};
    },{session:{session_id:'original',studio_tools:true}});
    assert.equal(calls.length,1);
    assert.equal(responses.length,2);
    assert.equal(answer.tool?.tool,mode==='duplicate'?'build':undefined);
    assert.equal(!!answer.issue,mode!=='duplicate');
  }
});
