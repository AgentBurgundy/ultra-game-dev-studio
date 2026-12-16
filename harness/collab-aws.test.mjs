import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,createPublicKey,verify} from 'node:crypto';
import {AwsPlanError,awsEndpoint,awsIdentity,awsRequest,checkAwsPlan,forgetAwsPlan,inviteCode} from '../ui/src/collab/aws.ts';
import {makeHandler} from '../cloud/aws/service.cjs';
import {memoryStore} from '../cloud/aws/service.test.cjs';

const endpoint='https://01234abcde.execute-api.us-east-1.amazonaws.com/v1';
const board=crypto.randomUUID();
const sha=data=>createHash('sha256').update(data).digest('hex');
const paidThrough=Math.floor(Date.now()/1000)+3600;
const reply={paidThrough,data:'{}',revision:crypto.randomUUID(),owner:true,login:'pc-000000000000',machines:[]};

// Node has WebCrypto but no IndexedDB. Keep the structured clone, serialized
// insertion and real cryptography so competing Studio windows exercise the key race.
function fixture(t){
  let slots=new Map();
  const calls=[];
  const db={
    close(){},
    transaction(store,mode){
      const tx={objectStore:()=>({
        get(key){
          const request={};
          queueMicrotask(()=>{
            request.result=structuredClone(slots.get(key));
            request.onsuccess();
            tx.oncomplete();
          });
          return request;
        },
        add(pair,key){
          assert.equal(mode,'readwrite');
          assert.equal(slots.has(key),false);
          slots.set(key,structuredClone(pair));
        },
      })};
      return tx;
    },
  };
  const previous=Object.getOwnPropertyDescriptor(globalThis,'indexedDB');
  Object.defineProperty(globalThis,'indexedDB',{configurable:true,value:{open(){
    const request={result:db};
    queueMicrotask(()=>request.onsuccess());
    return request;
  }}});
  t.after(()=>{
    forgetAwsPlan(endpoint,board);
    if(previous)Object.defineProperty(globalThis,'indexedDB',previous);
    else delete globalThis.indexedDB;
  });
  const http=t.mock.method(globalThis,'fetch',async(url,options)=>{
    if(JSON.parse(JSON.parse(options.body).message).action==='access')return Response.json({paidThrough});
    calls.push({url,options});
    return Response.json(reply);
  });
  async function activate(id=board){
    assert.equal(await checkAwsPlan(endpoint,id),paidThrough);
    http.mock.resetCalls();
  }
  return {http,calls,slots,activate,useDevice:db=>{slots=db}};
}

test('AWS URLs accept API Gateway stack outputs and reject alternate destinations',async t=>{
  const {calls,slots}=fixture(t);
  for(const raw of [endpoint,endpoint.slice(0,-3),endpoint+'/', ' '+endpoint+' '])assert.equal(awsEndpoint(raw),endpoint);
  const region=endpoint.replace('us-east-1','ap-southeast-2');
  assert.equal(awsEndpoint(region),region);
  for(const raw of [null,'',endpoint.replace('https:','http:'),endpoint.replace('://','://me@'),
    endpoint.replace('.com','.com.attacker.invalid'),endpoint.replace('0',''),endpoint.replace('us-east-1','us-1'),
    endpoint.replace('.com','.com:8443'),endpoint+'?secret',endpoint+'#fragment',endpoint+'/../v1',endpoint+'/foo',
    endpoint.replace('1','\n1'),endpoint.replace('/v1','\\v1'),endpoint.replace('/v1','/%76%31')]){
    assert.throws(()=>awsEndpoint(raw));
    await assert.rejects(awsRequest(raw,board,'read'));
  }
  for(const key of ['aud','board','at','nonce','action','toJSON','__proto__','paidThrough'])
    await assert.rejects(awsRequest(endpoint,board,'read',{[key]:'unexpected'}));
  await assert.rejects(awsRequest(endpoint,'invalid','read'));
  assert.equal(calls.length,0);
  assert.equal(slots.size,0);
});

test('first use races converge on one non-exportable P-256 signing key for every game',async t=>{
  const {slots}=fixture(t);
  const ids=await Promise.all(Array.from({length:5},()=>awsIdentity()));
  assert.equal(new Set(ids).size,1);
  assert.match(ids[0],/^[0-9a-f]{64}$/);
  assert.equal(slots.size,1);
  const {privateKey,publicKey}=[...slots.values()][0];
  assert.equal(privateKey.extractable,false);
  assert.equal(privateKey.algorithm.namedCurve,'P-256');
  assert.deepEqual(privateKey.usages,['sign']);
  assert.equal(sha(Buffer.from(await crypto.subtle.exportKey('spki',publicKey))),ids[0]);
  assert.equal(await awsIdentity(),ids[0]);
});

test('losing device storage never substitutes an ephemeral signing key',async t=>{
  const {calls}=fixture(t);
  t.mock.method(indexedDB,'open',()=>{throw Error('storage disabled')});
  await assert.rejects(checkAwsPlan(endpoint,board),/signing key/);
  assert.equal(calls.length,0);
});

test('disabled and expired workspaces cannot send board content or heartbeat data',async t=>{
  const {http,slots,activate}=fixture(t);
  for(const action of ['read','write','join','invite','pulse','create','revoke'])
    await assert.rejects(awsRequest(endpoint,board,action,{}),AwsPlanError);
  assert.equal(slots.size,0);
  assert.equal(http.mock.callCount(),0);
  await activate();
  await assert.rejects(awsRequest(endpoint,crypto.randomUUID(),'read'),AwsPlanError);
  await assert.rejects(awsRequest(endpoint.replace('us-east','us-west'),board,'read'),AwsPlanError);
  assert.equal(http.mock.callCount(),0);
  t.mock.method(Date,'now',()=>paidThrough*1000);
  await assert.rejects(awsRequest(endpoint,board,'pulse'),AwsPlanError);
  assert.equal(http.mock.callCount(),0);
});

test('signed plan checks send no invitation or board content and reject missing or malformed grants',async t=>{
  const {http}=fixture(t);
  for(const payload of [{},{paidThrough:0},{paidThrough:'9999999999'},{paidThrough:Math.floor(Date.now()/1000)},{paidThrough:1e12},{paidThrough,extra:true}]){
    http.mock.mockImplementation(async()=>Response.json(payload));
    await assert.rejects(checkAwsPlan(endpoint,board));
    await assert.rejects(awsRequest(endpoint,board,'create'),AwsPlanError);
  }
  assert.equal(http.mock.callCount(),6);
  for(const request of http.mock.calls){
    const {message}=JSON.parse(request.arguments[1].body);
    const {at,nonce,...fields}=JSON.parse(message);
    assert.deepEqual(fields,{action:'access',aud:endpoint,board});
    assert.ok(at&&nonce);
  }
});

test('server refusal clears a still-current plan and suppresses further requests',async t=>{
  const {http,activate}=fixture(t);
  await activate();
  http.mock.mockImplementation(async()=>Response.json({error:'sensitive message'},{status:402}));
  await assert.rejects(awsRequest(endpoint,board,'read'),AwsPlanError);
  await assert.rejects(awsRequest(endpoint,board,'pulse'),AwsPlanError);
  assert.equal(http.mock.callCount(),1);
});

test('AWS requests sign exact UTF-8 payloads and bind time, nonce, board, operation and host',async t=>{
  const {calls,activate}=fixture(t);
  await activate();
  const expectedKey=await awsIdentity(),start=Date.now();
  const data=JSON.stringify({name:'Havre ⚓'});
  assert.deepEqual(await awsRequest(endpoint+'/',board,'write',{data,expected:reply.revision}),reply);
  const second=crypto.randomUUID();
  await activate(second);
  await awsRequest(endpoint,second,'read');
  assert.equal(calls.length,2);
  const nonces=new Set();
  for(const [i,{url,options}] of calls.entries()){
    assert.equal(url,endpoint);
    assert.equal(options.method,'POST');
    assert.equal(options.credentials,'omit');
    assert.equal(options.mode,'cors');
    assert.equal(options.redirect,'error');
    assert.equal(options.referrerPolicy,'no-referrer');
    assert.equal(options.cache,'no-store');
    assert.deepEqual(options.headers,{'Content-Type':'application/json'});
    const envelope=JSON.parse(options.body);
    assert.deepEqual(Object.keys(envelope).sort(),['message','publicKey','signature']);
    const raw=Buffer.from(envelope.publicKey,'base64');
    assert.equal(sha(raw),expectedKey);
    const publicKey=createPublicKey({key:raw,type:'spki',format:'der'});
    const check=msg=>verify('sha256',Buffer.from(msg),{key:publicKey,dsaEncoding:'ieee-p1363'},Buffer.from(envelope.signature,'base64'));
    assert.ok(check(envelope.message));
    assert.equal(check(envelope.message.replace('us-east','us-west')),false);
    const {nonce,at,...params}=JSON.parse(envelope.message);
    assert.ok(at>=start&&at<=Date.now());
    assert.match(nonce,/^[a-f0-9-]{36}$/);
    nonces.add(nonce);
    assert.deepEqual(params,i?{aud:endpoint,board:second,action:'read'}:
      {aud:endpoint,board,action:'write',data,expected:reply.revision});
  }
  assert.equal(nonces.size,2);
});

test('one-use invites send only their digest at issuance',async t=>{
  const {http,activate}=fixture(t);
  await activate();
  const {code,digest}=await inviteCode();
  assert.match(code,/^[a-f0-9]{64}$/);
  assert.notEqual(code,(await inviteCode()).code);
  assert.equal(digest,sha(code));
  http.mock.mockImplementation(async()=>Response.json({ok:true,paidThrough}));
  await awsRequest(endpoint,board,'invite',{digest});
  const body=http.mock.calls[0].arguments[1].body;
  assert.equal(body.includes(code),false);
  assert.equal(JSON.parse(JSON.parse(body).message).digest,digest);
});

test('bad responses are redacted, invalid rosters fail closed and writes never retry',async t=>{
  const {http}=fixture(t);
  const marker='unsafe server detail';
  const cases=[
    async()=>{throw Error(marker)},
    async()=>new Response(marker),
    async()=>Response.json({error:marker},{status:409}),
    async()=>Response.json({...reply,machines:[{name:marker}]}),
    async()=>Response.json({error:marker}),
    async()=>Response.json({...reply,data:'x'.repeat(1024*1024)}),
  ];
  for(const send of cases){
    http.mock.mockImplementation(async()=>Response.json({paidThrough}));
    await checkAwsPlan(endpoint,board);
    http.mock.mockImplementation(send);
    await assert.rejects(awsRequest(endpoint,board,'write',{expected:reply.revision,data:'{}'}),e=>
      !e.message.includes(marker)&&(/refresh/i.test(e.message)||e instanceof AwsPlanError));
  }
  assert.equal(http.mock.callCount(),2*cases.length);
});

test('a slow AWS request is aborted once without reusing the signed document',async t=>{
  const {http,activate}=fixture(t);
  await activate();
  const schedule=setTimeout;
  t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>schedule(fn,ms===20000?1:ms,...args));
  http.mock.mockImplementation((url,{signal})=>new Promise((_,reject)=>{
    signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
  }));
  await assert.rejects(awsRequest(endpoint,board,'read'),/refresh/);
  assert.equal(http.mock.callCount(),1);
  assert.ok(http.mock.calls[0].arguments[1].signal.aborted);
});

test('two isolated Studio identities can pair, claim, pulse and revoke through the Lambda handler',async t=>{
  const {slots:desktop,useDevice,http}=fixture(t);
  const laptop=new Map();
  const ownerKey=await awsIdentity();
  const handler=makeHandler({ownerKey,store:memoryStore(),paidThrough});
  http.mock.mockImplementation(async(url,options)=>{
    const api=new URL(url);
    const result=await handler({requestContext:{domainName:api.hostname,http:{method:options.method}},
      rawPath:api.pathname,body:options.body});
    return new Response(result.body,{status:result.statusCode,headers:result.headers});
  });
  const request=(action,args)=>awsRequest(endpoint,board,action,args);
  await checkAwsPlan(endpoint,board);
  const space={version:1,id:board,name:'Harbor ⚓',engine:'Unreal',brief:null,tasks:[],events:[],templates:[]};
  const created=await request('create',{name:'Studio desktop',data:JSON.stringify(space)});
  assert.equal(created.owner,true);
  assert.equal(created.machines[0].key,ownerKey);
  const {code,digest}=await inviteCode();
  await request('invite',{digest});
  useDevice(laptop);
  await checkAwsPlan(endpoint,board);
  const laptopKey=await awsIdentity();
  assert.notEqual(laptopKey,ownerKey);
  const joined=await request('join',{name:'Travel laptop',code});
  assert.equal(joined.owner,false);
  assert.equal(joined.machines.length,2);
  assert.equal(joined.data,created.data);
  const task={id:crypto.randomUUID(),stage:'claimed',owner:joined.login,claim:crypto.randomUUID(),device:crypto.randomUUID()};
  const data=JSON.stringify({...space,tasks:[task]});
  const written=await request('write',{expected:joined.revision,data});
  const pulse=await request('pulse',{providers:['example-ai'],capacity:2,running:[task.id],reports:[]});
  assert.equal(pulse.revision,written.revision);
  useDevice(desktop);
  const current=await request('read');
  assert.equal(current.data,data);
  assert.deepEqual(current.machines.find(m=>m.key===laptopKey)?.running,[task.id]);
  await assert.rejects(request('write',{expected:created.revision,data}),/Refresh/);
  await request('revoke',{key:laptopKey});
  useDevice(laptop);
  await assert.rejects(request('read'),/access/);
});
