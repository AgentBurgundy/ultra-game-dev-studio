import {snapshot,respond} from '../ui/src/mobileBridge';
import {Mobile,PairCode,pairingLink} from '../ui/src/Mobile';
// Render without a desktop, real projects or agent connections. The
// scheduler uses the regular plan parser and a simulated native bridge.
import {renderToStaticMarkup} from 'react-dom/server';
import {createHash} from 'node:crypto';
import {PlanningCard} from '../ui/src/PlanningCard';
import {TeamModels} from '../ui/src/TeamModels';
import {Connections} from '../ui/src/Connections';
import {builtinNames,canDiscover,hostTool,loginCommand,ollamaTunnel,tunnelUrl} from '../ui/src/providerSetup';
import {chooseModel} from '../ui/src/modelRouting';
import {writeCustomAgents} from '../ui/src/customAgents.ts';
import {ConceptReview,DirectorPlan} from '../ui/src/director';
import {getDetails} from '../ui/src/design';
import {strict as assert} from 'node:assert';
import {useAttachments} from '../ui/src/AttachmentTray';
import {Composer} from '../ui/src/stage';
import {DirectorChat} from '../ui/src/DirectorChat';
import {PromptStudio} from '../ui/src/promptlib';
import {ActivityPane,ActivityDetails} from '../ui/src/AgentActivity';
import {activity,activityReply,duration,noteText} from '../ui/src/activity';
import {DirectorAssets,ProjectFiles} from '../ui/src/DirectorAssets';
import {Cinematics} from '../ui/src/SceneRoom';
import {QuickFind} from '../ui/src/QuickFind';
import {carryConcept,useDirector} from '../ui/src/useDirector';
import {useBuilds} from '../ui/src/useBuilds';
import {directorAction} from '../ui/src/directorAction';
import {nextSteps} from '../ui/src/iteration';
import {rigExample} from './rig-fixture.mjs';

const render=renderToStaticMarkup;
const discovered=Object.entries(builtinNames).map(([id,name])=>({id,name,installed:id!=='deepseek',auth:'unknown'}));
const welcome=render(<Connections setup={{open:true,agents:discovered,links:{},servers:{},details:'deepseek',automatic:true}}
  catalogs={{grok:{models:['test']}}} first current="grok"/>);
for(const label of ['Connect your AI','1 model list ready','Codex','Claude Code','MiniMax','DeepSeek','Grok','Gemini','Ollama',
  'Add server','aria-label="Model Grok"','>Connect<','Install OpenCode','Automatically connect configured providers'])assert.ok(welcome.includes(label),label);
const otherReady=render(<Connections setup={{open:true,agents:discovered,links:{},servers:{},automatic:true}}
  catalogs={{grok:{models:['test']}}} first current="codex"/>);
assert.ok(otherReady.includes('aria-label="Choose Grok"'));
const currentModel=render(<Connections setup={{open:true,agents:discovered,links:{},servers:{},details:'grok',automatic:true}}
  catalogs={{grok:{models:['first','selected']}}} first current="grok" currentModel="selected"/>);
assert.ok(currentModel.includes('value="selected" selected=""'),'reopening provider settings retains the chosen Director model');
assert.equal(hostTool('gemini'),'Antigravity CLI');
assert.equal(loginCommand('gemini',{acp:'gemini --acp'}),'gemini');
for(const [auth,expected] of [['signed out',false],['unknown',false],['signed in',true],['configured',true]]){
  assert.equal(canDiscover({id:'grok',installed:true,auth},null),expected);
}
const serverAgent={id:'ollama',auth:'unknown',installed:true};
const setupOllama=render(<Connections setup={{open:true,agents:[serverAgent],links:{},servers:{},details:'ollama',automatic:false}} catalogs={{}} current=""/>);
for(const label of ['Connect through SSH','Use tunnel address',tunnelUrl])assert.ok(setupOllama.includes(label));
assert.equal(ollamaTunnel('player@nas.local'),'ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:11435:127.0.0.1:11434 player@nas.local');
assert.ok(ollamaTunnel('player@192.168.1.50'));
for(const value of ['-o@host','user:pass@host','user@host; echo','user@host -o','user@host\nx','user@local|cat','u@$(cmd)'])assert.equal(ollamaTunnel(value),'');
assert.equal(canDiscover(serverAgent,{ollama:null}),false);
assert.equal(canDiscover(serverAgent,{magnitude:{url:'http://nas',models:['a']}}),false);
assert.equal(canDiscover(serverAgent,{ollama:{url:'http://nas',models:['a']}}),true);
const localDirector={agent:'ollama',model:'studio-ollama/local'};
const cloud=[{id:'cloud',models:['flagship'],connected:true,hints:{}}];
assert.equal(chooseModel('code',{},cloud,localDirector).model,localDirector.model);
assert.equal(chooseModel('code',{team:'best'},cloud,localDirector).agent,'cloud');
const web=render(<PlanningCard initial={{release:'Web',engine:'Unity'}} action="Start build"/>);
assert.ok(web.includes("Where should the web version live?") && web.includes("Play will look for a Unity Web export.")&&!web.includes("Which desktop systems"));
const steam=render(<PlanningCard initial={{release:'Steam',engine:'Unity'}} action="Start build"/>);
assert.ok(steam.includes("native Unity player") && !steam.includes("CrazyGames"));
const ui=render(<TeamModels id={17} providers={[{id:'p',name:'StudioTest',connected:true,hints:{'demo':'flagship'},models:['demo']}]} director={{agent:'p',model:null}}/>);
assert.ok(ui.includes("Best available") && ui.includes("Gameplay model") && ui.includes("Integration engineer model") && ui.includes("flagship tier"));
assert.ok(ui.includes("Claude permissions")&&ui.includes("Auto review")&&ui.includes("Manual"));
const job={spec:{role:'orchestrator',goal:'Test',agent:'p',engine:'Unity'},id:42,status:'review',reply:'{}',approvals:[]};
const child={spec:{role:'code',goal:'Build gameplay',agent:'p',model:'requested'},started:100,approvals:[],id:43,status:'running',session_model:'observed',warnings:[]};
const stub={board:{rows:[job,child]},get:()=>({active:true,links:{0:43},linked:true}),steps:()=>[{role:'code',slot:0,goal:'Build the game',scope:'Assets',dependsOn:[]}],route:()=>({agent:'p',model:'expected'})};
const work=render(<DirectorPlan job={job} builds={stub}/>);
assert.ok(work.includes('observed')&&work.includes('requested'));

const storage=new Map();
globalThis.localStorage={getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
// Mirror the host's optimistic checkpoint and permission reset on the board
// returned by refresh(). Each scenario owns its remaining native commands.
function buildHost(board,invoke,event){
  const checkpoints=new Map();
  const core={invoke:async(cmd,args)=>{
    if(cmd==='team_preflight'){
      assert.equal(args.projectId,project.id);
      assert.ok(Array.isArray(args.reads)&&Array.isArray(args.writes));
      return board.preflight?.(args)??{pointers:[],missing:[],conflicts:[],reserved:[]};
    }
    if(cmd==='output_digests'){
      assert.equal(args.projectId,project.id);
      assert.ok(args.paths.length>0&&args.paths.length<=512);
      const {entries}=await invoke('inspect_game',{projectId:args.projectId});
      return Object.fromEntries(args.paths.map(path=>{
        const entry=entries.find(f=>f.path===path);
        assert.ok(entry,'Only hash files on disk: '+path);
        const content=JSON.stringify([path,entry.bytes,entry.fixtureVersion]);
        return [path,createHash('sha256').update(content).digest('hex')];
      }));
    }
    if(cmd==='check_history')return [];
    if(cmd==='checkpoint_begin'||cmd==='checkpoint_finish'){
      const {projectId,planId}=args;
      assert.ok(board.rows.some(j=>j.id===planId&&j.spec.project_id===projectId&&j.spec.role==='orchestrator'));
      if(cmd==='checkpoint_begin'){
        assert.ok(Array.isArray(args.scopes));
        checkpoints.set(planId,{stamp:crypto.randomUUID(),skipped:0,files:0,sealed:false});
      }else{
        assert.equal(checkpoints.get(planId).stamp,args.stamp);
        checkpoints.get(planId).sealed=true;
      }
      return {...checkpoints.get(planId)};
    }
    if(cmd==='save_build_state'||cmd==='set_worker_auto_approve'){
      const id=cmd==='save_build_state'?args.planId:args.buildId;
      const plan=board.rows.find(j=>j.id===id&&j.spec.project_id===args.projectId&&j.spec.role==='orchestrator');
      assert.ok(plan,'a build operation must refer to this project’s plan');
      if(cmd==='set_worker_auto_approve'){
        assert.equal(args.enabled,false);
        return false;
      }
      assert.equal(args.expected,plan.run_state?.revision??0,'checkpoint revision');
      assert.equal(args.state.id,plan.id);
      assert.equal(args.state.project,args.projectId);
      plan.run_state={revision:args.expected+1,state:structuredClone(args.state)};
      return plan.run_state.revision;
    }
    return invoke(cmd,args);
  }};
  return {__TAURI__:{core,event},dispatchEvent(){return true}};
}
function unrealTarget(name){
  return {kind:'Windows',path:'Builds/Windows/'+name+'.exe',archive:'Builds/Windows',build_id:name+'-verified'};
}
function verifiedUnreal(args,target){
  assert.equal(args.engine,'Unreal');
  assert.equal(args.verify,true);
  if(args.since!==undefined){
    assert.equal(args.since,10,'verify freshness against the Integration start time');
    assert.equal(args.archive,undefined);
  }else{
    assert.ok(target);
    assert.equal(args.archive,target.archive,'QA must select the same archive as Integration');
  }
  return target;
}
const project={name:'Snow Day',id:14,path:'/games/snow'};
const index={profile:{engine:'Unity',markers:[],checks:[]},entries:[{kind:'Scene',bytes:88,path:'Assets/Town.unity'},{kind:'Script',bytes:99,path:'Assets/Jump.cs'},{kind:'Image',bytes:2000,path:'Playtests/Captures/task-44/frame-01.png'}]};
const builds={board:{rows:[],running:[]}};
// An older Studio could reject the build system's own C# rules. Reloading
// a blocked plan must revalidate it without dispatching any work.
for(const [scope,valid] of [['Source/Snow.Target.cs,Source/Snow/Snow.Build.cs',true],['Source/Snow.Target.cs,Other.cs',false]]){
  const saved={...job,started:1,spec:{...job.spec,engine:'Unreal',project_id:14,prompt:''},
    reply:JSON.stringify({tasks:[{role:'code',goal:'Integrate the project.',scope,dependsOn:[]}]})};
  storage.set('run-plan-14-42-1',JSON.stringify({issue:'This Unreal plan targets a different engine. Use Content, Config and native Source modules or Unreal editor scripts.',links:{}}));
  function Reopen(){
    const board={rows:[saved],running:[],launch:()=>assert.fail('Must wait for the developer')};
    const team=useBuilds(project,board,null,[],{current:{}});
    const run=team.get(saved);
    assert.equal(team.paused?.id,42);
    assert.equal(run.active,false);
    assert.equal(run.recovered,valid);
    if(valid)assert.equal(run.issue,'');
    else assert.match(run.issue,/Other\.cs/);
    return null;
  }
  render(<Reopen/>);
  storage.delete('run-plan-14-42-1');
}
function TestChat({project,index,files=[]}){
 const director=useDirector(project,[{id:'codex',name:'Demo',installed:true,auth:'signed in'}],()=>{},builds,index);
 return <DirectorChat project={project} builds={builds} director={{...director,files}} index={index} art={{picks:{},images:[]}} detected="Unity" models={{}}/>;
}
const home=render(<TestChat project={project} index={index}/>);
const library=render(<PromptStudio projectId={14} projectName="Snow Day" onUse={()=>{}} onDirector={()=>{}}
  game={{...index,entries:[...index.entries,{path:'Art/Crate.glb',bytes:500}]}}/>);
for(const label of ['Review in Director','Add to game','Create from this prompt','Attach a finished asset','Art/Crate.glb','Save prompt'])
  assert.ok(library.includes(label),label);
const rigger={...child,id:69,spec:{...child.spec,project_id:14,role:'rigging',goal:'Check the rig'},
  progress:{updated:150,note:'Checking the pose sheet.',note_at:140,
    events:[{at:150,action:'Edit file',path:'Art/Hero.glb',state:'completed'}],
    files:[{modified:162,kind:'Image',path:'Art/Poses.png',bytes:3072}],partial:false}};
assert.equal(activity(rigger,165).summary,'File updated · Poses.png');
assert.equal(activity(rigger,165).elapsed,'1m 5s');
assert.equal(activity(rigger,461).quiet,false);
assert.equal(activity(rigger,462).quiet,true);
assert.equal(activityReply('What is the rigger doing?',[child,rigger],170).activityId,69);
assert.ok(activityReply('Is my rigger stuck?',[rigger],500).text.includes('No update for'));
assert.ok(activityReply('Show me task #69 progress',[rigger],175).text.includes('Poses.png'));
assert.equal(activityReply('Stop the rigger',[rigger]),undefined);
assert.equal(activityReply('Is the rigger stuck?',[child]),undefined);
assert.equal(activity({...rigger,approvals:[{}]},700).quiet,false);
assert.equal(duration(3792),'1h 3m');
assert.equal(noteText({...job,reply:'{"tasks":[1,2]}'}),'');
assert.equal(noteText({...child,reply:'{"tasks":[1,2]}'}),'');
const watching=render(<ActivityPane running={[child,rigger]} rows={[child,rigger]} selected={69}/>);
for(const text of ['Checking the pose sheet.','Preview Art/Poses.png','Recent actions','Hero.glb','Quiet','Rigger','Gameplay'])assert.ok(watching.includes(text),text);
assert.ok(!watching.includes('NaN'));
assert.ok(!render(<ActivityDetails job={{...rigger,tree:'detached'}}/>).includes('Preview Art/Poses.png'));
assert.ok(render(<ActivityDetails job={{...rigger,approvals:[{}]}}/>).includes('Waiting for approval'));
builds.board.rows=builds.board.running=[rigger];
const unlinked=render(<TestChat project={project} index={index}/>);
assert.ok(unlinked.includes('Show activity for Rigger task 69')&&unlinked.includes('Poses.png'));
builds.board.rows=builds.board.running=[];
assert.ok(!home.includes('activity-strip'));
const draftFiles=[{name:'hero.png',size:100},{name:'mechanics.md',size:200}];
const attached=render(<TestChat index={index} project={project} files={draftFiles}/>);
assert.ok(attached.includes('Attach images or files')&&attached.includes('Use as concept art')&&attached.includes('Remove mechanics.md'));
let events,selection;
function InputProbe(){
  events=useAttachments([],next=>{selection=next},false,1).events;
  return null;
}
render(<InputProbe/>);
events.onPaste({clipboardData:{files:[]},preventDefault(){assert.fail('Text pastes must still work')}});
events.onPaste({clipboardData:{files:draftFiles},preventDefault(){}});
assert.deepEqual(selection,draftFiles);
events.onDrop({dataTransfer:{files:[draftFiles[1]]},preventDefault(){}});
assert.deepEqual(selection,[draftFiles[1]]);
const direct=render(<Composer channel="test" value="" files={draftFiles} connected hasProject/>);
const compactDraft='/no-prose Hey Director, please make the stride heavier. Keep the scarf. Thanks!';
storage.set('director-draft-14',compactDraft);
const preview=render(<TestChat project={project} index={index}/>);
storage.delete('director-draft-14');
for(const label of ['Preview only','No prose preview','bytes shorter','Copy brief','make the stride heavier.','Keep the scarf.'])
  assert.ok(preview.includes(label),label);
assert.ok(direct.includes('Remove hero.png')&&direct.includes('Attach images or files')&&!direct.includes('Use as concept art'));
const art='Art/References/Provided/'+'a'.repeat(64)+'-hero.png';
storage.set('provided-14',JSON.stringify([art]));
const pinnedSummary=render(<TestChat project={project} index={index}/>);
assert.ok(pinnedSummary.includes('1 pinned reference')&&pinnedSummary.includes('show-details')&&!pinnedSummary.includes('Your concept art'),
  'The pinned reference count stays visible when the Game details panel is closed');
storage.set('details-open','yes');
const pinned=render(<TestChat project={project} index={index}/>);
assert.ok(pinned.includes('Your concept art')&&pinned.includes('Unpin hero.png')&&pinned.includes('1 pinned reference'));
assert.ok(!render(<TestChat project={null} index={null}/>).includes('1 pinned reference'));
storage.delete('details-open');
storage.delete('provided-14');
assert.ok(home.includes('Add a level')&&home.includes('Polish gameplay')&&home.includes('Playtest gallery')&&!home.includes('Surprise me'));
const newGameChat=render(<TestChat project={null} index={null}/>);
assert.ok(newGameChat.includes('What game should we make?')&&newGameChat.includes('Guide me'));
assert.ok(newGameChat.includes('Choose folder')&&!newGameChat.includes('Create project'));
storage.set('director-draft-14','Fix the landing animation');
const composer=render(<TestChat project={project} index={index}/>);
assert.ok(composer.includes('send-director')&&!composer.includes('Discussion only'));
storage.set('chat-only-14','yes');
assert.equal(render(<TestChat project={project} index={index}/>),composer,'an obsolete chat-only flag cannot disable the Director');
const qa={...child,id:44,spec:{...child.spec,role:'review'},status:'review',reply:'FAIL: jump stalls\nMore details\nCaptures: frame-01.png',
  evidence:['Playtests/Captures/task-44/frame-01.png']};
const finished={...stub,board:{rows:[job,qa]},get:()=>({complete:true,links:{0:44},linked:true}),steps:()=>[{role:'review',slot:0,goal:'Test jump',scope:'',dependsOn:[]}]};
const review=render(<DirectorPlan inChat prepare={()=>{}} showFrames={()=>{}} job={job} builds={finished}/>);
assert.ok(review.includes('Review evidence')&&review.includes('Player observations'));
assert.ok(review.includes('Needs fixes')&&review.includes('Draft fixes')&&review.includes('Full report')&&review.includes('Screenshots')&&review.includes('Show assignments')&&!review.includes('More details'));
const gallery=render(<DirectorAssets id={14} index={index} tests gallery={{task:44,plan:42,job:qa}}/>);
assert.ok(gallery.includes('cited gameplay (1)'));
assert.match(render(<Cinematics id={14} index={index}/>),/Draft a storyboard request/);
const timed=render(<Cinematics id={14} index={{entries:[{kind:'Image',bytes:99,path:'Cinematics/plan-5/Storyboard/shot-001.png'}]}}/>);
assert.match(timed,/Timed storyboard/);
assert.match(timed,/Shot 1 notes/);
assert.match(timed,/Draft shot revision/);
assert.ok(gallery.includes('frame-01.png')&&gallery.includes('Playtest #44'));
const files=render(<ProjectFiles id={14} mode="files" index={index} target="Assets/Jump.cs"/>);
assert.ok(files.includes('Jump.cs')&&files.includes('Copy path'));
const search=render(<QuickFind projects={[project]} project={14} index={index}/>);
assert.ok(search.includes('Search Studio and project files'));

function animatedRig(){
  const {doc,glb}=rigExample();
  doc.nodes[0].skin=0;doc.skins=[{joints:[1]}];
  doc.animations=[{name:'Walk',samplers:[{input:3,output:4}],channels:[{sampler:0,target:{node:1,path:'rotation'}}]}];
  return glb(doc);
}
async function checkoutScenario(){
  storage.clear();
  const tasks=[
    {role:'rigging',goal:'Rig the character.',reads:['Art/Hero.glb','Models/Extras'],scope:'Art/Rig.glb'},
    {role:'materials',goal:'Design an unrelated surface.',scope:'Art/Tile.shader'},
  ];
  const plan={...job,started:5,models:[],spec:{...job.spec,project_id:project.id,prompt:'Rig and cue.',model:null},reply:JSON.stringify({tasks})};
  const rows=[plan],sent=[],local={...index,entries:[]};
  let team,fixed=false;
  const board={rows,running:[],refresh:async()=>rows,preflight:({reads})=>({
    pointers:!fixed&&reads.includes('Art/Hero.glb')?['Art/Hero.glb']:[],
    missing:!fixed&&reads.includes('Models/Extras')?['Models']:[],conflicts:[],reserved:[],
  }),launch:async spec=>{
    sent.push(spec.role);
    local.entries.push({path:spec.scope,bytes:animatedRig().byteLength,modified:15});
    const child={id:50+sent.length,spec,status:'review',reply:'Verified.',started:10,ended:20,models:[],warnings:[],approvals:[]};
    rows.unshift(child);return child;
  }};
  globalThis.window=buildHost(board,async cmd=>{
    if(cmd==='inspect_game')return local;
    if(cmd==='read_asset')return animatedRig();
    throw Error(cmd);
  });
  function Team(){
    team=useBuilds(project,board,local,[{id:'p',name:'Demo',installed:true,auth:'signed in'}],{current:{}});
    return null;
  }
  render(<Team/>);
  async function start(){
    team.begin(plan,{staff:{automatic:false,roles:[]},ui:false,post:false});
    const run=team.get(plan);
    for(let i=0;run.active&&i<100;i++)await new Promise(resolve=>setTimeout(resolve,5));
    assert.equal(run.active,false);
    return run;
  }
  const waiting=await start();
  assert.deepEqual(sent,['materials'],waiting.issue);
  assert.match(waiting.issue,/Git LFS.*Hero.glb.*submodules.*Models.*Continue build/);
  fixed=true;
  const finished=await start();
  assert.deepEqual(sent,['materials','rigging'],finished.issue);
  assert.equal(finished.complete,true,finished.issue);
}
async function rigScenario(mode){
  const bytes=animatedRig();
  const rig={role:'rigging',goal:'Rig the two leads.',scope:'Source/Rigs,Assets/Actors/Rigs',dependsOn:[]};
  const animation={role:'animation',goal:'Animate both leads.',scope:'Assets/Clips',dependsOn:[1]};
  const plan={...job,started:5,models:[],spec:{...job.spec,project_id:project.id,prompt:'3D characters',model:null},reply:JSON.stringify({tasks:[rig,animation]})};
  const timeout='No agent progress for 30 minutes. Check saved work before continuing.';
  const rows=[plan],sent=[];
  const entries=['Source/Rigs/A_Rig.glb','Source/Rigs/B_Rig.glb','Source/Rigs/A_PoseCheck.glb',
    'Source/Rigs/B_PoseSheet.png','Rigs/Unrelated_PoseSheet.png','Source/Rigs/misc.png',
    'Assets/Actors/Rigs/A.fbx','Assets/Actors/Rigs/B.fbx','Rigs/Unrelated.glb','Assets/Clips/Walk.glb']
    .map(path=>({path,bytes:bytes.byteLength,modified:mode==='stale'?1:55}));
  const local={...index,entries};
  const result=(spec,id,failed)=>({id,started:10,ended:60,spec,models:['chosen'],session_model:'chosen',
    status:failed?'failed':'review',activity:failed?timeout:'Agent report received',warnings:[],approvals:[],reply:failed?'Saved progress.':'Verified.'});
  const previousRun=mode==='upgrade'||mode==='restart';
  if(previousRun){
    rows.unshift({...result({...plan.spec,...rig,agent:'claude'},43,true),reply:'Check pinching at elbows.',
      ...(mode==='restart'?{status:'interrupted',activity:'Studio closed during this task.',ended:null}:{activity:'session/prompt timed out'})});
  }
  const board={rows,running:[],refresh:async()=>rows,launch:async (spec,isolate,autoReview)=>{
    assert.ok(sent.length<3,'recovery must not loop');
    if(previousRun&&spec.role==='rigging')assert.equal(autoReview,mode==='upgrade');
    sent.push(spec);
    const j=result(spec,43+rows.length,mode==='repeat'||(!previousRun&&sent.length===1));
    if(j.status==='review'){
      for(const f of entries)if(spec.scope.split(',').some(folder=>f.path.startsWith(folder+'/')))f.fixtureVersion=j.id;
    }
    rows.unshift(j);return j;
  }};
  globalThis.window=buildHost(board,async(cmd,args)=>{
    if(cmd==='inspect_game')return local;
    assert.equal(cmd,'read_asset');
    assert.ok(!args.path.includes('Unrelated'));
    if(mode==='damaged'&&!args.path.includes('PoseCheck'))return new ArrayBuffer(15);
    if(mode==='partial'&&sent.length===2&&args.path.endsWith('/B_Rig.glb'))return new ArrayBuffer(15);
    return bytes;
  });
  storage.clear();
  const agents=['p','claude'].map(id=>({id,name:id,installed:true,auth:'signed in'}));
  let team;
  function Team(){
    team=useBuilds(project,board,local,agents,{current:{}});
    return null;
  }
  render(<Team/>);
  const previous=team.get(plan);
  if(previousRun){
    storage.set('routing-14',JSON.stringify({rigging:JSON.stringify(['claude','chosen']),...(mode==='restart'?{claudeReview:'manual'}:{})}));
    Object.assign(previous,{issue:mode==='upgrade'?'Rigger paused the build. session/prompt timed out':'',linked:true,links:{0:43}});
    const card=render(<DirectorPlan job={plan} builds={team}/>);
    assert.ok(card.includes('Verify rigs and continue')&&card.includes('B.fbx')&&card.includes('B_PoseSheet.png'));
    assert.ok(card.includes(mode==='upgrade'?'Timed out':'Interrupted'));
    if(mode==='upgrade')assert.ok(card.includes('without a time limit'));
    assert.equal(sent.length,0);
  }
  team.begin(plan);
  const run=team.get(plan);
  for(let i=0;run.active&&i<60;i++)await new Promise(resolve=>setTimeout(resolve,5));
  assert.equal(run.active,false);
  if(mode==='partial'){
    assert.equal(sent.length,2);
    assert.ok(run.issue.includes('B_Rig.glb')&&!run.complete);
    return;
  }
  if(mode==='damaged'||mode==='stale'||mode==='repeat'){
    assert.equal(sent.length,mode==='repeat'?2:1);
    assert.ok(run.issue.includes('No agent progress')&&!run.complete);
    return;
  }
  assert.equal(run.issue,'');
  assert.equal(run.complete,true);
  assert.deepEqual(sent.map(s=>s.role),previousRun?['rigging','animation']:['rigging','rigging','animation']);
  const check=sent.at(-2);
  assert.ok(check.prompt.includes('Resume Rigger task')&&check.prompt.includes('Studio found skin data')&&
    check.prompt.includes('A_Rig.glb')&&check.prompt.includes('B.fbx')&&!check.prompt.includes('Unrelated.glb'));
  if(previousRun){
    assert.deepEqual([check.agent,check.model],['claude','chosen']);
    assert.ok(check.prompt.includes('pinching at elbows')&&check.prompt.includes('B_PoseSheet.png'));
    assert.ok(!check.prompt.includes('Unrelated_PoseSheet')&&!check.prompt.includes('misc.png'));
  }
  assert.ok(sent.at(-1).prompt.includes('Verified.'));
}

async function revisionScenario(complete){
  storage.clear();
  const bytes=animatedRig();
  const tasks=[
    {role:'character-3d',goal:'Deliver a neutral character.',scope:'Assets/Hero.glb'},
    {role:'rigging',goal:'Rig the character.',scope:'Assets/Rig.glb',dependsOn:[1]},
    {role:'animation',goal:'Animate a walk cycle.',scope:'Assets/Walk.glb',dependsOn:[2]},
    {role:'audio',goal:'Produce background ambience.',scope:'Assets/Ambience.wav'},
    {role:'technical-art',goal:'Match movement transitions.',scope:'Assets/Motion.cs',dependsOn:[2,3]},
    {role:'code',goal:'Integrate character and sound.',scope:'Assets/Jump.cs',dependsOn:[3,4,5]},
    {role:'review',goal:'Playtest the result.',scope:'',dependsOn:[6]},
  ];
  const plan={...job,started:5,models:[],spec:{...job.spec,project_id:14,prompt:'3D characters',model:null,inputs:[art]},reply:JSON.stringify({tasks})};
  const older={...plan,id:32};
  const rows=[plan,older],sent=[];
  storage.set('run-plan-14-32-5',JSON.stringify({complete:true,linked:true,links:{}}));
  storage.set('run-plan-14-42-5',JSON.stringify({linked:true,complete,links:{},staff:{automatic:false,roles:[]},ui:false,post:false}));
  if(complete){
    // A later playtest must not hide the last production milestone.
    rows.unshift({...plan,id:60,reply:JSON.stringify({tasks:[{...tasks.at(-1),dependsOn:[]}]})});
    storage.set('run-plan-14-60-5',JSON.stringify({complete:true,testOnly:true,linked:true,links:{}}));
  }
  const local={...index,entries:[...index.entries.map(f=>({...f})),...tasks.slice(0,5).map(t=>({path:t.scope,bytes:bytes.byteLength,modified:10}))],
    profile:{...index.profile,markers:['Assets','ProjectSettings/ProjectVersion.txt','Packages/manifest.json']}};
  const returned=(spec,id)=>({spec,id,started:10,ended:20,status:'review',models:[],approvals:[],warnings:[],reply:'Verified.'});
  const board={rows,running:[],refresh:async()=>rows,launch:async spec=>{
    assert.ok(sent.length<6,'revision must not loop');
    sent.push(spec);
    const entry=local.entries.find(f=>f.path===spec.scope);
    if(entry){entry.modified=31;entry.fixtureVersion=1}
    const child={...returned(spec,70+sent.length),started:30,ended:35,reply:'Fresh handoff from '+spec.role};
    rows.unshift(child);return child;
  }};
  globalThis.window=buildHost(board,async(cmd,args)=>{
    if(cmd==='inspect_game')return local;
    if(cmd==='read_asset'&&args.path.startsWith('Playtests/Captures/'))return new TextEncoder().encode(args.path).buffer;
    if(cmd==='read_asset')return bytes;
    if(cmd==='latest_build')return {kind:'Windows',path:'Builds/Snow.exe',assets_at:55,code_at:44};
    throw Error(cmd);
  });
  let team;
  function Team(){
    team=useBuilds(project,board,local,[{id:'p',name:'Demo',installed:true,auth:'signed in'}],{current:{}});
    return null;
  }
  render(<Team/>);
  assert.equal(team.lastBuild?.id,plan.id);
  const run=team.get(plan),items=team.steps(plan,run);
  assert.deepEqual(items.map(t=>t.role),tasks.map(t=>t.role));
  for(const [i,item] of items.entries()){
    if(!complete&&i>=4)break;
    run.links[item.slot]=43+i;
    rows.push(returned({...plan.spec,...item},43+i));
  }
  const saved={...run.links};
  if(complete){
    const prior=rows.find(j=>j.id===saved[items.at(-1).slot]);
    prior.reply='FAIL: foot drift\nInputs: turn at the third tile\nCaptures: load.png hit.png finish.png\n'+
      'Motion: toe slides at frame 19 @ turn-2 | load 1f load.png | contact 19f hit.png | recovery 25f finish.png';
    prior.evidence=['load.png','hit.png','finish.png'].map(name=>'Playtests/Captures/task-'+prior.id+'/'+name);
    prior.evidence_meta=prior.evidence.map(path=>({path,task:prior.id,width:320,height:180,sha256:createHash('sha256').update(path).digest('hex')}));
    // A newer unrelated test must not replace the exact one being revised.
    rows.unshift({...prior,id:64,reply:'FAIL: unrelated test'});
  }
  const revise='Keep planted feet through recovery. Check at quarter speed.';
  await assert.rejects(team.revise(older,items[1].slot,revise),/latest game build/i);
  assert.match(await team.control({roles:['rigging','shaders'],revise}),/No matching assignment/i);
  assert.deepEqual(team.get(plan).links,saved);
  assert.equal(team.get(plan).revisions,undefined);
  assert.equal(sent.length,0);
  const request=directorAction('I want a revision',{project:true,active:false,paused:!complete,pending:false,started:true,planned:false,
    revisable:!!team.lastBuild,history:[{who:'you',text:revise},{who:'director',text:'Improve the hand deformation and full-body animation. Verify at normal speed.'}]});
  assert.equal(request.label,'Revise tasks');
  const proposal=await team.amendPlan(plan,['rigging','animation'],revise);
  assert.equal(typeof proposal.expected,'string','active and completed assignments offer a revision');
  run.links[items[3].slot]++;
  assert.equal(team.revisionState(plan,['rigging','animation']),proposal.expected,'unrelated job may continue');
  run.links[items[3].slot]--;
  run.links[items[2].slot]++;
  assert.notEqual(team.revisionState(plan,['rigging','animation']),proposal.expected,'approval cannot replace a newer attempt');
  run.links[items[2].slot]--;
  const original=rows.find(j=>j.id===saved[items[2].slot]);
  original.tree='unapplied';
  await assert.rejects(team.control(request.control),/pending patch/i);
  assert.deepEqual(team.get(plan).links,saved);
  assert.equal(sent.length,0);
  delete original.tree;
  const answer=await team.control(request.control);
  assert.match(answer,/Queued.*Rigger.*Animator/i);
  const next=team.get(plan);
  for(let i=0;next.active&&i<100;i++)await new Promise(resolve=>setTimeout(resolve,5));
  assert.equal(next.issue,'');
  assert.equal(next.complete,true,answer);
  const rerun=tasks.filter(t=>!['character-3d','audio'].includes(t.role));
  assert.deepEqual(sent.map(t=>[t.role,t.scope]),rerun.map(t=>[t.role,t.scope]),answer);
  for(const t of sent.slice(0,2))assert.ok(t.goal.includes(revise),t.role);
  for(const t of sent)assert.ok(t.prompt.includes(revise),t.role);
  assert.match(sent[1].prompt,/Fresh handoff from rigging/);
  assert.match(sent.at(-2).prompt,/Fresh handoff from animation/);
  assert.match(sent.at(-1).prompt,/Read only except for new game screenshot files/);
  if(complete){
    assert.equal(next.baselineId,saved[items.at(-1).slot]);
    for(const spec of sent){
      assert.match(spec.prompt,/turn at the third tile/);
      assert.match(spec.prompt,/toe slides at frame 19/);
      assert.ok(spec.prompt.includes('Playtests/Captures/task-'+next.baselineId+'/hit.png'));
      assert.doesNotMatch(spec.prompt,/unrelated test/);
    }
  }
  for(const i of [0,3])assert.equal(next.links[items[i].slot],saved[items[i].slot]);
}

async function unrealHudRetryScenario(){
  storage.clear();
  const demo={...project,name:'Sky',path:'/games/sky'};
  const scope='Source/Sky/UI,Source/Sky/Tests/HUD';
  const rules='Source/Sky/Sky.Build.cs',foreign='Source/Other/Other.Build.cs',hud='Source/Sky/UI/SkyHUD.cpp';
  const tasks=[
    {role:'interface',goal:'Implement the HUD and its tests.',scope},
    {role:'code',goal:'Integrate the HUD and package the game.',scope:'Source/Sky,Builds',dependsOn:[1]},
  ];
  const plan={...job,started:5,models:[],spec:{...job.spec,project_id:demo.id,engine:'Unreal',model:null,prompt:'Build the HUD.'},
    reply:JSON.stringify({tasks})};
  const reason='UMG is missing from '+rules+', which is outside my assigned scope.';
  const result=(id,spec,reply)=>({id,spec,reply,status:'review',started:10,ended:20,models:[],warnings:[],approvals:[]});
  const rows=[result(43,{...plan.spec,...tasks[0]},'BLOCKED: '+reason),plan],sent=[];
  storage.set('run-plan-14-42-5',JSON.stringify({linked:true,links:{0:43},staff:{automatic:false,roles:[]},ui:true,post:false}));
  const local={profile:{engine:'Unreal',markers:['Sky.uproject'],checks:[]},entries:[
    {kind:'Project',path:'Sky.uproject',bytes:125},
    ...[rules,foreign].map(path=>({kind:'Script',path,bytes:96,modified:1})),
  ]};
  const board={rows,running:[],refresh:async()=>rows,launch:async spec=>{
    sent.push(spec);
    assert.ok(sent.length<=5,'a missing HUD must not trigger an automatic retry');
    let report='Verified.';
    if(spec.role==='interface'){
      if(sent.length===1)report='BLOCKED: '+reason;
      else if(sent.length===2)local.entries.find(f=>f.path===rules).modified=15;
      else local.entries.push({path:hud,kind:'Script',bytes:432,modified:15});
    }
    const child=result(43+sent.length,spec,report);
    rows.unshift(child);return child;
  }};
  globalThis.window=buildHost(board,async(cmd,args)=>{
    if(cmd==='inspect_game')return local;
    if(cmd==='latest_build')return verifiedUnreal(args,unrealTarget('Sky'));
    throw Error(cmd);
  });
  let team;
  function Team(){
    team=useBuilds(demo,board,local,[{id:'p',name:'Demo',installed:true,auth:'signed in'}],{current:{}});
    return null;
  }
  render(<Team/>);
  const slot=team.steps(plan,team.get(plan)).find(t=>t.role==='interface').slot;
  const feedback='Retry the HUD and verify the result.';
  async function retry(approval){
    await team.revise(plan,slot,feedback,approval);
    const run=team.get(plan);
    for(let i=0;run.active&&i<100;i++)await new Promise(resolve=>setTimeout(resolve,5));
    assert.equal(run.active,false);
    return run;
  }
  function checkScope(spec,expected){
    assert.equal(spec.scope,expected);
    assert.ok(spec.prompt.includes('Only edit these project-relative files or subtrees - '+expected+'.'));
  }
  assert.equal(team.paused?.id,plan.id);
  assert.ok(team.get(plan).issue.includes(reason));
  assert.equal(sent.length,0);
  const blocked=await retry();
  assert.deepEqual(sent.map(s=>s.role),['interface'],blocked.issue);
  checkScope(sent[0],scope);
  assert.match(sent[0].prompt,/Retry of task #43/);
  assert.match(sent[0].prompt,/Stay within the listed scope/);
  assert.ok(sent[0].prompt.includes(JSON.stringify({diagnostic:reason,files:[]})));
  assert.match(sent[0].prompt,/AHUD::DrawHUD.*UCanvas/);

  // The old approval is stale. Even another existing module is outside this assignment.
  const current=blocked.links[slot];
  assert.equal(current,44);
  for(const approval of [{job:43,path:rules},{job:current,path:foreign}]){
    await assert.rejects(team.revise(plan,slot,feedback,approval),/blocked UI task or module file changed/i);
    assert.equal(team.get(plan).links[slot],current);
    assert.equal(team.get(plan).active,false);
    assert.equal(sent.length,1);
  }
  const missing=await retry({job:current,path:rules});
  checkScope(sent[1],scope+','+rules);
  assert.match(sent[1].prompt,/Retry of task #44/);
  assert.ok(sent[1].prompt.includes('For this attempt only, the developer also allowed '+rules));
  assert.deepEqual(sent.map(s=>s.role),['interface','interface'],'a module edit alone cannot unblock Integration');
  assert.equal(missing.complete,false);
  assert.ok(missing.missing?.[missing.links[slot]]?.includes(scope+'.'),missing.issue);

  team.begin(plan); // Continue must also discard the previous one-shot grant.
  const finished=team.get(plan);
  for(let i=0;finished.active&&i<100;i++)await new Promise(resolve=>setTimeout(resolve,5));
  checkScope(sent[2],scope);
  assert.match(sent[2].prompt,/Retry of task #45/);
  assert.deepEqual(sent.map(s=>s.role),['interface','interface','interface','code','review'],finished.issue);
  assert.ok(sent[3].prompt.includes(hud),'Integration receives the real HUD implementation');
  assert.match(sent[3].prompt,/rerun the HUD automation suite/);
  assert.equal(finished.complete,true,finished.issue);
}

async function unrealSourceRetryScenario(){
  storage.clear();
  const demo={...project,name:'Sky',path:'/games/sky'};
  const tasks=[
    {role:'rigging',goal:'Implement skeletal import, joint mapping and rig tests.',scope:'Tools/Unreal/Import,Source/Sky/Rigging,Source/Sky/Tests/Rigging'},
    {role:'interface',goal:'Implement the native HUD and its tests.',scope:'Source/Sky/UI,Source/Sky/Tests/HUD'},
    {role:'animation',goal:'Build the locomotion solver and import motion sequences.',scope:'Tools/Unreal/Motion,Source/Sky/Motion',dependsOn:[1]},
    // Integration must discover the rig importer through the animation dependency.
    {role:'code',goal:'Integrate the game and package it for desktop.',scope:'Source/Sky,Content,Builds',dependsOn:[2,3]},
    {role:'review',goal:'Test the packaged game.',scope:'',dependsOn:[4]},
  ];
  const plan={...job,started:5,models:[],spec:{...job.spec,project_id:demo.id,engine:'Unreal',model:null,prompt:'Continue building Sky.'},
    reply:JSON.stringify({tasks})};
  const result=(id,spec,reply)=>({id,spec,reply,status:'review',started:10,ended:20,models:[],warnings:[],approvals:[]});
  const rows=[result(44,{...plan.spec,...tasks[1]},'BLOCKED: The HUD needs a fresh module build.'),
    result(43,{...plan.spec,...tasks[0]},'Remaining risk: attachment drift during recovery.\n**BLOCKED: Unreal playback verification.** Temporary level. Serial import remains pending integration.'),plan];
  storage.set('run-plan-14-42-5',JSON.stringify({linked:true,links:{0:43,1:44},staff:{automatic:false,roles:[]},ui:false,post:false}));
  const local={profile:{engine:'Unreal',markers:['Sky.uproject'],checks:[]},entries:[
    {path:'Sky.uproject',kind:'Project',bytes:680},{path:'Source/Sky/Sky.Build.cs',kind:'Script',bytes:924},
  ]};
  const files={
    rigging:['Tools/Unreal/Import/import_skeleton.py','Source/Sky/Rigging/SkyRigSolver.cpp','Source/Sky/Tests/Rigging/SkyRigTests.cpp'],
    interface:['Source/Sky/UI/SkyHUD.cpp','Source/Sky/Tests/HUD/SkyHUDTests.cpp'],
    animation:['Tools/Unreal/Motion/import_motion.py','Source/Sky/Motion/SkyMotionSolver.cpp'],
  };
  const sent=[];
  const board={rows,running:[],refresh:async()=>rows,launch:async spec=>{
    sent.push(spec);
    assert.ok(sent.length<=6,'only the changed player needs another review');
    for(const path of files[spec.role]??[])local.entries.push({path,kind:'Script',bytes:2048,modified:15});
    const child=result(44+sent.length,spec,'Checks passed.');
    rows.unshift(child);return child;
  }};
  let packaged=null,team;
  const tickets=new Set();
  globalThis.window=buildHost(board,async(cmd,args)=>{
    if(cmd==='inspect_game')return local;
    if(cmd==='unreal_installations')return [];
    if(cmd==='latest_build')return verifiedUnreal(args,packaged);
    if(cmd==='package_unreal'){
      assert.equal(args.projectId,demo.id);
      assert.equal(args.automatic,true);
      assert.ok(args.ticket&&!tickets.has(args.ticket));
      tickets.add(args.ticket);
      if(tickets.size===1)throw Error('No packaged Unreal game on disk.');
      packaged=unrealTarget('Sky');
      return packaged;
    }
    throw Error(cmd);
  });
  function Team(){
    team=useBuilds(demo,board,local,[{id:'p',name:'Demo',installed:true,auth:'signed in'}],{current:{}});
    return null;
  }
  async function resume(){
    team.begin(plan);
    const run=team.get(plan);
    for(let i=0;run.active&&i<100;i++)await new Promise(resolve=>setTimeout(resolve,5));
    assert.equal(run.active,false);
    return run;
  }
  render(<Team/>);
  assert.equal(team.paused?.id,plan.id);
  assert.match(team.get(plan).issue,/2 assignments are blocked/);
  assert.deepEqual(team.steps(plan,team.get(plan)).find(t=>t.integration).dependsOn,[2,3]);
  assert.equal(sent.length,0);
  const waiting=await resume();
  assert.deepEqual(sent.map(s=>s.role),['rigging','interface','animation','code'],waiting.issue);
  assert.match(sent[0].prompt,/Retry of task #43/);
  assert.match(sent[1].prompt,/Retry of task #44/);
  for(const spec of [sent[0],sent[2]])assert.doesNotMatch(spec.prompt,/Deliver a self-contained \.glb|Export the supplied skinned character/);
  const integration=sent[3].prompt;
  for(const path of [...files.rigging,...files.animation].filter(path=>!path.includes('/Tests/')))assert.ok(integration.includes(path),path);
  assert.match(integration,/Verify imported assets and Unreal playback/);
  assert.match(integration,/attachment drift/);
  assert.match(integration,/\bPIE\b/);
  assert.doesNotMatch(integration,/Use the final animated GLBs/);
  assert.equal(waiting.complete,false);
  assert.match(waiting.issue,/packaged Unreal game/);
  assert.equal(tickets.size,1);
  assert.equal(packaged,null);
  const finished=await resume();
  assert.deepEqual(sent.map(s=>s.role),['rigging','interface','animation','code','review'],finished.issue);
  assert.equal(tickets.size,2);
  assert.equal(finished.complete,true,finished.issue);
  assert.equal(sent.at(-1).qa.buildId,packaged.build_id);
  assert.equal(sent.at(-1).qa.archive,packaged.archive);
  assert.equal(sent.at(-1).qa.target,packaged.path);
  assert.ok(sent.at(-1).prompt.includes(packaged.path));
  assert.match(sent.at(-1).prompt,/attachment drift/);
  const unchanged=await resume();
  assert.equal(unchanged.complete,true,unchanged.issue);
  assert.equal(sent.length,5,'same player can retain the review');
  packaged={...packaged,build_id:'b'.repeat(64)};
  const replaced=await resume();
  assert.equal(replaced.complete,true,replaced.issue);
  assert.deepEqual(sent.slice(5).map(s=>s.role),['review'],'reuse the writers and retest only the changed archive');
  assert.equal(sent.at(-1).qa.buildId,packaged.build_id);
}

async function unrealBatchScenario(lockedDll=false,replacePlayer=false){
  storage.clear();
  const demo={...project,name:'Sky',path:'/games/sky'};
  const tasks=[
    {role:'rigging',goal:'Implement the skeletal importer.',scope:'Tools/Unreal/Import,Source/Sky/Rigging'},
    {role:'animation',goal:'Implement the motion importer and solver.',scope:'Tools/Unreal/Motion,Source/Sky/Motion',dependsOn:[1]},
    {role:'code',goal:'Bind imported assets and .motion files to the runtime.',scope:'Source/Sky/Runtime,Source/Sky/Tests/Runtime',dependsOn:[2]},
    {role:'code',goal:'Integrate the runtime and package the game.',scope:'Content/Sky,Content/Maps,Source/Sky/Integration,Builds',dependsOn:[3]},
    {role:'review',goal:'Playtest the packaged game.',scope:'',dependsOn:[4]},
  ];
  const plan={...job,id:144,started:5,models:[],spec:{...job.spec,project_id:demo.id,engine:'Unreal',model:null,prompt:'Build Sky.'},
    reply:JSON.stringify({tasks})};
  const result=(id,spec,reply)=>({id,spec,reply,status:'review',started:10,ended:20,models:[],warnings:[],approvals:[]});
  const rows=[result(147,{...plan.spec,...tasks[2]},'BLOCKED: Missing imported assets under Content/Sky and .motion files. Run the skeleton and motion importers first.'),
    result(146,{...plan.spec,...tasks[1]},'Motion solver and importer ready.'),
    result(145,{...plan.spec,...tasks[0]},'Rig solver and importer ready.'),plan];
  const links={0:145,1:146,2:147};
  if(lockedDll){
    rows[0].reply='Runtime bindings complete.';
    rows.unshift(result(148,{...plan.spec,...tasks[3]},'BLOCKED: UnrealEditor-Sky.dll is locked by Unreal Editor. Cannot link the module or package Sky.'));
    links[3]=148;
  }
  storage.set('run-plan-14-144-5',JSON.stringify({linked:true,links,staff:{automatic:false,roles:[]},ui:false,post:false}));
  const scripts=['Tools/Unreal/Import/import_skeleton.py','Source/Sky/Rigging/SkyRigSolver.cpp','Source/Sky/Rigging/SkyRigSolver.h',
    'Tools/Unreal/Motion/import_motion.py','Source/Sky/Motion/SkyMotionSolver.cpp','Source/Sky/Motion/SkyMotionSolver.h',
    'Source/Sky/Tests/Runtime/SkyRuntimeTests.cpp'];
  if(lockedDll)scripts.push('Source/Sky/Runtime/SkyRuntime.cpp');
  const local={profile:{engine:'Unreal',markers:['Sky.uproject'],checks:[]},entries:[
    {path:'Sky.uproject',kind:'Project',bytes:680},...scripts.map(path=>({path,kind:'Script',bytes:2048,modified:15})),
  ]};
  const paths=['Content/Sky/Mesh.uasset','Content/Sky/hero.motion'];
  if(!lockedDll)rows[0].reply+='\nREQUIRED_CONTENT: '+JSON.stringify(paths);
  const target=unrealTarget('Sky');
  const sent=[],checks=[];
  let team,allowVerify=false,verified=false,packaged=false,rechecked=false;
  const board={rows,running:[],refresh:async()=>rows,launch:async spec=>{
    sent.push(spec);
    assert.ok(sent.length<=5,'asset preparation must not loop');
    const stage=spec.prompt.startsWith('Role - Unreal asset preparation');
    if(!lockedDll&&!stage)assert.ok(verified,'no runtime, integration or QA before native verification');
    if(spec.role==='review')assert.ok(packaged&&rechecked,'no QA before package verification');
    if(spec.scope===tasks[2].scope)local.entries.push({path:'Source/Sky/Runtime/SkyRuntime.cpp',kind:'Script',bytes:3024,modified:15});
    const child=result(rows[0].id+1,spec,stage?'Imports ready.\nLOADED_FILES: '+JSON.stringify(Object.fromEntries(paths.map(p=>[p,4096])))+'\nSTAGED_FILES: '+JSON.stringify(paths):'Checks passed.');
    rows.unshift(child);return child;
  }};
  globalThis.window=buildHost(board,async(cmd,args)=>{
    if(cmd==='inspect_game')return local;
    if(cmd==='unreal_installations')return [];
    if(cmd==='verify_unreal_content'){
      checks.push(args);
      if(!allowVerify)throw Error('Missing staged file Content/Sky/hero.motion');
      verified=true;
      return;
    }
    if(cmd==='latest_build'){
      assert.equal(sent.at(-1)?.scope,tasks[3].scope,'verify the package after Integration');
      if(args.since!==undefined)packaged=true;
      else{
        assert.ok(packaged,'Integration must verify the new build before QA selects an archive');
        rechecked=true;
      }
      return verifiedUnreal(args,replacePlayer&&rechecked?{...target,build_id:'replacement'}:target);
    }
    throw Error(cmd);
  });
  function Team(){
    team=useBuilds(demo,board,local,[{id:'p',name:'Demo',installed:true,auth:'signed in'}],{current:{}});
    return null;
  }
  async function settled(){
    const run=team.get(plan);
    for(let i=0;run.active&&i<100;i++)await new Promise(resolve=>setTimeout(resolve,5));
    assert.equal(run.active,false);
    assert.deepEqual([run.links[0],run.links[1]],[145,146],'completed rigging and animation stay linked');
    return run;
  }
  render(<Team/>);
  assert.equal(team.paused?.id,plan.id);
  if(lockedDll){
    assert.match(team.get(plan).issue,/UnrealEditor-Sky\.dll is locked/);
    assert.equal(sent.length,0);
    team.begin(plan);
    const finished=await settled();
    assert.equal(finished.links[2],147,'Continue preserves the completed runtime task');
    if(replacePlayer){
      assert.equal(finished.complete,false);
      assert.match(finished.issue,/packaged game changed after integration/i);
      assert.deepEqual(sent.map(s=>s.role),['code'],'a replaced executable must never reach QA');
      return;
    }
    assert.deepEqual(sent.map(s=>[s.role,s.scope,s.unreal_batch]),[
      ['code',tasks[3].scope,'integration'],['review','',undefined],
    ],finished.issue);
    assert.match(sent[0].prompt,/Retry of task #148/);
    assert.ok(sent[1].prompt.includes(target.path));
    assert.equal(finished.complete,true,finished.issue);
    return;
  }
  const card=render(<DirectorPlan builds={team} job={plan}/>);
  assert.match(card,/Prepare assets &amp; retry/);
  assert.ok(card.includes('<code>Content/Sky</code>'));
  await assert.rejects(team.prepareAssets(plan,2,146));
  assert.deepEqual(team.get(plan).links,links);
  assert.equal(sent.length,0);
  await team.prepareAssets(plan,2,147);
  const waiting=await settled();
  const stage=team.steps(plan,waiting).find(t=>t.prepareAssets);
  assert.equal(stage?.scope,'Content/Sky');
  assert.deepEqual(sent.map(s=>s.scope),['Content/Sky'],waiting.issue);
  assert.match(sent[0].prompt,/^Role - Unreal asset preparation/);
  assert.match(sent[0].prompt,/STAGED_FILES/);
  for(const tool of ['import_skeleton.py','import_motion.py'])assert.ok(sent[0].prompt.includes(tool));
  assert.doesNotMatch(sent[0].prompt,/RunUAT|Bind clips to real simulation|Trace animation playback/);
  const expected={projectId:demo.id,scope:'Content/Sky',paths,loadedBytes:[4096,4096]};
  assert.deepEqual(checks,[expected]);
  assert.match(waiting.issue,/hero\.motion/);
  assert.equal(waiting.complete,false);

  allowVerify=true;
  local.entries.push(...paths.map(path=>({path,kind:'Asset',bytes:4096,modified:15})));
  team.begin(plan);
  const finished=await settled();
  assert.deepEqual(checks,[expected,expected]);
  assert.deepEqual(sent.map(s=>s.scope),['Content/Sky','Content/Sky',tasks[2].scope,tasks[3].scope,''],finished.issue);
  assert.deepEqual(sent.map(s=>s.unreal_batch),['prepare','prepare',undefined,'integration',undefined]);
  assert.match(sent[1].prompt,/^Role - Unreal asset preparation/);
  assert.ok(sent[2].prompt.includes('Content/Sky/hero.motion'));
  assert.ok(sent[3].prompt.includes('Content/Sky/hero.motion'));
  assert.equal(sent[4].role,'review');
  assert.ok(sent[4].prompt.includes(target.path));
  assert.equal(finished.complete,true,finished.issue);
}

async function draftAmendmentScenario(){
  storage.clear();
  const local={...index,entries:[],profile:{engine:'Unreal',markers:[],checks:[]}};
  const plan={...job,started:8,status:'running',spec:{...job.spec,project_id:14,engine:'Unreal',prompt:'Draft for review.'},reply:''};
  const rows=[plan],sent=[];
  const board={rows,running:[],refresh:async()=>rows,launch:async spec=>{sent.push(spec);throw Error('Unexpected specialist')}};
  const agents=[{id:'p',name:'Demo',installed:true,auth:'signed in'}];
  globalThis.window=buildHost(board,async cmd=>assert.fail(cmd));
  let team;
  function Test(){
    team=useBuilds(project,board,local,agents,{current:{}});
    return null;
  }
  render(<Test/>);
  team.begin(plan,{planOnly:true,staff:{automatic:false,roles:[]}});
  const run=team.get(plan);
  const release=team.holdPlan(plan.id);
  assert.equal(typeof release,'function');
  plan.reply=JSON.stringify({tasks:[{role:'code',goal:'Integrate the game.',scope:'Source, Builds, Demo.uproject'}]});
  plan.status='review';
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(run.active,true,'the draft waits for the outstanding Director turn');
  assert.equal(await team.amendPlan(plan,['animation'],'Check landings.'),'pending');
  release();
  for(let i=0;run.active&&i<60;i++)await new Promise(resolve=>setTimeout(resolve,25));
  assert.equal(run.active,false);
  assert.equal(run.issue,'');
  assert.equal(run.planOnly,true);
  const animator=team.steps(plan,run).find(t=>t.role==='animation');
  assert.equal(run.revisions[animator.slot],'Check landings.');
  assert.equal(await team.amendPlan(plan,['animation'],'Check takeoff too.'),'saved');
  assert.equal(plan.run_state.state.revisions[animator.slot],'Check landings.\nCheck takeoff too.');
  storage.clear(); // A fresh window must restore the native checkpoint.
  render(<Test/>);
  const restored=team.get(plan);
  assert.equal(restored.revisions[animator.slot],'Check landings.\nCheck takeoff too.');
  assert.equal(restored.planOnly,true);
  assert.equal(sent.length,0);
  await assert.rejects(team.startWhenReady(plan),/no longer being drafted/);
}

async function readinessScenario(recovery){
  storage.clear();
  const demo={...project,name:'Demo',path:'/games/demo'};
  const local={...index,entries:[],profile:{engine:'Auto',markers:[],checks:[]}};
  const tasks=recovery?[
    {role:'concept',goal:'Draw the hero and the court.',scope:'Art/References'},
    {role:'code',goal:'Create gameplay.',scope:'RiftCourt/Assets/Scripts/Player.cs',dependsOn:[1]},
    {role:'code',goal:'Integrate gameplay and export the game.',scope:'RiftCourt/Assets/Scenes/Demo.unity',dependsOn:[2]},
  ]:[{role:'code',goal:'Integrate gameplay and package the game.',scope:'Demo.uproject, Source, Builds'}];
  const plan={...job,started:5,models:[],spec:{...job.spec,project_id:demo.id,prompt:'Build the demo.',engine:'Auto',model:null},reply:JSON.stringify({tasks})};
  const rows=[plan],sent=[];
  const result=(id,spec,reply)=>({id,spec,reply,status:'review',started:10,ended:20,models:[],warnings:[],approvals:[]});
  const options={staff:{automatic:false,roles:[]},ui:false,post:false};
  const references=['Art/References/plan-42/hero.png','Art/References/plan-42/court.png'];
  const links={0:43,1:44,2:45};
  const install={version:'5.9',editor:'D:/VerifiedUE/Engine/Binaries/Win64/UnrealEditor.exe',uat:'D:/VerifiedUE/Engine/Build/BatchFiles/RunUAT.bat'};
  if(recovery){
    local.entries=references.map(path=>({path,kind:'Image',bytes:1234}));
    // Older providers joined progress and the final blocker without a newline.
    rows.push(result(43,{...plan.spec,...tasks[0],scope:'Art/References/plan-42'},'Art delivered.'),
      result(44,{...plan.spec,...tasks[1]},'Checked the scripts.BLOCKED: Missing runtime scripts.'),
      result(45,{...plan.spec,...tasks[2]},'Inspected the scene.BLOCKED: Missing runtime player.'));
    storage.set('run-plan-14-42-5',JSON.stringify({...options,linked:true,links,complete:true,references,review:'approved',
      issue:'QA is waiting. I found no game entry point under the project root.'}));
  }
  const target=unrealTarget('Demo');
  const board={rows,running:[],refresh:async()=>rows,launch:async spec=>{
    sent.push(spec);
    if(recovery){
      // Stop at dispatch so a new planner cannot start specialists in this fixture.
      const planner={...result(46,spec,''),status:'failed',activity:'Fixture stopped at planner.'};
      rows.unshift(planner);return planner;
    }
    assert.ok(sent.length<=3,'missing output must not cause an automatic retry');
    if(spec.role==='code'&&sent.length===2)local.entries.push({path:'Demo.uproject',kind:'Project',bytes:125});
    const child=result(42+sent.length,spec,'Done.');
    rows.unshift(child);return child;
  }};
  globalThis.window=buildHost(board,async(cmd,args)=>{
    if(cmd==='inspect_game')return local;
    if(cmd==='unreal_installations')return recovery?[install]:[];
    if(cmd==='latest_build')return verifiedUnreal(args,local.entries.length?target:null);
    throw Error(cmd);
  });
  let team;
  function Team(){
    team=useBuilds(demo,board,local,[{id:'p',name:'Demo',installed:true,auth:'signed in'}],{current:{}});
    return null;
  }
  render(<Team/>);
  async function settled(job=plan){
    const run=team.get(job);
    for(let i=0;run.active&&i<100;i++)await new Promise(resolve=>setTimeout(resolve,5));
    assert.equal(run.active,false);
    return run;
  }
  if(recovery){
    const run=team.get(plan);
    assert.equal(run.complete,false);
    for(const part of ['Missing runtime scripts','Missing runtime player','Unity','RiftCourt','root'])assert.ok(run.issue.includes(part),run.issue);
    assert.doesNotMatch(run.issue,/QA is waiting/);
    assert.equal(sent.length,0);
    await assert.rejects(team.resume(plan,'p',null),/RiftCourt/);
    assert.equal(sent.length,0);
    const history=[{who:'you',text:"It's Unreal"}];
    // The Director has already confirmed and saved the engine selection.
    if(recovery==='build')storage.set('engine-14','Unreal');
    const id=await team.request(recovery,recovery==='build'?'Build it':'Go ahead',history,'',demo.name,'Unreal','p',null);
    assert.equal(id,46);
    const next=await settled(rows.find(row=>row.id===id));
    assert.deepEqual(sent.map(s=>[s.role,s.engine]),[['orchestrator','Unreal']]);
    for(const path of [install.editor,install.uat,...references])assert.ok(sent[0].prompt.includes(path),path);
    // The native attachment loader rejects generated art outside the Provided folder.
    assert.ok(!sent[0].inputs?.some(path=>references.includes(path)));
    assert.equal(next.issue,'Fixture stopped at planner.');
    assert.equal(next.planOnly,false);
    assert.equal(next.artFirst,false);
    assert.deepEqual(next.references,references);
    assert.deepEqual(team.get(plan).links,links);
    assert.deepEqual(JSON.parse(storage.get('run-plan-14-42-5')).links,links);
    return;
  }
  team.begin(plan,options);
  const failed=await settled();
  assert.deepEqual(sent.map(s=>s.role),['code'],failed.issue);
  assert.equal(failed.complete,false);
  assert.match(failed.issue,/\.uproject|package/i);
  assert.ok(failed.missing?.[43],failed.issue);
  await team.resume(plan,'p',null);
  const retried=await settled();
  assert.equal(retried.issue,'');
  assert.equal(retried.complete,true);
  assert.deepEqual(sent.map(s=>s.role),['code','code','review']);
  assert.ok(sent.every(s=>s.engine==='Unreal'));
  assert.equal(retried.entry,target.path);
  assert.ok(sent.at(-1).prompt.includes(target.path));
}

// Exercise the public Director entry point, including the live turn token.
// The provider decides on the action. The harness never routes by wording.
function scriptedDirector(action,projectId=project.id){
  let listener,prompt;
  const api=window.__TAURI__;
  const invoke=api.core.invoke;
  api.event={listen:async(_,fn)=>{listener=fn;return()=>{}}};
  api.core.invoke=async(cmd,args)=>{
    if(cmd==='director_connect')return {session_id:'s'};
    if(cmd!=='acp_prompt')return invoke(cmd,args);
    prompt=args.text;
    const context=JSON.parse(args.text.match(/Tool context (.+)\n/)[1]);
    const text=typeof action==='string'?action:'<<<STUDIO>>>'+JSON.stringify({...context,...action});
    listener({payload:{agentId:'director',projectId,kind:'agent_message_chunk',update:{content:{text}}}});
    return {stop_reason:'end_turn'};
  };
  return ()=>prompt;
}
async function customAgentScenario(allowed){
  storage.clear();
  const scout={id:'custom-'+'a'.repeat(32),name:'Slope scout',role:'world',description:'For snowy paths and shortcuts.',
    prompt:'Measure each slope in degrees.\nMark the steepest bend with a red flag.',enabled:true};
  const manual={...scout,id:'custom-'+'b'.repeat(32),name:'Indoor scout',description:'For enclosed rooms.',prompt:'Check every doorway.',enabled:false};
  storage.set('director-draft-14',nextSteps[1][2]);
  const tasks=[
    {role:'world',customAgentId:allowed?scout.id:manual.id,scope:'Assets/Town.unity',goal:'Create a second level.'},
    {role:'code',scope:'Assets/Jump.cs',goal:'Integrate the new level.',dependsOn:[1]},
    {role:'review',scope:'',goal:'Check the level.'},
  ];
  const game=structuredClone(index);
  game.profile.markers=['Assets','ProjectSettings/ProjectVersion.txt','Packages/manifest.json'];
  const rows=[];
  const board={rows,running:[],refresh:async()=>rows,launch:async spec=>{
    const file=game.entries.find(f=>f.path===spec.scope);
    if(file)file.fixtureVersion=2;
    const reply=spec.role==='orchestrator'?JSON.stringify({tasks}):spec.role==='review'?'PASS: tested both levels':'done';
    const row={id:rows.length+1,started:1,status:'review',reply,approvals:[],warnings:[],models:[],spec};
    rows.unshift(row);return row;
  }};
  globalThis.window=buildHost(board,async cmd=>{
    if(cmd==='inspect_game')return game;
    if(cmd==='latest_build')return {kind:'Windows',path:'Builds/Snow.exe',assets_at:5,code_at:4};
    assert.fail(cmd);
  });
  writeCustomAgents(project.id,[scout,manual]);
  const chatPrompt=scriptedDirector({tool:'build'});
  const agents=[{id:'p',name:'Demo',installed:true,auth:'signed in'}];
  let team,director;
  function Team(){
    team=useBuilds(project,board,game,agents,{current:{}});
    director=useDirector(project,agents,()=>{},team,game);
    return null;
  }
  render(<Team/>);
  await director.send({title:'Snow Day',art:'3D'},'Unity');
  const plan=rows.find(j=>j.spec.role==='orchestrator');
  assert.ok(plan,'the Director requested a plan');
  const run=team.get(plan);
  for(let i=0;run.active&&i<100;i++)await new Promise(resolve=>setTimeout(resolve,10));
  for(const [stage,prompt] of [['chat',chatPrompt()],['planning',plan.spec.prompt]]){
    for(const field of [scout.name,scout.description,scout.id])assert.ok(prompt.includes(field),stage+' roster should include '+field);
    for(const field of [...scout.prompt.split('\n'),manual.name,manual.description,manual.id,manual.prompt])
      assert.ok(!prompt.includes(field),stage+' should only see enabled agent descriptions');
  }
  if(!allowed){
    assert.match(run.issue,/manual only/i);
    assert.equal(rows.length,1,'a disabled assignment must pause before launching any workers');
    return;
  }
  assert.equal(run.issue,'');
  assert.equal(run.complete,true);
  const workers=rows.slice(0,-1).reverse().map(j=>j.spec);
  assert.deepEqual(workers.map(w=>w.role),['world','code','review']);
  assert.equal(workers[0].scope,tasks[0].scope);
  assert.ok(workers[0].prompt.includes(scout.name)&&workers[0].prompt.includes(scout.prompt));
  assert.ok(workers.slice(1).every(w=>scout.prompt.split('\n').every(line=>!w.prompt.includes(line))));
  assert.ok(render(<DirectorPlan job={plan} builds={team}/>).includes(scout.name),'the plan names the custom specialist');
}
async function directionScenario(){
  const direction='Keep the arc and the landing bell.';
  const agents=[{id:'p',name:'Demo',installed:true,auth:'signed in'}];
  const calls=[];
  const team={board:{rows:[]},currentPlanId:()=>0,request:async(...args)=>calls.push(args)};
  let director;
  function Chat({game=null}){
    director=useDirector(game,agents,()=>{},team,null,-7);
    return null;
  }
  for(const outcome of ['cancel','failed','created','pivot','existing']){
    storage.clear();calls.length=0;
    const existing=outcome==='existing';
    const tool=existing?'build':'plan';
    const request=outcome==='pivot'?'Actually, I want a climbing game where bells mark ledges. Plan it.':'Yes, use the second one.';
    if(outcome==='pivot')storage.set('director--7',JSON.stringify({lines:[{who:'you',text:'A kart racing game.'}]}));
    storage.set(existing?'director-draft-14':'director-draft--7',request);
    globalThis.window={__TAURI__:{core:{invoke:async cmd=>assert.fail(cmd)}}};
    scriptedDirector({tool,direction},existing?project.id:0);
    render(<Chat game={existing?project:null}/>);
    await director.send({},'Unity');
    if(!existing){
      assert.ok(JSON.parse(storage.get('director--7')).lines.at(-1).queued);
      assert.ok(![...storage.values()].some(s=>s.includes(direction)));
      assert.equal(calls.length,0);
      if(outcome==='cancel')director.cancelCreation();
      carryConcept(-7,project.id,outcome==='failed'?'Could not transfer art':undefined);
      render(<Chat game={{...project,id:15}}/>);
      assert.ok(!director.takeHandoff(request));
      render(<Chat game={project}/>);
      assert.ok(!director.takeHandoff('Another request'));
      const queued=director.takeHandoff(request);
      assert.ok(!director.takeHandoff(request));
      if(outcome==='cancel'||outcome==='failed'){
        assert.ok(!queued);
        assert.equal(director.thread.draft,request);
        continue;
      }
      assert.ok(queued);
      await director.send({},'Unity',{queued});
    }
    assert.equal(calls.length,1);
    assert.deepEqual(calls[0].slice(0,2),[tool,request]);
    if(outcome==='pivot')assert.deepEqual(calls[0][2],[]);
    assert.equal(calls[0][5],'Unity');
    assert.equal(calls[0][11],direction);
    assert.ok(!JSON.stringify(calls[0].slice(0,11)).includes(direction));
  }
}
async function stopScenario(style){
  storage.clear();
  const artist={role:'character-3d',goal:'Build a separate hero.',scope:'Assets/Hero'};
  const plan={...job,started:10,spec:{...job.spec,project_id:14,prompt:'3D project',inputs:['Art/References/Provided/hero.png']},reply:JSON.stringify({tasks:[
    artist,{role:'shaders',goal:'Improve lighting.',scope:'Assets/Shaders'},
    {role:'code',goal:'Integrate changes.',scope:'Assets/Main.cs',dependsOn:[1,2]}]})};
  const rows=[plan,{id:78,status:'running',spec:{...artist,project_id:14}},{id:79,status:'running',spec:{role:'shaders',project_id:14}}];
  const board={rows,running:rows.slice(1),refresh:async()=>rows};
  const agents=[{id:'codex',name:'Demo',installed:true,auth:'signed in'}];
  const calls=[];
  globalThis.window=buildHost(board,async(cmd,args)=>{
    calls.push([cmd,args]);
    if(cmd==='cancel_job'&&style!=='unconfirmed')rows[1].status='cancelled';
  });
  const key='run-plan-14-42-10';
  storage.set(key,JSON.stringify({links:{1:78,2:79},references:[],artFirst:false,ui:false}));
  let director,team;
  function Context(){
    team=useBuilds(project,board,index,agents,{current:{}});
    director=useDirector(project,style==='offline'?[]:agents,()=>{},team,index);
    return null;
  }
  render(<Context/>);
  assert.equal(team.steps(plan,team.get(plan))[0].slot,1);
  const offer={plan:plan.id,role:artist.role,slot:1,job:78};
  if(style!=='offline'){
    const ask=async(text,reply)=>{
      storage.set('director-draft-14',text);
      scriptedDirector(reply);
      render(<Context/>);
      await director.send({},'Unity');
      assert.deepEqual(calls,[]);
      return JSON.parse(storage.get('director-14')).lines.at(-1).text;
    };
    if(style==='accept'||style==='stale'){
      assert.match(await ask('why are you making a new player model?','We could use the existing rig.'),/existing rig/);
    }
    assert.match(await ask(style==='accept'?'yeah do that please':'please stop the character artist?',
      {tool:'remove',step:1,role:artist.role}),/Stop step 1/);
    if(style==='stale'){
      storage.set(key,JSON.stringify({links:{1:80,2:79},references:[],artFirst:false,ui:false}));
      render(<Context/>);
      assert.match(await team.control({offer,role:artist.role}),/No task was stopped/);
      assert.deepEqual(calls,[]);return;
    }
  }
  const reply=await team.control({offer,role:artist.role});
  assert.deepEqual(calls,[['cancel_job',{projectId:14,id:78}]]);
  assert.equal(rows[2].status,'running');
  assert.match(reply,style==='unconfirmed'?/still waiting/:/Stopped 3D character artist/);
  assert.deepEqual(JSON.parse(storage.get(key)).skipped,[1]);
  const remaining=team.steps(plan,team.get(plan));
  assert.deepEqual(remaining.map(t=>t.role),['shaders','code','review']);
  assert.deepEqual(remaining[1].dependsOn,[1]);
}
async function designScenario(){
  storage.clear();
  const agents=[{id:'p',name:'Demo',installed:true,auth:'signed in'}];
  const rows=[];
  const local={...index,profile:{...index.profile,markers:['Assets','ProjectSettings/ProjectVersion.txt','Packages/manifest.json']}};
  const subjects=['Hero','Market Guard','Merchant','Door','Lantern','Market','Temple'];
  const data={details:{loop:'Collect tokens and trade them for rides.'},tasks:[
    {role:'concept',scope:'Art/References',goal:'Draw separate images.',subjects},
    {role:'code',scope:'Assets/Jump.cs',goal:'Integrate references.',dependsOn:[1]},
    {role:'review',scope:'',goal:'Check the fair.',dependsOn:[2]},
  ]};
  const board={rows,running:[],refresh:async()=>rows,launch:async spec=>{
    const j={id:rows.length+1,started:Math.floor(Date.now()/1000),status:'review',approvals:[],models:[],spec,
      reply:spec.role==='orchestrator'?JSON.stringify(data):spec.role==='review'?'PASS: loop tested':'done'};
    rows.unshift(j);return j;
  }};
  let listener;
  globalThis.createImageBitmap=async()=>({width:512,height:512,close(){}});
  globalThis.window=buildHost(board,async(cmd,args)=>{
    if(cmd==='director_connect')return {session_id:'s'};
    if(cmd==='acp_prompt'){
      assert.ok(args.text.includes('Developer message\nmake our game an icy fair.')&&!args.text.includes('Hey Director'));
      const text='Welcome to the fair.\n<<<DETAILS>>>{"title":"Ice Fair","art":"Ink"}';
      listener({payload:{agentId:'director',projectId:14,kind:'agent_message_chunk',update:{content:{text}}}});
      return {stop_reason:'end_turn'};
    }
    if(cmd==='inspect_game')return local;
    if(cmd==='read_asset')return new TextEncoder().encode(args.path.split('/').pop()).buffer;
    if(cmd==='latest_build')return {kind:'Windows',path:'Builds/Snow.exe'};
    throw Error(cmd);
  },{listen:async(_,fn)=>{listener=fn;return()=>{}}});
  let team,director;
  function Team(){
    team=useBuilds(project,board,local,agents,{current:{}});
    director=useDirector(project,agents,()=>{},team,local);
    return null;
  }
  storage.set('director-draft-14','/no-prose please build a game.');
  render(<Team/>);
  await director.send({},'Unity');
  assert.equal(rows.length,0);
  assert.equal(storage.get('director-14'),undefined);
  storage.set('director-draft-14','Hey Director, please make our game an icy fair. Thanks!');
  render(<Team/>);
  await director.send({},'Unity');
  assert.equal(JSON.parse(storage.get('director-14')).lines[0].text,'Hey Director, please make our game an icy fair. Thanks!');
  assert.equal(getDetails(14).title,'Ice Fair');
  const id=await team.request('build','Draw concept art for the market.',[],'','Ice Fair','Unity','p',null);
  const plan=rows.find(j=>j.id===id);
  async function wait(){
    for(let i=0;team.get(plan).active&&i<100;i++)await new Promise(r=>setTimeout(r,10));
    assert.equal(team.get(plan).issue,'');
  }
  await wait();
  assert.equal(team.get(plan).review,'pending');
  assert.equal(team.get(plan).references.length,7);
  assert.deepEqual(rows.map(j=>j.spec.role),['concept','orchestrator']);
  const review=render(<ConceptReview job={plan} builds={team}/>);
  assert.ok(review.includes('Market Guard')&&review.includes('Feedback for'));
  await team.decide(plan,'Change only 02-Market-Guard.png. Red scarf.');
  await wait();
  assert.match(rows[0].spec.prompt,/Copy unmodified subjects/);
  assert.ok(team.get(plan).references.every(p=>p.includes('/revision-1/')));
  await team.decide(plan);
  await wait();
  assert.equal(team.get(plan).complete,true);
  const wired=rows.find(j=>j.spec.role==='code');
  assert.ok(wired.spec.prompt.includes(data.details.loop)&&wired.spec.prompt.includes('revision-1/07-Temple.png'));
  delete globalThis.createImageBitmap;
}
import {assetDraft} from '../ui/src/assetInstall.ts';
import {motionDraft,motionPacks,motionPath} from '../ui/src/motionLibraryData.ts';
import {motionCredit} from '../ui/src/teamDispatch.ts';
async function runScenario(mode,request,tasks,player='Builds/Snow.exe',provided=[],attachments=[],lines=[]){
  const local={...index,entries:structuredClone(index.entries),profile:{...index.profile,markers:['Assets','ProjectSettings/ProjectVersion.txt','Packages/manifest.json']}};
  if(request.includes('Recipe · motion-clip'))local.entries.push({kind:'GLB',path:motionPath(motionPacks[0]),bytes:motionPacks[0].bytes});
  const rows=[];
  const board={rows,running:[],refresh:async()=>rows,launch:async spec=>{
    const output=local.entries.find(f=>f.path===spec.scope);
    if(output)output.fixtureVersion=rows.length+1;
    if(spec.role==='animation'&&spec.scope.startsWith('Assets/Animations/'))
      local.entries.push({path:spec.scope+'/Walk.anim',kind:'Animation',bytes:2400,modified:3});
    const file={narrative:'script.json','cinematic-director':'shots.json',storyboard:'shot-001.png',cinematography:'Shots.playable','cinematic-animation':'Turn.anim','cinematic-engineering':'Intro.cs'}[spec.role];
    if(file)local.entries.push({path:spec.scope+'/'+file,kind:'Cinematic',bytes:320});
    const j={id:rows.length+1,started:1,status:'review',reply:spec.role==='orchestrator'?JSON.stringify({tasks}):spec.role==='review'?'PASS: loop and retry tested':'done',approvals:[],models:[],spec};
    rows.unshift(j);return j;
  }};
  globalThis.window=buildHost(board,async(cmd,args)=>{
    if(cmd==='install_motion'){
      assert.equal(args.projectId,14);
      assert.equal(args.packId,motionPacks[0].id);
      assert.equal(rows.length,0,'verify source before planner dispatch');
      return {path:motionPath(motionPacks[0]),reused:true};
    }
    if(cmd==='save_inputs'){
      assert.equal(args.projectId,14);
      assert.equal(args.art,false);
      if(args.attachments[0]?.name==='Crate.glb')return ['StudioInputs/Crate.glb'];
      assert.deepEqual(args.attachments,[{name:'levels.md',data:'SGVsbG8='}]);
      return ['StudioInputs/levels.md'];
    }
      if(cmd==='read_source'&&args.path.endsWith('/Script/script.json'))return '{"beats":["Reveal"]}';
      if(cmd==='read_source'&&args.path.endsWith('/Direction/shots.json'))return '{"shots":[{"id":"shot-001","caption":"Reveal","seconds":3}]}';
      if(cmd==='read_asset'&&args.path.endsWith('/Storyboard/shot-001.png'))return new Uint8Array([1,2,3]).buffer;
      if(cmd==='read_asset'&&args.path.endsWith('/Walk.anim'))return new TextEncoder().encode('--- !u!74 &7400000\nAnimationClip:\n  m_FloatCurves:\n  - curve:\n      m_Curve:\n      - time: 0\n        value: 0\n      - time: 1\n        value: 1\n').buffer;
      assert.ok(cmd==='inspect_game'||cmd==='latest_build');
    return cmd==='inspect_game'?local:player?{kind:'Windows',path:player,assets_at:5,code_at:4}:{kind:'Unity project',path:'ProjectSettings/ProjectVersion.txt'};
  });
  let team,director;
  const agents=[{id:'p',name:'Demo',installed:true,auth:'signed in'}];
  function Team(){
    team=useBuilds(project,board,local,agents,{current:{}});
    director=useDirector(project,agents,()=>{},team,local);
    return null;
  }
  storage.clear();
  if(mode==='recover'){
    rows.push({...job,started:1,spec:{...job.spec,project_id:14,prompt:'Current developer request\n'+request},reply:JSON.stringify({tasks})});
    storage.set('run-plan-14-42-1',JSON.stringify({issue:'Error: I couldn’t read a complete plan. No specialists started. Ask me to build again.',
      reuseActors:true,iteration:'change',assets:[],links:{},artFirst:false,linked:true}));
  }
  if(mode==='verbatim')storage.set('no-prose-14','off');
  storage.set('director-draft-14',mode==='recover'?'continue':request);
  render(<Team/>);
  let id;
  if(mode==='asset'){
    await director.startAsset(request,attachments[0],'Unity');
    id=JSON.parse(storage.get('director-14')).lines.at(-1).planId;
  }else if(mode==='recover'||mode==='dispatch'){
    if(mode==='recover'){
      assert.equal(rows.length,1);
      assert.equal(team.paused.id,42);
      assert.equal(team.get(rows[0]).recovered,true);
      assert.equal(team.get(rows[0]).active,false);
      assert.equal(team.get(rows[0]).issue,'');
    }
    scriptedDirector({tool:mode==='recover'?'resume':'build'});
    await director.send({title:'Snow Day',art:'3D'},'Unity');
    id=JSON.parse(storage.get('director-14')).lines.at(-1).planId;
    assert.equal(id,mode==='recover'?42:1);
  }else id=await team.request(mode,request,lines,'3D playable hero character','Snow Day','Unity','p',null,attachments,provided);
  const run=team.get(rows.find(j=>j.id===id));
  for(let i=0;run.active&&i<40;i++)await new Promise(resolve=>setTimeout(resolve,10));
  assert.equal(run.issue,'');
  assert.equal(run.complete,true);
  if(request.includes('Recipe · motion-clip')){
    const output=local.entries.find(f=>f.path.endsWith('/Walk.anim'));
    const digest=createHash('sha256').update(JSON.stringify([output.path,output.bytes,output.fixtureVersion])).digest('hex');
    const suggestion=motionCredit(rows,project.id,output.path,digest);
    assert.equal(suggestion?.source,motionPath(motionPacks[0]));
    assert.equal(suggestion?.clip,'Sprint_Loop');
    assert.equal(motionCredit(rows,project.id,output.path,'changed'),undefined);
  }
  return [...rows].reverse().map(j=>j.spec);
}
(async()=>{
  for(const allowed of [true,false])await customAgentScenario(allowed);
  await directionScenario();
  await designScenario();
  await draftAmendmentScenario();
  await checkoutScenario();
  for(const mode of ['upgrade','restart','auto','stale','damaged','partial','repeat'])await rigScenario(mode);
  for(const complete of [false,true])await revisionScenario(complete);
  await unrealHudRetryScenario();
  await unrealSourceRetryScenario();
  await unrealBatchScenario(true);
  await unrealBatchScenario(true,true);
  await unrealBatchScenario();
  for(const recovery of ['build','resume',undefined])await readinessScenario(recovery);
  const tasks=[{role:'review',scope:'',goal:'Check the level.'}];
  const library=motionPacks[0];
  for(const input of [motionDraft(library,'Sprint_Loop',motionPath(library)),'Add free online sprint animations to the character.']){
    const jobs=await runScenario('dispatch',input,tasks);
    assert.deepEqual(jobs.map(j=>j.role),['orchestrator','animation','code','review']);
    for(const j of jobs){
      assert.ok(j.prompt.includes(motionPath(library)),j.role);
      assert.match(j.prompt,/Sprint_Loop/);
      assert.match(j.prompt,/CC0 1.0/);
    }
    assert.match(jobs[1].prompt,/map the source joints/);
    assert.match(jobs[2].prompt,/Walk.anim/);
  }
  for(const request of ['good builf the new animations','alright build the new animations now']){
    const sent=await runScenario('dispatch',request,tasks);
    assert.deepEqual(sent.map(t=>t.role),['orchestrator','animation','code','review']);
    const body=request.startsWith('good')?'build the new animations':'build the new animations now';
    assert.equal(JSON.parse(storage.get('director-14')).lines[0].text,request);
    assert.ok(sent.every(s=>s.prompt.includes(body)&&!s.prompt.includes(request)));
    assert.match(sent[0].prompt,/independent joint timing/);
    assert.match(sent[1].prompt,/native Unity \.anim/);
    assert.match(sent[1].prompt,/center of mass/);
    assert.match(sent[2].prompt,/Walk.anim/);
    assert.match(sent[2].prompt,/movement overlays preserve/);
    assert.match(sent[2].prompt,/Fix the weakest transition/);
    assert.match(sent[3].prompt,/gameplay camera at normal and quarter speed/);
    assert.match(sent[3].prompt,/Leave fixes to the implementation team/);
    assert.match(sent[3].prompt,/data 5, gameplay 4/);
  }
  const unedited='alright build the new animations now';
  const original=await runScenario('verbatim',unedited,tasks);
  assert.ok(original[0].prompt.includes(unedited)&&original[1].prompt.includes(unedited));
  const longScope=['Assets/Jump.cs',...Array.from({length:16},(_,i)=>'Assets/Characters/Runtime/HeroAnimation'+i+'.cs')].join(',');
  const recovered=await runScenario('recover','you gotta make new beautiful animations',[
    {role:'animation',scope:'Assets/Animations/Hero',goal:'Author a new walk cycle.'},
    {role:'code',scope:longScope,goal:'Integrate hero clips.',dependsOn:[1]},...tasks]);
  assert.deepEqual(recovered.map(t=>t.role),['orchestrator','animation','code','review']);
  assert.equal(recovered[2].scope,longScope);
  assert.doesNotMatch(recovered[1].prompt,/Deliver a self-contained .glb/);
  assert.match(recovered[1].prompt,/uniform smoothstep/);
  assert.match(recovered[3].prompt,/Compare contact frames/);
    for(const style of ['direct','accept','stale','offline','unconfirmed'])await stopScenario(style);
    const motion=await runScenario('build',"build it lets go'",[
      {role:'character-3d',scope:'Assets/Characters',goal:'Make a new player model.'},
      {role:'animation',scope:'Assets/Jump.cs',goal:'Blend attacks using existing rig and clips from Hero.glb.',dependsOn:[1]},
      {role:'technical-art',scope:'Assets/Jump.cs',goal:'Add procedural effects.',dependsOn:[2]},
      {role:'code',scope:'Assets/Jump.cs',goal:'Integrate the changes.',dependsOn:[3]},...tasks],
      'Builds/Snow.exe',[],[],[{who:'you',text:'We need more fluid animations and better toon shading.'},
        {who:'director',text:'A new hero model could be an option.'},{who:'you',text:'yes agreed'}]);
    assert.deepEqual(motion.map(t=>t.role),['orchestrator','animation','technical-art','code','review']);
    assert.match(motion[0].prompt,/Current developer request\nWe need more fluid/);
    assert.match(motion[1].prompt,/scoped runtime scripts/);
    assert.doesNotMatch(motion[1].prompt,/Deliver a self-contained .glb/);
    assert.match(motion[3].prompt,/Keep existing actor assets/);
    globalThis.createImageBitmap=async()=>({width:512,height:288,close(){}});
    const proposed=[{role:'storyboard',scope:'art',goal:'Draw the intro.'},{role:'code',scope:'Assets/Jump.cs',goal:'Integrate the scene.'},...tasks];
    const regular=await runScenario('build','Update the first playable with cinematic lighting.',proposed);
    assert.deepEqual(regular.map(s=>s.role),['orchestrator','code','review']);
    assert.match(regular[1].prompt,/Cinematics are out of scope/);
    const draft=await runScenario('build','Create a storyboard only for the opening.',proposed);
    assert.deepEqual(draft.map(s=>s.role),['orchestrator','narrative','cinematic-director','storyboard']);
    const movie=await runScenario('build','Add a skippable opening cutscene.',proposed);
    assert.deepEqual(movie.map(s=>s.role),['orchestrator','narrative','cinematic-director','storyboard','cinematography','cinematic-animation','cinematic-engineering','code','review']);
    assert.match(movie.at(-1).prompt,/late skip/);
    delete globalThis.createImageBitmap;
  const test=await runScenario('test',nextSteps[2][2],tasks);
  assert.deepEqual(test.map(s=>s.role),['orchestrator','review']);
  assert.ok(test[1].prompt.includes('Builds/Snow.exe'));
  const missing=await runScenario('test',nextSteps[2][2],tasks,'');
  assert.ok(missing[1].prompt.includes('No exported Unity player detected'));
  const level=await runScenario('build',nextSteps[1][2],[
    {role:'world',scope:'Assets/Town.unity',goal:'Create a second level.'},
    {role:'code',scope:'Assets/Jump.cs',goal:'Integrate the new level.',dependsOn:[1]},...tasks]);
  assert.deepEqual(level.map(s=>s.role),['orchestrator','world','code','review']);
  assert.ok(level.every(s=>s.prompt.includes('transition from the previous level')));
  globalThis.FileReader=class {
    readAsDataURL(file){this.result='data:text/plain;base64,'+Buffer.from(file.content).toString('base64');this.onload()}
  };
  const asset=assetDraft({recipe:'prop-game-ready',source:'Attachment',path:'Crate.glb',placement:'At the dock'},'A weathered cargo crate');
  storage.set('director-draft-14',asset);
  const reloaded=render(<TestChat project={project} index={index}/>);
  assert.ok(reloaded.includes('Reattach')&&reloaded.includes('At the dock')&&reloaded.includes('Discard draft')&&!reloaded.includes('Recipe · '));
  const shipped=await runScenario('asset',asset,[
    {role:'character-3d',scope:'Art/Hero',goal:'Make a whole new hero.'},
    {role:'code',scope:'Assets/Jump.cs',goal:'Replace the player.'}],'Builds/Snow.exe',[],[{name:'Crate.glb',size:5,content:'Crate'}]);
  assert.deepEqual(shipped.map(s=>s.role),['orchestrator','code','review']);
  assert.ok(shipped[1].prompt.includes('StudioInputs/Crate.glb')&&!shipped[1].prompt.includes('Replace the player.'));
  assert.ok(shipped.slice(1).every(s=>s.prompt.includes('At the dock')&&s.inputs[0]==='StudioInputs/Crate.glb'));
  assert.ok(shipped[2].prompt.includes('Art check required')&&shipped[2].prompt.includes('Builds/Snow.exe'));
  const localAsset=assetDraft({recipe:'prop-game-ready',source:'Project',path:'Assets/Rigs/Zero.glb',placement:'On the podium'},'Use the supplied mesh.');
  await assert.rejects(()=>runScenario('build',localAsset,tasks),/missing or incompatible/);
  const provided=await runScenario('build',nextSteps[1][2],[
    {role:'concept',scope:'Art/References',goal:'Draw the level.'},
    {role:'world',scope:'Assets/Town.unity',goal:'Create a second level.',dependsOn:[1]},
    {role:'code',scope:'Assets/Jump.cs',goal:'Integrate the new level.',dependsOn:[2]},...tasks],undefined,[art],[{name:'levels.md',size:5,content:'Hello'}]);
  assert.deepEqual(provided.map(s=>s.role),['orchestrator','world','code','review']);
  assert.ok(provided.every(s=>s.inputs[0]===art&&s.inputs[1]==='StudioInputs/levels.md'&&s.prompt.includes(art)&&!JSON.stringify(s).includes('SGVsbG8=')));
  storage.clear();
  const sent=[];
  const dir={files:[],thread:{id:14,draft:'',lines:[{who:'you',text:'Check jump'}]},selected:{name:'Demo'},
    send:async(...args)=>sent.push(args)};
  const approvals=[{requestId:42,params:{toolCall:{title:'Check game files'},options:[
    {optionId:'once',kind:'allow_once',name:'Allow once'},{optionId:'always',kind:'allow_always',name:'Always'}]}}];
  const active={...child,approvals};
  const ctx={project,index,director:dir,builds:{board:{running:[active],rows:[active],refresh:async()=>{}},active:{id:55}}};
  const mobile=render(<Mobile {...ctx}/>);
  assert.ok(mobile.includes('Start pairing')&&mobile.includes('Home Wi-Fi')&&mobile.includes('Anywhere')&&mobile.includes('Tailscale'));
  const local=pairingLink({url:'http://192.168.1.10:55000/',mode:'wifi',ticket:'a'.repeat(32),identity:{hash:'b'.repeat(64)},code:'c'.repeat(64)});
  assert.ok(local.includes('/#wifi.')&&render(<PairCode value={local}/>).includes('h1v1h-1z'));
  assert.equal(pairingLink({url:'https://example.trycloudflare.com/',mode:'anywhere',code:'key'}),'https://example.trycloudflare.com/#key');
  const qr=render(<PairCode value="https://desktop.example.ts.net:9437/#01234567"/>);
  assert.ok(qr.includes('pair-code')&&qr.includes('h1v1h-1z')&&!qr.includes('01234567'));
  const status=snapshot(ctx);
  assert.equal(status.approvals[0].options.length,1);
  assert.ok(status.tasks.some(t=>t.summary.includes('Waiting for approval')));
  assert.ok(!JSON.stringify(status).includes(project.path));
  await assert.rejects(respond(ctx,{kind:'message',text:'What is next?'}),/confirm/);
  await respond(ctx,{kind:'message',text:'What is next?',direct:true});
  assert.deepEqual(sent[0].slice(1),['Unity',{remoteText:'What is next?'}]);
  await respond(ctx,{kind:'message',text:'Improve the level',direct:true});
  assert.deepEqual(sent[1].slice(1),['Unity',{remoteText:'Improve the level'}]);
  dir.thread.draft='private draft';
  await assert.rejects(respond(ctx,{kind:'message',text:'build it'}),/draft/);
  assert.equal(sent.length,2);
  await assert.rejects(respond(ctx,{kind:'stop',job:56}),/no longer/);
  await assert.rejects(respond({...ctx,switching:true},{kind:'state'}),/project changed/);
  await assert.rejects(respond(ctx,{kind:'picture',path:'Assets/Jump.cs'}),/unavailable/);
  await assert.rejects(respond(ctx,{kind:'permission',job:43,request:42,option:'always'}),/desktop/);
  await assert.rejects(respond(ctx,{kind:'open_game_folder'}),/unavailable/);
  const calls=[];
  globalThis.window.__TAURI__.core.invoke=async(cmd,args)=>calls.push([cmd,args]);
  await respond(ctx,{kind:'permission',job:43,request:42,option:'once'});
  assert.deepEqual(calls,[['answer_job',{projectId:14,id:43,requestId:42,optionId:'once'}]]);
  const reviewing={...ctx,builds:{...ctx.builds,active:undefined,pending:job,get:()=>({references:['hero.png'],fingerprint:'updated'}),decide:async(...args)=>calls.push(args)}};
  await assert.rejects(respond(reviewing,{kind:'art',job:42,revision:'previous'}),/changed/);
  await respond(reviewing,{kind:'art',job:42,revision:'updated',text:'Keep the purple scarf'});
  assert.deepEqual(calls[1],[job,'Keep the purple scarf']);
  console.log('Simulated 4 complete workflows using the real Director scheduler and a fake Unity project.');
})().catch(e=>{console.error(e);process.exitCode=1});
