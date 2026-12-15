import test from 'node:test';
import assert from 'node:assert/strict';
import {starterEffect,starterCue,particlesAt,parseEvent,curveAt,CueVoices} from '../ui/src/eventDesign.ts';
import {readAtlas,gridFrames,previewBounds,placedFrame} from '../ui/src/atlasData.ts';
import {newPiece,revise,implementation} from '../ui/src/pieces.ts';

test('burst and trail sampling is independent of frame order and saved versions remain usable',()=>{
  const e=starterEffect(),snapshot=particlesAt(e,310);
  assert.ok(snapshot.every(layer=>layer.length>0));
  assert.equal(particlesAt(e,59)[0].length,0);
  assert.equal(curveAt([0,5,0],.5),5);
  particlesAt(e,850);
  assert.deepEqual(particlesAt(parseEvent(JSON.stringify(e),'effect'),310),snapshot);
  const first=newPiece('effect',e.name,JSON.stringify(e));
  const changed={...e,seed:98};
  const second=revise(first,JSON.stringify(changed));
  assert.notDeepEqual(particlesAt(changed,310),snapshot);
  assert.equal(second.versions.length,2);
  assert.deepEqual(particlesAt(parseEvent(second.versions[0].content,'effect'),310),snapshot);
  const target={project:2,engine:'Unity',profile:{engine:'Unity',markers:[],checks:[]},
    agent:'fake',model:null,placement:'Fire on landing',scope:'Assets/Effects'};
  assert.ok(implementation(first,target).prompt.includes(JSON.stringify(e)));
  assert.ok(implementation(second,target).prompt.includes(JSON.stringify(changed)));
  assert.throws(()=>parseEvent(JSON.stringify({...e,layers:[{...e.layers[0],count:1000000}]}),'effect'));
});

test('padded rows and uneven atlas frames keep the same pivot across a JSON round trip',()=>{
  const image='Art/Hero.png',w=70,h=86;
  const idle=gridFrames(w,h,2,2,2,2,8,0),run=gridFrames(w,h,2,2,2,2,20,1);
  assert.deepEqual(idle[0],{x:2,y:2,w:32,h:40,px:16,py:40,ms:125});
  assert.equal(run[1].x,36);assert.equal(run[1].y,44);
  run[1]={x:38,y:46,w:27,h:36,px:11,py:35,ms:81};
  const atlas={format:'studio-atlas-v1',image,width:w,height:h,padding:2,gap:2,
    clips:[{name:'Idle',frames:idle},{name:'Run',frames:run}]};
  const saved=readAtlas(JSON.stringify(atlas),image,w,h);
  assert.deepEqual(saved,atlas);
  const frames=saved.clips.flatMap(c=>c.frames),box=previewBounds(frames);
  for(const f of frames){
    const p=placedFrame(f,box);
    assert.equal(p.x+f.px,box.left);assert.equal(p.y+f.py,box.top);
  }
  assert.throws(()=>gridFrames(w,h,3,2,2,2,12));
  assert.throws(()=>readAtlas(JSON.stringify(atlas),'Art/Other.png',w,h));
  run[0].w=w+1;
  assert.throws(()=>readAtlas(JSON.stringify(atlas),image,w,h));
});

test('ten triggers cap full layered voices, pause and retry stop delayed and looping nodes',()=>{
  const cue=starterCue(),original=new Float32Array([.25,.5,.75]),nodes=[];
  cue.layers[0].loop=true;
  cue.layers[1].source='file';cue.layers[1].path='Art/sounds/bell.ogg';
  const saved=parseEvent(JSON.stringify(cue),'audio');
  const buffers=new Map([['drum',{duration:1}],['file:Art/sounds/bell.ogg',{duration:1,data:original}]]);
  const pool=new CueVoices(),ctx={
    currentTime:0,
    createGain:()=>({gain:{value:0},connect(){},disconnect(){}}),
    createBufferSource(){
      const node={stopped:false,connected:false,start(...args){this.started=args},
        stop(){this.stopped=true},connect(){this.connected=true},disconnect(){this.connected=false}};
      nodes.push(node);return node;
    },
  };
  for(let i=0;i<10;i++){
    ctx.currentTime=i*.04;
    pool.trigger(ctx,{},saved,buffers);
    assert.equal(pool.count,Math.min(i+1,2));
    assert.equal(nodes.filter(n=>n.connected).length,pool.count*2);
  }
  assert.deepEqual(nodes[1].started,[.065,0,.65]);
  assert.equal(nodes[0].loop,true);assert.equal(nodes[0].loopEnd,.3);
  pool.stop();
  assert.equal(pool.count,0);
  assert.ok(nodes.every(n=>!n.connected&&n.stopped&&n.onended===null));
  pool.trigger(ctx,{},saved,buffers);
  nodes.at(-1).onended();assert.equal(pool.count,1);
  pool.stop();
  assert.ok(nodes.every(n=>!n.connected));
  assert.deepEqual(Array.from(original),[.25,.5,.75]);
  saved.layers[1].path='../escape.wav';
  assert.throws(()=>parseEvent(JSON.stringify(saved),'audio'));
  assert.throws(()=>pool.trigger(ctx,{},saved,buffers));
  assert.equal(pool.count,0);
});
