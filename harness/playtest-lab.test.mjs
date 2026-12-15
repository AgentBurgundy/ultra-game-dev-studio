import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {Worker} from 'node:worker_threads';
import {createRecorder,replayGame,replayInputs} from '../scripts/playtest-recorder.mjs';
import {jumpTrace,repeatJump,replayLanding,sampleSession,landing} from '../ui/src/landingReplay.ts';
import {tuningSession} from '../ui/src/playTuning.mjs';
import {pickupDefault,pickupScenario,simulatePickup,runPickupWorkers} from '../ui/src/pickupProtocol.ts';
import {firstDesync,economyRun,hiddenIntervals,parseTrace,compareTrace,tuningDiff,costs} from '../ui/src/playTrace.ts';
import {accessDefaults,metricRows,evidenceDiff,blindOrder,chosenSource} from '../ui/src/playtestMetrics.ts';

const header={build:'demo',route:'jump',checkpoint:'roof1',seed:42,hz:60,allowedActions:['jump']};
const trace=t=>parseTrace(JSON.stringify(t));
test('fixed-step adapter records declared actions and replays only the same route',()=>{
  const r=createRecorder(header);
  assert.throws(()=>r.tick('ready',['typed text']));
  r.tick('ready');r.tick('leap',['jump']);r.signal('pose','kick',1,1);
  for(let i=2;i<600;i++)r.tick('landed');
  assert.equal(r.tick('overflow'),false);
  const inputs=replayInputs(r.json(),header);
  assert.deepEqual(inputs[1],['jump']);
  const a=parseTrace(r.json());
  assert.equal(a.states.length,600);
  assert.throws(()=>replayInputs(r.json(),{...header,seed:7}));
  assert.throws(()=>replayInputs(r.json(),{...header,allowedActions:[]}));
  assert.throws(()=>trace({...a,actions:[{tick:650,action:'jump'}]}));
  assert.throws(()=>trace({...a,states:[...a.states,'extra']}));
  assert.throws(()=>trace({...a,build:'../private'}));
  assert.throws(()=>trace({...a,signals:[{cue:'hit',lane:'camera',tick:6,shown:700}]}));
  assert.equal(trace({...a,script:'hidden'}).script,undefined);
});

test('identical missed landings repeat, mismatched inputs and the first divergent tick are explicit',()=>{
  const a=trace(jumpTrace(60)),b=trace(jumpTrace(110));
  assert.equal(a.states[100],'miss');
  assert.equal(repeatJump(a),3);
  assert.equal(compareTrace(a,b).first,90);
  assert.equal(compareTrace(a,jumpTrace(60,-5)).actionTick,84);
  assert.equal(compareTrace(a,{...b,checkpoint:'other'}).mismatch,'checkpoint');
  assert.deepEqual(tuningDiff(a,'jumpBufferMs',110),{build:a.build,route:a.route,property:'jumpBufferMs',from:60,to:110,unit:'ms'});
  assert.throws(()=>tuningDiff(a,'jumpBufferMs',300));
  assert.throws(()=>tuningDiff(a,'other',110));
  assert.throws(()=>tuningDiff(a,'jumpBufferMs',66));
  assert.equal(a.settings[0].value,60);
});

test('a ten-second miss resets three times and an incompatible implementation stops at first drift',()=>{
  const recording=trace(jumpTrace(60));
  const runs=replayLanding(recording);
  assert.deepEqual(runs.attempts,Array(3).fill({first:undefined,outcome:'miss',tick:94}));
  const route={...header,route:recording.route,checkpoint:recording.checkpoint};
  let resets=0,steps=0,lastInput;
  const game={
    reset(restored){
      assert.deepEqual(restored,{seed:42,checkpoint:'roof'});
      resets++;steps=0;lastInput=undefined;
    },
    step(actions,tick){
      steps++;
      if(actions.includes('jump'))lastInput=tick;
      return tick<90?'fall':tick<94?'ground':'miss';
    }
  };
  for(let n=0;n<3;n++){
    assert.deepEqual(replayGame(JSON.stringify(recording),route,game),{ticks:600,outcome:'miss'});
    assert.equal(lastInput,84);
  }
  assert.equal(resets,3);
  recording.states[90]='jump';
  assert.deepEqual(replayGame(JSON.stringify(recording),route,game),{tick:90,expected:'jump',actual:'ground'});
  assert.equal(steps,91);
  assert.equal(replayLanding(recording).first,90);
  assert.equal(replayLanding({...recording,build:'unknown'}),undefined);
});

test('preview restores the original, then accepts just one approved setting and rejects stale diffs',()=>{
  const session=sampleSession();
  const baseline=session.run(-6,60),diff=tuningDiff(baseline,'jumpBufferMs',110);
  const recorder=createRecorder({...header,settings:baseline.settings});
  recorder.tick('idle');
  assert.deepEqual(parseTrace(recorder.json()).settings,baseline.settings);
  assert.throws(()=>createRecorder({...header,settings:[...baseline.settings,...baseline.settings]}));
  assert.throws(()=>createRecorder({...header,settings:[{...baseline.settings[0],value:99}]}));
  assert.equal(baseline.states.at(-1),'miss');
  assert.throws(()=>session.accept(diff));
  session.preview(110);
  assert.equal(session.run(-6,60).states.at(-1),'land');
  assert.equal(session.restore(),60);
  session.previewDiff(diff);
  assert.equal(session.accept(diff),110);
  session.preview(60);
  assert.equal(session.restore(),110);
  assert.throws(()=>session.previewDiff(diff));
  assert.throws(()=>session.preview(171));
  const options={jumpBufferMs:60,cameraDamping:0.5};
  const game=tuningSession({build:baseline.build,route:baseline.route,setting:baseline.settings[0]},{
    read:()=>options.jumpBufferMs,write:n=>{options.jumpBufferMs=n}
  });
  for(const bad of [{property:'cameraDamping'},{property:'__proto__'},{build:'other'},{to:62},{to:500},{from:10}])
    assert.throws(()=>game.previewDiff({...diff,...bad}));
  game.previewDiff(diff);
  game.accept(diff);
  assert.deepEqual(options,{jumpBufferMs:110,cameraDamping:0.5});
  options.jumpBufferMs=90;
  assert.throws(()=>game.restore());
  assert.equal(options.jumpBufferMs,90);
});

test('a six-tick buffer has a repeatable edge at three frame caps and detects a one-tick loss',()=>{
  for(const fps of [30,60,120]){
    assert.equal(landing(-6,100,fps),'buffered');
    assert.equal(landing(-7,100,fps),'dropped');
    assert.equal(landing(0,100,fps),'direct');
    assert.equal(landing(-6,95,fps),'dropped');
    const a=jumpTrace(100,-6,fps),b=jumpTrace(95,-6,fps);
    const drops=b.sweep.filter(s=>s.fps===fps&&s.result==='dropped'&&
      a.sweep.some(o=>o.fps===fps&&o.offset===s.offset&&o.result==='buffered'));
    assert.deepEqual(drops,[{fps,offset:-6,result:'dropped'}]);
    assert.equal(replayLanding(trace(b)).first,undefined);
    assert.equal(compareTrace(a,b).first,90);
  }
});

test('timing and camera samples preserve unknown lanes, marked cuts and profile mismatches',()=>{
  const t=trace(jumpTrace(110));
  const cue=t.signals.find(s=>s.lane==='audio');
  assert.equal(cue.shown-cue.tick,3);
  assert.deepEqual(trace({...t,signals:undefined}).signals,[]);
  assert.deepEqual(hiddenIntervals(t.frames),[{first:60,last:71,tick:60,yaw:48}]);
  t.frames[60].cut=true;
  assert.equal(hiddenIntervals(t.frames,[61])[0].first,62);
  t.frames[3].ms=80;
  const c=costs(t);
  assert.equal(c.n,570);assert.equal(c.p95,15);assert.equal(c.hitches.length,1);
  assert.equal(c.hitches[0].ms,40);assert.equal(c.hitches[0].index,104);
  assert.equal(compareTrace(t,{...t,profile:{...t.profile,resolution:'1920x1080'}}).profileMatch,false);
  assert.equal(costs({...t,profile:undefined}),undefined);
});

test('simulated purchase failure and a reconnect mismatch point to the right step and tick',()=>{
  const t=jumpTrace(110);
  const simulation=economyRun(t.economy[0]);
  assert.equal(simulation.first,undefined);assert.equal(simulation.blocked,'upgrade');
  assert.deepEqual(simulation.balances,[2,6,4,4]);
  assert.equal(simulation.shortfall,4);
  assert.equal(economyRun(trace(t).economy[1]).first,3);
  assert.equal(economyRun(trace(t).economy[1]).blocked,undefined);
  assert.equal(firstDesync(t).tick,107);
  assert.equal(firstDesync({...t,clients:t.clients.slice(0,1)}),undefined);
});

test('one dropped receipt duplicates a pickup after reconnect, and applying each ID once fixes it',()=>{
  for(const lagMs of [1,100,500]){
    const scenario={...pickupDefault,lagMs};
    const bad=simulatePickup(scenario);
    assert.deepEqual(simulatePickup(pickupScenario(JSON.parse(JSON.stringify(scenario)))),bad);
    assert.equal(bad.first.tick,bad.reconnect+2*Math.ceil(lagMs*60/1000));
    assert.deepEqual([bad.first.host,bad.first.a,bad.first.b],[1,1,2]);
    assert.ok(bad.frames.slice(bad.disconnect,bad.reconnect).every(f=>!f.online&&!f.checked));
    assert.ok(bad.frames.some(f=>f.host!==f.a&&!f.checked));
    const fixed=simulatePickup({...scenario,deduplicate:true});
    assert.equal(fixed.first,undefined);
    assert.ok(fixed.events.some(e=>e.message.includes('ignores duplicate')));
    assert.equal(fixed.frames.at(-1).b,1);
    const reliable=simulatePickup({...scenario,loseReceipt:false});
    assert.equal(reliable.first,undefined);
    assert.ok(!reliable.events.some(e=>e.message.includes('resends')));
  }
  for(const bad of [{lagMs:-1},{offlineTicks:181},{protocol:'other'},{loseReceipt:1},{deduplicate:null}]){
    assert.throws(()=>simulatePickup({...pickupDefault,...bad}));
  }
  assert.deepEqual(pickupScenario({...pickupDefault,command:'unknown'}),pickupDefault);
});

test('saved reconnect scenarios run in two dedicated worker threads with the same event order',async()=>{
  const saved=JSON.stringify(pickupDefault);
  for(const overrides of [{},{deduplicate:true},{lagMs:201,loseReceipt:false}]){
    const scenario=pickupScenario({...JSON.parse(saved),...overrides});
    const threads=new Set(),commands=[],exited=[];
    function spawn(client){
      const thread=new Worker(new URL('./pickup-thread.mjs',import.meta.url),{execArgv:['--experimental-strip-types']});
      threads.add(thread.threadId);
      const worker={
        postMessage(packet){commands.push(packet);thread.postMessage(packet)},
        async terminate(){await thread.terminate();exited.push(client)}
      };
      thread.on('message',data=>worker.onmessage?.({data}));
      thread.on('error',e=>worker.onerror?.(e));
      return worker;
    }
    const observed=await runPickupWorkers(scenario,spawn);
    assert.equal(threads.size,2);
    assert.deepEqual(exited.sort(),['A','B']);
    assert.deepEqual(observed,simulatePickup(scenario));
    assert.deepEqual(commands.map(p=>p.ordinal),commands.map((_,i)=>i+1));
    assert.deepEqual(commands.filter(p=>p.client==='B'&&p.kind==='pickup').map(p=>p.pickupId),
      scenario.loseReceipt?[17,17]:[17]);
  }
});

test('client failures, cancellation and invalid scenarios avoid stray workers and stale replies',async()=>{
  let ended=0;
  const bad={postMessage(){this.onmessage({data:{client:'A',ordinal:9,connected:true,coins:1}})},terminate(){ended++}};
  await assert.rejects(runPickupWorkers(pickupDefault,()=>bad),/Unexpected client reply/);
  const abort=new AbortController();
  const waiting=runPickupWorkers(pickupDefault,()=>({...bad,postMessage(){}}),abort.signal);
  abort.abort();
  await assert.rejects(waiting,/cancelled/);
  await assert.rejects(runPickupWorkers({...pickupDefault,lagMs:-5},()=>bad),/valid pickup/);
  assert.equal(ended,2);
});

test('accessibility defaults and both blind orders retain ties and rejection',()=>{
  assert.deepEqual(accessDefaults('Remappable controls, Reduced motion'),['Remappable controls','Reduced motion']);
  for(const bit of [0,1]){
    const order=blindOrder(bit);
    assert.equal(chosenSource(order,'A'),bit);assert.equal(chosenSource(order,'B'),1-bit);
    assert.equal(chosenSource(order,'Tie'),null);assert.equal(chosenSource(order,'Neither'),null);
  }
});
test('bounded metric JSON prioritizes missing and changed values with their samples',()=>{
  const long=Object.fromEntries(Array.from({length:30},(_,i)=>['same_measurement_'+i,i]));
  const a={metrics:{...long,jump_ms:4,jump_ms_samples:10,lost_ticks:0},detail:'測'.repeat(6000)};
  const b={metrics:{...long,jump_ms:44,jump_ms_samples:9},detail:'長'.repeat(6000)};
  assert.equal(metricRows(b,a).length,32);
  const json=evidenceDiff(b,a);
  assert.ok(Buffer.byteLength(json)<=3200);
  const {measurements,omitted}=JSON.parse(json);
  assert.ok(omitted>0);assert.equal(measurements.length+omitted,32);
  assert.deepEqual(measurements.slice(0,2).map(m=>m.change),['missing','changed']);
  assert.equal(measurements[0].prior,0);assert.equal(measurements[0].current,null);
  assert.equal(measurements[1].unit,'ms');assert.equal(measurements[1].currentN,9);
});

test('browser markers sample a 90ms action and rapid retry despite in-flight encoding',async()=>{
  const events={},uploads=[],images=[];
  let time=0;
  const canvas={width:1280,height:720,getClientRects:()=>[{}]};
  const ctx={window:{requestAnimationFrame:()=>{}},setInterval:()=>{},performance:{now:()=>time},
    addEventListener:(name,fn)=>events[name]=fn,
    document:{hidden:false,querySelectorAll:selector=>{assert.equal(selector,'canvas');return [canvas]},
      createElement:tag=>{
        assert.equal(tag,'canvas');
        let captured;
        return {getContext:()=>({drawImage:()=>{captured=time;images.push(time)},getImageData:()=>({data:[1,1,1,255]})}),
          toBlob:cb=>cb({captured})};
      }},
    fetch:async (path,options)=>{
      assert.equal(path,'/__studio_frame');uploads.push(options.body);return {ok:true};
    }};
  runInNewContext(readFileSync(new URL('../src-tauri/src/capture.js',import.meta.url),'utf8'),ctx);
  function mark(t,name){time=t;events['studio:'+name]({detail:'must never leave the game'})}
  events.keydown({repeat:false,key:'private'});
  mark(100,'contact');mark(190,'recovery');mark(2100,'contact');mark(2190,'recovery');
  const flush=()=>new Promise(resolve=>setImmediate(resolve));
  await flush();
  assert.deepEqual(images,[100,190,2100,2190]);
  assert.deepEqual(uploads,images.map(captured=>({captured})));
  for(let i=0;i<20;i++){
    mark(4000+i*1000,'contact');mark(4090+i*1000,'recovery');await flush();
  }
  assert.equal(uploads.length,16);
});
