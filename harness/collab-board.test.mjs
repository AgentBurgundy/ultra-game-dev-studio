import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  addItems,amend,baseRole,blocked,claim,conflict,decide,handoff,limit,mine,newSpace,
  note,parseSpace,roleTitle,snapshot,ticket,validateWork,waitingOn,
} from '../ui/src/collab/board.ts';
import {mockTeamPlan} from '../ui/src/collab/mockCloud.ts';
import {planningSpec,readSuggestions} from '../ui/src/collab/planner.ts';
import {installMock} from '../ui/src/mock.ts';

const device=crypto.randomUUID(),other=crypto.randomUUID();
const plan=()=>JSON.parse(mockTeamPlan).suggestions;
const create=()=>newSpace('Cloudhop','three.js');
const planned=()=>amend(create(),'maya','Planned a landing test',s=>addItems(s,plan()));

test('the preview Director plan becomes independent assignments with stable dependency IDs',()=>{
  const original=create(),spec=planningSpec(original,null,1,'Compare the landing windows.',
    {agent:'codex',model:null,effort:'medium'});
  const job={spec,status:'review',reply:mockTeamPlan};
  const items=readSuggestions(job,1,original);
  assert.throws(()=>readSuggestions(job,2,original));
  assert.throws(()=>readSuggestions(job,1,create()));
  const board=amend(original,'maya','Plan',s=>addItems(s,items));
  assert.deepEqual(original.tasks,[]);
  assert.deepEqual(original.events,[]);
  const [move,hud,qa]=board.tasks;
  assert.deepEqual(board.tasks.map(t=>t.stage),['open','open','open']);
  assert.notEqual(move.id,items[0].id);
  assert.deepEqual(qa.depends,[move.id,hud.id]);
  assert.deepEqual(waitingOn(board,qa),[move,hud]);
  assert.equal(ticket(board,hud.id),hud);
  assert.throws(()=>ticket(board,'removed'));
  assert.deepEqual(parseSpace(snapshot(board)),board);
  assert.throws(()=>amend(board,'maya','Change identity',s=>{s.id=other}));
});

test('playtesting waits for acceptance of every dependency, including pending reviews',()=>{
  const board=planned(),[move,hud,qa]=board.tasks;
  claim(board,move,'maya',device);
  claim(board,hud,'leo',other);
  assert.throws(()=>claim(board,qa,'maya',device),/Waiting/);
  handoff(move,'maya',device,'Measured two jump heights','1'.repeat(40));
  handoff(hud,'leo',other,'Added indicator','2'.repeat(40));
  assert.equal(waitingOn(board,qa).length,2);
  decide(move,'leo',true,'');
  assert.deepEqual(waitingOn(board,qa),[hud]);
  assert.ok(blocked(board,qa).includes(hud.title));
  assert.throws(()=>claim(board,qa,'maya',device));
  decide(hud,'maya',true,'Looks correct');
  assert.equal(blocked(board,qa),'');
  claim(board,qa,'leo',other);
  assert.equal(parseSpace(snapshot(board)).tasks[2].stage,'claimed');
});

test('handing off requires the claimed device and account, and changes need fresh ownership',()=>{
  const board=planned(),task=board.tasks[0];
  claim(board,task,'maya',device);
  const previous=task.claim;
  assert.ok(mine(task,'maya',device));
  assert.throws(()=>claim(board,task,'leo',other));
  assert.throws(()=>handoff(task,'maya',other,'Updated movement',''));
  assert.throws(()=>handoff(task,'leo',device,'Updated movement',''));
  assert.throws(()=>handoff(task,'maya',device,' ',''));
  assert.throws(()=>decide(task,'leo',true,''));
  assert.throws(()=>handoff(task,'maya',device,'First pass','main@123'),/40-character/);
  handoff(task,'maya',device,'First pass','a'.repeat(40));
  assert.throws(()=>decide(task,'leo',false,' '));
  assert.equal(task.stage,'review');
  decide(task,'leo',false,'Check frame 94.');
  assert.deepEqual([task.stage,task.owner,task.device,task.claim],['open','','','']);
  assert.equal(task.notes.at(-1).text,'Check frame 94.');
  claim(board,task,'leo',other);
  assert.notEqual(task.claim,previous);
  assert.throws(()=>handoff(task,'maya',device,'Stale reply',''));
  handoff(task,'leo',other,'Retested frame 94.','B'.repeat(40));
  decide(task,'maya',true,'Accepted');
  const saved=parseSpace(snapshot(board)).tasks[0];
  assert.deepEqual([saved.stage,saved.result,saved.revision],['done','Retested frame 94.','b'.repeat(40)]);
  assert.throws(()=>decide(task,'maya',false,'Duplicate'));
});

test('parent, child and equivalent file scopes stay reserved through review but siblings can run',()=>{
  const board=create();
  const scopes=['Art/Café, Src\\Game/','art/Cafe\u0301/Rig','SRC','src/Game','src/Gamepad'];
  addItems(board,scopes.map((scope,i)=>({...plan()[0],id:'item'+i,scope})));
  const [first,...rest]=board.tasks;
  assert.equal(first.scope,'Art/Café,Src/Game');
  claim(board,first,'maya',device);
  for(const task of rest.slice(0,3)){
    assert.equal(conflict(board,task),first);
    assert.throws(()=>claim(board,task,'leo',other));
  }
  claim(board,rest[3],'leo',other);
  handoff(first,'maya',device,'Added rig and bindings','');
  assert.equal(conflict(board,rest[0]),first);
  decide(first,'leo',true,'');
  claim(board,rest[0],'maya',device);
  assert.deepEqual(parseSpace(snapshot(board)),board);
});

test('shared specialist templates keep their base role and always arrive disabled',()=>{
  const board=create();
  const agent={id:'custom-ridge',role:'world',name:'Ridge scout',description:'Check climbing routes.',
    prompt:'Use the authored route.',enabled:true};
  board.templates=[agent];
  addItems(board,[{...plan()[0],role:agent.id}]);
  const copy=parseSpace(snapshot(board));
  assert.equal(copy.templates[0].enabled,false);
  assert.equal(agent.enabled,true);
  assert.equal(baseRole(copy,agent.id),'world');
  assert.equal(roleTitle(copy,agent.id),'Ridge scout');
  assert.throws(()=>amend(copy,'maya','Delete referenced agent',s=>{s.templates=[]}));
  assert.throws(()=>amend(copy,'maya','Change privileges',s=>{s.templates[0].role='orchestrator'}));
});

test('invalid specialist roles, private paths and unrestricted scope never become assignments',()=>{
  const board=create(),item=plan()[0];
  for(const role of ['unknown','custom-missing','orchestrator','import','review','branding','concept'])
    assert.throws(()=>validateWork({...item,role},board),role);
  for(const scope of ['','..','src/../Game','/game','C:\\games','\\\\server\\share','src//ui',
      '.git/config','a/.SSH/key','.env.local','src/*','src,','base?,ok'])
    assert.throws(()=>validateWork({...item,scope},board),scope);
  for(const [role,scope] of [['review',''],['concept','Art/References'],['branding','Branding']])
    assert.equal(validateWork({...item,role,scope},board).scope,scope);
  for(const patch of [{title:' '},{goal:'x'.repeat(3001)},{acceptance:''},{scope:null},{goal:'a\0b'}])
    assert.throws(()=>validateWork({...item,...patch},board));
});

test('malformed plans cannot partially append or fabricate runnable work',()=>{
  const board=planned(),before=snapshot(board),[move,hud]=plan();
  for(const items of [[],[move,move],[move,{...hud,depends:['bogus']}],
      [{...move,depends:['hud']},hud],[move,{...hud,depends:['move','move']}], [move,{...hud,scope:'../outside'}]]){
    assert.throws(()=>amend(board,'maya','Add',s=>addItems(s,items)));
    assert.equal(snapshot(board),before);
  }
  const asClaim={stage:'claimed',owner:'leo',device,claim:crypto.randomUUID()};
  for(const invalid of [
    s=>{s.version=2},s=>{s.id='wrong'},s=>{s.engine='Tool'},s=>{s.tasks=[null]},
    s=>{s.tasks[1].id=s.tasks[0].id},s=>{s.tasks[0].owner='leo'},
    s=>{s.tasks[0].updated=0},s=>{s.tasks[0].stage='done'},
    s=>Object.assign(s.tasks[2],asClaim),
    s=>Object.assign(s.tasks[0],asClaim,{stage:'review',result:''}),
    s=>{Object.assign(s.tasks[0],asClaim);Object.assign(s.tasks[1],asClaim,{scope:s.tasks[0].scope})},
  ]){
    const bad=structuredClone(board);
    invalid(bad);
    assert.throws(()=>parseSpace(JSON.stringify(bad)));
  }
  assert.throws(()=>parseSpace('{"version":1'));
  assert.throws(()=>parseSpace(JSON.stringify({extra:'é'.repeat(limit/2)})),/384/);
});

test('only allowlisted data can be shared, without local paths or credentials',()=>{
  const board=planned();
  board.privateChat='private sentinel';
  board.tasks[0].job={prompt:'private sentinel',approvals:[]};
  assert.ok(!snapshot(board).includes('private sentinel'));
  for(const text of ['file:///var/tmp/example','C:\\Games\\Project','C:/Games/Project','/home/user/game',
    'https://demo:example@invalid.example/repo','Authorization: Bearer example']){
    const changed=amend(board,'maya','Note',s=>note(s.tasks[0],'maya',text));
    assert.throws(()=>snapshot(changed),/credentials|paths/i,text);
  }
});

test('notes and activity keep bounded recent history without changing prior snapshots',()=>{
  let board=planned();
  assert.throws(()=>note(board.tasks[0],'maya','  '));
  assert.throws(()=>note(board.tasks[0],'maya','x'.repeat(1501)));
  const first=board;
  for(let i=0;i<85;i++)board=amend(board,'maya','Update '+i,s=>note(s.tasks[0],'maya',' Note '+i+' '));
  assert.deepEqual(first.tasks[0].notes,[]);
  assert.equal(board.events.length,80);
  assert.equal(board.events[0].text,'Update 84');
  assert.equal(board.tasks[0].notes.length,32);
  assert.equal(board.tasks[0].notes[0].text,'Note 53');
  assert.equal(board.tasks[1].notes.length,0);
});

function preview(t){
  const memory=new Map();
  for(const [key,value] of Object.entries({localStorage:{getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v)},window:{}})){
    const previous=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,value,writable:true});
    t.after(()=>{if(previous)Object.defineProperty(globalThis,key,previous);else delete globalThis[key]});
  }
  return ()=>{
    globalThis.window={};
    installMock();
    return window.__TAURI__.core.invoke;
  };
}

test('the preview persists a shared project by repo, rejects simultaneous edits and isolates other boards',async t=>{
  const reload=preview(t),invoke=reload();
  const {origin:repo,login}=await invoke('github_status',{projectId:1});
  const read=repo=>invoke('cloud_team_read',{repo});
  assert.equal((await read(repo)).revision,null);
  const board=planned(),createRequest={repo,login,expected:null,data:snapshot(board)};
  const head=await invoke('cloud_team_write',createRequest);
  assert.ok(head.revision);
  const second=reload();
  assert.equal((await second('github_status',{projectId:2})).origin,null);
  assert.deepEqual(await second('cloud_team_read',{repo:repo.toUpperCase()}),head);
  await assert.rejects(second('cloud_team_write',createRequest),/Team changed/);
  const write=(client,device)=>client('cloud_team_write',{repo,login,expected:head.revision,
    data:snapshot(amend(board,login,'Claim',s=>claim(s,s.tasks[0],login,device)))});
  const results=await Promise.allSettled([write(invoke,device),write(second,other)]);
  const winner=results.find(r=>r.status==='fulfilled');
  assert.ok(winner);
  assert.match(results.find(r=>r.status==='rejected').reason.message,/Team changed/);
  assert.deepEqual(await read(repo),winner.value);
  assert.deepEqual(parseSpace(winner.value.data).tasks[2].depends,board.tasks[2].depends);
  assert.equal((await read('studio-demo/game-jam')).data,null);
  const otherBoard=snapshot(create());
  await assert.rejects(invoke('cloud_team_write',{...createRequest,expected:winner.value.revision,data:otherBoard}));
  assert.deepEqual(await read(repo),winner.value);
});

test('preview accounts cannot publish to public, read-only, unknown or mismatched destinations',async t=>{
  const invoke=preview(t)();
  const {login,origin:repo}=await invoke('github_status',{projectId:1});
  const repos=await invoke('github_repos');
  const request={repo,login,data:snapshot(planned()),expected:null};
  await assert.rejects(invoke('cloud_team_write',{...request,login:'other'}));
  await assert.rejects(invoke('cloud_team_write',{...request,data:'é'.repeat(limit/2+1)}),/384/);
  for(const name of [repos.find(r=>!r.private).name,'other/missing']){
    await assert.rejects(invoke('cloud_team_read',{repo:name}));
    await assert.rejects(invoke('cloud_team_write',{...request,repo:name}));
  }
  const readonly=await invoke('cloud_team_read',{repo:'studio-demo/review'});
  assert.equal(readonly.writable,false);
  assert.ok(parseSpace(readonly.data));
  await assert.rejects(invoke('cloud_team_write',{...readonly,expected:readonly.revision}));
  assert.equal((await invoke('cloud_team_read',{repo})).data,null);
});
