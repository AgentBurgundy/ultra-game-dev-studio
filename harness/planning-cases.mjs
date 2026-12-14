import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildEngine,cleanAnswers,planningBrief,requestedEngine,seedAnswers,shouldInterview,visibleQuestions} from '../ui/src/planning.ts';
import {direction,getDetails,saveDetails,intent,parseReply} from '../ui/src/design.ts';
import {chooseModel,modelStatus,providers,optionId,roleKey} from '../ui/src/modelRouting.ts';
import {compileBrief} from '../ui/src/specialists.ts';
import {entryPoints,stepSpec,testContext,unityPlanIssue,unityProblem} from '../ui/src/workflow.ts';

const profile={engine:'Unity',markers:['Assets','Packages/manifest.json','ProjectSettings/ProjectVersion.txt'],checks:[]};
const file=path=>({path,bytes:128,kind:'Scene'});
const project={profile,entries:['Builds/Web/index.html','src/game/index.html','Assets/Scenes/Start.unity','Assets/Tests/Fixture.unity'].map(file)};

test('the Director asks for a new game and keeps existing work and support requests moving',()=>{
  for(const text of ['Make a 2D platformer in Unity','Plan a new game','I want a puzzle game','Build it'])
    assert.ok(shouldInterview(intent(text),text,false,false),text);
  for(const text of ['Fix the game camera','Playtest the game','Just build it','Build the game, no questions','Why does Play open a browser?'])
    assert.ok(!shouldInterview(intent(text),text,false,false),text);
  assert.equal(shouldInterview('build','Build a game',false,true),false);
  assert.equal(shouldInterview('build','Build a game',true,false),false);
});

test('Unity in a request is honored without matching discussions, negatives or immunity',()=>{
  for(const text of ['Build the game in Unity','Make a Unity 2D platformer','Unity 6','Use Unity, no ads'])assert.equal(requestedEngine(text),'Unity',text);
  for(const text of ['Should I use Unity?','What is Unity?','no Unity game','add immunity','Switch from Unity to Three.js'])assert.equal(requestedEngine(text),undefined,text);
  const steam=seedAnswers('Build a game in Unity for Steam','Auto');
  assert.equal(steam.engine,'Unity');
  assert.equal(buildEngine(steam.engine,steam,'three.js'),'Unity');
  assert.equal(buildEngine('Unity',{release:'Web'}),'Unity Web');
  assert.equal(buildEngine('Unity',{release:'Steam + web'}),'Unity');
  assert.equal(buildEngine('Auto',{release:'Web'},'Unity'),'Unity Web');
  assert.equal(buildEngine('Auto',{release:'Web'}),'Browser');
});

test('CrazyGames video choices are opt-in, conditional, and isolated from Steam',()=>{
  const selected={release:'Steam + web',portal:'CrazyGames',sdk:'Both ad formats',reward:'Extra life',social:'Both'};
  const brief=planningBrief(selected);
  for(const x of [/without ad integrations/,/Extra life/,/natural breaks/,/once after successful completion/])assert.match(brief,x);
  const onlySteam=cleanAnswers({...selected,release:'Steam'});
  assert.deepEqual(onlySteam,{release:'Steam',social:'Both'});
  assert.ok(!visibleQuestions(1,onlySteam).some(q=>q.key==='sdk'));
  assert.deepEqual(cleanAnswers({...selected,portal:'My website'}),{release:'Steam + web',portal:'My website',social:'Both'});
  assert.equal(cleanAnswers({...selected,sdk:'SDK without ads'}).reward,undefined);
  assert.ok(!planningBrief({release:'Web',portal:'CrazyGames'}).includes('Offer rewarded'));
  assert.equal(cleanAnswers({...selected,sdk:'inject me'}).sdk,undefined);
});

test('saved answers are shared with workers but a chat suggestion cannot silently enable ads',()=>{
  const old=globalThis.localStorage,store=new Map();
  try{
    globalThis.localStorage={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)};
    saveDetails(41,{notes:'Original tone',planning:{release:'Web',portal:'CrazyGames',sdk:'Rewarded ads',controls:'unrecognized',inputs:'Touch'}});
    const text=direction(getDetails(41));
    for(const t of ['Original tone','Rewarded ads','Touch'])assert.ok(text.includes(t));
    assert.ok(!text.includes('unrecognized'));
    assert.ok(!parseReply('Yes\n<<<DETAILS>>>{"planning":{"sdk":"Rewarded ads"}}').suggestions?.planning);
  }finally{if(old===undefined)delete globalThis.localStorage;else globalThis.localStorage=old}
});

test('Unity planning, integration and QA use the same engine even when a browser prototype exists',()=>{
  assert.deepEqual(entryPoints(project),['Assets/Scenes/Start.unity']);
  const browser={...project,profile:{...profile,engine:'three.js'},entries:[file('src/game/index.html')]};
  assert.throws(()=>testContext('root',browser,[],'Unity'),/waiting for a Unity scene/);
  assert.match(compileBrief('orchestrator','Unity',browser.profile,'','Build a game',''),/native desktop Unity player/);
  const plan={id:4,spec:{agent:'codex',engine:'Unity',prompt:'Assignment\nBuild it'},reply:'{}'};
  const out=stepSpec(plan,{role:'review',scope:'',goal:'QA'},[],'root',{...project,profile:browser.profile},'',[]);
  assert.match(out.prompt,/Assets\/Scenes\/Start.unity/);
  assert.doesNotMatch(out.prompt,/src\/game\/index.html|Open this local playtest URL/);
  assert.match(unityProblem(browser,'Unity',{kind:'Windows'}),/incomplete/);
  assert.match(unityProblem(project,'Unity',{kind:'Browser'}),/no native player/);
  assert.match(unityProblem(project,'Unity',{kind:'Unity project'}),/no native player/);
  for(const kind of ['Windows','macOS','Linux'])assert.equal(unityProblem(project,'Unity',{kind}),undefined);
  assert.equal(unityProblem(project,'Unity Web',{kind:'Browser'}),undefined);
  assert.match(unityProblem(project,'Unity Web',{kind:'Windows'}),/Unity Web export/);
});

const agents=['a','b','c'].map(id=>({id,name:id,installed:true,auth:'signed in',drivable:true}));
const director={agent:'a',model:'lite'};
const live={
  a:{models:['lite','art'],current_model:'lite',model_hints:{art:'Flagship for visual design'}},
  b:{models:['small','brain'],model_hints:{brain:'Most capable for coding and software engineering'}},
};
const choices=providers(agents,live,[],'a');
test('an interrupted Rigger keeps the explicitly selected model available across a restart',()=>{
  const rows=[{spec:{agent:'b'},status:'failed',session_model:'brain',models:['brain']}];
  const available=providers(agents,{},rows,'a');
  const policy={rigging:optionId('b','brain')};
  assert.equal(chooseModel('rigging',policy,available,director).model,'brain');
  assert.equal(available.find(p=>p.id==='b').connected,false);
  assert.equal(chooseModel('rigging',policy,providers(agents,{b:{models:['other']}},rows,'a'),director).blocked,true);
});
test('Best available ranks connected provider choices for the assignment, with an honest fallback',()=>{
  const code=chooseModel('code',{},choices,director);
  assert.equal(code.agent,'b');
  assert.equal(code.model,'brain');
  assert.match(code.reason,/coding/);
  assert.equal(chooseModel('textures',{},choices,director).model,'art');
  const off=providers(agents.map(a=>a.id==='b'?{...a,auth:'signed out'}:a),live,[],'a');
  assert.equal(chooseModel('code',{},off,director).agent,'a');
  assert.equal(chooseModel('code',{},[],director).model,director.model);
  assert.equal(chooseModel('code',{},providers(agents,{b:{models:['mystery']}},[],'a'),director).model,'lite');
});

test('overrides are per role or team, keep integration separate, and fail visibly when unavailable',()=>{
  const policy={team:'director',integration:optionId('b','brain'),code:optionId('a',null)};
  assert.equal(chooseModel('review',policy,choices,director).model,'lite');
  assert.equal(chooseModel('code',policy,choices,director).model,null);
  assert.equal(chooseModel(roleKey({role:'code',integration:true}),policy,choices,director).model,'brain');
  assert.equal(chooseModel('integration',policy,[],director).blocked,true);
  assert.equal(chooseModel('code',{team:optionId('b','brain'),code:'best'},choices,director).model,'brain');
});

test('model labels distinguish pending requests, running sessions, final usage and old jobs',()=>{
  const job={spec:{model:'wanted'},session_model:'active'};
  assert.equal(modelStatus(job).model,'active');
  assert.equal(modelStatus({...job,outcome:{model:'reported'}}).model,'reported');
  assert.equal(modelStatus({...job,outcome:{model:'unknown'}}).model,'active');
  assert.equal(modelStatus({spec:{model:null}}).label,'Requested');
  assert.equal(modelStatus({spec:{model:null},ended:1}).label,'Unconfirmed');
});

test('a Unity plan that explicitly targets a JS game is caught before staffing',()=>{
  const task={role:'code',goal:'Integrate the game',scope:'src/game/index.html, src/game/main.js'};
  assert.match(unityPlanIssue('Unity',[task]),/No work started/);
  assert.equal(unityPlanIssue('three.js',[task]),undefined);
  assert.equal(unityPlanIssue('Unity Web',[{...task,scope:'Assets/Scenes/Main.unity, Assets/Scripts, Builds/Web',goal:'Build a Unity Web export'}]),undefined);
});

test('provider order cannot force a low-effort native alias when the same selectable model is advertised',()=>{
  const models=['test-1.1[low]','test-1.1[high]','test-1.1','test-1.10','test-1.2'];
  const model_hints=Object.fromEntries(models.map(m=>[m,'flagship']));
  const available=providers(agents,{a:{models,model_hints}},[],'a');
  assert.deepEqual(available[0].models,['test-1.1','test-1.10','test-1.2']);
  assert.equal(chooseModel('code',{},available,director).model,'test-1.10');
  assert.equal(chooseModel('code',{team:optionId('a','test-1.1')},available,director).model,'test-1.1');
});

test('a changed override applies to the next launch while preserving an existing session label',()=>{
  const policy={};
  const first=chooseModel('code',policy,choices,director);
  const running={spec:first,session_model:first.model};
  policy.code=optionId('a','art');
  const next=chooseModel('code',policy,choices,director);
  assert.equal(modelStatus(running).model,'brain');
  assert.equal(next.model,'art');
  assert.equal(next.agent,'a');
  assert.equal(chooseModel('review',policy,choices,director).model,'brain');
});
