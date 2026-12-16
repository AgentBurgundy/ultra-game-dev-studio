// Exercise the Windows player dialog and real sidebar against a simulated
// desktop bridge. No project files, game processes or real credentials.
import assert from 'node:assert/strict';
import {testTeams} from './teams-browser.mjs';

const fixture=`
  import {ProjectActions} from './src/ProjectActions';
  import './src/production.css';
  import './src/deck.css';
  import {useState} from 'react';
  window.__STUDIO_OS__='windows';
  window.__TAURI__.preview=false;
  const orig=window.__TAURI__.core.invoke;
  window.native=[];
  window.target={kind:'Windows',path:'Builds/Game.exe'};
  window.__TAURI__.core.invoke=async(cmd,args)=>{
    if(cmd==='latest_build')return window.target;
    if(cmd==='launch_latest'){window.separateLauncher=args;return}
    if(cmd==='unity_embed'){
      window.native.push(args);
      if(args.action==='start'){
        if(window.failPlay)throw Error('Could not open this build.');
        if(window.hold)return new Promise(resolve=>window.finishStart=resolve);
      }
      return args.action==='stop'||window.exited?'stopped':args.action==='hide'?'hidden':'playing';
    }
    return orig(cmd,args);
  };
  window.fixtureTeams=function Test({project}){
    const [id,set]=useState(project.id);
    window.switchProject=set;
    return <div className="ct-shell app studio" style={{width:226,height:320,display:'block',padding:0}}>
      <aside className="panel side" style={{height:'100%'}}>
        <ProjectActions key={id} project={{...project,id}} detected="Unity" revision={0} report={()=>{}} ask={()=>{}}/>
      </aside>
    </div>;
  };
`;

await testTeams(async machine=>{
  const {open,wait,click,capture,evaluate,send}=await machine();
  const play=()=>click('.unity-embed-launch');
  const playing=()=>wait('playing',()=>!!document.querySelector('.unity-player[data-state=playing]'));
  const stop=async()=>{
    await click('.unity-player-stop');
    await wait('closed',()=>!document.querySelector('.unity-player'));
  };
  const layoutFits=()=>evaluate(()=>[...document.querySelectorAll('.project-actions,.project-actions button')]
    .every(el=>el.scrollWidth<=el.clientWidth+1));
  await open();
  await wait('launch button',()=>!!document.querySelector('.unity-embed-launch'));
  assert.ok(await evaluate(()=>!window.native.length),'a scan alone must never launch a player');
  assert.ok(await layoutFits(),'full sidebar buttons fit');
  await capture('ready');
  await play();
  await playing();
  await capture('playing');
  assert.ok(await evaluate(()=>{
    const first=window.native[0],rect=document.querySelector('.unity-player-screen').getBoundingClientRect();
    return first.action==='start'&&first.expected==='Builds/Game.exe'&&!('buildId' in first)&&
      ['x','y','width','height'].every(key=>first.bounds[key]===rect[key]);
  }),'sidebar uses the selected relative launcher and real viewport without requiring a content hash');
  await click('.unity-player-focus');
  await wait('focus',()=>window.native.some(c=>c.action==='focus'));
  await send('Emulation.setDeviceMetricsOverride',{mobile:false,width:960,height:600,deviceScaleFactor:1.25});
  await wait('resize',()=>window.native.some(c=>c.action==='resize'&&c.bounds?.scale===1.25));
  await evaluate(()=>{
    const other=document.createElement('dialog');
    other.id='overlay';
    document.body.appendChild(other);
    other.showModal();
  });
  await wait('hidden',()=>window.native.some(c=>c.action==='hide'));
  await evaluate(()=>document.getElementById('overlay').close());
  await wait('return',()=>window.native.findLastIndex(c=>c.action==='resize')>window.native.findLastIndex(c=>c.action==='hide'));
  await playing();
  await stop();
  const first=await evaluate(()=>window.native);
  assert.equal(first.at(-1).action,'stop');
  assert.equal(new Set(first.map(c=>c.session)).size,1);
  assert.equal(first.filter(c=>c.action==='start').length,1);
  assert.ok(await evaluate(()=>!window.separateLauncher),'embedded play never triggers a separate launch');
  await click('.unity-external');
  await wait('external',()=>window.separateLauncher?.expected==='Builds/Game.exe');

  await evaluate(()=>{window.failPlay=true});
  await play();
  await wait('launch failure',()=>document.querySelector('.unity-player [role=alert]')?.textContent==='Could not open this build.');
  await capture('error');
  await evaluate(()=>{window.failPlay=false;window.hold=true});
  await click('Retry');
  await wait('pending launch',()=>!!window.finishStart);
  await stop();
  assert.ok(await evaluate(()=>window.native.at(-1).action==='stop'),'stop preempts a launch still waiting for graphics');
  await evaluate(()=>{window.finishStart('stopped');window.hold=false});
  await play();
  await playing();
  await evaluate(()=>{window.exited=true});
  await wait('automatic exit',()=>!!document.querySelector('.unity-player[data-state=stopped]'));
  await stop();
  await evaluate(()=>{
    window.exited=false;
    window.target={kind:'Windows',path:'Builds/Verified.exe',build_id:'verified'};
    window.dispatchEvent(new Event('focus'));
  });
  await wait('rescan',()=>document.querySelector('.unity-embed-launch')?.title.includes('Verified.exe'));
  await play();
  await wait('verified',()=>window.native.some(c=>c.action==='start'&&c.buildId==='verified'));
  await evaluate(()=>window.switchProject(1024));
  await wait('project switch cleanup',()=>!document.querySelector('.unity-player')&&window.native.at(-1).action==='stop');
  const launches=await evaluate(()=>window.native.filter(c=>c.action==='start'));
  assert.equal(new Set(launches.map(c=>c.session)).size,launches.length,'fresh ownership on every launch');
  await evaluate(()=>{
    const app=document.querySelector('.ct-shell');
    app.setAttribute('data-sidebar','rail');
    app.style.width='64px';
  });
  await capture('rail');
  assert.ok(await layoutFits(),'compact sidebar buttons fit');
  await evaluate(()=>{window.__TAURI__.preview=true;window.switchProject(1025)});
  await wait('preview has no desktop play',()=>!document.querySelector('.unity-embed-launch')&&
    document.querySelector('.play-build')?.textContent==='Play Unity');
  console.log('Unity player window and simulated desktop lifecycle passed');
},{fixture,name:'unity-window'});
