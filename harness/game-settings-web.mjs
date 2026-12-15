import {test} from 'node:test';
import assert from 'node:assert/strict';
import {webSettingsSource} from '../ui/src/gameDefaultsWeb.ts';

// Exercise the actual standalone ES module with a controlled clock and display.
const {createGameSettings}=await import('data:text/javascript;base64,'+Buffer.from(webSettingsSource).toString('base64'));
const settle=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(initial={},overrides={}){
  const values=new Map(),elements=new Map(),timers=new Set(),events=[];
  let now=1000;
  class Element extends EventTarget{
    style={setProperty:(k,v)=>values.set(k,v),getPropertyValue:k=>values.get(k)??''};
    firstElementChild={};
    focus(){doc.activeElement=this}
    append(child){this.child=child}
    showModal(){this.open=true}
    close(){this.open=false}
    remove(){this.removed=true}
    attachShadow(){
      return {getElementById:id=>elements.get(id),querySelector:key=>elements.get(key),
        set innerHTML(html){
          for(const [,id] of html.matchAll(/ id="([^"]+)"/g))elements.set(id,new Element());
          elements.set('dialog',new Element());
        }};
    }
  }
  const ui=id=>elements.get(id);
  const win=Object.assign(new EventTarget(),{
    location:{pathname:'/fixture'},innerWidth:800,innerHeight:450,devicePixelRatio:2,
    Date:{now:()=>now},setInterval:fn=>{timers.add(fn);return fn},clearInterval:fn=>timers.delete(fn),
    localStorage:{getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)}
  });
  const host=new Element(),target=new Element();
  const doc=Object.assign(new EventTarget(),{
    body:host,documentElement:target,defaultView:win,createElement:()=>new Element(),
    fullscreenElement:null,exitFullscreen:async()=>{doc.fullscreenElement=null;doc.dispatchEvent(new Event('fullscreenchange'))}
  });
  target.requestFullscreen=async()=>{doc.fullscreenElement=target;doc.dispatchEvent(new Event('fullscreenchange'))};
  host.ownerDocument=doc;
  const renderer={setPixelRatio(n){this.ratio=n},setSize(w,h){this.size=[w,h]}};
  const camera={aspect:0,updateProjectionMatrix(){this.updates=(this.updates||0)+1}};
  const masterGain={gain:{value:1}};
  values.set('fixture',JSON.stringify(initial));
  const settings=createGameSettings({host,storageKey:'fixture',renderer,camera,masterGain,
    onResize:size=>events.push(size),onQuality:q=>events.push(q),onReducedMotion:b=>events.push(['motion',b]),
    onTextScale:n=>events.push(['scale',n]),onVolume:n=>events.push(['volume',n]),
    onOpenChange:b=>events.push(['open',b]),...overrides});
  const fire=(id,event='click')=>ui(id).dispatchEvent(new Event(event,{cancelable:true}));
  const change=(id,v,event='change')=>{
    ui(id)[typeof v==='boolean'?'checked':'value']=v;
    fire(id,event);
  };
  return {doc,host,win,renderer,camera,masterGain,ui,change,fire,events,settings,values,
    stored:()=>JSON.parse(values.get('fixture')),advance:ms=>{now+=ms;for(const fn of timers)fn()},timers};
}

test('web display preview changes real renderer dimensions and rolls back after 15 seconds',async()=>{
  const f=fixture({quality:'medium',renderScale:1});
  f.fire('open');
  f.change('scale','0.5');f.change('quality','high');f.change('full',true);
  f.fire('test');await settle();
  assert.equal(f.renderer.ratio,1);
  assert.deepEqual(f.events.at(-1),{width:800,height:450,pixelRatio:1,bufferWidth:800,bufferHeight:450});
  assert.equal(f.settings.getSettings().fullscreen,true);
  assert.equal(f.doc.activeElement,f.ui('revert'));
  f.change('volume',0,'input');
  assert.equal(f.masterGain.gain.value,0);
  assert.equal(f.stored().volume,0);
  assert.equal(f.stored().renderScale,1);
  f.advance(14999);
  assert.equal(f.settings.getSettings().quality,'high');
  f.advance(1);await settle();
  assert.equal(f.renderer.ratio,2);
  assert.equal(f.settings.getSettings().fullscreen,false);
  assert.equal(f.settings.getSettings().quality,'medium');
  assert.equal(f.timers.size,0);
  f.settings.destroy();
});

test('web settings persist confirmed controls, resize the camera and release listeners on destroy',async()=>{
  const f=fixture();
  f.settings.open();
  f.change('full',true);f.change('quality','low');f.change('scale','0.75');
  f.fire('test');await settle();f.fire('keep');
  f.change('text',140,'input');f.change('motion',true,'input');f.change('volume',37,'input');
  assert.deepEqual(f.stored(),{renderScale:.75,fullscreen:true,quality:'low',volume:.37,textScale:1.4,reducedMotion:true});
  assert.deepEqual(f.events.slice(-3),[['scale',1.4],['motion',true],['volume',.37]]);
  assert.equal(f.values.get('--game-motion'),'0');
  assert.equal(f.masterGain.gain.value,.37);
  f.win.innerWidth=600;f.win.dispatchEvent(new Event('resize'));
  assert.equal(f.camera.aspect,600/450);
  assert.deepEqual(f.renderer.size,[600,450]);
  assert.equal(f.timers.size,0);
  assert.equal(f.fire('dialog','cancel'),false);
  assert.equal(f.doc.activeElement,f.ui('open'));
  assert.deepEqual(f.events.at(-1),['open',false]);
  f.settings.destroy();f.settings.destroy();
  f.win.innerWidth=900;f.win.dispatchEvent(new Event('resize'));
  assert.deepEqual(f.renderer.size,[600,450]);
  assert.equal(f.host.child.removed,true);
  const reopened=fixture(f.stored());
  assert.equal(reopened.renderer.ratio,1.5);
  assert.equal(reopened.masterGain.gain.value,.37);
  assert.equal(reopened.doc.fullscreenElement,null,'fullscreen waits for an explicit gesture');
  assert.equal(reopened.ui('full').checked,true);
  reopened.settings.destroy();
});

test('web settings fail safely on denied fullscreen, blocked storage and interrupted preview',async()=>{
  const f=fixture({renderScale:-9,volume:20,quality:'unknown'});
  assert.equal(f.settings.getSettings().renderScale,1);
  assert.equal(f.settings.getSettings().quality,'medium');
  f.doc.documentElement.requestFullscreen=async()=>{throw Error('denied')};
  f.win.localStorage.setItem=()=>{throw Error('denied')};
  f.settings.open();
  f.change('full',true);f.fire('test');await settle();
  assert.match(f.ui('error').textContent,/failed/);
  assert.equal(f.timers.size,0);
  f.change('volume',25,'input');
  assert.match(f.ui('storage').textContent,/session/);
  f.change('scale','0.5');f.fire('test');await settle();
  f.fire('dialog','cancel');await settle();
  assert.equal(f.ui('dialog').open,true);
  assert.equal(f.renderer.ratio,2);
  f.change('scale','0.75');f.fire('test');await settle();
  f.settings.destroy();
  assert.equal(f.timers.size,0);assert.equal(f.renderer.ratio,2);
});
