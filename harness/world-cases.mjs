import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {readKit,piece,glbInfo,inspectMotion,playback,safeId} from '../ui/src/world/kit.ts';
import {generate,defaults,audit,palettes,snap,facade,place} from '../ui/src/world/layout.ts';
import {drop,transform,historyStep,remember} from '../ui/src/world/placements.ts';
import {blankRoute,trace,erase} from '../ui/src/world/route.ts';
import {worldOrder,handoff} from '../ui/src/world/request.ts';
import {schedule,stepName,readyStep,unityPlanIssue} from '../ui/src/workflow.ts';
import {directorAction} from '../ui/src/directorAction.ts';
import {requestedEngine,buildEngine} from '../ui/src/planning.ts';
import {entryPoints} from '../ui/src/workflow.ts';
import {clipFolder} from '../ui/src/animationWork.ts';
import {ENGINES,compileBrief} from '../ui/src/specialists.ts';

const folder=new URL('../ui/public/world-kit/',import.meta.url);
test('Unreal 5.9 stays native in planning, scheduling, animation and QA',()=>{
  assert.ok(ENGINES.includes('Unreal'));
  for(const s of ['Build a game in Unreal Engine 5.9','Use UE5.9','Make a game with Unreal','Unreal Engine 5']){
    assert.equal(requestedEngine(s),'Unreal');
  }
  for(const s of ['Do not use Unreal','What about Unreal?','Compare UE5 vs Unity'])assert.equal(requestedEngine(s),undefined);
  assert.equal(buildEngine('Auto',{},'Unreal'),'Unreal');
  const profile={engine:'Unreal',markers:['Sky.uproject'],checks:['Unreal Automation']};
  const index={profile,entries:['Sky.uproject','index.html','Content/Maps/Sky.umap'].map(path=>({path,bytes:400}))};
  assert.deepEqual(entryPoints(index),['Sky.uproject','Content/Maps/Sky.umap']);
  assert.match(clipFolder('Unreal',9),/^Content/);
  assert.match(compileBrief('code','Unreal',profile,'','Connect the level','Source'),/BuildCookRun/);
  assert.ok(unityPlanIssue('Unreal',[{role:'code',scope:'src/game/index.html'}]));
});
const raw=JSON.parse(readFileSync(new URL('kit.json',folder)));
const kit=new Map(Object.entries(raw.pieces).map(([id,m])=>[id,piece(id,m)]));
const bytes=id=>new Uint8Array(readFileSync(new URL(raw.pieces[id].file,folder))).buffer;

test('palette drops, socket children, group rotation and undo preserve all transforms',()=>{
  const world=generate(defaults,kit),crate=kit.get('crate_a');
  const drops=[[.8,4.1],[2.6,-1.4],[-5.1,-5.7]].map(([x,z],i)=>drop(world.items,kit,crate,'crate'+i,{x,z},'0.5 m'));
  assert.deepEqual(drops.map(p=>[p.x,p.z]),[[1,4],[2.5,-1.5],[-5,-5.5]]);
  const house=world.items.find(p=>p.kind==='building');
  const child=drop(world.items,kit,crate,'child',snap(house,facade[1],drops[0]),'Sockets');
  assert.equal(child.parent,house.key);
  const edits=Object.fromEntries([...drops,child].map(p=>[p.key,p]));
  const items=generate(defaults,kit,edits).items;
  const moved={...house,x:2,z:6,turn:(house.turn+2)%8};
  const delta=transform(items,kit,[house.key,drops[0].key],moved);
  const history=remember({present:edits,undo:[],redo:[]},{...edits,...delta});
  const next=generate(defaults,kit,history.present);
  assert.deepEqual(next.items.find(p=>p.key==='child'),snap(moved,facade[1],child));
  assert.deepEqual(generate(defaults,kit,historyStep(history,'undo').present).items,items);
  assert.deepEqual(generate(defaults,kit,historyStep(historyStep(history,'undo'),'redo').present),next);
});

test('fork, alternate path, locked landmark and no-build space survive shuffling',()=>{
  let p=trace(blankRoute,'path','',{x:0,z:12});
  p=trace(p.route,'path',p.cursor,{x:0,z:4});const fork=p.cursor;
  p=trace(p.route,'objective',p.cursor,{x:-10,z:-8});const goal=p.cursor;
  p=trace(p.route,'path',fork,{x:10,z:-5});
  p=trace(p.route,'path',p.cursor,{x:-10,z:-8});
  p=trace(p.route,'reserve','',{x:8,z:8},6);
  const square=generate(defaults,kit).items.find(p=>p.key==='square');
  for(const seed of [12,29]){
    const w=generate({...defaults,seed,route:p.route},kit,{square});
    assert.deepEqual(w.items.find(p=>p.key==='square'),square);
    assert.equal(w.items.some(p=>p.key==='lot1_1'),false);
    assert.equal(w.items.filter(p=>p.key.startsWith('lane_')).length,4);
    assert.equal(w.markers[1].id,goal);assert.equal(w.markers[0].z,12);
    assert.deepEqual(JSON.parse(JSON.stringify(w)).settings.route,p.route);
  }
  assert.equal(erase(p.route,fork).edges.length,1);
});

test('gate estimate locates the blocker, jump clearance and changed path',()=>{
  const base=generate(defaults,kit),crate=kit.get('crate_a');
  const blocker=drop(base.items,kit,crate,'barrier',base.markers[1],'Free');
  const w=generate(defaults,kit,{barrier:blocker});
  const report=audit(w,{},true);
  const issue=report.findings.find(f=>f.message.endsWith('North gate'));
  assert.equal(issue.blocker,'barrier');assert.ok(issue.from);
  assert.ok(report.coverage.grid.includes(2));
  assert.equal(audit(w).coverage,undefined);
  const moved=audit(generate(defaults,kit,{barrier:{...blocker,x:3}}));
  assert.equal(moved.reachable,report.reachable+1);
  const a={...place(crate,'a',-2,5),kind:'jump'},b={...a,key:'b',x:2};
  const wall={...place(crate,'wall',0,5),h:4};
  const jump=audit(generate({...defaults,jump:5},kit,{a,b,wall}));
  assert.equal(jump.jumps[0].blocked,true);
  assert.equal(jump.findings.find(f=>f.message.startsWith('Jump')).blocker,'wall');
});

test('real starter kit loads offline and rejects external or missing pieces',async()=>{
  const files=Object.entries(raw.pieces).map(([id,m])=>({path:'kit/'+m.file,file:new Blob([bytes(id)])}));
  files.push({path:'kit/kit.json',file:new Blob([JSON.stringify(raw)])});
  const {assets,issues}=await readKit(files);
  assert.deepEqual(issues,[]);
  assert.equal(assets.length,35);
  assert.equal((await readKit(files.slice(1))).issues.length,1);
  for(const bad of ['../bad','x/y','a.exe','con','__proto__','A:B'])assert.equal(safeId(bad),false);
  assert.throws(()=>glbInfo(new ArrayBuffer(30)));
  const bad=bytes('crate_a');
  const bytesView=new Uint8Array(bad);
  const header=JSON.stringify({asset:{version:'2.0'},nodes:[],images:[{uri:'https://example.com/image'}]});
  bytesView.fill(32,20,20+new DataView(bad).getUint32(12,true));
  bytesView.set(new TextEncoder().encode(header),20);
  assert.throws(()=>glbInfo(bad),/embedded/);
});

test('actual shared clip library binds to the starter rig and reports timing and incompatible targets',()=>{
  const actor='figure_vanguard_light',lib='figure_anims_humanoid';
  const a=glbInfo(bytes(actor)),b=glbInfo(bytes(lib));
  const ok=inspectMotion(kit.get(actor),a,kit.get(lib),b);
  assert.deepEqual(ok.warnings,[]);
  assert.equal(a.bones.length,28);assert.equal(ok.clips.length,47);
  const attack=ok.clips.find(c=>c.name==='attack');
  assert.equal(playback(attack,1).events[0].time,.29);
  const run=ok.clips.find(c=>c.name==='run');
  assert.equal(playback(run,3).rate,.5);
  assert.equal(playback(run,0).seconds,null);
  assert.ok(inspectMotion(kit.get('slime_bog_a'),glbInfo(bytes('slime_bog_a')),kit.get(lib),b).missing.length);
});

test('seed reproduction, door clearance, seasonal kit, socket transforms and exact spatial failures',()=>{
  const w=generate(defaults,kit);
  assert.deepEqual(generate({...defaults},kit),w);
  assert.notDeepEqual(generate({...defaults,seed:501},kit).items,w.items);
  for(const theme of Object.keys(palettes))for(let seed=0;seed<32;seed++){
    const report=audit(generate({...defaults,theme,seed},kit));
    assert.equal(report.reachable,report.goals,theme+' '+seed);
    assert.deepEqual(report.findings.filter(f=>f.level==='error'),[]);
    assert.equal(report.views.length,8);
  }
  assert.ok(generate({...defaults,season:'winter'},kit).items.some(p=>p.id==='tree_birch_a_winter'));
  const h=w.items.find(p=>p.kind==='building');
  const prop=place(kit.get('crate_a'),'test',0,0);
  const item=snap({...h,turn:2},facade[0],prop);
  assert.equal(item.x,h.x+2.35);assert.equal(item.z,h.z-1.45);
  const report=audit(generate({...defaults,budget:100},kit,{block:{...prop,key:'block',z:w.half-2},
    test:{...prop,kind:'jump'},jump:{...prop,key:'jump',kind:'jump',x:7}}));
  for(const message of ['Footprint','No walking route to Spawn','Jump from','triangle budget']){
    assert.ok(report.findings.some(f=>f.message.includes(message)&&Number.isFinite(f.x)&&Number.isFinite(f.z)),message);
  }
});

test('Director routes native workshop handoffs, runs independent scopes and respects cancellations',()=>{
  for(const engine of ['Unity','Unreal','Roblox','three.js']){
    const path=(engine==='Unity'?'Assets/':'')+'UltraWorlds/W22_1234567891011';
    const text=handoff(engine,path,22),order=worldOrder(text);
    assert.equal(order.engine,engine);
    assert.equal(directorAction(text,{project:true}).mode,'build');
    assert.equal(directorAction(text,{project:true},true).mode,'chat');
    assert.equal(worldOrder(text.replace('W22','../W22')),undefined);
    const tasks=schedule({reply:'',spec:{engine}},false,[],{world:order});
    assert.equal(tasks.length,7);
    assert.equal(stepName(tasks[0]),'World architect');
    assert.equal(unityPlanIssue(engine,tasks),undefined);
    assert.equal(tasks.at(-1).role,'review');
    assert.ok(tasks.at(-1).dependsOn.includes(6));
    assert.deepEqual(tasks[3].dependsOn,[1,2]);
    const running={status:'running',spec:tasks[0]};
    assert.equal(readyStep(tasks,[running],[running]),1);
    const revised=schedule({},false,[],{world:order,skipped:[201]});
    assert.deepEqual(revised.find(a=>a.slot===203).dependsOn,[1]);
    assert.ok(!revised.some(a=>a.slot===201));
  }
});

test('real GLBs load and bake in all three adapters with simulated browser texture decoding',()=>{
  const ui=new URL('../ui/',import.meta.url);
  const {buildSync}=createRequire(new URL('package.json',ui))('esbuild');
  const result=buildSync({entryPoints:[fileURLToPath(new URL('world-runtime.mjs',import.meta.url))],
    platform:'node',format:'cjs',bundle:true,write:false,nodePaths:[fileURLToPath(new URL('node_modules/',ui))]});
  execFileSync(process.execPath,['-'],{input:result.outputFiles[0].contents,windowsHide:true,cwd:fileURLToPath(new URL('../',import.meta.url))});
});
