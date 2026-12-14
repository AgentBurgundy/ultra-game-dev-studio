import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assetOrder,assetRole,checkInstall} from '../ui/src/assetInstall.ts';
import {planningBoundary} from '../ui/src/briefContext.ts';
import {motionBrief,motionCommand,motionDraft,motionForBuild,motionPacks,motionPath,searchMotion} from '../ui/src/motionLibraryData.ts';
import {results} from '../ui/src/searchIndex.ts';
import {primaryRigs,productionAssets,schedule,stepSpec} from '../ui/src/workflow.ts';

const pack=motionPacks.find(p=>p.id==='quaternius-ual1');
const path=motionPath(pack);
const draft=motionDraft(pack,'Sprint_Loop',path);
const install=assetOrder(draft);
const index={
  profile:{engine:'Unreal',markers:[],checks:[]},
  entries:[{kind:'GLB',path,bytes:pack.bytes},{kind:'Project',path:'Game.uproject',bytes:128}]
};

test('Free animations stays reachable in and outside a game and matches actions on real clips',()=>{
  for(const project of [null,7])assert.equal(results('free animations',project,[],null)[0].page,'rig');
  const clips=searchMotion('');
  assert.equal(new Set(clips.map(({pack,clip})=>pack.id+'/'+clip.name)).size,clips.length);
  assert.ok(clips.every(({clip})=>clip.duration>0));
  assert.equal(searchMotion('sprinting')[0].clip.name,'Sprint_Loop');
  assert.equal(searchMotion('walk',[pack])[0].clip.name,'Walk_Loop');
  assert.ok(searchMotion('running').some(m=>m.clip.name==='Sprint_Loop'));
  assert.equal(searchMotion('root motion roll')[0].clip.name,'Roll_RM');
  assert.ok(searchMotion('fighting').some(m=>m.clip.name==='Dodge_Forward'));
  assert.equal(searchMotion('unicorn').length,0);
});

test('Director library commands distinguish discovery, direct downloads and regular conversation',()=>{
  assert.deepEqual(motionCommand('Can you find free running animations?'),{query:'running',download:false});
  assert.deepEqual(motionCommand('Download free sprint animations for my game.'),{query:'sprint',download:true});
  assert.deepEqual(motionCommand('Fetch high quality animations from free online sources.'),{query:'',download:true});
  assert.deepEqual(motionCommand('Find high-quality fighting animations from free online sources too.'),{query:'fighting',download:false});
  for(const input of ['How can I fetch free animations?', 'Get the animator to make new animations',
    'Get animations working again','Get more fluid animations','Find the problem with my animations',
    'Show me how to download animations','Find free sprint animations and retarget them',
    'Download animations from https://example.com/', 'Download animations only if I approve',
    'Don’t download free animations','"Download free animations"'])
    assert.equal(motionCommand(input),undefined,input);
});

test('Builds source clips only from explicit requests and respect requested sources',()=>{
  assert.equal(motionForBuild('Build a game and use animations from free online sources.')?.pack,pack);
  assert.equal(motionForBuild('Add free online sprint animations to the character.')?.clips[0],'Sprint_Loop');
  assert.equal(motionForBuild('Add KayKit running animations.')?.pack.author,'Kay Lousberg');
  assert.equal(motionForBuild('Add free zombie walk animations.')?.clips.includes('Zombie_Walk_Fwd_Loop'),true);
  assert.equal(motionForBuild('Add free cheering animations.')?.clips[0],'Cheer');
  assert.throws(()=>motionForBuild('Use KayKit swimming animations.'),/No matching/);
  for(const input of ['Add a walk animation without online downloads','Add free online sprint animations, but don’t download them',
    'Add animations. The game is free online.', 'Add a walk animation','Use free online animations for 2D sprites',
    'Use free animations from https://example.com/', 'Use free animations from another provider.', 'Could we use free animations?'])
    assert.equal(motionForBuild(input),undefined,input);
});

test('A motion source downloaded before the first build never counts as an existing hero',()=>{
  assert.deepEqual(productionAssets('Build a 3D game','',index),['model-3d']);
  assert.deepEqual(primaryRigs([path,'Art/Hero.glb']),['Art/Hero.glb']);
});

test('Retargeting verifies the selected pack, clip and local project file before dispatch',()=>{
  assert.equal(assetRole(install.recipe),'animation');
  checkInstall(install,index,[]);
  assert.deepEqual(motionForBuild(draft,install),{pack,clips:['Sprint_Loop']});
  assert.throws(()=>checkInstall(install,{...index,entries:[]},[]),/missing/);
  for(const change of [{source:'Create'},{path:'Art/other.glb'},{placement:'Retarget "unknown"'}])
    assert.throws(()=>motionForBuild(draft,{...install,...change}),/verified clip/);
});

test('Unreal sends the same verified source to animation, integration and QA while preserving the existing rig',()=>{
  const source=motionBrief(pack,['Sprint_Loop']);
  const plan={id:15,spec:{project_id:7,role:'orchestrator',engine:'Unreal',goal:'Add motion clip',
    prompt:'Current developer request\n'+draft+planningBoundary+source},
    reply:JSON.stringify({tasks:[{role:'code',goal:'Integrate clip',scope:'Source'}]})};
  const tasks=schedule(plan,false,[],{install,clips:{brief:install.placement,assetsOnly:false}});
  assert.deepEqual(tasks.map(s=>s.role),['animation','code','review']);
  assert.equal(tasks[0].scope,'Content/Animations/plan-15');
  for(const task of tasks){
    const spec=stepSpec(plan,task,[],'Game',index,'',[],undefined,undefined,true);
    assert.ok(spec.prompt.includes(source),task.role);
    assert.ok(spec.prompt.includes('Sprint_Loop'));
    assert.ok(spec.prompt.includes(path));
  }
});
