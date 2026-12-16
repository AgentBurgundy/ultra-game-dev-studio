// Drive the production desktop UI in a fresh, headless Chromium profile.
// The default fixture simulates a render loop. With the optional Rust fixture
// running, use its disposable Unity Web build and local preview server.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {once} from 'node:events';
import {join} from 'node:path';
import {setTimeout as pause} from 'node:timers/promises';
import {preview} from '../ui/node_modules/vite/dist/node/index.js';
import {testTeams} from './teams-browser.mjs';

const {buildSync}=createRequire(new URL('../ui/package.json',import.meta.url))('esbuild');
const root=process.env.UGDS_TEST_UNITY_WEB_ROOT;
const bridge=readFileSync(new URL('../src-tauri/src/play/unity_canvas.js',import.meta.url));
const child=createServer((req,res)=>{
  if(req.url==='/studio-live.js')return res.writeHead(200,{'Content-Type':'text/javascript'}).end(bridge);
  res.writeHead(200,{'Content-Type':'text/html','Content-Security-Policy':"sandbox allow-scripts allow-pointer-lock; connect-src 'none'"}).end(
    '<!doctype html><script src="studio-live.js"></script><canvas id="unity-canvas" width="640" height="360"></canvas>'+
    '<script>const gl=document.querySelector("canvas").getContext("webgl2");let red=0;'+
    'document.onkeydown=e=>{if(e.code==="Space")red=1};'+
    'function play(){gl.clearColor(red,.35,.9-red*.8,1);gl.clear(gl.COLOR_BUFFER_BIT);requestAnimationFrame(play)}play()</script>');
});
child.listen(0,'127.0.0.1');
await once(child,'listening');
const url=root?readFileSync(join(root,'preview-url.txt'),'utf8').trim():'http://127.0.0.1:'+child.address().port+'/index.html';
assert.match(new URL(url).origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const mock=buildSync({entryPoints:['ui/src/mock.ts'],bundle:true,write:false,globalName:'fixture',format:'iife'}).outputFiles[0].text;
function setup(url){
  window.fixture.installMock();
  window.__TAURI__.preview=false;
  window.__STUDIO_OS__='windows';
  const raw=window.__TAURI__.core.invoke;
  window.calls=[];
  window.__TAURI__.core.invoke=async(command,args)=>{
    window.calls.push(command);
    if(command==='engine_prerequisites')return [];
    if(command==='inspect_game'){
      const game=await raw(command,args);
      game.profile.engine='Unity';
      game.profile.markers=['Assets','Packages/manifest.json','ProjectSettings/ProjectVersion.txt'];
      return game;
    }
    if(command==='latest_build')return args.engine==='Unity Web'?
      {kind:'Browser',path:'Builds/Web/index.html'}:{kind:'Windows',path:'Builds/Game.exe'};
    if(command==='start_unity_web'){
      if(args.projectId!==1||args.expected!=='Builds/Web/index.html'||!args.ticket)throw Error('Bad launch');
      return url;
    }
    if(command==='stop_unity_web')return;
    if(command==='unity_embed')return args.action==='stop'?'stopped':'playing';
    return raw(command,args);
  };
  const fetchLocal=window.fetch.bind(window);
  window.fetch=(input,options)=>new URL(input,location.href).origin===location.origin?
    fetchLocal(input,options):Promise.reject(Error('External access disabled for test'));
  localStorage.setItem('studio-tour-seen','1');
  localStorage.setItem('provider-welcome-seen','1');
  localStorage.setItem('last-project','1');
}
const server=await preview({root:'ui',configFile:false,preview:{host:'127.0.0.1',port:0,open:false}});
try{
  await testTeams(async machine=>{
    const page=await machine();
    const {send,wait,click,capture,evaluate}=page;
    await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
    await send('Page.addScriptToEvaluateOnNewDocument',{source:mock+'\n('+setup+')('+JSON.stringify(url)+')'});
    await send('Page.navigate',{url:server.resolvedUrls.local[0]});
    await wait('Director',()=>!!document.querySelector('textarea[aria-label="Message the Director"]'));
    assert.equal(await evaluate(()=>document.body.innerText.includes('Play one room first')),false);
    await pause(600);
    await click('.unity-embed-launch');
    await wait('native playback',()=>!!document.querySelector('.unity-player[data-state=playing]'));
    await click('.unity-player-stop');
    await wait('player closed',()=>!document.querySelector('.unity-player[open]'));
    await click('.studio-pages details:has([data-page="shader"]) > summary');
    for(const lab of ['shader','post']){
      await click('.nav-link[data-page="'+lab+'"]');
      await wait('live preview button',()=>!!document.querySelector('.unity-live-start'));
      await click('.unity-live-start');
      await wait('game surface',()=>!!document.querySelector('.unity-live-surface iframe'));
      if(root)await pause(4500);
      await wait('first WebGL frame',()=>!!document.querySelector('.unity-live-surface[data-ready=true]'));
      const frame='.unity-live-surface iframe';
      const crop=await evaluate(selector=>{
        const r=document.querySelector(selector).getBoundingClientRect();
        return {x:r.x+r.width*.27,y:r.y+r.height*.27,width:r.width*.46,height:r.height*.46,scale:1};
      },frame);
      assert.ok(crop.width>115&&crop.height>60);
      const sample=async()=>(await send('Page.captureScreenshot',{clip:crop})).data;
      await pause(500);
      const before=await sample();
      await capture(lab+'-before');
      await click(frame);
      assert.ok(await evaluate(()=>document.activeElement.tagName==='IFRAME'));
      // Orbit Relay animates while idle, so prove movement from a key held in
      // the sandbox by measuring the cyan player on the original Unity frame.
      if(root&&lab==='post'&&process.env.UGDS_TEST_ORBIT_RELAY==='1'){
        const center=()=>evaluate(()=>{
          const c=document.querySelector('canvas.post-original');
          const pixels=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
          let sum=0,count=0;
          for(let y=Math.floor(c.height*.33);y<c.height*.67;y+=2){
            for(let x=0;x<c.width;x+=2){
              const i=(y*c.width+x)*4;
              if(pixels[i+2]>120&&pixels[i+1]>75&&pixels[i+2]>pixels[i]+50){sum+=x;count++}
            }
          }
          return count?sum/count/c.width:0;
        });
        const left=await center();
        await send('Input.dispatchKeyEvent',{type:'keyDown',code:'KeyD',key:'d',windowsVirtualKeyCode:68});
        await pause(450);
        await send('Input.dispatchKeyEvent',{type:'keyUp',code:'KeyD',key:'d',windowsVirtualKeyCode:68});
        await pause(300);
        const right=await center();
        console.log('Player position before and after D',left,right);
        assert.ok(left>.4&&left<.6&&right>left+.035,'D moves the player right in real Unity');
      }
      for(const type of ['keyDown','keyUp']){
        await send('Input.dispatchKeyEvent',{type,code:'Space',key:' ',windowsVirtualKeyCode:32});
        await pause(400);
      }
      const after=await sample();
      assert.ok(before!==after,'play input should visibly change the game');
      if(lab==='post')await click('.post-look[data-look="amber"]');
      else{
        await wait('shader comparison',page.find,'.shader-frame-compare');
        const button=await evaluate(page.find,'.shader-frame-compare');
        await send('Input.dispatchMouseEvent',{...button,type:'mousePressed',button:'left',clickCount:1,buttons:1});
      }
      await pause(400);
      assert.ok(after!==await sample(),'live effect should change pixels without restarting the game');
      if(lab==='shader'){
        const button=await evaluate(page.find,'.shader-frame-compare');
        await send('Input.dispatchMouseEvent',{...button,type:'mouseReleased',button:'left',clickCount:1});
      }
      await capture(lab+'-playing');
      await click('.unity-live-stop');
      await wait('stop and release',()=>!document.querySelector('.unity-live-surface iframe'));
    }
    const calls=await evaluate(()=>window.calls);
    for(const cmd of ['start_unity_web','stop_unity_web'])assert.equal(calls.filter(c=>c===cmd).length,2);
    assert.ok(!calls.some(c=>['start_job','launch_latest','write_project_file','acp_prompt'].includes(c)));
  },{name:'unity-play'});
}finally{await server.close();child.close()}
