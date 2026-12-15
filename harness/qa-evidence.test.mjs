import test from 'node:test';
import assert from 'node:assert/strict';
import {qaContract,qaContractPrompt,reviewFacts} from '../ui/src/quality.ts';
import {stepSpec,testContext} from '../ui/src/workflow.ts';
import {requestedBaseline} from '../ui/src/playDirection.ts';
import {annotationFor,frameRevision,runFrameGroups} from '../ui/src/captures.ts';
import {feedbackForm,importSessions,byRoute,playerRetest} from '../ui/src/playerFeedback.ts';
import {buildRoute} from '../ui/src/buildRoute.ts';
import {baselineContext,checkedBaseline} from '../ui/src/qaBaseline.ts';
import {checkedMark,recheckFrames} from '../ui/src/qaEvidence.ts';
import {markedRequest} from '../ui/src/qaMark.ts';
import {accessSelection,withAccessChecks} from '../ui/src/qaAccess.ts';
import {createHash} from 'node:crypto';
import {runInNewContext} from 'node:vm';

const target='Builds/Windows/Sky.exe';
const index={profile:{engine:'Unreal',markers:[],checks:[]},entries:[{path:'Sky.uproject',kind:'Scene',bytes:10,links:[]}]};
const folder='Playtests/Captures/task-7/';
const reply=['PASS: reached the gate','Build: '+target,'Inputs: W then jump','Loop: bell sounded on arrival',
  'Retry: fell and respawned','Feel: strong cue','Next: measure reset time','Captures: z.png a.png b.png'].join('\n');
const job={id:7,spec:{engine:'Unreal',project_id:4,role:'review',qa:qaContract(target),prompt:''},
  status:'review',evidence:['a.png','b.png','z.png','unreal-start.png','unused.png'].map(f=>folder+f),reply};
const facts=(text=reply,qa=job.spec.qa,extra={})=>reviewFacts(text,{...job,reply:text,spec:{...job.spec,qa},...extra});
const fail={native_checks:[{check:'Automation',status:'Failed',detail:'reset failed'}]};
test('selected player, observed launch and final report must agree across structured and legacy jobs',()=>{
  assert.equal(facts().verdict,'QA passed');
  const other=reply.replace(target,'Elsewhere/Other.exe');
  for(const mismatch of [other,reply.replace(target,'Elsewhere/'+target),reply.replace(target,target+'.old'),
    reply+'\nLaunch: Other.exe',reply+'\nBuild: Other.exe',other+'\nEditor: '+target]){
    assert.equal(facts(mismatch).verdict,'Untested');
    assert.equal(facts(mismatch,job.spec.qa,fail).verdict,'Needs fixes');
  }
  assert.equal(facts(reply.replace(target,'Builds\\Windows\\Sky.exe')).verdict,'QA passed');
  assert.equal(facts(reply,{target,launch:'Other.exe'}).verdict,'Untested');
  assert.equal(facts(reply,{target,launch:target}).verdict,'QA passed');
  for(const qa of [{target:45},{beats:{}},{beats:[null]},{motion:'yes'}])assert.equal(facts(reply,qa).verdict,'Untested');
  assert.ok(facts(other).missing.some(m=>m.includes('Elsewhere/Other.exe')&&m.includes(target)));
  const legacy={...job,spec:{engine:'Unreal',prompt:testContext('fixture',index,[],'Unreal',target)}};
  assert.equal(reviewFacts(reply,legacy).verdict,'QA passed');
  assert.equal(reviewFacts(other,legacy).verdict,'Untested');
});

test('fingerprinted Unreal QA requires actual launch and a completion-time native identity match',()=>{
  const qa={target,archive:'Builds/Windows',buildId:'abc'};
  const launch=reply+'\nLaunch: '+target;
  const matched={native_checks:[{check:'Unreal package identity',status:'Passed',detail:'unchanged'}]};
  assert.equal(facts(launch,qa,matched).verdict,'QA passed');
  assert.equal(facts(reply,{...qa,launch:target},matched).verdict,'QA passed');
  assert.equal(facts(reply,qa,matched).verdict,'Untested');
  assert.equal(facts(launch,qa).verdict,'Untested');
  assert.equal(facts(launch,{...qa,launch:'elsewhere.exe'},matched).verdict,'Untested');
  assert.equal(facts(launch,qa,{native_checks:[{check:'Unreal package identity',status:'Skipped',detail:'changed'}]}).verdict,'Untested');
});

test('Unity desktop and Web require a matching stamped export, while older reviews keep their evidence rules',()=>{
  for(const engine of ['Unity','Unity Web']){
    const player=engine==='Unity'?target:'Builds/Web/index.html';
    const report=reply.replace(target,player);
    const launch=report+'\nLaunch: '+player;
    const qa={target:player,buildId:'id'};
    const run=(text,native_checks,contract=qa)=>facts(text,contract,{spec:{...job.spec,engine,qa:contract},native_checks}).verdict;
    const check=[{check:'Unity package identity',status:'Passed',detail:'unchanged'}];
    assert.equal(run(launch,check),'QA passed');
    assert.equal(run(report,check),'Untested');
    assert.equal(run(launch,[]),'Untested');
    assert.equal(run(launch,[{...check[0],status:'Skipped'}]),'Untested');
    assert.equal(run(launch,[{...check[0],check:'Unreal package identity'}]),'Untested');
    assert.equal(run(report,[],{target:player}),'QA passed');
  }
});

test('progress stays outside QA fields and earlier contrary verdicts remain visible',()=>{
  const result=prefix=>facts(prefix+reply,job.spec.qa,{reply_start:Buffer.byteLength(prefix)});
  assert.equal(result('Opening game 🐦\nBuild: others.exe\n').verdict,'QA passed');
  assert.equal(result('FAIL: the gate is stuck\n').verdict,'Untested');
  assert.equal(result('UNTESTED: could not run\n').verdict,'Untested');
  assert.equal(facts('🔍\n'+reply,job.spec.qa,{...fail,reply_start:5}).verdict,'Needs fixes');
  assert.notEqual(facts('🔍\n'+reply,job.spec.qa,{reply_start:1}).verdict,'QA passed');
});

test('review step carries stable beat IDs, miss, retry and target independent of the freeform prompt',()=>{
  const beats=['run','jump','land'].map(trigger=>({trigger,response:'Move',check:'Observe '+trigger}));
  const plan={id:5,spec:{role:'orchestrator',project_id:4,prompt:'Assignment\nCurrent developer request\nTest the route',engine:'Unreal'},
    reply:JSON.stringify({slice:{beats},tasks:[]})};
  const spec=stepSpec(plan,{role:'review',scope:'',goal:'Test the route'},[],'fixture',index,'',[],undefined,undefined,false,'',target);
  const qa=spec.qa;
  assert.equal(qa.target,target);
  assert.equal(qa.beats.length,5);
  assert.ok(spec.prompt.includes(qaContractPrompt(qa)));
  assert.equal(qa.beats[2].id,qaContract(target,beats.slice().reverse()).beats[0].id);
  const observed=qa.beats.map(b=>'Beat '+b.id+': observed | a.png | landing was clear');
  const run=rows=>facts([reply,...rows].join('\n'),qa);
  assert.equal(run(observed).verdict,'QA passed');
  const partial=run(observed.filter((_,i)=>i!==2));
  assert.equal(partial.verdict,'Untested');
  assert.equal(partial.beats[2].status,'untested');
  assert.equal(run(observed.map(s=>s.replace('a.png','unused.png'))).verdict,'Untested');
  assert.equal(run(observed.map(s=>s.replace('a.png','unreal-start.png'))).verdict,'Untested');
  assert.equal(run(observed.concat('Beat MISS: failed | - | no response')).verdict,'Needs fixes');
});
const motion=reply+'\nMotion: jump @ replay-7 | load 0ms z.png | contact 120ms a.png | recovery 300ms b.png\nNormal: immediate reaction\nQuarter: both feet settled';
const animated={...job,spec:{...job.spec,qa:{target,motion:true}},reply:motion};
test('a motion claim needs one distinct, ordered, verified sequence and independent speed checks',()=>{
  const verdict=text=>facts(text,animated.spec.qa).verdict;
  assert.equal(verdict(motion),'QA passed');
  for(const broken of [motion.replace(/Motion:.*/,'Motion: 1 clip exists'),motion.replace('120ms','320ms'),
    motion.replace('120ms','120f'),motion.replace('300ms b.png','300ms a.png'),motion.replace('120ms a.png','120ms unused.png'),
    motion.replace('z.png a.png','a.png z.png'),motion.replace('@ replay-7',''),motion.replace(/Normal:.*/,''),
    motion.replace(/Quarter:.*/,'Quarter: N/A')])assert.equal(verdict(broken),'Untested',broken);
});

test('run gallery and marked fix keep exact cited order, take and selected frame only',()=>{
  const files=[...job.evidence,'Playtests/Captures/plan-5/start.png','Playtests/Captures/task-4/old.png'].map(path=>({kind:'Image',path}));
  const gallery=runFrameGroups(files,{task:7,plan:5,job:animated});
  assert.deepEqual(gallery.cited.map(f=>f.path),['z','a','b'].map(n=>folder+n+'.png'));
  assert.equal(gallery.startup.length,1);
  assert.deepEqual(gallery.other.map(f=>f.path),[folder+'unused.png']);
  assert.equal(gallery.plan.length,1);
  const selected=folder+'a.png';
  const mark={...annotationFor(selected,animated),issue:'slides',expected:'plant',point:{x:20,y:12,radius:5},shareRoute:true};
  const draft=frameRevision(selected,mark,animated);
  assert.equal(mark.time,'120ms');
  assert.match(draft,/replay-7/);
  assert.match(draft,/W then jump/);
  assert.doesNotMatch(draft,/z\.png|unused\.png|b\.png/);
  assert.doesNotMatch(frameRevision('unrelated.png',mark,animated),/replay-7|W then jump/);
  assert.doesNotMatch(frameRevision(selected,{...mark,shareRoute:false},animated),/replay-7|W then jump|Sky\.exe/);
});

test('the annotation retest needs the selected moment, view and a fresh frame from the new attempt',async()=>{
  const frame=folder+'a.png';
  const draft=frameRevision(frame,{...annotationFor(frame,animated),issue:'sliding after contact',expected:'plant',
    point:{x:20,y:12,radius:5},shareRoute:true},animated);
  const marked=markedRequest(draft);
  assert.equal(marked.time,'120ms');
  assert.equal(marked.frame,frame);
  assert.equal(marked.take,'jump @ replay-7');
  assert.equal(marked.inputs,'W then jump');
  assert.deepEqual(marked.circlePercentFromTopLeft,{x:20,y:12,radius:5});
  assert.equal(markedRequest(draft.replace(frame,'../private.png')),undefined);
  const qa={target,marked};
  assert.ok(qaContractPrompt(qa).includes(frame));
  const line='Marked frame: observed | 120ms | Gameplay camera | b.png | foot stays planted';
  const fresh={id:8,evidence:job.evidence.map(f=>f.replace('task-7','task-8'))};
  const run=s=>facts(reply+'\n'+s,qa,fresh);
  assert.equal(run(line).verdict,'QA passed');
  assert.equal(facts(reply+'\n'+line,qa).verdict,'Untested');
  for(const missing of ['',line.replace('120ms','121ms'),line.replace('Gameplay camera','Orbit'),
    line.replace('b.png',frame),line.replace('b.png','old.png')])assert.equal(run(missing).verdict,'Untested');
  assert.equal(run(line.replace('observed','failed')).verdict,'Needs fixes');
  const changed=await checkedMark({...marked,sha256:'0'.repeat(64)},async()=>new TextEncoder().encode('new').buffer);
  assert.equal(facts(reply+'\n'+line,{target,marked:changed},fresh).verdict,'Untested');
});

test('saved accessibility choices recur in director and standalone gameplay QA independently of reviewer notes',()=>{
  const store={getItem:k=>k==='access-cases-4'?JSON.stringify(['Reduced motion','Reduced motion','malformed']):null};
  const access=accessSelection(4,'Remappable controls',store);
  assert.deepEqual(access,['Remappable controls','Reduced motion']);
  assert.deepEqual(accessSelection(5,'',store),[]);
  assert.deepEqual(accessSelection(5,'Focus return, Readable text and Subtitles',store),['Subtitles','Focus return','Readable text']);
  const standalone=withAccessChecks(job.spec,'Remappable controls',store);
  assert.deepEqual(standalone.qa.access,access);
  assert.equal(withAccessChecks(standalone,'Remappable controls',store),standalone);
  const plan={id:5,spec:{role:'orchestrator',project_id:4,prompt:'Assignment\nCurrent developer request\nReview the level',engine:'Unreal'},reply:'{}'};
  const next=()=>stepSpec(plan,{role:'review',scope:'',goal:'Play the course'},[],'fixture',index,'',[],undefined,undefined,false,'',target,{access});
  const current=next();
  assert.deepEqual(current.qa.access,next().qa.access);
  assert.ok(current.prompt.includes('Access Reduced motion:'));
  assert.ok(current.prompt.includes('Access Remappable controls:'));
  const remap='Access Remappable controls: observed | R no longer triggers after rebinding to Q';
  const motion='Access Reduced motion: observed | The camera stayed still during the jump';
  const run=(...lines)=>facts([reply,...lines].join('\n'),current.qa);
  assert.equal(run(remap,motion).verdict,'QA passed');
  assert.equal(run(motion).verdict,'Untested');
  assert.equal(run(remap,remap,motion).access[0].status,'untested');
  assert.equal(run(remap,motion.replace('observed','untested')).verdict,'Untested');
  assert.equal(run(qaContractPrompt(current.qa)).verdict,'Untested');
  const failed=run('Access Reduced motion: failed | residual camera shake',
    'Access Remappable controls: failed | hard-coded key still triggers');
  assert.equal(failed.verdict,'Needs fixes');
  assert.deepEqual(failed.access.map(c=>[c.name,c.status,c.detail]),[
    ['Remappable controls','failed','hard-coded key still triggers'],
    ['Reduced motion','failed','residual camera shake']]);
  assert.equal(run(remap,'Access Reduced motion: failed | shake').access[0].status,'observed');
});

test('pinned QA link survives edits, removal of the source cannot silently substitute a later job',()=>{
  const newer={...job,id:9};
  const saved=[job,newer];
  for(const input of ['Please polish the game using playtest #7.','Prüfe das Spiel nochmal.']){
    assert.equal(requestedBaseline(saved,4,'Unreal',input,true,7)?.id,7);
    assert.throws(()=>requestedBaseline([newer],4,'Unreal',input,true,7),/unavailable/);
    assert.throws(()=>requestedBaseline(saved,4,'Unity',input,true,7),/unavailable/);
  }
});

test('anonymous offline imports deduplicate by build, group routes and require consent before drafting',()=>{
  const form=feedbackForm('build-a');
  assert.match(form,/default-src 'none'/);
  assert.doesNotMatch(form,/https?:|fetch\(|localStorage/);
  assert.throws(()=>feedbackForm('C:\\Private\\data'));
  const session={schema:'ultra-player-session-v1',build:'build-a',route:'First jump',retry:'tried twice',friction:'Late cue',share:true};
  const files=[{...session,id:'a'},{...session,id:'b',route:'first   jump',friction:'PRIVATE',share:false},
    {...session,id:'a',build:'build-b',friction:'other build'}].map(x=>JSON.stringify(x));
  const once=importSessions([],files),twice=importSessions(once,files);
  assert.equal(twice.length,3);
  const groups=byRoute(twice);
  assert.deepEqual(groups.map(g=>g.length),[2,1]);
  const retest=playerRetest(7,'build-a',groups[0]);
  assert.match(retest,/Late cue/);
  assert.doesNotMatch(retest,/PRIVATE|other build/);
  assert.equal(playerRetest(7,'build-a',groups[1]),'');
  assert.throws(()=>importSessions(once,[files[0].replace('true','"true"')]));
  assert.throws(()=>importSessions(once,['[]']));
});

test('the standalone HTML exports an importable anonymous file without external resources',async()=>{
  const fields={route:'Upper path',friction:'Unclear exit',retry:'Two tries'};
  const form={},note={},link={click(){}};
  let download;
  runInNewContext(feedbackForm('sample-42').split('<script>')[1].split('</script>')[0],{
    document:{getElementById:()=>note,querySelector:()=>form,createElement:()=>link},
    crypto:globalThis.crypto,Blob,URL:{createObjectURL:file=>{download=file;return 'blob:local'}},
    FormData:class {get(name){return fields[name]}has(){return false}},setTimeout(){}});
  form.onsubmit({preventDefault(){}});
  const [session]=importSessions([],[await download.text()]);
  assert.equal(session.build,'sample-42');
  assert.equal(session.share,false);
  assert.equal(session.friction,fields.friction);
  assert.match(session.id,/^[0-9a-f]{32}$/);
});

test('missing launch evidence returns to the integration owner, then finds the shortest actionable dependency',()=>{
  const rows=Array.from({length:18},(_,i)=>({item:{role:i===17?'review':'code',integration:i===16},kind:i===17?'queued':'done',waiting:[],label:'Queued'}));
  const missing=buildRoute(rows,'Unreal');
  assert.equal(missing.repair,true);
  assert.match(missing.reason,/packaged Unreal/);
  assert.deepEqual(missing.steps,[16]);
  assert.equal(buildRoute(rows,'Unreal',target),undefined);
  assert.equal(buildRoute(rows,'Unity','Assets/Map.unity').repair,true);
  Object.assign(rows[16],{kind:'queued',waiting:[12,10,8]});
  Object.assign(rows[11],{kind:'live'});
  Object.assign(rows[9],{kind:'queued',waiting:[2]});
  Object.assign(rows[1],{kind:'approval',label:'Approval needed'});
  Object.assign(rows[7],{kind:'attention',problem:'Locked by the editor'});
  const route=buildRoute(rows,'Unreal');
  assert.deepEqual(route.steps,[7,16]);
  assert.equal(route.reason,'Locked by the editor');
  rows[7].kind='live';
  assert.deepEqual(buildRoute(rows,'Unreal').steps,[1,9,16]);
});

test('a replaced capture is excluded from fresh comparisons without rewriting the original review',async()=>{
  const encode=s=>new TextEncoder().encode(s);
  const evidence_meta=job.evidence.map(path=>({path,task:job.id,width:320,height:180,sha256:createHash('sha256').update(encode(path)).digest('hex')}));
  const saved={...animated,evidence_meta};
  const read=async path=>encode(path===folder+'a.png'?'replaced':path).buffer;
  const paths=reviewFacts(motion,saved).frames;
  const checks=await recheckFrames(saved,[...paths,'../untrusted.png'],read);
  assert.deepEqual(Object.values(checks),['Unchanged','Changed since review','Unchanged']);
  const next=await checkedBaseline(saved,read);
  const packed=JSON.parse(baselineContext(next,'animation').split('\n').at(-1));
  assert.deepEqual(packed.priorFrames,[folder+'z.png',folder+'b.png']);
  assert.deepEqual(packed.excludedFrames,['Changed since review']);
  assert.equal(packed.Motion,undefined);
  assert.equal(reviewFacts(saved.reply,saved).verdict,'QA passed');
  assert.deepEqual(reviewFacts(saved.reply,saved).frames,paths);
  const gone=await checkedBaseline(saved,async()=>{throw Error('missing')});
  assert.doesNotMatch(baselineContext(gone,'review'),/priorFrames/);
  const old=await checkedBaseline(job,async()=>assert.fail('legacy paths have no stored digest'));
  assert.doesNotMatch(baselineContext(old,'review'),/priorFrames/);
  assert.equal(await checkedBaseline(saved,async()=>assert.fail('unrelated assignment'),'concept'),undefined);
});
