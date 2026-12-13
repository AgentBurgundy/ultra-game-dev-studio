// These exercise dispatched prompts and host decisions, never real accounts.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planBrief} from '../ui/src/design.ts';
import {compileBrief,ROLES} from '../ui/src/specialists.ts';
import {schedule,stepSpec,jobLabel,productionAssets} from '../ui/src/workflow.ts';

const root='/Games/Neon Ronin';
const profile={engine:'three.js',checks:[],markers:['package.json']};
const file=path=>({path,kind:'Script',bytes:900,links:[]});
const index={profile,entries:['src/game/index.html','src/game/input.mjs','art/Runner.glb'].map(file)};
const slice={
  moment:'Risk a late jump to catch the last train.',
  style:'Amber gates against a cool skyline.',
  contract:'emit gateCrossed with gateId and elapsedMs.',
  playtest:'Cross gate 3, fall, retry and see one timer.',
};
const task=(role,goal,scope='')=>({role,goal,scope,dependsOn:[]});
const plan=(extra={})=>({
  id:6,spec:{role:'orchestrator',engine:'three.js',project_id:8,agent:'codex',model:null,
    prompt:compileBrief('orchestrator',profile.engine,profile,'Fast traversal',
      planBrief([{who:'you',text:'One rooftop rail line at sunset.'}],'Build a game with a 3D ninja.')+
      '\n\nStudio planning constraints\nPlanner-only routing example.','')},
  reply:JSON.stringify({slice,tasks:[task('code','Implement movement','src/game/input.mjs'),task('code','Integrate the runner','src/game/index.html'),task('review','Playtest the route')]}),
  ...extra
});
const compile=(t,previous=[],j=plan(),folder=index)=>stepSpec(j,t,previous,root,folder,'Keep the rain.',['references/train.png']);
const producer=(id,role,scope,reply)=>({id,status:'review',spec:{role,scope},reply});

test('every scheduled specialist gets the same action, visual cue, event payload and retry criterion',()=>{
  const queue=schedule(plan(),true,['model-3d'],{staff:{automatic:true}});
  assert.ok(queue.length>=12);
  for(const t of queue){
    const out=compile(t);
    for(const field of Object.values(slice))assert.ok(out.prompt.includes(field),t.role+' missing '+field);
    assert.equal(out.goal,t.goal);
    assert.equal(out.scope,t.scope);
    assert.ok(!out.prompt.includes('Planner-only routing example.'));
  }
});

test('gameplay and QA retain the pitch and latest decision even on legacy plans',()=>{
  const legacy=plan({reply:JSON.stringify({tasks:[task('code','Move'),task('review','Check')]})});
  for(const t of schedule(legacy,false)){
    const {prompt}=compile(t,[],legacy);
    assert.match(prompt,/One rooftop rail line at sunset/);
    assert.match(prompt,/Build a game with a 3D ninja/);
    assert.match(prompt,/Keep the rain/);
    assert.doesNotMatch(prompt,/Planner-only routing example/);
  }
});

test('the last code task gets the entry point and gameplay and art deliverables as the integrator',()=>{
  const queue=schedule(plan(),true,['model-3d']);
  const t=queue.at(-2);
  const previous=[producer(8,'code','src/game/input.mjs','Done'),producer(9,'model-3d','art','Done')];
  const {prompt}=compile(t,previous);
  assert.match(prompt,/Role - Integration engineer/);
  assert.ok(t.integration);
  for(const path of ['src/game/index.html','src/game/input.mjs','art/Runner.glb','references/train.png'])assert.ok(prompt.includes(path),path);
  assert.doesNotMatch(prompt,/leave shared entry points for integration/i);
  assert.ok(!queue.find(t=>t.goal==='Implement movement').integration);
});

test('a long handoff keeps its initial API and final warning for the next worker',()=>{
  const msg='export function setGate(gateId)\n'+'sample output '.repeat(400)+'\nNo controller test yet';
  const {prompt}=compile(task('interface','Connect the timer'),[producer(8,'code','src/game',msg)]);
  assert.match(prompt,/setGate\(gateId\)/);
  assert.match(prompt,/No controller test yet/);
});

test('a 3D HUD atlas never receives instructions to draw a character animation',()=>{
  const t=schedule(plan(),true,['model-3d'],{pixelHud:true}).find(t=>t.scope.startsWith('Art/UI/'));
  const {prompt}=compile(t);
  assert.match(prompt,/static HUD icon atlas/);
  assert.doesNotMatch(prompt,/multiple frames|first use an available 2D image generator/);
  assert.match(compile(task('textures','Animate a courier','Sprites')).prompt,/loop seams/);
});

test('read-only QA is given a real entry, a clean retry and an explicit missing-runtime outcome',()=>{
  const {prompt,scope}=compile(task('review','Test inputs','src'));
  assert.equal(scope,'');
  assert.match(prompt,/src\/game\/index\.html/);
  assert.match(prompt,/UNTESTED:/);
  assert.match(prompt,/FAIL:/);
  assert.match(prompt,/PASS:/);
  assert.match(prompt,/second run/);
  assert.doesNotMatch(prompt,/If blocked, begin the final report with BLOCKED/);
  assert.throws(()=>compile(task('review','Test inputs'),[],plan(),{profile,entries:[]}),/QA is waiting/);
});

test('a returned QA report is distinct from success, failure or unavailable runtime evidence',()=>{
  const label=reply=>jobLabel(producer(1,'review','',reply));
  assert.equal(label('**FAIL:** restart doubles the score'),'Needs fixes');
  assert.equal(label('PASS: reset exercised twice'),'QA passed');
  assert.equal(label('PASS: boot\nFAIL: stuck on retry'),'Needs fixes');
  assert.equal(label('UNTESTED: no preview tool'),'Untested');
  assert.equal(label('The previous report said PASS: loaded'),'Report ready');
  assert.equal(label('BLOCKED: missing entry'),'Blocked');
});

test('automatic engine detection specializes Unity, Roblox and Three.js tasks',()=>{
  for(const [engine,role,check] of [['Unity','code',/EditMode.*PlayMode/],['Roblox','netcode',/two client views/],['three.js','post-process',/OutputPass/]]){
    const j=plan();
    j.spec.engine='Auto';
    const spec=compile(task(role,'Check behavior'),[],j,{...index,profile:{...profile,engine}});
    assert.match(spec.prompt,check);
    assert.equal(spec.engine,engine);
  }
});

test('a full crew with multilingual reports fits Rust’s 40,000 byte job limit',()=>{
  const producers=Array.from({length:20},(_,i)=>producer(i+10,'animation','art/'+i,'动作'.repeat(1800)));
  const files=producers.flatMap(j=>Array.from({length:10},(_,i)=>file(j.spec.scope+'/'+'夜'.repeat(45)+i+'.glb')));
  const spec=compile({...task('code','Integrate everything'),integration:true},producers,plan(),{profile,entries:files});
  assert.ok(Buffer.byteLength(spec.prompt)<=40000);
  for(const j of producers)assert.ok(spec.prompt.includes('#'+j.id+' '));
  assert.ok(!spec.prompt.includes('\uFFFD'));
});

test('malformed shared data cannot add a job, set permissions or replace the task scope',()=>{
  const j=plan({reply:JSON.stringify({slice:{moment:'Jump',style:['invalid'],scope:'evil',role:'netcode',permissionMode:'bypass',contract:'x'.repeat(601)},tasks:[task('audio','Add chime','audio')]})});
  const t=schedule(j,false)[0];
  const spec=compile(t,[],j);
  assert.equal(spec.role,'audio');
  assert.equal(spec.scope,'audio');
  assert.equal(spec.agent,'codex');
  assert.doesNotMatch(spec.prompt,/bypass|evil|invalid|x{601}/);
  assert.match(spec.prompt,/Jump/);
});

test('all role briefs keep the project boundaries and are free of control characters',()=>{
  for(const r of ROLES){
    const text=compileBrief(r.id,'Auto',profile,'Rain','Check the gate','src/gate');
    assert.doesNotMatch(text,/[\x00-\x08\x0b\x0c\x0e-\x1f]/);
    assert.match(text,/Never commit, publish, upload/);
    assert.match(text,/Never expose credentials/);
    assert.ok(Buffer.byteLength(text)<5000,r.name);
  }
});

test('a pixel-art platformer gets a sprite job and one visual direction from concept through playtest',()=>{
  const request='Build a 2D pixel-art platformer about a night ferry.';
  const j=plan();
  j.spec.prompt=compileBrief('orchestrator','three.js',profile,'',planBrief([],request),'');
  assert.match(j.spec.prompt,/tile size/);
  j.reply=JSON.stringify({tasks:[task('code','Make the player jump','src/game/input.mjs'),task('review','Check the crossing')]});
  const assets=productionAssets(request,'',index);
  assert.deepEqual(assets,['textures']);
  assert.deepEqual(productionAssets('Make a pixel-art platformer','',index),['textures']);
  assert.deepEqual(productionAssets('Build a 2D platformer, code only','',index),[]);
  assert.deepEqual(productionAssets('Draw a tileset for my 2D platformer','',index),[]);
  assert.deepEqual(productionAssets('Polish my 2D platformer sprites','',index),[]);
  const queue=schedule(j,true,assets,{staff:{automatic:true}});
  const brief=(role,wire=false)=>{
    const t=queue.find(t=>t.role===role&&!!t.integration===wire);
    assert.ok(t,role);
    return compile(t,[],j).prompt;
  };
  assert.match(brief('concept'),/gameplay crop/);
  assert.match(brief('concept'),/256 pixels/);
  const art=brief('textures');
  for(const pattern of [/references\/train.png/,/master pose/,/clusters/,/flight/,/landing/,/pivot/,/native size/,/frame durations/])assert.match(art,pattern);
  assert.match(brief('code',true),/NearestFilter/);
  assert.match(brief('review'),/foot sliding/);
  assert.doesNotMatch(brief('review'),/edit the atlas/);
});

test('a terrain-only assignment asks for a tiled repeat and no character animation',()=>{
  const {prompt}=compile(task('textures','Paint mossy platform tiles for the 2D pixel-art platformer','Art/Terrain'),[],plan({spec:{...plan().spec,prompt:'Assignment\nCurrent developer request\nBuild a pixel-art platformer'}}));
  assert.match(prompt,/3 by 3/);
  assert.match(prompt,/walkable edge/);
  assert.doesNotMatch(prompt,/multiple frames|run cycle|master pose|frame durations|pivot drift/);
});

test('the pixel artist can draw a mixed set, static icons or effects without mixing their instructions',()=>{
  const brief=(goal,scope='Art')=>compileBrief('textures','Unity',profile,'',goal,scope);
  const mixed=brief('Create both a hero run cycle and matching terrain tiles for a pixel-art platformer');
  assert.match(mixed,/master pose/);
  assert.match(mixed,/3 by 3/);
  const icons=brief('Draw a static HUD icon atlas for a pixel-art platformer');
  assert.match(icons,/rectangle map/);
  assert.doesNotMatch(icons,/run cycle|master pose|frame durations/);
  const fx=brief('Make a sprite sheet of animated sparks for a 3D game');
  assert.match(fx,/loop seams/);
  assert.doesNotMatch(fx,/master pose|run cycle/);
  const scene=brief('Draw parallax scenery for a pixel-art platformer');
  assert.match(scene,/scrolling join/);
  assert.doesNotMatch(scene,/master pose|multiple frames/);
});

test('explicit style, camera and project scale survive prompt selection',()=>{
  const manual=(role,notes,goal)=>compileBrief(role,'Unity',profile,notes,goal,'Art');
  const pixel=manual('textures','Top-down pixel art. Preserve the 48x48 cells.','Animate the courier walk cycle');
  assert.match(pixel,/48x48/);
  assert.match(pixel,/clusters/);
  assert.doesNotMatch(pixel,/side view|16x16|32x32|ledge|jump apex/);
  for(const notes of ['A hand-painted 2D platformer','2D platformer, no pixel art','A vector platformer']){
    const painted=manual('textures',notes,'Animate a character sprite');
    assert.doesNotMatch(painted,/pixel clusters|pixel grid|NearestFilter/);
    assert.match(painted,/pivot/);
  }
  const three=manual('code','3D game with pixel art HUD','Build movement');
  assert.doesNotMatch(three,/pixel grid|NearestFilter|pixel camera/);
  const unity=manual('code','2D pixel art platformer','Build movement');
  assert.match(unity,/Point/);
});
