// Disposable Studio browser fixture. Every machine uses a new Chromium profile,
// including separate localStorage, IndexedDB, browser keys and mock workers.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {basename,dirname,join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';

const here=fileURLToPath(new URL('.',import.meta.url)),ui=join(here,'../ui');
const {buildSync}=createRequire(join(ui,'package.json'))('esbuild');
const browser=[process.env.CHROME_PATH,'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','/usr/bin/chromium','/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(file=>file&&existsSync(file));
if(!browser)throw Error('Set CHROME_PATH to Chrome or Edge.');

function pagesFor(fixture){
  const {outputFiles}=buildSync({
    stdin:{loader:'jsx',resolveDir:ui,contents:`
      import {createRoot} from 'react-dom/client';
      import './src/styles.css';
      import './src/game.css';
      import {installMock} from './src/mock.ts';
      import {useBoard} from './src/deck';
      import Teams from './src/collab/Teams';
      import './src/ultra.css';
      import './src/polish.css';
      import './src/workspace.css';
      installMock();
      if(!window.__TAURI__?.preview)throw Error('Test requires the local preview bridge.');
      ${fixture}
      // A desktop test may need to mount the same invitation banner and hook
      // as the application shell. The default board fixture stays standalone.
      const Surface=window.fixtureTeams??Teams;
      const core=window.__TAURI__.core;
      const invoke=core.invoke;
      window.teamCalls=[];
      core.invoke=(cmd,args)=>{
        window.teamCalls.push(cmd);
        if(cmd==='cloud_team_revision'&&window.behind&&args.commits?.length)
          return Promise.resolve({head:'b'.repeat(40),missing:args.commits});
        return invoke(cmd,args);
      };
      const noop=()=>{};
      async function start(){
        const projects=await invoke('list_projects');
        const project=projects[Number(location.search==='?second')];
        const index=await invoke('inspect_game',{path:project.path});
        const agents=await invoke('detect_agents');
        const catalogs=Object.fromEntries(await Promise.all(agents.map(async a=>[a.id,await invoke('provider_catalog',{id:a.id})])));
        function Fixture(){
          const jobs=useBoard(project.id,noop);
          return <div className="app studio" style={{display:'flex'}}>
            <main className="stage" style={{flex:1}}>
              <Surface project={project} index={index} jobs={jobs} agents={agents} preferred="codex"
                catalogs={catalogs} refresh={noop} inspect={noop}/>
            </main>
          </div>;
        }
        createRoot(document.getElementById('root')).render(<Fixture/>);
      }
      start();
    `},
    jsx:'automatic',bundle:true,write:false,outfile:'teams.js',loader:{'.png':'dataurl','.svg':'dataurl'},
    define:{'process.env.NODE_ENV':'"production"'},
  });
  const pages=new Map([['/', '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/teams.css"><div id="root"></div><script src="/teams.js"></script>']]);
  for(const file of outputFiles)pages.set('/'+basename(file.path),file.contents);
  return pages;
}

export async function testTeams(run,{name='teams',fixture='',post}={}){
  const pages=pagesFor(fixture),errors=[],results=[],machines=[];
  const out=join(here,'artifacts',name+'-'+Date.now());
  mkdirSync(out,{recursive:true});
  console.log(out);
  const server=createServer(async(req,res)=>{
    if(post&&req.method==='POST'&&req.url==='/v1'){
      if(req.headers.origin!==url.slice(0,-1)||req.headers['content-type']!=='application/json')
        return res.writeHead(403).end();
      try{
        req.setEncoding('utf8');
        let body='';
        for await(const part of req)body+=part;
        const result=await post(body);
        res.writeHead(result.statusCode,{'Content-Type':'application/json'}).end(result.body);
      }catch(error){
        errors.push('Fixture POST failed: '+error.message);
        res.writeHead(500).end();
      }
      return;
    }
    const key=req.url.split('?')[0],data=pages.get(key);
    if(!data)return res.writeHead(404).end();
    const policy=post?"'self'":"'none'";
    res.setHeader('Content-Security-Policy',"default-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; connect-src "+policy);
    res.setHeader('Content-Type',key==='/'?'text/html':key.endsWith('.css')?'text/css':'text/javascript');
    res.end(data);
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const url='http://127.0.0.1:'+server.address().port+'/';
  async function machine(prefix=''){
    const profile=mkdtempSync(join(out,'preview-'));
    const chrome=spawn(browser,['--headless=new','--no-first-run','--no-default-browser-check','--disable-background-networking',
      '--user-data-dir='+profile,'--remote-debugging-port=0','about:blank'],{windowsHide:true,stdio:'ignore'});
    const pending=new Map();
    let socket,seq=0;
    function send(method,params={}){
      return new Promise((resolve,reject)=>{
        const id=++seq;
        const timer=setTimeout(()=>{pending.delete(id);reject(Error('Timeout '+method))},15000);
        pending.set(id,{resolve,reject,timer});
        socket.send(JSON.stringify({method,params,id}));
      });
    }
    async function connect(){
      const file=join(profile,'DevToolsActivePort');
      for(let i=0;i<150&&!existsSync(file);i++)await sleep(100);
      const port=Number(readFileSync(file,'utf8').split('\n')[0]);
      const tabs=await fetch('http://127.0.0.1:'+port+'/json/list').then(r=>r.json());
      socket=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);
      await once(socket,'open');
      socket.onmessage=({data})=>{
        const {id,result,error,method,params}=JSON.parse(data);
        const task=pending.get(id);
        if(task){
          pending.delete(id);clearTimeout(task.timer);
          if(error)task.reject(Error(error.message));else task.resolve(result);
        }else if(method==='Runtime.exceptionThrown')errors.push(params.exceptionDetails.exception?.description??params.exceptionDetails.text);
        else if(method==='Runtime.consoleAPICalled'&&params.type==='error')errors.push(params.args.map(a=>a.value??a.description).join(' '));
      };
      await send('Runtime.enable');
    }
    async function evaluate(fn,arg){
      const expression='('+fn+')('+JSON.stringify(arg)+')';
      const {result,exceptionDetails}=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
      if(exceptionDetails)throw Error(exceptionDetails.exception?.description??exceptionDetails.text);
      return result.value;
    }
    async function wait(label,fn,arg){
      const start=Date.now();
      while(!await evaluate(fn,arg)){
        if(errors.length)throw Error(errors.join('\n'));
        if(Date.now()-start>9000)throw Error('Waiting for '+prefix+label+' · '+await evaluate(()=>
          document.body.innerText.replace(/[a-f0-9]{64}/ig,'[redacted]').slice(-450)));
        await sleep(50);
      }
    }
    function find(label){
      const element=label.startsWith('.')?document.querySelector(label):
        [...document.querySelectorAll('button')].find(b=>b.textContent.trim()===label&&b.getClientRects().length&&!b.disabled);
      if(!element||element.disabled||!element.getClientRects().length)return false;
      element.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
      const rect=element.getBoundingClientRect(),x=rect.x+rect.width/2,y=rect.y+rect.height/2;
      return element.contains(document.elementFromPoint(x,y))?{x,y}:false;
    }
    async function click(label){
      await wait(label,find,label);
      const position=await evaluate(find,label);
      assert.ok(position,'Cannot reach '+label);
      for(const type of ['mousePressed','mouseReleased'])
        await send('Input.dispatchMouseEvent',{...position,type,clickCount:1,button:'left'});
    }
    async function input(selector,value){
      await wait(selector,s=>document.querySelector(s)&&!document.querySelector(s).disabled,selector);
      await evaluate(s=>{const field=document.querySelector(s);field.focus();field.select()},selector);
      await send('Input.insertText',{text:value});
      await wait('input change',([s,v])=>document.querySelector(s)?.value===v,[selector,value]);
    }
    async function open(query=''){
      await evaluate(()=>{window.previousFixture=true});
      await send('Page.navigate',{url:url+query});
      await wait('Teams page',()=>!window.previousFixture&&window.teamCalls&&document.querySelector('.ct-shell')?.getClientRects().length);
    }
    async function shot(name){
      const {data}=await send('Page.captureScreenshot');
      writeFileSync(join(out,prefix+name+'.png'),Buffer.from(data,'base64'));
    }
    async function capture(name){
      await evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true)))));
      const info=await evaluate(()=>{
        const errors=[],shell=document.querySelector('.ct-shell');
        for(const element of [document.documentElement,shell,...document.querySelectorAll('dialog[open],.ct-cloud,.ct-plan,.ct-ticket,.ct-batch,.ct-routes,.ct-pc-roster')]){
          if(!element?.getClientRects().length)continue;
          const r=element.getBoundingClientRect();
          if(element.scrollWidth>element.clientWidth+2)errors.push('Horizontal overflow '+(element.className||element.tagName));
          if((element===shell||element.tagName==='DIALOG')&&(r.left< -1||r.top< -1||r.right>innerWidth+1||r.bottom>innerHeight+1))
            errors.push('Outside window '+element.className);
        }
        return {tickets:document.querySelectorAll('.ct-ticket').length,issues:errors};
      });
      await shot(name);
      results.push({name:prefix+name,...info});
      console.log(prefix+name,info.tickets+' tickets');
      errors.push(...info.issues.map(e=>prefix+name+' '+e));
    }
    const tickets=n=>wait(n+' assignments',count=>document.querySelectorAll('.ct-ticket').length===count,n);
    async function close(){
      socket?.close();
      if(chrome.exitCode===null){
        const exit=once(chrome,'exit');
        chrome.kill();
        await exit;
      }
      if(dirname(realpathSync(profile))===realpathSync(out)&&basename(profile).startsWith('preview-'))
        rmSync(profile,{recursive:true,force:true,maxRetries:10,retryDelay:150});
    }
    machines.push({close,failure:async()=>{
      if(socket?.readyState===WebSocket.OPEN){
        await evaluate(()=>document.querySelectorAll('.ct-pc textarea,.ct-invite-link,[aria-label="Team invite"]')
          .forEach(field=>field.style.visibility='hidden')).catch(()=>{});
        await shot('failure').catch(()=>{});
      }
    }});
    await connect();
    return {send,url,open,wait,find,evaluate,click,input,capture,tickets};
  }
  try{
    await run(machine);
    if(errors.length)throw Error(errors.join('\n'));
  }catch(error){
    errors.push(error.message);
    await Promise.all(machines.map(m=>m.failure()));
    throw error;
  }finally{
    writeFileSync(join(out,'report.json'),JSON.stringify({results,errors},null,2));
    server.close();
    await Promise.all(machines.map(m=>m.close()));
  }
}
