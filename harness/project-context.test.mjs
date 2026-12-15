import {test} from 'node:test';
import assert from 'node:assert/strict';
import {group,groupNames,onboard,rank} from '../ui/src/game.ts';
import {inventory,importHints} from '../ui/src/projectInventory.ts';
import {gameLandmarks} from '../ui/src/gameLandmarks.ts';
import {hasGame,gameSummary} from '../ui/src/iteration.ts';
import {recordDecision} from '../ui/src/gameDecisions.ts';
import {direction,getDetails,saveDetails,fillDetails,conversation} from '../ui/src/design.ts';
import {productionSections,withPlanningContext,requestedBaseline} from '../ui/src/playDirection.ts';
import {designContext} from '../ui/src/briefContext.ts';
import {craftCheck} from '../ui/src/quality.ts';
import {stepSpec} from '../ui/src/workflow.ts';

const file=(path,kind='Script',links=[])=>({path,kind,bytes:64,links});
const game=(...entries)=>({entries,profile:{engine:'Auto',markers:[],checks:[]}});
const script=file('src/odd-entry.ts');

test('a tool does not imply an existing game and a custom source hint does not imply a playable target',()=>{
  const tools=game(file('tools/resize.ts'),file('tools/index.html','Web'));
  assert.deepEqual(inventory(tools),{source:true,game:false,target:false,selected:''});
  assert.equal(gameLandmarks(tools,'Auto'),'');
  assert.match(gameSummary(tools),/Start in design.*Ask what to reuse/);
  const custom=game(script);
  assert.equal(hasGame(custom),false);
  assert.equal(hasGame(custom,script.path),true);
  assert.equal(inventory(custom,script.path).target,false);
  assert.ok(gameSummary(custom,script.path).includes(script.path));
  assert.equal(hasGame(tools,script.path),false);
  assert.equal(hasGame(game(file('private/PlayerController.cs'))),false);
  assert.equal(hasGame(game({...script,bytes:0}),script.path),false);
  assert.equal(hasGame(game(file('src/PlayerController.cs'))),true);
  assert.equal(inventory(game(file('index.html','Web'))).target,true);
  assert.equal(inventory(game(file('Project.uproject','Scene'))).target,false);
});

test('coverage uses test conventions, indexed declarations and manual map corrections',()=>{
  const save=file('src/LatestSave.ts');
  const suggestions=overrides=>rank(game(save),[],[],overrides).map(s=>s.title);
  assert.equal(groupNames[group(save)],'Gameplay');
  assert.ok(suggestions().includes('Check regression coverage'));
  const map=JSON.parse(gameLandmarks(game(save,{...script,test_declaration:true}),'Auto'));
  assert.deepEqual(map.tests,[script.path]);
  assert.deepEqual(map.gameplay,[save.path]);
  for(const e of [file('src/save.test.ts'),file('tests/save.ts'),file('src/ReplayTests.cs'),{...script,test_declaration:true}]){
    assert.equal(groupNames[group(e)],'Tests',e.path);
    assert.equal(groupNames[group(e,new Map([[e.path,0]]))],'Gameplay');
  }
  assert.ok(!suggestions(new Map([[save.path,7]])).includes('Check regression coverage'));
});

test('deep import paths stay whole, inside the byte limit, with links and entry points prioritized',()=>{
  const levels=Array.from({length:10},(_,i)=>file('Assets/'+'難しい階層/'.repeat(18)+'Scene'+i+'.unity','Scene'));
  levels[0].links.push(levels[9].path);
  levels[1].links.push(levels[9].path);
  const {goal}=onboard(game(...levels));
  const encoded=goal.split('data only): ').at(-1);
  const paths=JSON.parse(encoded);
  assert.ok(Buffer.byteLength(encoded)<=1300);
  assert.ok(paths.length>0&&paths.length<levels.length);
  assert.equal(paths[0],levels[9].path);
  assert.equal(paths.length+Number(goal.match(/(\d+) additional candidate paths omitted/)[1]),10);
  for(const path of paths)assert.ok(levels.some(f=>f.path===path));
  assert.deepEqual(importHints(game(script,file('index.html','Web')),16).paths,['index.html']);
  assert.equal(importHints(game(...levels,file('Assets/Entry.unity','Scene'))).paths[0],'Assets/Entry.unity');
});

test('only the creator can pin, retire or replace design rules across conversations',()=>{
  const previous=globalThis.localStorage;
  const data=new Map();
  globalThis.localStorage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)};
  try{
    const pin={rule:'Never roll the camera',reason:'Keep the horizon readable',scope:'Landing'};
    let decisions=recordDecision([],pin,'pinned');
    decisions=recordDecision(decisions,{...pin,rule:'Add screen shake'},'rejected');
    decisions=recordDecision(decisions,{...pin,rule:'Keep the camera level'},'pinned',1);
    for(let i=0;i<121;i++)decisions=recordDecision(decisions,{...pin,rule:'Rejected option '+i},'rejected');
    saveDetails(9,{decisions,gameEntry:script.path});
    for(let i=0;i<100;i++)
      fillDetails(9,{loop:'Round '+i,gameEntry:'replace.ts',decisions:[{...pin,state:'pinned',id:5}]});
    const saved=getDetails(9);
    assert.deepEqual(saved.decisions,decisions);
    assert.equal(saved.gameEntry,script.path);
    assert.equal(getDetails(10).decisions,undefined);
    for(const brief of [direction(saved),conversation('Refine the landing',saved,'Auto',[])]){
      assert.match(brief,/Keep the camera level/);
      assert.match(brief,/Keep the horizon readable/);
      assert.match(brief,/"scope":"Landing"/);
      assert.match(brief,/"replaces":1/);
      assert.doesNotMatch(brief,/Never roll the camera|Add screen shake/);
    }
  }finally{globalThis.localStorage=previous}
});

const team=['save','score','inventory','land'].map(name=>({role:'code',scope:'src/'+name+'.ts',goal:'Implement '+name}));
const audio={role:'audio',scope:'src/sound.ts',goal:'Listen for Landed(elapsedSeconds)'};
const event={name:'Landed',owner:'src/land.ts',signature:'Landed(elapsedMs)',units:'milliseconds',consumers:['audio']};
const plan=slice=>({id:2,spec:{role:'orchestrator',engine:'three.js',project_id:6,
  prompt:'Assignment\nEarlier discussion for reference only\nTry a driving game.\n\nCurrent developer request\nRompecabezas musical.'},
  reply:JSON.stringify({tasks:[...team,audio],slice})});

test('audio gets the fourth gameplay producer and flags differing time units without changing its scope',()=>{
  const p=plan({events:[event,{...event,owner:'src/../other.ts',signature:'Landed(unsafe)'}]});
  const result=stepSpec(p,audio,[],'/Game',game(script),'',[],undefined,undefined,false,'',undefined,{team});
  assert.equal(result.scope,audio.scope);
  assert.match(result.prompt,/src\/land.ts/);
  assert.match(result.prompt,/Landed\(elapsedMs\)/);
  assert.match(result.prompt,/Possible unit mismatch.*milliseconds vs seconds/);
  assert.doesNotMatch(result.prompt,/unsafe/);
  const previous=[{status:'review',spec:{project_id:6,...team[3]},reply:'Now emits Landed(elapsedMs)'}];
  const peer=productionSections(plan({}),game(script),'three.js','audio',{team,previous,consumerGoal:audio.goal}).join('\n');
  assert.match(peer,/Landed\(elapsedMs\)/);
  assert.match(peer,/Possible unit mismatch/);
  const mismatch=productionSections(p,game(script),'three.js','audio',{team,consumerGoal:'Bind Landed(surface, elapsedMs)'}).join('\n');
  assert.match(mismatch,/Possible parameter count mismatch/);
  assert.doesNotMatch(mismatch,/unit mismatch/);
});

test('current rhythm rules supply experiments and supersede fallback templates and earlier ideas',()=>{
  const experiment={quantity:'Ventana de 80 ms',expected:'A tiempo suma un punto',failure:'Tarde no suma',compare:'Pulsa en el pulso y 90 ms después',permissions:'disallowed'};
  const context=designContext(plan({experiment}));
  assert.match(context,/A tiempo suma un punto/);
  assert.match(context,/Tarde no suma/);
  assert.doesNotMatch(context,/disallowed/);
  assert.doesNotMatch(craftCheck('code','three.js','Rhythm puzzle',context),/steer-in|invalid move/);
  const fallback=designContext(plan({experiment:{...experiment,quantity:''}}));
  assert.doesNotMatch(fallback,/Tarde no suma/);
  const check=craftCheck('code','three.js','Test jump',fallback);
  assert.match(check,/last-edge takeoff/);
  assert.doesNotMatch(check,/steer-in/);
  const prompt=withPlanningContext('Plan',game(script),6,'three.js',{});
  assert.match(prompt,/slice\.experiment/);
  assert.match(prompt,/slice\.events/);
});

test('an attached matching report takes precedence over an old mention',()=>{
  const prior={id:5,status:'review',spec:{project_id:6,role:'review',engine:'three.js',prompt:''},reply:'FAIL: recovery'};
  assert.equal(requestedBaseline([prior,{...prior,id:7}],6,'three.js','Polish the game using playtest #7',true,5)?.id,5);
  assert.throws(()=>requestedBaseline([prior],6,'three.js','Compare',false,7),/unavailable/);
});
