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

function scenario({engine='Unity',paused=false,prepared=false,setup='success',player=true,testOnly=false}={}){
  const steps=testOnly?[{...tasks.at(-1),dependsOn:[]}]:tasks;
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
  globalThis.localStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
  const target=engine==='Unity Web'?{kind:'Browser',path:'Builds/Web/index.html'}:{kind:'Windows',path:'Builds/Hills.exe'};
  let release;
  globalThis.window={__TAURI__:{core:{invoke:async(cmd,args)=>{
    calls.push({cmd,args});
    if(cmd==='inspect_game')return structuredClone(index);
    if(cmd==='latest_build')return player&&index.entries.some(e=>e.kind==='Scene')?target:null;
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
    if(sent.length>tasks.length)throw Error('Unexpected repeat dispatch');
    if(spec.scope&&!index.entries.some(f=>f.path===spec.scope))file(spec.scope);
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
    for(let i=0;run().active&&i<50;i++)await tick();
    assert.equal(run().active,false,'the build must settle');
    return run();
  }
  return {team,plan,run,sent,calls,target,settled,saved:()=>JSON.parse(storage.get(key)),
    preparations:()=>calls.filter(c=>c.cmd==='prepare_unity_project').map(c=>c.args)};
}

async function checkBuilds(){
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
    assert.ok(!s.sent.some(t=>t.role==='review'),'project creation alone cannot satisfy QA');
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
