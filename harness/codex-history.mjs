// Explicit, offline compatibility check for an installed Codex ACP adapter.
// node harness/codex-history.mjs <Studio executable> <codex-acp/dist/index.js>
// No real Codex service, account, chat turns or project are involved.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {appendFileSync,copyFileSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,extname,join,resolve} from 'node:path';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';

const sessionId='01930ae9-1111-7111-8000-000000000010';
const catalog={id:'studio-fixture',model:'studio-fixture',displayName:'Studio fixture',description:'Test',
  defaultReasoningEffort:'medium',supportedReasoningEfforts:[{reasoningEffort:'medium',description:'Test'}],
  hidden:false,inputModalities:['text'],isDefault:true,supportsPersonality:false,supportedServiceTiers:[]};

if(process.argv[2]==='debug'){
  console.log(JSON.stringify({models:[]}));
}else if(process.argv[2]==='app-server'){
  assert.equal(process.env.UGDS_CODEX_STDIO,undefined);
  assert.equal(process.env.CODEX_PATH,undefined);
  // The only server reachable by the fixture is this subprocess.
  for await(const line of createInterface({input:process.stdin})){
    const {id,method,params}=JSON.parse(line);
    if(id===undefined)continue;
    let result={};
    if(method==='initialize')result={userAgent:'studio-fixture',codexHome:process.cwd()};
    if(method==='account/read')result={account:null,requiresOpenaiAuth:false};
    if(method==='config/read')result={config:{},origins:{},layers:[]};
    if(method==='configRequirements/read')result={requirements:null};
    if(method==='model/list')result={data:[catalog],nextCursor:null};
    if(method==='skills/list')result={data:[]};
    if(method==='thread/backgroundTerminals/list')result={data:[],nextCursor:null};
    if(method==='thread/unsubscribe'){
      assert.equal(params.threadId,sessionId);
      result={status:'unsubscribed'};
    }
    if(method==='thread/start'){
      assert.equal(params.cwd,process.cwd());
      assert.equal(params.ephemeral,true);
      assert.equal(params.config.mcp_servers.ultra_studio.default_tools_approval_mode,'approve');
      appendFileSync('starts.txt','ephemeral\n');
      result={thread:{id:sessionId,path:null,ephemeral:true,status:{type:'idle'},cwd:params.cwd,turns:[],source:'appServer'},
        cwd:params.cwd,model:catalog.model,modelProvider:'studio-fixture',serviceTier:null,
        activePermissionProfile:null,reasoningEffort:'medium',sandbox:{type:'readOnly'},approvalPolicy:'on-request'};
    }
    if(method==='turn/start')throw Error('Unexpected provider turn');
    console.log(JSON.stringify({id,result}));
  }
}else{
  assert.equal(process.argv.length,4,'Provide a Studio executable and the installed ACP entry script.');
  const exe=resolve(process.argv[2]),entry=resolve(process.argv[3]);
  const root=mkdtempSync(join(tmpdir(),'studio history check '));
  const host=join(root,'Studio test'+extname(exe));
  copyFileSync(exe,host);
  const env={HOME:root,USERPROFILE:root,LOCALAPPDATA:root,APPDATA:root,TMP:root,TEMP:root,CODEX_HOME:root,
    CODEX_PATH:host,UGDS_CODEX_STDIO:'node',UGDS_CODEX_TARGET:fileURLToPath(import.meta.url),
    PATH:dirname(process.execPath),CI:'true',DO_NOT_TRACK:'1'};
  for(const key of ['SystemRoot','WINDIR','COMSPEC','PATHEXT'])if(process.env[key])env[key]=process.env[key];
  const child=spawn(process.execPath,[entry],{env,cwd:root,windowsHide:true,stdio:['pipe','pipe','ignore']});
  const closed=new Promise(resolve=>child.once('close',resolve));
  const replies=createInterface({input:child.stdout})[Symbol.asyncIterator]();
  let seq=0;
  async function request(method,params){
    const id=++seq;
    child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n');
    for(;;){
      const line=await replies.next();
      if(line.done)throw Error('Adapter exited during '+method);
      const msg=JSON.parse(line.value);
      if(msg.method&&msg.id!==undefined){
        child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:msg.id,error:{code:-32601,message:'Unsupported'}})+'\n');
      }else if(msg.id===id){
        if(msg.error)throw Error(method+' failed with code '+msg.error.code);
        return msg.result;
      }
    }
  }
  const timeout=setTimeout(()=>child.kill(),15000);
  try{
    await request('initialize',{protocolVersion:1,clientCapabilities:{}});
    const session=await request('session/new',{cwd:root,mcpServers:[
      {name:'ultra_studio',command:host,args:['--studio-director-mcp'],env:[]}
    ]});
    assert.equal(session.sessionId,sessionId);
    const modelId=session.models.availableModels[0].modelId;
    await request('session/set_model',{sessionId,modelId});
    await request('session/set_mode',{sessionId,modeId:session.modes.currentModeId});
    await request('session/close',{sessionId});
    assert.equal(readFileSync(join(root,'starts.txt'),'utf8'),'ephemeral\n');
    console.log('Real Codex ACP adapter reused one ephemeral fixture thread for session setup.');
  }finally{
    child.stdin.end();
    await closed;
    clearTimeout(timeout);
    assert.equal(dirname(resolve(root)),resolve(tmpdir()));
    rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:100});
  }
}
