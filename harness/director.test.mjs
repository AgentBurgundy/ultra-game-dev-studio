// node --experimental-strip-types --test harness/director.test.mjs
import './director-tools.mjs';
import './custom-agents.test.mjs';
import './custom-planning.test.mjs';
import './collab-board.test.mjs';
import './collab-aws.test.mjs';
import './collab-machines.test.mjs';
import './collab-planner.test.mjs';
import './collab-run.test.mjs';
import './collab-direction.test.mjs';
import './art-tools.mjs';
import './director-amendments.test.mjs';
import './game-settings-web.mjs';
import './game-settings-unreal.mjs';
import './player-delivery.test.mjs';
import './game-settings-unity.mjs';
import './art-trials.mjs';
import './team-handoff.test.mjs';
import './first-hour-cases.mjs';
import './worker-accounts.test.mjs';
import './qa-evidence.test.mjs';
import './project-context.test.mjs';
import './playtest-lab.test.mjs';
import './routing-policy-cases.mjs';
import './event-studio-cases.mjs';
import './director-handoff.test.mjs';
import './game-landmarks.test.mjs';
import './specialist-handoffs.test.mjs';
import './qa-baseline.test.mjs';
import './play-direction.test.mjs';
import './director-recovery.mjs';
import './quick-find-cases.mjs';
import './markdown-cases.mjs';
import './unity-recovery-cases.mjs';
import './voice-cases.mjs';
import './crew-cases.mjs';
import './engine-cases.mjs';
import './revision-commands.mjs';
import './revision-context.mjs';
import './blocked-reports.mjs';
import './idea-chat.mjs';
import './idea-storage.mjs';
import './motion-cases.mjs';
import './starter-draft.test.mjs';
import './starter-director.test.mjs';
import './starter-build.test.mjs';
import './piece-cases.mjs';
import './trial-cases.mjs';
import './world-cases.mjs';
import './quality-cases.mjs';
import './no-prose-cases.mjs';
import './cinematic-cases.mjs';
import './planning-cases.mjs';
import './iteration-cases.mjs';
import './studio-smoke.mjs';
import './mobile-cases.mjs';
import './attachment-cases.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {conversation,direction,excerpt,getDetails,parseReply,planBrief,saveDetails,intent,cleanAdvice,reuseCurrentBuild,canDelegate,resumeToken,artDecision} from '../ui/src/design.ts';
import {compileBrief,parsePlan,roleOf,suggest} from '../ui/src/specialists.ts';
import {staffFor,staffingOrder,validModel} from '../ui/src/staffing.ts';
import {jobLabel,stepName,interruptedWork,resumeWork} from '../ui/src/workflow.ts';
import {proceduralClues} from '../ui/src/characterEvidence.ts';
import {existingWork} from '../ui/src/iteration.ts';

test('Resume carries the latest note and only files from the same writable assignment',()=>{
  const step={role:'animation',scope:'Art/Clips',goal:'Finish the walk cycle'};
  const task={id:8,status:'interrupted',spec:{...step},reply:'Earlier progress '.repeat(1600)+'Inspect the left foot.'};
  assert.ok(interruptedWork(task,step));
  for(const other of [{scope:'Art/Clips2'},{goal:'New animation'},{role:'review'}])
    assert.ok(!interruptedWork(task,{...step,...other}));
  for(const other of [{tree:'another checkout'},{status:'cancelled'},{status:'review'},{status:'failed',activity:'Permission denied'}])
    assert.ok(!interruptedWork({...task,...other},step));
  const brief=resumeWork(task,{entries:[{path:'Art/Clips/Walk.glb',bytes:48},{path:'Art/Clips2/Run.glb',bytes:99}]});
  assert.ok(brief.includes('Walk.glb')&&!brief.includes('Run.glb')&&brief.includes('Inspect the left foot.')&&brief.length<2000);
});

test('Director proposes only valid editable values and keeps a readable answer',()=>{
  const reply=parseReply('Try the ferry.\n<<<DETAILS>>>{"genre":"Co-op","loop":"Ride","notes":false,"script":"bad","art":3}');
  assert.deepEqual(reply,{who:'director',text:'Try the ferry.',suggestions:{genre:'Co-op',loop:'Ride'}});
  assert.equal(parseReply('Try it.<<<DETA').text,'Try it.');
  assert.equal(parseReply('Try it.<<<DETAILS>>>{nonsense}').text,'Try it.');
  assert.equal(parseReply('Show me a level').text,'Show me a level');
});

test('details are scoped to a project, preserve older briefs and reach both chat and planning',()=>{
  const data=new Map([['direction-1','Keep the beach.']]);
  const storage={getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value)};
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:storage});
  const draft={...getDetails(1),title:'Last Ferry',art:'Neon waves'};
  saveDetails(1,draft);
  assert.equal(getDetails(2).title,undefined);
  const brief=direction(getDetails(1));
  const chat=conversation('What happens next?',draft,'Roblox',[],'Test');
  const plan=compileBrief('orchestrator','Roblox',{markers:[],engine:'Roblox',checks:[]},brief,'First slice','');
  for(const value of ['Keep the beach.','Neon waves','Last Ferry','Roblox']){
    assert.ok(chat.includes(value));assert.ok(plan.includes(value));
  }
  assert.ok(chat.includes('What happens next?'));
  assert.ok(!chat.includes('Return the requested JSON only'));
  assert.equal(parsePlan(plan).length,1,'the planning schema is valid JSON');
});

test('a long conversation keeps both the pitch and the latest decision within the task limit',()=>{
  const history=[{who:'you',text:'Start at night'},{who:'director',text:'a'.repeat(9000)},{who:'you',text:'Go co-op'}];
  const brief=planBrief(history,'Go co-op');
  assert.ok(brief.includes('Start at night')&&brief.endsWith('Go co-op'));
  assert.equal(excerpt(history,3500).length,3500);
  assert.ok(brief.length<5000);
});

test('branding tasks get a dedicated folder even when a plan proposes broader scope',()=>{
  const task={role:'branding',goal:'Create a cover',scope:'src',dependsOn:[]};
  assert.equal(parsePlan(JSON.stringify({tasks:[task]}))[0].scope,'Branding');
  assert.equal(suggest('Create cover art'),'branding');
  assert.match(roleOf('branding').rule,/Branding\/cover\.png/);
  assert.match(roleOf('branding').rule,/Branding\/icon\.png/);
});

test('independent plan steps may run together and dependencies must refer backwards',()=>{
  const a={role:'code',goal:'Jump',scope:'src/game',dependsOn:[]};
  const b={role:'interface',goal:'Show height',scope:'src/ui',dependsOn:[]};
  const c={role:'review',goal:'Test both',scope:'',dependsOn:[1,2]};
  const parse=tasks=>parsePlan(JSON.stringify({tasks}));
  assert.deepEqual(parse([a,b,c]),[a,b,c]);
  assert.equal(parse([a,c]).length,0);
  assert.equal(parse([a,{...b,role:'bogus'},c]).length,0);
  assert.equal(parse([{...a,dependsOn:[2]},b]).length,0);
});

import {concise,schedule,readyStep,findLinks,productionAssets,queueCommand,stepSpec,testContext,entryPoints,taskTitle,taskSummary,artDirection} from '../ui/src/workflow.ts';

test('task labels preserve punctuation, filenames and line breaks on older WebKit',()=>{
  assert.equal(concise('**Build** game.js first. Then test.'),'Build game.js first.');
  assert.equal(concise('Ready?!  Next step.'),'Ready?!');
  assert.equal(concise('Add a dash\r\nAdd a wall run'),'Add a dash');
  assert.equal(concise('Ready? Check again.'),'Ready?');
  assert.equal(concise(''), '');
});

const example={id:42,status:'review',spec:{goal:'Plan the first playable prototype. '+('extra chat '.repeat(500)),project_id:3,agent:'codex',model:null,engine:'three.js',role:'orchestrator',prompt:'Assignment\nNeon rain'},
  reply:'Inspecting… '+JSON.stringify({tasks:[{role:'code',scope:'src/game',goal:'Create movement.'},{role:'world',scope:'src/world',goal:'Wire up districts.',dependsOn:[1]},{role:'review',scope:'',goal:'Test route.',dependsOn:[]}]})};
const index={profile:{engine:'three.js',markers:[],checks:[]},entries:[{kind:'Web',bytes:345,path:'src/game/index.html'},{kind:'Script',bytes:90,path:'src/world/main.mjs'}]};

test('only current explicit requests start the team',()=>{
  for(const s of ['fill out the rest of the game details and build a POC','Build it','Make me a game','Could you build a playable prototype?','Let’s implement this','Create concept art for the runner'])assert.equal(intent(s),'build',s);
  for(const s of ['How would we build it?','Help me expand this idea','What should I build?','Please don’t build it yet','Can we build a POC?','Do not implement it','Give me ideas for a game','Describe a prototype'])assert.equal(intent(s),'chat',s);
  assert.equal(intent('Just plan a prototype, no code'),'plan');
  assert.equal(intent('Continue the build'),'resume');
  assert.equal(intent('Playtest the game'),'test');
  assert.equal(intent('Run the game'),'chat');
  assert.equal(cleanAdvice('Ready. **Select Plan prototype** to review this slice. Next.'),'Ready.  Next.');
  assert.ok(!conversation('go',{},'Auto',[]).includes('Plan prototype'));
  assert.ok(taskTitle(example).length<40);
});
test('ordinary requests to put an existing team to work continue the same milestone',()=>{
  for(const msg of [
    "i improved your abilities, let's get thios game built get the agents we need going",
    "Let's get this game built", 'Get the agents we need going', 'Spin up the team',
    'Get our agents back to work.', 'Keep going!', 'Pick up where you left off',
    'Please get this playable', 'go ahead.', 'Continue', 'Could you start the agents?',
    'I love this, let’s build it!', 'build it', "Let's build the game", "let's go"
  ]){
    const mode=intent(msg);
    assert.ok(mode==='resume'||mode==='build'&&reuseCurrentBuild(msg),msg+' routed to '+mode);
  }
  for(const msg of ['Start building a new game from scratch','Build a new 3D game','Build a shop','Start a new project']){
    assert.equal(intent(msg),'build',msg);
    assert.equal(reuseCurrentBuild(msg),false,msg);
  }
});
test('discussion never delegates or implies concept approval',()=>{
  for(const msg of [
    "I said let's get the agents going", 'Can we start the team?', 'Should we continue?',
    'How do I get the team going?', 'Don’t spin up the team yet.', 'If you start the agents, what happens?',
    'Example: "get the agents going"', 'Please tell me about the team', 'Please summarize the build',
    'Which artists are still working?', 'What if we build the game?', 'Please list the agents we need'
  ]){
    assert.equal(intent(msg),'chat',msg);
    assert.equal(canDelegate(msg),false,msg);
  }
  assert.equal(artDecision('get the team going'),false);
  assert.equal(artDecision('I approve the concept and continue'),true);
  assert.equal(artDecision('approve & continue'),true);
  assert.equal(artDecision("don't approve the concept"),false);
  assert.equal(canDelegate('Please lead the team through the rest of production.'),true);
  assert.match(conversation('go',{},'Auto',[],undefined,42),/<<<RESUME_BUILD_42>>>/);
  assert.ok(!conversation('go',{},'Auto',[]).includes('RESUME_BUILD_'));
  for(let len=1;len<=resumeToken(42).length;len++)assert.equal(parseReply(resumeToken(42).slice(0,len)).text,'');
});
test('3D concept, model, integration and QA with concrete file evidence',()=>{
  const assets=productionAssets('build a POC','3D',index);
  const items=schedule(example,true,assets);
  assert.deepEqual(items.map(t=>t.role),['concept','model-3d','code','world','interface','post-process','code','review']);
  assert.deepEqual(items[3].dependsOn,[1,3]);
  assert.deepEqual(items[7].dependsOn,[1,2,3,4,5,6,7]);
  const children=items.map(()=>undefined);
  assert.equal(readyStep(items,children,[]),0);
  children[0]={status:'failed'};
  assert.equal(readyStep(items,children,[]),-1);
  children[0]={status:'review',reply:'BLOCKED: no image tool'};
  assert.equal(readyStep(items,children,[]),-1);
  children[0]={status:'review',reply:'Ready'};
  assert.equal(readyStep(items,children,[]),1);
  assert.equal(readyStep(items,children,[{status:'running',spec:{role:'code'}}]),-1);
  const previous={id:43,status:'review',spec:{...example.spec,...items[2]},reply:'Movement ready'};
  assert.deepEqual(findLinks(example,items,[previous],{}),{2:43});
  assert.deepEqual(entryPoints(index),['src/game/index.html']);
  assert.throws(()=>testContext('D:/Game',{...index,entries:[]},[previous]),/QA is waiting/);
  assert.throws(()=>testContext('D:/Game',index,[{...previous,spec:{role:'world',scope:'missing'}}]),/missing/);
  const qa=stepSpec(example,items[7],[previous],'D:/Game',index,'',['Art/References/hero.png']);
  for(const t of ['src/game/index.html','D:/Game','Movement ready','Playtests/Captures','Art/References/hero.png'])assert.ok(qa.prompt.includes(t));
  assert.equal(qa.goal,'Test route.');
  assert.ok(!qa.goal.includes('Movement ready'));
});
test('2D references in 3D are distinct from a developer request for sprites',()=>{
  assert.deepEqual(productionAssets('Build a game from a 2D reference sheet','third-person 3D',index),['model-3d']);
  assert.deepEqual(productionAssets('Build a 2D platform game','',index),['textures']);
  assert.deepEqual(productionAssets('Build a 3D game with sprite effects','',index),['model-3d','textures']);
  assert.deepEqual(productionAssets('Build a 3D game without pixel art','',index),['model-3d']);
  assert.deepEqual(productionAssets('build a game','',{...index,profile:{engine:'Auto'}}),[]);
  assert.deepEqual(productionAssets('Build a game','3D',{...index,entries:[{kind:'GLB'}]}),[]);
});
test('existing Neon Ronin links survive removal of the extra artist and duplicate integration',()=>{
  const tasks=[
    {role:'concept',goal:'Create references',scope:'src/game/art'},
    {role:'code',goal:'Build the district',scope:'src/game/district',dependsOn:[1]},
    {role:'model-3d',goal:'Model the hero',scope:'src/game/models',dependsOn:[1]},
    {role:'code',goal:'Wire the playable district',scope:'src/game',dependsOn:[2,3]},
    {role:'review',goal:'Playtest',scope:'',dependsOn:[4]}
  ];
  const job={...example,reply:JSON.stringify({tasks}),spec:{...example.spec,prompt:'Game direction — 3D\nEarlier discussion\n2D concept\nCurrent developer request\nbuild the game\nStart with a 2D concept sheet.'}};
  const old=['model-3d','textures'];
  const items=schedule(job,true,old);
  assert.deepEqual(items.map(t=>t.slot),[0,2,3,101,103,4,6]);
  assert.deepEqual(items.map(t=>t.role),['concept','code','model-3d','interface','post-process','code','review']);
  assert.deepEqual(items[5].dependsOn,[1,2,3,4,5]);
  assert.deepEqual(items[6].dependsOn,[1,2,3,4,5,6]);
  const edited=schedule(job,true,old,{revision:1,skipped:[2]});
  assert.equal(edited[0].scope,'Art/References/plan-42/revision-1');
  assert.deepEqual(edited.map(t=>t.slot),[0,3,101,103,4,6]);
  assert.deepEqual(edited[4].dependsOn,[1,2,3,4]);
  assert.ok(schedule(job,true,old,{allowSprites:true}).some(t=>t.role==='textures'));
  const delivered=schedule(job,true,old,{deliveredSprites:[1]});
  assert.equal(delivered[1].role,'textures');
  assert.ok(delivered.at(-2).dependsOn.includes(2));
  tasks[1].role='textures';tasks[2].dependsOn=[2];
  const proposed=schedule({...job,reply:JSON.stringify({tasks})},true,['model-3d']);
  assert.deepEqual(proposed.map(t=>t.role),['concept','model-3d','interface','post-process','code','review']);
  assert.deepEqual(proposed[1].dependsOn,[1]);
});
test('independent assignments fill four slots but never race a shared folder or start QA early',()=>{
  const items=schedule(example,true,['model-3d']);
  const children=items.map(()=>undefined);
  children[0]={status:'review',reply:'Approved art'};
  const running=[];
  for(const slot of [1,2]){
    assert.equal(readyStep(items,children,running),slot);
    children[slot]={status:'running',spec:items[slot]};running.push(children[slot]);
  }
  // src/game also reserves its UI and post-processing subfolders.
  assert.equal(readyStep(items,children,running),-1);
  children[2].status='review';children[2].reply='Ready';
  assert.equal(readyStep(items,children,running),3);
  assert.equal(readyStep(items,children,[...running,...Array(3).fill(children[1])]),-1);
  const writer=scope=>({status:'starting',spec:{role:'code',scope}});
  assert.equal(readyStep([{role:'code',scope:'src/game/ui',dependsOn:[]}],[],[writer('SRC\\Game,docs')]),-1);
  assert.equal(readyStep([{role:'code',scope:'src/game/ui',dependsOn:[]}],[],[writer('src/game/ui-icons')]),0);
  assert.equal(readyStep([{role:'review',scope:'',dependsOn:[]}],[],[writer('unrelated')]),-1);
});
test('HUD art is optional and never a character sheet. Post-processing and UI run before integration exactly once',()=>{
  assert.deepEqual(artDirection('Build a 3D game with pixel art HUD','', 'three.js'),{format:'3d',sprites:false,pixelHud:true});
  const items=schedule(example,true,['model-3d'],{pixelHud:true});
  const hud=items.findIndex(t=>t.role==='textures');
  assert.match(items[hud].scope,/Art\/UI/);
  assert.ok(items.find(t=>t.role==='interface').dependsOn.includes(hud+1));
  assert.equal(suggest('adjust bloom and tone mapping'),'post-process');
  assert.equal(suggest('improve particles'),'shaders');
  const tasks=[{role:'interface',goal:'Make menus',scope:'UI'},{role:'post-process',goal:'Color grade',scope:'fx'},{role:'code',goal:'Wire everything',scope:'src'}];
  const supplied=schedule({...example,reply:JSON.stringify({tasks})},true,['model-3d']);
  for(const role of ['interface','post-process','code'])assert.equal(supplied.filter(t=>t.role===role).length,1);
  const flat=schedule({...example,spec:{...example.spec,engine:'Auto',prompt:'Current developer request\nBuild a 2D game'}},true,['textures']);
  assert.ok(!flat.some(t=>t.role==='post-process'));
  assert.ok(flat.some(t=>t.role==='interface'));
});
test('queue labels use the Director explanation and keep paths and technical details in the full brief',()=>{
  const t={role:'code',goal:'Create src/game/input.mjs and define keyboard handlers.',scope:'src',summary:'Make the runner jump when you press Space.'};
  assert.equal(taskSummary(parsePlan(JSON.stringify({tasks:[t]}))[0]),t.summary);
  assert.doesNotMatch(taskSummary({...t,summary:'Open src/game/input.mjs.'}),/src\//);
  assert.ok(taskSummary({...t,summary:'long '.repeat(250)}).length<112);
});
test('only direct queue instructions can stop specialists',()=>{
  assert.deepEqual(queueCommand('Please stop the Pixel artist.'),{role:'textures'});
  for(const text of ['please stop the character artist?','Can you please cancel the 3D character artist?','Stop the character modeler now','cancel the new player model']){
    assert.deepEqual(queueCommand(text),{role:'character-3d'});
  }
  assert.deepEqual(queueCommand('cancel job #78'),{job:78});
  assert.deepEqual(queueCommand('remove task 9'),{step:9});
  assert.equal(queueCommand('yeah do that please'),undefined);
  assert.equal(queueCommand('could you explain why we should stop the character artist?'),undefined);
  assert.equal(queueCommand('stop the character artist if we already have a model'),undefined);
  assert.deepEqual(queueCommand('Can you remove step 4?'),{step:4});
  assert.deepEqual(queueCommand('stop the team'),{team:true});
  for(const q of ['Why a pixel artist if it’s 3D?','Do not stop the team','Tell me how to remove step 4','stop the gameplay when health runs out'])assert.equal(queueCommand(q),undefined);
});
test('existing game follow-ups reuse actors unless the developer asks to replace them',()=>{
  const conversation=[{who:'you',text:'Improve the animation blending and toon shading.'},
    {who:'director',text:'Create a new hero model.'},{who:'you',text:'yes agreed'}];
  for(const text of ['build it','build it lets go',"build it lets go'","Build it, let's go!"]){
    const work=existingWork(text,conversation);
    assert.equal(work.request,conversation[0].text,text);
    assert.equal(work.iteration,'polish');
    assert.ok(work.reuseActors);
  }
  assert.ok(existingWork('Update the animator. Keep the existing hero mesh.',[]).reuseActors);
  assert.ok(!existingWork('Create a new player model',[]).reuseActors);
  assert.ok(!existingWork('Build a new game from scratch',[]).reuseActors);
  assert.ok(existingWork('Build it',[{who:'you',text:'Create a new hero'},{who:'director',text:'Done',planId:1}]).reuseActors);
});
test('art-only work never starts a playtest and missing QA is added to game work',()=>{
  const solo=role=>({...example,reply:JSON.stringify({tasks:[{role,scope:'src',goal:'Make the hero'}]})});
  assert.deepEqual(schedule(solo('model-3d'),false).map(t=>t.role),['concept','model-3d']);
  assert.deepEqual(schedule(solo('textures'),false).map(t=>t.role),['concept','textures']);
  assert.deepEqual(schedule(solo('code'),false).map(t=>t.role),['code','review']);
  assert.deepEqual(schedule({...example,reply:'{"tasks":['},false),[]);
});

const order='can we set these up and get all the agents working simultaneously';
const savedPlan={
  ...example,spec:{...example.spec,prompt:'Assignment\nThird-person 3D robot ninja with wall running.\nCurrent developer request\nBuild the game'},
  reply:JSON.stringify({tasks:[
    {role:'concept',goal:'Make design sheets',scope:'art'},
    {role:'code',goal:'Implement the rooftop encounter.',scope:'src/game/district',dependsOn:[1]},
    {role:'model-3d',goal:'Build a drone and guardian. Preserve the existing animated player.',scope:'src/game/models',dependsOn:[1]},
    {role:'code',goal:'Wire the playable level',scope:'src/game',dependsOn:[2,3]},
    {role:'review',goal:'Test the route',scope:'',dependsOn:[4]}
  ]})
};
test('staffing orders include affirmative collective requests and exclude questions and hypotheticals',()=>{
  for(const msg of [order,'Can we get all the agents going?','Please start the rigger and animator','Spin up a technical artist','Get everyone working in parallel']){
    assert.equal(intent(msg),'resume',msg);
  }
  assert.deepEqual(staffingOrder(order),{roles:[],parallel:true,full:true});
  for(const msg of ["looks like you didn't spin up riggers or anything",'Which animators are working?','Can we discuss adding a rigger?','Do not run all agents in parallel','Can we run all the agents simultaneously later?', 'What is the director doing?', 'Show me the full team','Can we set these up and get all agents going if the budget allows?']){
    assert.equal(staffingOrder(msg),undefined,msg);
    assert.equal(intent(msg),'chat',msg);
  }
});
test('existing game expands in place with a real player, rig, clips, runtime, one integration and QA',()=>{
  const staff=staffFor(undefined,order);
  const opts={staff,deliveredSprites:[1]};
  const queue=schedule(savedPlan,true,['model-3d','textures'],opts);
  const find=role=>queue.find(t=>t.role===role);
  const needs=(role,input)=>assert.ok(find(role).dependsOn.includes(queue.indexOf(find(input))+1),role+' needs '+input);
  assert.equal(new Set(queue.map(t=>t.slot)).size,queue.length);
  assert.deepEqual(queue.filter(t=>t.slot<100).map(t=>t.slot),[0,1,2,3,4,6]);
  assert.deepEqual(schedule(savedPlan,true,['model-3d','textures'],{...opts,staff:staffFor(staff,order)}),queue);
  for(const role of ['character-3d','environment-3d','materials','world','audio','shaders','rigging','animation','technical-art','interface','post-process']){
    assert.equal(queue.filter(t=>t.role===role).length,1,role);
    assert.equal(roleOf(role).id,role);
    needs(role,'concept');
  }
  needs('rigging','model-3d');needs('rigging','character-3d');needs('animation','rigging');
  needs('technical-art','materials');needs('technical-art','animation');
  assert.equal(stepName(queue.at(-2)),'Integration engineer');
  assert.equal(queue.at(-1).role,'review');
  for(const [i,item] of queue.entries()){
    assert.ok(item.dependsOn.every(n=>n>0&&n<=i));
    if(i<queue.length-2)assert.ok(queue.at(-2).dependsOn.includes(i+1));
  }
  const children=queue.map(t=>t.slot<=3?{status:'review',reply:'Finished',spec:t}:undefined);
  const running=[];
  for(let i=0;i<8;i++){
    const idx=readyStep(queue,children,running,true);
    assert.ok(idx>=0,'free parallel slot '+i);
    assert.ok(!['rigging','animation','technical-art','review','code'].includes(queue[idx].role));
    children[idx]={status:'running',spec:queue[idx]};running.push(children[idx]);
  }
  assert.equal(readyStep(queue,children,running,true),-1);
  assert.equal(queue.filter(t=>t.integration).length,1);
  assert.equal(queue.filter(t=>t.role==='textures').length,1);
  assert.ok(schedule(savedPlan,true,['model-3d'],{staff:staffFor(undefined,'build it')}).some(t=>t.role==='rigging'));
  const withoutRig=schedule(savedPlan,true,['model-3d'],{staff,skipped:[113]});
  assert.ok(!withoutRig.some(t=>['rigging','animation','technical-art'].includes(t.role)));
});
test('no accidental 3D hires for 2D or static games, no duplicate specialist from a planner',()=>{
  const staff=staffFor(undefined,order);
  const simple=prompt=>({...example,spec:{...example.spec,prompt:'Assignment\nCurrent developer request\n'+prompt}});
  const flat=schedule(simple('Build a 2D game with a ninja'),true,['textures'],{staff});
  assert.ok(!flat.some(t=>['rigging','materials','character-3d','animation','technical-art'].includes(t.role)));
  const puzzle=schedule(simple('Build a 3D block puzzle game'),true,['model-3d'],{staff:staffFor(undefined,'')});
  assert.ok(!puzzle.some(t=>t.role==='rigging'));
  const {tasks}=JSON.parse(savedPlan.reply);
  tasks.splice(3,0,{role:'animation',scope:'motions',goal:'Animate hero'},{role:'character-3d',scope:'hero',goal:'Model hero'},{role:'rigging',scope:'rig',goal:'Rig hero'});
  const queued=schedule({...savedPlan,reply:JSON.stringify({tasks})},true,['model-3d'],{staff});
  for(const role of ['animation','character-3d','rigging'])assert.equal(queued.filter(t=>t.role===role).length,1);
  assert.ok(queued.findIndex(t=>t.role==='animation')>queued.findIndex(t=>t.role==='rigging'));
  assert.deepEqual(queueCommand('Stop the rigger'),{role:'rigging'});
  assert.deepEqual(queueCommand('Remove the animator'),{role:'animation'});
});
test('a real animated GLB loads, empty or out-of-range handoffs cannot pass the gate',async()=>{
  const {GLTFLoader}=await import('../ui/node_modules/three/examples/jsm/loaders/GLTFLoader.js');
  const {AnimationMixer}=await import('../ui/node_modules/three/build/three.module.js');
  const {rigExample}=await import('./rig-fixture.mjs');
  const {bin,doc,glb}=rigExample();
  assert.equal(validModel(glb(doc,null),'character-3d'),false);
  assert.equal(validModel(glb(doc),'character-3d'),true);
  assert.equal(validModel(glb(doc),'rigging'),false);
  doc.nodes[0].skin=0;
  doc.skins=[{joints:[1]}];
  assert.equal(validModel(glb(doc),'rigging'),true);
  assert.equal(validModel(glb(doc),'animation'),false);
  doc.animations=[{name:'Twist',samplers:[{input:3,output:4}],channels:[{sampler:0,target:{node:0,path:'rotation'}}]}];
  assert.equal(validModel(glb(doc),'animation'),false);
  doc.animations[0].channels[0].target.node=1;
  assert.equal(validModel(glb(doc),'animation'),true);
  const {scene,animations}=await new GLTFLoader().parseAsync(glb(doc),'');
  const mixer=new AnimationMixer(scene);
  mixer.clipAction(animations[0]).play();
  mixer.update(.5);
  assert.ok(scene.getObjectByName('hip').quaternion.z>0.6);
  doc.bufferViews[4].byteLength=4;
  assert.equal(validModel(glb(doc),'animation'),false);
  doc.bufferViews[0].byteOffset=bin.length;
  assert.equal(validModel(glb(doc),'character-3d'),false);
  assert.equal(validModel(new ArrayBuffer(8),'rigging'),false);
  assert.match(proceduralClues('const hero=group(scene); new T.BoxGeometry(); box(body,1); legs[0].rotation.x=stride'),/rotates body parts/);
  assert.equal(proceduralClues('new T.BoxGeometry(); placeBuilding()'),'');
});
test('terminal reports do not masquerade as human review requests',()=>{
  const job={status:'review',spec:{role:'model-3d'},reply:'Model generated.'};
  assert.equal(jobLabel(job),'Complete');
  assert.equal(jobLabel({...job,reply:'BLOCKED: missing file'}),'Blocked');
  assert.equal(jobLabel({...job,tree:'staging'}),'Review patch');
  assert.equal(jobLabel({...job,approvals:[{}]}),'Approval needed');
  assert.equal(jobLabel({...job,spec:{role:'concept'}},true),'Review art');
  assert.equal(jobLabel({...job,spec:{role:'review'},reply:'UNTESTED: no browser'}),'Untested');
});

test('project folders follow the native platform and preserve Unix path case',async()=>{
  const previous=globalThis.window;
  try {
    for(const os of ['linux','macos','windows']){
      globalThis.window={__STUDIO_OS__:os};
      const {absoluteFolder,folderExample,folderKey}=await import('../ui/src/platform.ts?host='+os);
      assert.equal(absoluteFolder(folderExample),true);
      assert.equal(absoluteFolder('Projects/demo'),false);
      assert.equal(absoluteFolder('/home/user/Projects'),os!=='windows');
      assert.equal(absoluteFolder('C:/Projects'),os==='windows');
      assert.equal(folderKey('/Game')===folderKey('/game'),os==='windows');
      assert.equal(folderKey(folderExample+'/'),folderKey(folderExample));
    }
  } finally {
    if(previous===undefined)delete globalThis.window;
    else globalThis.window=previous;
  }
});
