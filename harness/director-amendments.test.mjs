import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {conversationEngine,migrationSource} from '../ui/src/buildReadiness.ts';
import {nativeStudioTurn,readTool,studioMarker} from '../ui/src/directorTools.ts';
import {amendmentChecks,blockedForEdits,previewEdit,revisedTasks,sharedDesign,specialistPlan} from '../ui/src/planEdits.ts';
import {readyStep,stepSpec} from '../ui/src/workflow.ts';
import {roomEligible,roomPlan,roomReview,roomSchedule,roomSteps} from '../ui/src/firstPlayable.ts';
import {playBeats} from '../ui/src/playDirection.ts';

const game={turn:'new',project:12,plan:42,version:3};
const call=args=>studioMarker+JSON.stringify({turn:game.turn,plan:game.plan,...args});
const plan={id:42,started:5,spec:{project_id:12,agent:'fake',role:'orchestrator',engine:'three.js',
  goal:'Build',inputs:['StudioInputs/old.md'],prompt:'Assignment\nCurrent developer request\nJump for 0.8 seconds.'},
  reply:JSON.stringify({slice:{moment:'Grab for 0.8 seconds.',contract:'Allow 0.8s.',
    events:[{name:'Window',owner:'game/0',signature:'Window(0.8s)',units:'seconds',consumers:['interface']}],
    experiment:{quantity:'Window',expected:'0.8s',failure:'Retry',compare:'Outside 0.8 seconds'},
    beats:[{trigger:'Jump',response:'Hold for 0.8 seconds.',check:'End at 0.8s.'},
      {trigger:'Miss',response:'Fall',check:'No grab.'}],playtest:'Test around 0.8 seconds.'}})};
const task=(slot,role,dependsOn=[],goal='Draw the ridge.')=>({slot,role,dependsOn,goal,scope:'game/'+slot});
const team=[task(0,'environment-3d'),task(1,'audio'),task(111,'environment-3d'),
  {...task(102,'code',[1,2,3]),integration:true},task(4,'review',[4])];
const run={links:{0:52,111:53},editVersion:3};
const exact={roles:['environment-3d'],slots:[111],version:3,revise:'Keep six frames.'};

test('an explicit switch wins over earlier discussion while a comparison cannot migrate or start work',async()=>{
  const history=[{who:'you',text:'A Unity game.'}];
  assert.equal(conversationEngine('Switch from Unity to Unreal',history),'Unreal');
  assert.equal(conversationEngine('Go ahead',[...history,{who:'you',text:'Migrate from Unreal to three.js.'}]),'three.js');
  assert.equal(conversationEngine('Should I switch from Unity to Unreal?',[]),undefined);
  assert.equal(migrationSource('Unreal','Unity Web'),'Unity');
  assert.equal(migrationSource('Unity','Auto','Unity Web'),undefined);
  const args={fromEngine:'Unity',engine:'Unreal'};
  const turn=nativeStudioTurn(game,()=>true,async()=>assert.fail());
  assert.equal((await turn.request('studio_build',args)).error,false);
  assert.deepEqual(turn.finish(true).tool,readTool(call({tool:'build',...args}),game));
  assert.throws(()=>readTool(call({tool:'engine',...args,engine:'Unity'}),game));
  assert.throws(()=>readTool(call({tool:'build',fromEngine:'Unity'}),game));
});

test('both Studio transports accept one versioned edit with exclusions, confirmation and stable slots',async()=>{
  const args={roles:['interface'],slots:[0],start:true,version:3,exclude:['minimap'],brief:'Keep controls readable.'};
  const tool={tool:'edit',...args};
  assert.deepEqual(readTool(call(tool),game),tool);
  const turn=nativeStudioTurn(game,()=>true,async()=>assert.fail());
  assert.equal((await turn.request('studio_edit',args)).error,false);
  assert.deepEqual(turn.finish(true).tool,tool);
  for(const bad of [{version:2},{version:undefined},{slots:[1,1]},{slots:[-1]},{slots:['0']},
    {start:'yes'},{exclude:['']},{replace:'one\ntwo'},{mechanicFrom:'0.8'},{plan:43},{permission:'all'}])
    assert.throws(()=>readTool(call({...tool,...bad}),game));
});

test('only the third step and its consumers are affected and changing those jobs invalidates confirmation',()=>{
  const before=previewEdit(plan,team,run,[],exact);
  assert.deepEqual([...before.affected],[111,102,4]);
  const changed=links=>previewEdit(plan,team,{...run,links:{...run.links,...links}},[],exact).expected;
  assert.equal(changed({0:99}),before.expected);
  assert.notEqual(changed({111:99}),before.expected);
  assert.notEqual(changed({102:100}),before.expected);
  assert.throws(()=>previewEdit(plan,team,run,[],{...exact,slots:[1]}),/slot/);
  assert.throws(()=>previewEdit(plan,team,run,[],{...exact,version:2}),/version/);
});

test('a later critique preserves earlier limits until an exact constraint is replaced',()=>{
  const first=previewEdit(plan,team,run,[],exact).next;
  const next=previewEdit(plan,team,{...run,...first},[],{...exact,version:4,revise:'Soften landing.'}).next;
  assert.deepEqual(next.constraints[111],['Keep six frames.']);
  assert.equal(next.revisions[111],'Keep six frames.\nSoften landing.');
  const final=previewEdit(plan,team,{...run,...next},[],{...exact,version:5,replace:'Keep six frames.',revise:'Keep eight frames.'}).next;
  assert.equal(final.revisions[111],'Soften landing.\nKeep eight frames.');
  assert.throws(()=>previewEdit(plan,team,{...run,...next},[],{...exact,version:5,replace:'Unrelated'}),/constraint/);
  assert.throws(()=>previewEdit(plan,team,{...run,...next},[],{...exact,version:5,revise:'X'.repeat(1990)}),/2,000/);
});

test('pending targets and descendants wait, while an independent job is ready',()=>{
  const edit={roles:['environment-3d'],revise:'Use the low ridge.'};
  const preview=previewEdit(plan,team,{links:{}},[],edit);
  assert.equal(preview.exact,false);
  const blocked=blockedForEdits(team,[{edit,candidates:preview.candidates}]);
  assert.deepEqual([...blocked].sort((a,b)=>a-b),[0,4,102,111]);
  assert.equal(readyStep(team,[],[],false,0,'three.js',blocked),1);
});

test('the approved timing reaches all gameplay briefs, panel beats and tests, preserving scopes and the old plan',()=>{
  const items=['code','animation','interface','audio','review'].map((role,i)=>task(i,role,[],'Check 0.8s.'));
  const edit={roles:['code'],slots:[0],mechanicFrom:'0.8 seconds',mechanicTo:'0.5 seconds',revise:'Use 0.5 seconds.'};
  const {next,targets}=previewEdit(plan,items,run,[],edit);
  assert.equal(targets.length,5);
  assert.equal(next.mechanics[0].version,4);
  assert.doesNotMatch(JSON.stringify(sharedDesign(plan,next)),/0\.8/);
  const patched=specialistPlan(plan,next,'three.js');
  assert.equal(JSON.parse(patched.reply).slice.events[0].signature,'Window(0.5s)');
  assert.equal(JSON.parse(patched.reply).slice.experiment.expected,'0.5s');
  const index={profile:{engine:'three.js',markers:[],checks:[]},entries:[{path:'index.html',kind:'Code',bytes:10}]};
  for(const t of revisedTasks(items,next)){
    assert.equal(t.scope,items[t.slot].scope);
    const spec=stepSpec(patched,t,[],'/game',index,'',[]);
    assert.match(spec.prompt,/0\.5/);
    assert.doesNotMatch(spec.prompt,/0\.8/);
  }
  assert.match(plan.reply,/0\.8/);
  assert.throws(()=>previewEdit(plan,items,run,[],{...edit,mechanicFrom:'not present'}),/phrase/);
});

test('an approval carries new inputs and explicit exclusions to implementation and QA',()=>{
  const items=[task(0,'interface'),task(1,'review',[1])];
  const edit={roles:['interface'],start:true,revise:'Remove the minimap.',exclude:['minimap'],inputs:['StudioInputs/new.md']};
  const {next}=previewEdit(plan,items,{links:{}},[],edit);
  const approved=specialistPlan(plan,next,'three.js');
  assert.deepEqual(approved.spec.inputs,['StudioInputs/old.md','StudioInputs/new.md']);
  assert.match(amendmentChecks(next),/Excluded.*minimap/s);
  assert.throws(()=>previewEdit(plan,items,run,[],{...edit,inputs:Array.from({length:13},(_,i)=>i+'.md')}),/attachment limit/);
});

test('first playable is opt-in for full games and both the assignment and control checks precede art',()=>{
  assert.equal(roomEligible(true,'Unity',true),true);
  assert.equal(roomEligible(false,'Unity',true),false);
  assert.equal(roomEligible(true,'Unreal',false),false);
  assert.equal(roomEligible(true,'Roblox',true),false);
  const shader=[task(1,'shaders')];
  assert.equal(roomSteps(shader,{}),shader);
  assert.equal(roomSteps(team,undefined),team);
  assert.equal(roomSteps(team,{approved:'creator'}),team);
  const items=roomSteps(team,{});
  const held=roomSchedule(items);
  assert.deepEqual(items.slice(0,2).map(t=>t.role),['code','review']);
  assert.deepEqual(items[0].scope,'game/102');
  assert.deepEqual(items[5].dependsOn,[3,4,5]);
  const done={status:'review',spec:{role:'code'},reply:'Done.'};
  assert.equal(readyStep(items,[],[],true,0,'three.js',held),0);
  assert.equal(readyStep(items,[done],[],true,0,'three.js',held),1);
  assert.equal(readyStep(items,[done,done],[],true,0,'three.js',held),-1);
  assert.equal(playBeats(roomPlan(plan).reply).length,2);
  assert.equal(roomReview({...done,reply:'PASS: Good.'},{kind:'Browser',path:'index.html'}).automatic,false);
  assert.equal(roomReview({...done,reply:'FAIL: No player control.'},{kind:'Browser',path:'index.html'}).failed,true);
});

test('the scheduler saves unmatched edits, stages approval changes, and holds first-room production across restarts',()=>{
  const ui=new URL('../ui/',import.meta.url);
  const {buildSync}=createRequire(new URL('package.json',ui))('esbuild');
  const root=fileURLToPath(ui);
  const source=String.raw`
    import assert from 'node:assert/strict';
    import {renderToStaticMarkup} from 'react-dom/server';
    import {useBuilds} from './src/useBuilds';
    const data=new Map();
    globalThis.localStorage={getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
    const project={id:12,name:'Test',path:'/game'};
    const index={profile:{engine:'three.js',markers:[],checks:[]},entries:[{path:'index.html',bytes:20}]};
    const plan={id:42,started:12,status:'running',spec:{project_id:12,role:'orchestrator',engine:'three.js',
      agent:'fake',goal:'Build',prompt:'Draft for review.',model:null},reply:'',approvals:[]};
    const rows=[plan],sent=[];
    const board={rows,running:[],refresh:async()=>rows,launch:async spec=>{sent.push(spec);throw Error('fixture stop')}};
    const agents=[{id:'fake',name:'Demo',installed:true,auth:'signed in'}];
    globalThis.window={__TAURI__:{core:{invoke:async (cmd,args)=>{
      if(cmd==='inspect_game')return index;
      if(cmd==='team_preflight')return {pointers:[],missing:[],conflicts:[],reserved:[]};
      if(cmd==='save_build_state')return args.expected+1;
      if(cmd==='latest_build')return {kind:'Browser',path:'index.html'};
      if(cmd==='launch_latest'){assert.equal(args.expected,'index.html');return}
      throw Error(cmd);
    }}}};
    let team;
    function Team(){team=useBuilds(project,board,index,agents,{current:{}});return null;}
    const open=()=>renderToStaticMarkup(<Team/>);
    const settle=async()=>{for(let i=0;team.get(plan).active&&i<80;i++)await new Promise(r=>setTimeout(r,25));assert.equal(team.get(plan).active,false)};
    (async()=>{
      open();
      team.begin(plan,{planOnly:true,ui:false,staff:{automatic:false,roles:[]}});
      await team.amendPlan(plan,['audio'],'Keep the chime.');
      await team.amendPlan(plan,['audio'],'Use a triangle.');
      plan.reply=JSON.stringify({tasks:[
        {role:'audio',goal:'Add the first cue.',scope:'a.ts'},
        {role:'audio',goal:'Add the second cue.',scope:'b.ts'},
        {role:'code',goal:'Integrate cues.',scope:'index.html',dependsOn:[1,2]},
      ]});
      plan.status='review';await settle();open();
      const pending=team.get(plan).editInbox;
      assert.equal(pending.length,2);assert.equal(sent.length,0);
      await team.resolveEdit(plan,pending[0],[1]);
      await assert.rejects(team.resolveEdit(plan,pending[0],[0]),/already/);
      await team.resolveEdit(plan,pending[1]);open();
      const run=team.get(plan);
      assert.deepEqual(run.editInbox,[]);assert.deepEqual(run.revisions,{1:'Keep the chime.'});
      const edit={version:run.editVersion,roles:['audio'],slots:[0],revise:'No minimap.',exclude:['minimap'],start:true,inputs:['StudioInputs/map.md']};
      const preview=team.previewAmendment(plan,edit);
      await assert.rejects(team.confirmRevision(plan,edit,'stale'),/changed/);
      assert.equal(sent.length,0);
      await team.confirmRevision(plan,edit,preview.expected);
      await settle();
      assert.equal(sent.length,1,team.get(plan).issue);
      assert.match(sent[0].prompt,/Excluded.*minimap/s);
      assert.deepEqual(sent[0].inputs,edit.inputs);

      data.clear();sent.length=0;rows.splice(1);
      plan.started=20;plan.reply='';plan.status='running';
      open();
      team.begin(plan,{linked:true,planOnly:true,staff:{automatic:false,roles:[]},ui:false,post:false});
      const early={roles:['interface'],start:true,exclude:['minimap'],revise:'Remove the minimap.',version:0,inputs:['StudioInputs/notes.md']};
      const staged=team.previewAmendment(plan,early);
      await team.confirmRevision(plan,early,staged.expected);
      assert.equal(sent.length,0);
      plan.reply=JSON.stringify({tasks:[
        {role:'interface',goal:'Connect the HUD.',scope:'hud.ts'},
        {role:'code',goal:'Integrate the game.',scope:'index.html',dependsOn:[1]},
      ]});
      plan.status='review';await settle();
      assert.equal(sent[0]?.role,'interface',team.get(plan).issue);
      assert.match(sent[0].prompt,/Remove the minimap/);
      assert.match(sent[0].prompt,/Excluded.*minimap/s);
      assert.deepEqual(sent[0].inputs,early.inputs);

      data.clear();sent.length=0;rows.splice(1);
      plan.started=24;
      plan.reply=JSON.stringify({slice:{moment:'Bounce low or risk the high route.'},tasks:[
        {role:'concept',goal:'Plan the views.',scope:'Art'},
        {role:'code',goal:'Integrate the game.',scope:'index.html',dependsOn:[1]},
      ]});
      board.launch=async spec=>{
        sent.push(spec);
        if(sent.length>2)throw Error('Stop at first production task');
        const child={id:42+sent.length,spec,started:25,status:'review',approvals:[],
          reply:spec.role==='review'?'UNTESTED: No verified capture.':'Playable index.html.'};
        rows.push(child);
        return child;
      };
      open();
      team.begin(plan,{linked:true,firstPlayable:{},staff:{automatic:false,roles:[]},ui:false,post:false});
      await settle();
      assert.deepEqual(sent.map(s=>s.role),['code','review'],team.get(plan).issue);
      assert.equal(sent[1].qa.beats.length,4);
      assert.equal(sent[1].qa.target,'index.html');
      assert.ok(team.get(plan).firstPlayable.reviewId);
      open();
      await assert.rejects(team.decideRoom(plan,44,'playtest'),/Verify/);
      await assert.rejects(team.decideRoom(plan,44,'creator'),/Verify/);
      assert.equal(sent.length,2);
      await team.decideRoom(plan,44,'play');
      await team.decideRoom(plan,44,'creator');
      await settle();
      assert.deepEqual(sent.map(s=>s.role),['code','review','concept'],team.get(plan).issue);
    })().catch(error=>{console.error(error);process.exitCode=1});
  `;
  const {outputFiles}=buildSync({stdin:{contents:source,resolveDir:root,loader:'jsx'},nodePaths:[fileURLToPath(new URL('node_modules/',ui))],
    platform:'node',format:'cjs',bundle:true,jsx:'automatic',write:false,loader:{'.css':'empty'}});
  execFileSync(process.execPath,['-'],{input:outputFiles[0].contents,windowsHide:true});
});
