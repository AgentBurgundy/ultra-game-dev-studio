import assert from 'node:assert/strict';
import {renderToStaticMarkup} from 'react-dom/server';
import {useBuilds} from '../ui/src/useBuilds';

const project={id:17,name:'Hills',path:'/games/hills'};
const markers=['Assets','ProjectSettings/ProjectVersion.txt','Packages/manifest.json'];
const diagnostic='The project root lacks ProjectSettings and Packages. Unity integration and native player verification remain unavailable.';
const tasks=[
  {role:'code',scope:'Assets/Player.cs',goal:'Implement movement.',dependsOn:[]},
  {role:'code',scope:'Assets/Score.cs',goal:'Count collected rings.',dependsOn:[1]},
  {role:'code',scope:'Assets/Timer.cs',goal:'Create the level timer.',dependsOn:[]},
  {role:'code',scope:'Assets/Hills.unity',goal:'Integrate the level and export the player.',dependsOn:[1,2,3]},
  {role:'review',scope:'',goal:'Test the game.',dependsOn:[4]},
];
const options={ui:false,post:false,assets:[],staff:{automatic:false,roles:[]}};
const result=(id,spec,reply='Verified.')=>({id,spec,reply,status:'review',started:10,ended:11,approvals:[],models:[],warnings:[]});
const tick=()=>new Promise(resolve=>setImmediate(resolve));

function scenario({engine='Unity',paused=false,prepared=false,setup='success',player=true,testOnly=false,fullCache=false,exportScope=false}={}){
  const steps=testOnly?[{...tasks.at(-1),dependsOn:[]}]:tasks.map((t,i)=>exportScope&&i===3?{...t,scope:t.scope+',Builds'}:t);
  const plan=result(1,{project_id:project.id,role:'orchestrator',agent:'p',engine,goal:'Build Hills',prompt:''},JSON.stringify({tasks:steps}));
  const rows=[plan],sent=[],calls=[],storage=new Map();
  const index={profile:{engine:prepared||paused?'Unity':'Auto',markers:prepared?markers:paused?['Assets']:[],checks:[]},entries:[]};
  const file=path=>index.entries.push({path,kind:path.endsWith('.unity')?'Scene':'Script',bytes:120});
  const key='run-plan-17-1-10';
  if(paused){
    storage.set(key,JSON.stringify({...options,linked:true,links:{0:2,1:3,2:4}}));
    for(const [i,step] of tasks.slice(0,3).entries()){
      rows.unshift(result(i+2,{...plan.spec,...step},i===1?'BLOCKED: '+diagnostic:undefined));
      file(step.scope);
    }
  }
  globalThis.localStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>{
    if(fullCache)throw Error('Browser quota exceeded');
    storage.set(k,v);
  },removeItem:k=>storage.delete(k)};
  const target=engine==='Unity Web'?{kind:'Browser',path:'Builds/Web/index.html',build_id:'a'.repeat(64)}:
    {kind:'Windows',path:'Builds/StudioReplay/Hills.exe',build_id:'b'.repeat(64)};
  let release,failSave=false;
  globalThis.window={__TAURI__:{core:{invoke:async(cmd,args)=>{
    calls.push({cmd,args});
    if(cmd==='team_preflight')return {pointers:[],missing:[],conflicts:[],reserved:[]};
    if(cmd==='save_build_state'){
      assert.equal(args.projectId,project.id);
      assert.equal(args.planId,plan.id);
      assert.equal(args.expected,plan.run_state?.revision??0);
      if(failSave)throw Error('Simulated full disk');
      plan.run_state={revision:args.expected+1,state:structuredClone(args.state)};
      return plan.run_state.revision;
    }
    if(cmd==='set_worker_auto_approve'){
      assert.deepEqual(args,{projectId:project.id,enabled:false,buildId:plan.id});
      return false;
    }
    if(cmd==='inspect_game')return structuredClone(index);
    if(cmd==='output_digests'){
      assert.equal(args.projectId,project.id);
      const digests={};
      for(const path of args.paths){
        assert.ok(index.entries.some(file=>file.path===path));
        const changes=sent.filter(task=>task.scope===path).length;
        digests[path]=String(changes).padStart(64,'0');
      }
      return digests;
    }
    if(cmd==='checkpoint_begin'||cmd==='checkpoint_finish'){
      assert.equal(args.projectId,project.id);
      assert.equal(args.planId,plan.id);
      if(cmd==='checkpoint_finish')assert.equal(args.stamp,'unity-backup');
      return {stamp:'unity-backup',skipped:0,files:index.entries.length,sealed:cmd==='checkpoint_finish'};
    }
    if(cmd==='latest_build'){
      const available=player==='second'?sent.filter(t=>t.scope.includes('Builds')).length===2:player;
      return available&&index.entries.some(e=>e.kind==='Scene')?target:null;
    }
    if(cmd!=='prepare_unity_project')throw Error('Unexpected command '+cmd);
    if(args.cancel){release();return}
    if(setup==='fail')throw Error('No matching Unity editor is installed.');
    if(setup==='pending')await new Promise(resolve=>{release=resolve});
    index.profile.engine='Unity';
    index.profile.markers=setup==='incomplete'?markers.slice(0,2):markers;
  }}}};
  const board={rows,running:[],refresh:async()=>rows,launch:async spec=>{
    calls.push({cmd:'launch'});
    sent.push(spec);
    if(sent.length>tasks.length+Number(exportScope))throw Error('Unexpected repeat dispatch');
    const path=spec.scope.split(',')[0];
    if(path&&!index.entries.some(f=>f.path===path))file(path);
    const child=result(4+sent.length,spec);
    rows.unshift(child);
    return child;
  }};
  let team;
  function Team(){
    team=useBuilds(project,board,structuredClone(index),[{id:'p',name:'Demo',installed:true,auth:'signed in'}],{current:{}});
    return null;
  }
  renderToStaticMarkup(<Team/>);
  const run=()=>team.get(plan);
  async function settled(){
    // File checks now include asynchronous WebCrypto digests. Yield to the
    // worker pool even on hosts compiling an engine during the test.
    const until=Date.now()+3500;
    while(run().active&&Date.now()<until)await new Promise(resolve=>setTimeout(resolve,5));
    assert.equal(run().active,false,'the build must settle');
    return run();
  }
  return {team,plan,run,sent,calls,target,settled,saved:()=>JSON.parse(storage.get(key)),
    reopen:()=>renderToStaticMarkup(<Team/>),failSave:()=>{failSave=true},
    preparations:()=>calls.filter(c=>c.cmd==='prepare_unity_project').map(c=>c.args)};
}

async function checkBuilds(){
  {
    const s=scenario({fullCache:true});
    s.team.begin(s.plan,{...options,planOnly:true});
    await s.settled();
    const note='Collect rings only while airborne.';
    await s.team.revise(s.plan,1,note);
    const revision=s.plan.run_state.revision;
    assert.match(s.plan.run_state.state.revisions[1],/only while airborne/);
    s.failSave();
    await assert.rejects(s.team.revise(s.plan,1,'Remove rings.'),/Simulated full disk/);
    assert.match(s.run().issue,/could not save/);
    assert.doesNotMatch(s.run().revisions[1],/Remove rings/);
    assert.equal(s.plan.run_state.revision,revision);
    s.reopen();
    assert.match(s.run().revisions[1],/only while airborne/);
    assert.doesNotMatch(s.run().revisions[1],/Remove rings/);
    assert.equal(s.run().active,false);
    assert.deepEqual(s.sent,[],'restart never replays an assignment');
  }
  for(const engine of ['Unity','Unity Web']){
    const s=scenario({engine});
    s.team.begin(s.plan,{...options,planOnly:true});
    await s.settled();
    assert.deepEqual(s.preparations(),[],'reviewing a plan cannot create a project');
    assert.deepEqual(s.sent,[]);
    await s.team.resume(s.plan,'p',null);
    const run=await s.settled();
    assert.equal(run.issue,'');
    assert.equal(run.complete,true);
    assert.equal(run.entry,s.target.path);
    assert.equal(s.preparations().length,1);
    const [request]=s.preparations();
    assert.equal(request.projectId,project.id);
    assert.ok(request.ticket);
    assert.equal(request.cancel,false);
    const sequence=s.calls.map(c=>c.cmd);
    const init=sequence.indexOf('prepare_unity_project');
    assert.ok(sequence.slice(0,init).includes('inspect_game'));
    assert.ok(sequence.slice(init+1,sequence.indexOf('launch')).includes('inspect_game'),'verify the root before dispatch');
    assert.deepEqual(s.sent.slice(0,3).map(t=>t.scope).sort(),tasks.slice(0,3).map(t=>t.scope).sort());
    assert.deepEqual(s.sent.slice(3).map(t=>t.scope),['Assets/Hills.unity','']);
    assert.ok(s.sent.every(t=>t.engine===engine));
    const review=s.sent.at(-1);
    assert.equal(review.qa.buildId,s.target.build_id);
    assert.equal(review.qa.backgroundReplay,engine==='Unity'?true:undefined);
    assert.match(review.prompt,engine==='Unity'?/Never open a game window/:/headless browser only/);
    assert.doesNotMatch(review.prompt,/Launch this exact export/);
  }
  {
    const s=scenario({testOnly:true});
    s.team.begin(s.plan,{...options,testOnly:true});
    const run=await s.settled();
    assert.match(run.issue,/Unity scene/);
    assert.deepEqual(s.preparations(),[],'a playtest must not create a project');
    assert.deepEqual(s.sent,[]);
  }
  {
    const s=scenario({paused:true});
    assert.equal(s.team.paused?.id,s.plan.id);
    assert.match(s.run().issue,/Gameplay #3.*ProjectSettings and Packages/);
    assert.deepEqual(s.calls,[],'reopening a paused project must not dispatch work');
    await s.team.resume(s.plan,'p',null);
    const run=await s.settled();
    assert.equal(run.issue,'');
    assert.equal(run.complete,true);
    assert.equal(s.preparations().length,1);
    assert.deepEqual(s.sent.map(t=>t.scope),['Assets/Score.cs','Assets/Hills.unity','']);
    assert.match(s.sent[0].prompt,/Retry of task #3/);
    assert.equal(s.sent.at(-1).role,'review');
    assert.deepEqual(s.saved().links,{0:2,1:5,2:4,3:6,4:7});
  }
  for(const setup of ['fail','incomplete']){
    const s=scenario({paused:true,setup});
    await s.team.resume(s.plan,'p',null);
    const run=await s.settled();
    assert.ok(!run.complete);
    assert.match(run.issue,setup==='fail'?/No matching Unity editor/:/Unity|ProjectSettings|Packages/);
    assert.equal(s.preparations().length,1);
    assert.deepEqual(s.sent,[],'setup must succeed and the new root must be verified');
    assert.deepEqual(s.saved().links,{0:2,1:3,2:4});
  }
  {
    const s=scenario({prepared:true,player:false});
    s.team.begin(s.plan,options);
    const run=await s.settled();
    assert.deepEqual(s.preparations(),[],'leave a valid Unity root alone');
    assert.match(run.issue,/no native player/i);
    assert.equal(s.sent.length,4,'never broaden a scene-only assignment to export');
    assert.ok(!s.sent.some(t=>t.role==='review'),'project creation alone cannot satisfy QA');
  }
  for(const engine of ['Unity','Unity Web']){
    const s=scenario({engine,prepared:true,player:'second',exportScope:true});
    s.team.begin(s.plan,options);
    const run=await s.settled();
    assert.equal(run.issue,'');
    assert.equal(run.complete,true);
    assert.equal(run.entry,s.target.path);
    assert.equal(s.sent.length,6);
    assert.equal(s.sent[3].scope,s.sent[4].scope);
    assert.match(s.sent[4].prompt,/Repair the Unity export/);
    assert.equal(s.sent[5].role,'review');
  }
  {
    const s=scenario({prepared:true,player:false,exportScope:true});
    s.team.begin(s.plan,options);
    const run=await s.settled();
    assert.equal(s.sent.length,5,'one repair only');
    assert.match(run.issue,/same problem/);
    assert.ok(!s.sent.some(t=>t.role==='review'));
    s.reopen();
    assert.equal(s.run().active,false);
  }
  {
    const s=scenario({setup:'pending'});
    s.team.begin(s.plan,options);
    await tick();
    assert.equal(s.preparations().length,1);
    assert.equal(s.team.preparingUnity(s.run()),true);
    const [request]=s.preparations();
    await s.team.stop(s.run());
    const run=await s.settled();
    assert.deepEqual(s.preparations(),[request,{...request,cancel:true}]);
    assert.equal(s.team.preparingUnity(run),false);
    assert.equal(run.stopped,true);
    assert.deepEqual(s.sent,[],'late setup success must not restart a cancelled build');
  }
}

// An unresolved cancellation promise must fail even if no other handles remain.
const deadline=setTimeout(()=>assert.fail('Unity preparation did not settle'),5000);
checkBuilds().finally(()=>clearTimeout(deadline));
