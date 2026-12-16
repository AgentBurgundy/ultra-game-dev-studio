// node harness/world-workshop.mjs [1400x900 960x600]
// Optional visual smoke test. Uses UI dependencies and the machine's Chrome or
// Edge (override with CHROME_PATH), without starting Tauri or touching a project.
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdirSync,mkdtempSync,readFileSync,existsSync,rmSync,writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {basename,join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';

const here=fileURLToPath(new URL('.',import.meta.url));
const ui=join(here,'../ui');
const sizes=process.argv.length>2?process.argv.slice(2):['1400x900','960x600'];
if(sizes.some(s=>!/^\d{3,4}x\d{3,4}$/.test(s)))throw Error('Expected window sizes such as 1400x900 960x600.');
const {buildSync}=createRequire(join(ui,'package.json'))('esbuild');
const browser=[process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
].find(file=>file&&existsSync(file));
if(!browser)throw Error('Set CHROME_PATH to a Chromium executable.');
const out=join(here,'artifacts','world-'+Date.now());
mkdirSync(out,{recursive:true});
console.log(out);

const {outputFiles}=buildSync({
  stdin:{loader:'jsx',resolveDir:ui,contents:`
    import {createRoot} from 'react-dom/client';
    import './src/styles.css';
    import './src/game.css';
    import './src/ultra.css';
    import './src/polish.css';
    import './src/workspace.css';
    import Workshop from './src/world/Workshop';
    const root=createRoot(document.querySelector('#root'));
    root.render(<div className="app studio"><div className="workspace">
      <Workshop project={1} name="Lantern Harbor" request={{}} index={{entries:[],profile:{engine:'three.js'}}}
        close={()=>root.unmount()} refresh={()=>{}} ask={()=>{}}/>
    </div></div>);
  `},
  jsx:'automatic',bundle:true,write:false,outfile:'workshop.js',loader:{'.svg':'dataurl','.png':'dataurl'},
  define:{'process.env.NODE_ENV':'"production"'},
});
// Serve only the in-memory bundle and the starter files listed by the app.
const pages=new Map([['/','<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/workshop.css"><div id="root"></div><script src="/workshop.js"></script>']]);
for(const file of outputFiles)pages.set('/'+basename(file.path),file.contents);
const kit=readFileSync(join(ui,'public/world-kit/kit.json'));
pages.set('/world-kit/kit.json',kit);
for(const {file} of Object.values(JSON.parse(kit).pieces))pages.set('/world-kit/'+file,readFileSync(join(ui,'public/world-kit',file)));
const server=createServer((req,res)=>{
  const data=pages.get(req.url);
  if(!data)return res.writeHead(404).end();
  res.setHeader('Content-Security-Policy',"default-src 'self' blob: data:; style-src 'self' 'unsafe-inline'");
  res.setHeader('Content-Type',req.url.endsWith('.js')?'text/javascript':req.url.endsWith('.css')?'text/css':req.url==='/'?'text/html':'application/octet-stream');
  res.end(data);
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
const profile=mkdtempSync(join(tmpdir(),'ugds-world-'));
const chrome=spawn(browser,['--headless=new','--no-first-run','--no-default-browser-check','--disable-background-networking',
  '--enable-unsafe-swiftshader','--user-data-dir='+profile,'--remote-debugging-port=0','about:blank'],{windowsHide:true,stdio:'ignore'});
// Like gui-e2e.mjs, drive Chromium through CDP with the Node WebSocket client.
const errors=[],results=[];
let socket,seq=0;
const pending=new Map();
function send(method,params={}){
  return new Promise((resolve,reject)=>{
    const id=++seq;
    const timer=setTimeout(()=>{pending.delete(id);reject(Error('Timed out: '+method))},15000);
    pending.set(id,{resolve,reject,timer});
    socket.send(JSON.stringify({id,method,params}));
  });
}
async function evaluate(fn,arg){
  const expression='('+fn+')('+JSON.stringify(arg)+')';
  const {result,exceptionDetails}=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  if(exceptionDetails)throw Error(exceptionDetails.exception?.description||exceptionDetails.text);
  return result.value;
}
async function connect(){
  const portFile=join(profile,'DevToolsActivePort');
  for(let i=0;i<150&&!existsSync(portFile);i++)await sleep(100);
  const port=readFileSync(portFile,'utf8').split('\n')[0].trim();
  const tabs=await fetch('http://127.0.0.1:'+port+'/json/list').then(r=>r.json());
  socket=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);
  await once(socket,'open');
  socket.onmessage=event=>{
    const {id,result,error,method,params}=JSON.parse(event.data);
    if(id&&pending.has(id)){
      const p=pending.get(id);
      pending.delete(id);
      clearTimeout(p.timer);
      if(error)p.reject(Error(error.message));else p.resolve(result);
    }else if(method==='Runtime.exceptionThrown')errors.push(params.exceptionDetails.exception?.description||params.exceptionDetails.text);
    else if(method==='Runtime.consoleAPICalled'&&params.type==='error')errors.push(params.args.map(a=>a.description||a.value).join(' '));
  };
  await send('Runtime.enable');
}

async function ready(title){
  const start=Date.now();
  while(true){
    const status=await evaluate(name=>{
      const alert=document.querySelector('.uw-panel [role=alert]');
      if(alert)throw Error(alert.innerText);
      if(!document.querySelector('.uw-viewport canvas')||document.querySelector('.uw-viewport .uw-note'))return 'world preview';
      // The initial SVG icon is a valid image. Wait for visible GLBs to replace it.
      if(name==='Place'){
        const visible=[...document.querySelectorAll('.uw-palette img.uw-thumb')].filter(img=>{
          const {x,y,width,height}=img.getBoundingClientRect();
          return img.closest('button')?.contains(document.elementFromPoint(x+width/2,y+height/2));
        });
        if(!visible.length||visible.some(img=>!img.naturalWidth||!img.src.startsWith('data:image/png')))return 'asset thumbnails';
      }
    },title);
    if(!status)break;
    if(Date.now()-start>8000)throw Error('Missing '+status);
    await sleep(80);
  }
  await evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true)))));
}

async function select(title){
  await evaluate(name=>{
    const nav=[...document.querySelectorAll('.uw-panel nav button')];
    const target=nav.find(b=>b.dataset.tool===name)??nav.find(b=>!b.dataset.tool&&b.textContent.includes(name));
    if(!target)throw Error('Missing '+name+' button');
    target.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
    const {x,y,width,height}=target.getBoundingClientRect();
    if(!target.contains(document.elementFromPoint(x+width/2,y+height/2)))throw Error('Obscured '+name+' button');
    target.click();
  },title);
  await ready(title);
}

function inspect(){
  const panel=document.querySelector('.uw-panel');
  const active=panel.querySelector('nav button:is([aria-pressed=true],[aria-selected=true])');
  const canvas=panel.querySelector('.uw-viewport canvas');
  const aside=panel.querySelector('.uw-main aside');
  const issues=[];
  for(const el of [panel,canvas,aside,...panel.querySelectorAll('header,footer,.uw-main,.uw-stage')]){
    const r=el.getBoundingClientRect();
    if(!r.width||!r.height||r.x< -1||r.y< -1||r.right>innerWidth+1||r.bottom>innerHeight+1)
      issues.push('Outside window: '+(el.className||el.tagName));
    if(el.scrollWidth>el.clientWidth+1)issues.push('Horizontal overflow: '+(el.className||el.tagName));
  }
  if(!aside.innerText.trim())issues.push('Empty inspector');
  const sample=document.createElement('canvas');
  sample.width=sample.height=64;
  const ctx=sample.getContext('2d');
  ctx.drawImage(canvas,0,0,64,64);
  const colours=new Set(new Uint32Array(ctx.getImageData(0,0,64,64).data.buffer)).size;
  if(colours<8)issues.push('Blank preview');
  return {active:active?.dataset.tool||active?.textContent,viewport:[canvas.clientWidth,canvas.clientHeight],colours,issues};
}

// Real pointer events exercise WebGL picking and the project-local route save.
async function drawRoute(){
  await select('Route');
  const rect=await evaluate(()=>document.querySelector('.uw-viewport canvas').getBoundingClientRect().toJSON());
  for(const position of [.42,.58]){
    const x=rect.x+rect.width*position,y=rect.y+rect.height*.5;
    for(const type of ['mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,x,y,button:'left',clickCount:1});
    await ready();
  }
  const route=await evaluate(()=>JSON.parse(localStorage.getItem('ultra-world-v1/1')).settings.route);
  if(route?.points.length!==2||route.edges.length!==1)throw Error('Expected two linked waypoints');
}

async function capture(size,title,action){
  const name=size+'-'+title.replaceAll(' ','-');
  try{
    await action();
    const result=await evaluate(inspect);
    results.push({name,...result});
    if(!result.active?.startsWith(title.split('-')[0]))errors.push(name+' did not activate');
    for(const issue of result.issues)errors.push(name+' '+issue);
    console.log(name,result.viewport.join('x'),result.colours+' colors');
  }catch(error){errors.push(name+' '+error.message)}
  const {data}=await send('Page.captureScreenshot');
  writeFileSync(join(out,name+'.png'),Buffer.from(data,'base64'));
}

try{
  await connect();
  for(const size of sizes){
    const [width,height]=size.split('x').map(Number);
    await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    await send('Page.navigate',{url:'http://127.0.0.1:'+server.address().port});
    await capture(size,'Layout',()=>ready());
    const tools=await evaluate(()=>document.querySelector('nav [data-tool]')?
      ['Place','Route','Asset kit','Motion','Checks','Export']:['Route','Asset kit','Motion','Checks']);
    for(const title of tools)await capture(size,title,()=>select(title));
  }
  await capture(sizes.at(-1),'Route-drawn',drawRoute);
  if(errors.length){console.error(errors.join('\n'));process.exitCode=1}
}finally{
  writeFileSync(join(out,'report.json'),JSON.stringify({results,errors},null,2));
  socket?.close();
  chrome.kill();
  server.close();
  rmSync(profile,{recursive:true,force:true,maxRetries:10,retryDelay:150});
}
