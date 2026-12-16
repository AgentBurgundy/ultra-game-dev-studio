import {test} from 'node:test';
import assert from 'node:assert/strict';
import {rigExample} from './rig-fixture.mjs';
import {validModel} from '../ui/src/staffing.ts';
import {clipProblem,freshClips,newerGameplay} from '../ui/src/animationWork.ts';
import {deliveryIssue,unityClipIssue} from '../ui/src/delivery.ts';
import {jobLabel,schedule,stepSpec} from '../ui/src/workflow.ts';
import {ROLES,compileBrief} from '../ui/src/specialists.ts';
import {reviewFacts,artCheck,motionCheck,qaReport,qualityBrief,integrationCheck} from '../ui/src/quality.ts';
import {RECIPES} from '../ui/src/promptdata.ts';
import {assemble} from '../ui/src/promptassemble.ts';
import {assetRole,assetDraft,assetMatch,assetOrder,checkInstall} from '../ui/src/assetInstall.ts';
import {directorAction} from '../ui/src/directorAction.ts';
import {requestedEngine} from '../ui/src/planning.ts';
import {intent} from '../ui/src/design.ts';

function fixture(change=()=>{}){
  const {glb,bin,doc}=rigExample();
  doc.skins=[{joints:[1]}];doc.nodes[0].skin=0;
  doc.animations=[{samplers:[{input:3,output:4}],channels:[{sampler:0,target:{node:1,path:'rotation'}}]}];
  change(bin,doc);
  return glb(doc,bin);
}
test('Production preflight inspects actual geometry, skin data and motion',()=>{
  for(const [role,reason,change] of [
    ['character-3d','collapsed geometry',b=>b.fill(0,0,36)],
    ['character-3d','NaN position',b=>b.writeFloatLE(NaN,0)],
    ['model-3d','scene cycle',(_,d)=>d.nodes[0].children=[0]],
    ['model-3d','bad stride',(_,d)=>d.bufferViews[0].byteStride=1],
    ['rigging','zero weights',b=>b.fill(0,48,96)],
    ['rigging','non-unit weights',b=>b.writeFloatLE(.4,48)],
    ['rigging','unknown joint',b=>b[36]=1],
    ['animation','time decreases',b=>b.writeFloatLE(2,96)],
    ['animation','identical pose',b=>b.copy(b,120,104,120)],
    ['animation','opposite sign, same pose',b=>{b.copy(b,120,104,120);b.writeFloatLE(-1,132)}],
    ['animation','non-unit rotation',b=>b.writeFloatLE(2,132)],
    ['animation','duplicate target',(_,d)=>d.animations[0].channels.push(d.animations[0].channels[0])],
    ['animation','disconnected motion',(_,d)=>d.animations[0].channels[0].target.node=0],
  ]){
    assert.equal(validModel(fixture(),role),true,role);
    assert.equal(validModel(fixture(change),role),false,reason);
  }
});
test('A good export cannot mask another broken or missing delivery',async()=>{
  const job={spec:{role:'rigging',scope:'Art/A.glb,Art/B.glb'}};
  const files=['Art/A.glb','Art/B.glb'].map(path=>({path,bytes:1000}));
  assert.match(await deliveryIssue(job,files.slice(0,1),()=>fixture()),/Missing delivery · Art\/B/);
  const read=path=>path.endsWith('B.glb')?new ArrayBuffer(12):fixture();
  assert.match(await deliveryIssue(job,files,read),/^Art\/B.glb/);
  assert.equal(await deliveryIssue(job,files,()=>fixture()),undefined);
});
test('Unity takes must be current, readable and have changing curves',()=>{
  const job={started:10,spec:{engine:'Unity',scope:'Assets/Motion'}};
  const clips=bytes=>freshClips([{path:'Assets/Motion/Wave.anim',bytes,modified:11}],job);
  assert.match(clipProblem(clips(1),job),/Truncated/);
  assert.match(clipProblem([],job),/No new animation/);
  const check=s=>unityClipIssue(new TextEncoder().encode(s).buffer);
  const curve='--- !u!74 &7400000\nAnimationClip:\n  m_FloatCurves:\n  - curve:\n      m_Curve:\n      - time: 0\n        value: 0\n      - time: 1\n        value: 1\n  m_Events:\n  - time: 0.1\n';
  assert.equal(check(curve),undefined);
  assert.match(check(curve.replace('value: 1','value: 0')),/No changing/);
  assert.match(check(curve.replace('time: 1','time: 0')),/Non-increasing/);
  assert.match(check(curve.replace('value: 1','value: .nan')),/Invalid/);
});
const report=['PASS: played the course','Build: Builds/Windows/Snow.exe','Inputs: W, Space','Loop: jump to the second roof, bell rings','Retry: fell and respawned at the flag','Feel: noisy cue obscures takeoff','Next: compare a softer beep','Captures: a.png b.png c.png','Motion: jump @ take-1 | load 0f a.png | contact 14f b.png | recovery 24f c.png','Normal: responded on press','Quarter: both feet landed together','Art: blue scarf visible in silhouette'].join('\n');
const review={id:11,spec:{role:'review',prompt:motionCheck+'\n'+artCheck+'\nUnity target selected by Studio: "Builds/Windows/Snow.exe"'},evidence:['a','b','c'].map(f=>'Playtests/Captures/task-11/'+f+'.png'),reply:report,status:'review'};
test('A pass needs an observed loop, retry, exact player, relevant checks and fresh task evidence',()=>{
  assert.equal(jobLabel(review),'QA passed');
  for(const reply of ['PASS: looks good','PASS: I could not launch the player',report+'\nUNTESTED: no launch',report+'\nThe player was outdated.',
    report.replace('Snow.exe','Snow.exe.old'),report.replace('Builds/Windows/Snow.exe','other.exe'),report.replace('c.png','a.png'),
    ...['Build','Inputs','Loop','Retry','Feel','Next','Art','Motion'].map(label=>report.replace(new RegExp(label+': .*'),label+': N/A'))])
    assert.equal(jobLabel({...review,reply}),'Untested',reply);
  assert.equal(jobLabel({...review,evidence:review.evidence.map(p=>p.replace('11','12'))}),'Untested');
  assert.equal(jobLabel({...review,reply:report.replace(/Motion:.*/,'Motion: looks fluid')}),'Untested');
  const newer=newerGameplay(['Assets/Editor/Import.cs','Assets/Tests/Fixture.cs','Assets/Encounter.cs'].map(path=>({modified:14,path})),{code_at:12});
  assert.equal(newer.path,'Assets/Encounter.cs');
  assert.equal(jobLabel({...review,spec:{...review.spec,prompt:review.spec.prompt+'\nStudio found newer Unity source: '+newer.path}}),'Untested');
  assert.equal(jobLabel({...review,reply:report+'\nFAIL: missed landing'}),'Needs fixes');
  assert.equal(reviewFacts(report,{...review,spec:{prompt:''},evidence:review.evidence.slice(0,2)}).verdict,'QA passed');
});

test('Native check results take precedence over an agent PASS and cannot replace gameplay evidence',()=>{
  const passed={check:'Unity EditMode',status:'Passed',detail:'All tests passed.'};
  const failed={check:'Unity PlayMode',status:'Failed',detail:'No passing Unity test run was reported.'};
  const skipped={check:'Unity PlayMode',status:'Skipped',detail:'Project locked.'};
  const job={...review,spec:{...review.spec,engine:'Unity'}};
  assert.equal(jobLabel(job),'QA passed'); // Existing history predates native checks.
  assert.equal(jobLabel({...job,native_checks:[passed]}),'QA passed');
  assert.equal(jobLabel({...job,native_checks:[passed],evidence:undefined}),'Untested');
  assert.equal(jobLabel({...job,native_checks:[passed,failed]}),'Needs fixes');
  assert.equal(jobLabel({...job,native_checks:[skipped,passed]}),'Untested');
  assert.equal(jobLabel({...job,native_checks:[skipped,failed]}),'Needs fixes');
});

test('a Unity replay needs both background playback and current package evidence',()=>{
  const player='Builds/StudioReplay/Snow.exe';
  const qa={backgroundReplay:true,buildId:'a'.repeat(64),target:player};
  const job={...review,spec:{...review.spec,engine:'Unity',qa},reply:report.replace('Builds/Windows/Snow.exe',player)+'\nLaunch: '+player};
  const replay={check:'Unity background replay',status:'Passed'};
  const identity={check:'Unity package identity',status:'Passed'};
  assert.equal(jobLabel({...job,native_checks:[identity]}),'Untested');
  assert.equal(jobLabel({...job,native_checks:[replay]}),'Untested');
  assert.equal(jobLabel({...job,native_checks:[replay,identity]}),'QA passed');
});

test('An Unreal startup screenshot never supplies a gameplay or motion frame',()=>{
  const startup='Playtests/Captures/task-11/unreal-start.png';
  const native_checks=[{check:'Unreal startup frame',status:'Passed',detail:startup},
    {check:'Unreal Automation',status:'Passed',detail:'Project tests passed.'}];
  for(const engine of ['Unreal','Auto']){
    const job={...review,spec:{role:'review',engine,prompt:motionCheck},native_checks};
    const reply=report.replace('c.png','unreal-start.png');
    const evidence=[...review.evidence.slice(0,2),startup];
    assert.equal(jobLabel({...job,reply,evidence}),'Untested',engine);
    assert.deepEqual(reviewFacts(reply,{...job,evidence}).frames,review.evidence.slice(0,2));
    const ordinary={...job,spec:{...job.spec,prompt:''},evidence:[startup,review.evidence[0]]};
    assert.equal(reviewFacts(reply.replace('unreal-start.png',startup),ordinary).verdict,'Untested');
    const complete=reviewFacts(report.replace('c.png','c.png '+startup),{...job,evidence:[startup,...review.evidence]});
    assert.equal(complete.verdict,'QA passed');
    assert.deepEqual(complete.frames,review.evidence);
  }
});

const profile={engine:'Unity',markers:['Assets','ProjectSettings/ProjectVersion.txt','Packages/manifest.json'],checks:[]};
const index={profile,entries:['Assets/Town.unity','Assets/Jump.cs','Assets/Rigs/Zero.glb','Samples/Bad.glb'].map((path,i)=>({path,kind:['Scene','Script','GLB','GLB'][i],bytes:1024,links:[]}))};
const plan={id:10,spec:{role:'orchestrator',engine:'Unity',project_id:14,prompt:'Assignment\nCurrent developer request\nImprove platformer jump animation'},
  reply:JSON.stringify({tasks:[{role:'character-3d',scope:'Art/Characters',goal:'Create new mesh'},{role:'code',scope:'Assets/Jump.cs',goal:'Replace the hero.'}]})};
const roleJob=(role,scope,reply)=>({id:45,spec:{...plan.spec,role,scope,goal:'Create '+role},status:'review',reply});
test('All live specialist briefs include craft or evidence requirements without a library selection',()=>{
  for(const {id} of ROLES){
    const brief=compileBrief(id,'Unity',profile,'','Check the game','Assets');
    assert.ok(brief.includes(id==='review'?qaReport:qualityBrief[id]),id);
  }
  const spec=(role,previous,extra={})=>stepSpec(plan,{role,scope:'Art/Export',goal:'Improve the jump',...extra},previous,'/game',index,'',['Art/References/Zero.png'],'change').prompt;
  const actor=spec('character-3d',[]);
  for(const term of ['head-to-body ratio','Art/References/Zero.png','socket landmarks','prefab hierarchy'])assert.ok(actor.includes(term),term);
  const animation=spec('animation',[roleJob('rigging','Assets/Rigs','Rig ready. Hip root on Zero.')]);
  for(const term of ['Assets/Rigs/Zero.glb','Hip root on Zero','last-edge takeoff','planted-foot displacement','exit window'])assert.ok(animation.includes(term),term);
  assert.ok(!animation.includes('Samples/Bad.glb'));
  const writers=[roleJob('animation','Assets/Rigs','Animated the jump.')];
  assert.ok(spec('code',writers,{integration:true}).includes(integrationCheck));
  assert.ok(spec('review',writers).includes(motionCheck));
});
const create={recipe:'prop-game-ready',source:'Create',path:'',placement:'Beside the starting flag'};
const project={...create,source:'Project',path:'Assets/Rigs/Zero.glb'};
const steps=(install,parent=plan)=>schedule(parent,install.source==='Create',[],{install,iteration:'change',allowSprites:true});
test('An asset draft preserves edits and placement, keeps the engine and honors chat only',()=>{
  const draft=assetDraft(project,'Use this one in Unity.\nNegative prompt\nAvoid green.');
  assert.deepEqual(assetOrder(draft),project);
  assert.equal(requestedEngine(draft),undefined);
  assert.equal(intent(draft),'build');
  assert.equal(directorAction(draft,{project:true}).interview,false);
  assert.equal(directorAction(draft,{project:true},true).mode,'chat');
  assert.equal(assetOrder(draft.replace('prop-game-ready','unknown')),undefined);
  assert.doesNotThrow(()=>checkInstall(project,index,[]));
  assert.throws(()=>checkInstall({...project,path:'Missing.glb'},index,[]));
  assert.throws(()=>checkInstall({...project,source:'Attachment',path:'new.glb'},index,[{name:'other.glb'}]));
  assert.throws(()=>checkInstall(project,index,[{name:'other.glb'}]));
  assert.equal(assetMatch('prop-game-ready','hero.fbx',true),true);
  assert.equal(assetMatch('sprite-sheet','hero.fbx',true),false);
});
test('Finished files bypass generation and broad replanning. New assets use the right specialist before integration',()=>{
  const queue=steps(project);
  assert.deepEqual(queue.map(t=>t.role),['code','review']);
  assert.equal(queue[0].integration,true);
  assert.deepEqual(queue[1].dependsOn,[1]);
  assert.ok(queue[0].goal.includes(project.path)&&!queue[0].goal.includes('Replace the hero'));
  assert.ok(queue.every(t=>t.goal.includes(project.placement)));
  assert.deepEqual(steps({...project,source:'Attachment'}),[]);
  const recipes=RECIPES.filter(r=>assetRole(r.id));
  assert.equal(recipes.length,14);
  for(const r of recipes){
    const role=assetRole(r.id);
    const needsConcept=role.endsWith('-3d')||role==='textures';
    const queue=steps({...create,recipe:r.id});
    assert.deepEqual(queue.map(t=>t.role),[...needsConcept?['concept']:[],role,'code','review'],r.id);
    assert.ok(queue.at(-2).integration&&queue.at(-2).dependsOn.includes(queue.length-2));
  }
});
test('Assembly of every Director recipe selects the intended read-only playtest or update',()=>{
  const readOnly=['first-minute','character-read','model-inspection','rig-stress','motion-audit','effects-read'];
  for(const recipe of RECIPES.filter(r=>r.target.startsWith('Studio Director'))){
    const draft=assemble(recipe,Object.fromEntries(recipe.slots.map(s=>[s.id,s.value])));
    assert.equal(intent(draft),readOnly.includes(recipe.id)?'test':'build',recipe.id);
  }
});
