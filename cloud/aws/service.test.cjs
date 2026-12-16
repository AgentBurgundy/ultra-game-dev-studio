'use strict';

// Tests and browser fixtures share a conditional in-memory store. It deliberately
// leaves expired rows in place to exercise the actual invitation deadline.
function memoryStore(){
  const rows=new Map();
  return {
    rows,
    async get(pk){return rows.get(pk)},
    async commit(operations){
      for(const row of operations){
        const old=rows.get(row.pk);
        if(row.prior!==old?.etag||row.op==='consume'&&old.expires<=row.now)return false;
      }
      for(const row of operations){
        if(row.op==='consume')rows.delete(row.pk);
        if(row.op==='put')rows.set(row.pk,{etag:row.etag,value:row.value,expires:row.expires});
      }
      return true;
    },
  };
}
exports.memoryStore=memoryStore;

if(require.main===module){
  const {test}=require('node:test');
  const assert=require('node:assert/strict');
  const {createHash,randomBytes,randomUUID,webcrypto}=require('node:crypto');
  const {makeHandler,dynamo}=require('./service.cjs');
  const hash=x=>createHash('sha256').update(x).digest('hex');
  const domainName='test.execute-api.us-east-1.amazonaws.com';
  const aud='https://'+domainName+'/v1';
  async function identity(){
    const pair=await webcrypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
    const encoded=Buffer.from(await webcrypto.subtle.exportKey('spki',pair.publicKey));
    const publicKey=encoded.toString('base64'),key=hash(encoded);
    async function sign(payload){
      const message=JSON.stringify(payload);
      const bytes=await webcrypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},pair.privateKey,Buffer.from(message));
      const signature=Buffer.from(bytes).toString('base64');
      return {requestContext:{domainName,http:{method:'POST'}},rawPath:'/v1',body:JSON.stringify({publicKey,message,signature})};
    }
    return {key,sign};
  }
  async function fixture(store=memoryStore()){
    const [admin,artist,dev]=await Promise.all([identity(),identity(),identity()]);
    const board=randomUUID();
    const data=JSON.stringify({version:1,id:board,name:'Lantern Harbor',engine:'Unreal',brief:null,
      templates:[],tasks:[],events:[]});
    let at=Date.now();
    const paidThrough=Math.floor(at/1000)+3600;
    const handler=makeHandler({store,ownerKey:admin.key,paidThrough,now:()=>at});
    const send=(pc,action,extra={})=>pc.sign({aud,at,action,board,nonce:randomUUID(),...extra}).then(handler);
    const post=async(...args)=>{
      const result=await send(...args);
      assert.equal(result.statusCode,200,result.statusCode!==200?result.body:'');
      const reply=JSON.parse(result.body);
      assert.equal(reply.paidThrough,paidThrough);
      return reply;
    };
    const create=()=>post(admin,'create',{data,name:'Main PC'});
    const invite=async()=>{
      const code=randomBytes(32).toString('hex');
      await post(admin,'invite',{digest:hash(code)});
      return code;
    };
    const pair=async()=>post(artist,'join',{code:await invite(),name:'Animation'});
    return {admin,artist,dev,board,data,handler,store,send,post,create,invite,pair,paidThrough,
      time:()=>at,advance:ms=>{at+=ms}};
  }

  test('signed access checks reveal only the configured deadline and never touch board storage',async()=>{
    let calls=0;
    const store={get(){calls++},commit(){calls++}};
    const {artist,admin,board,post,send,handler,time,paidThrough}=await fixture(store);
    assert.deepEqual(await post(artist,'access'),{paidThrough});
    assert.deepEqual(await post(admin,'access',{board:randomUUID()}),{paidThrough});
    assert.equal((await send(artist,'access',{aud:'https://elsewhere/v1'})).statusCode,403);
    assert.equal((await send(artist,'access',{at:time()-120001})).statusCode,403);
    assert.equal((await send(admin,'access',{paidThrough})).statusCode,400);
    const event=await admin.sign({aud,at:time(),board,nonce:randomUUID(),action:'access'});
    assert.equal((await handler({...event,body:event.body.replace(board,randomUUID())})).statusCode,403);
    assert.equal(calls,0);
  });

  test('missing and malformed operator deadlines fail closed even for signed owner requests',async()=>{
    const {admin,board,time,paidThrough}=await fixture();
    const event=await admin.sign({aud,at:time(),board,nonce:randomUUID(),action:'read'});
    let calls=0;
    const store={get(){calls++},commit(){calls++}};
    for(const invalid of [undefined,null,false,'','0',0,paidThrough*1000,String(paidThrough*1000),
      Infinity,NaN,paidThrough+0.5,' '+paidThrough,paidThrough+' ',paidThrough+'\n','0'+paidThrough,
      [paidThrough],{paidThrough},'9e9','-1','true',Math.floor(time()/1000)-1]){
      const handler=makeHandler({store,ownerKey:admin.key,paidThrough:invalid,now:time});
      const result=await handler(event);
      assert.equal(result.statusCode,402);
      assert.deepEqual(Object.keys(JSON.parse(result.body)),['error']);
      assert.equal(result.body.includes(board),false);
    }
    assert.equal(calls,0);
  });

  test('every operation stops at expiry, regardless of member role or client clock',async()=>{
    const {admin,artist,dev,data,store,create,pair,invite,send,time,advance,paidThrough}=await fixture();
    const {revision}=await create();
    await pair();
    advance(paidThrough*1000-time()-1);
    const code=await invite(),prior=time();
    const rows=[...store.rows];
    let calls=0;
    store.get=store.commit=()=>{calls++};
    advance(1);
    for(const [pc,action,params] of [
      [dev,'access'],[admin,'read'],[artist,'read'],[admin,'create',{name:'Main PC',data}],
      [artist,'write',{data,expected:revision}],[admin,'invite',{digest:hash('sample')}],
      [admin,'revoke',{key:artist.key}],[dev,'join',{code,name:'Second'}],
      [artist,'pulse',{providers:[],capacity:0,running:[],reports:[]}],
    ]){
      const result=await send(pc,action,{...params,at:prior});
      assert.equal(result.statusCode,402,action);
      assert.equal(result.headers['cache-control'],'no-store');
    }
    assert.equal((await send(admin,'read',{paidThrough:paidThrough+3600})).statusCode,400);
    assert.equal((await send(admin,'read',{paid:true})).statusCode,400);
    assert.equal(calls,0);
    assert.deepEqual([...store.rows],rows);
  });

  test('expiry during a read or transaction retry prevents a later commit',async()=>{
    for(const duringRetry of [false,true]){
      const {admin,data,store,send,time,advance,paidThrough}=await fixture();
      let reads=0,commits=0;
      const expire=()=>advance(paidThrough*1000-time());
      store.get=async pk=>{
        reads++;
        if(!duringRetry||pk.startsWith('nonce#'))expire();
      };
      store.commit=async()=>{commits++;return false};
      assert.equal((await send(admin,'create',{data,name:'Main PC'})).statusCode,402);
      assert.equal(commits,duringRetry?1:0);
      assert.equal(reads,duringRetry?2:1);
    }
  });

  test('signed requests bind the board, API host, timestamp and nonce',async()=>{
    const {admin,artist,board,data,send,create,time,handler,store}=await fixture();
    assert.equal((await send(artist,'create',{data,name:'Guest'})).statusCode,403);
    assert.equal((await send(admin,'create',{data,name:'Wrong',board:randomUUID()})).statusCode,400);
    const head=await create();
    assert.equal(head.owner,true);
    assert.equal(head.login,'pc-'+admin.key.slice(0,12));
    assert.equal(head.data,data);
    assert.equal((await send(artist,'read')).statusCode,403);
    assert.equal((await send(admin,'read',{board:randomUUID()})).statusCode,403);
    assert.equal((await send(admin,'read',{aud:'https://elsewhere/v1'})).statusCode,403);
    assert.equal((await send(admin,'read',{at:time()-120001})).statusCode,403);
    assert.equal((await send(admin,'read',{at:time()+120001})).statusCode,403);
    assert.equal((await send(admin,'read',{extra:true})).statusCode,400);
    const payload={aud,board,action:'read',at:time(),nonce:randomUUID()};
    const event=await admin.sign(payload);
    const modified={...event,body:event.body.replace(board,randomUUID())};
    assert.equal((await handler(modified)).statusCode,403);
    assert.equal((await handler(event)).statusCode,200);
    assert.equal((await handler(event)).statusCode,409);
    assert.equal((await handler(await admin.sign(payload))).statusCode,409);
    const nonce=store.rows.get('nonce#'+admin.key+'#'+payload.nonce);
    assert.ok(nonce.expires*1000>time()+240000);
  });

  test('one invitation pairs one machine, belongs to one board and expires even before TTL cleanup',async()=>{
    const {admin,artist,dev,data,send,create,post,invite,store,advance}=await fixture();
    const head=await create();
    const second=randomUUID();
    await post(admin,'create',{board:second,data:JSON.stringify({...JSON.parse(data),id:second}),name:'Other'});
    const code=await invite();
    assert.equal((await send(artist,'join',{board:second,code,name:'Wrong board'})).statusCode,403);
    assert.equal((await send(artist,'join',{code,name:'bad/name'})).statusCode,400);
    assert.equal(JSON.stringify([...store.rows]).includes(code),false);
    const results=await Promise.all([artist,dev].map(pc=>send(pc,'join',{code,name:'Studio'})));
    assert.deepEqual(results.map(x=>x.statusCode).sort(),[200,403]);
    const joined=JSON.parse(results.find(x=>x.statusCode===200).body);
    assert.equal(joined.owner,false);
    assert.equal(joined.revision,head.revision);
    assert.equal(joined.machines.length,2);
    const expires=await invite();
    advance(900000);
    assert.equal((await send(artist,'join',{code:expires,name:'Expired'})).statusCode,410);
    assert.equal((await post(admin,'read')).machines.length,2);
  });

  test('owner can revoke a device immediately without replacing the board',async()=>{
    const {admin,artist,data,create,pair,post,send}=await fixture();
    const head=await create();
    await pair();
    assert.equal((await send(artist,'invite',{digest:hash('test')})).statusCode,403);
    assert.equal((await send(artist,'revoke',{key:admin.key})).statusCode,403);
    assert.equal((await send(admin,'revoke',{key:admin.key})).statusCode,403);
    await post(admin,'revoke',{key:artist.key});
    assert.equal((await send(artist,'read')).statusCode,403);
    assert.equal((await send(artist,'write',{expected:head.revision,data})).statusCode,403);
    assert.equal((await send(artist,'pulse',{providers:[],capacity:0,running:[],reports:[]})).statusCode,403);
    assert.deepEqual(await post(admin,'read'),head);
  });

  const claim=(head,id)=>({id,stage:'claimed',owner:head.login,claim:randomUUID(),device:randomUUID()});
  const edit=(head,tasks)=>({expected:head.revision,data:JSON.stringify({...JSON.parse(head.data),tasks})});
  const pulse=(id,provider)=>({providers:[provider],capacity:2,running:[id],reports:[]});
  test('a pair of competing claims has one winner, including with concurrent presence writes',async()=>{
    const {admin,artist,create,pair,post,send,store}=await fixture();
    const head=await create(),joined=await pair(),id=randomUUID();
    const first=edit(head,[claim(head,id)]),second=edit(joined,[claim(joined,id)]);
    assert.equal((await send(admin,'write',second)).statusCode,403);
    // Gather first reads for both writes before either transaction commits.
    const commit=store.commit.bind(store);
    let wake;
    const wait=new Promise(resolve=>{wake=resolve});
    let waiting=0;
    store.commit=async rows=>{
      if(++waiting===2)wake();
      await wait;
      return commit(rows);
    };
    const responses=await Promise.all([send(admin,'write',first),send(artist,'write',second)]);
    assert.deepEqual(responses.map(x=>x.statusCode).sort(),[200,409]);
    const next=await post(admin,'read');
    assert.equal(next.data,responses[0].statusCode===200?first.data:second.data);
    assert.notEqual(next.revision,head.revision);
    assert.equal((await send(admin,'write',first)).statusCode,409);
  });

  test('simultaneous heartbeats retain both machines and report only assignments each one owns',async()=>{
    const {admin,artist,create,pair,post,send,store}=await fixture();
    const head=await create(),joined=await pair(),a=randomUUID(),b=randomUUID();
    const first=claim(head,a),second=claim(joined,b);
    const local=await post(admin,'write',edit(head,[first]));
    const both=await post(artist,'write',edit(local,[first,second]));
    // Model interleaving transactions without assuming a particular event loop schedule.
    const commit=store.commit.bind(store);
    let wake;
    const wait=new Promise(resolve=>{wake=resolve});
    let waiting=0;
    store.commit=async rows=>{
      if(++waiting===2)wake();
      await wait;
      return commit(rows);
    };
    const replies=await Promise.all([
      post(admin,'pulse',{...pulse(a,'local-provider'),reports:[b]}),
      post(artist,'pulse',{...pulse(a,'second-provider'),reports:[b]}),
    ]);
    assert.equal(waiting,3);
    for(const reply of replies){
      assert.equal(reply.revision,both.revision);
      assert.equal(reply.data,undefined);
    }
    const read=await post(admin,'read');
    const [one,two]=read.machines;
    assert.deepEqual(one.providers,['local-provider']);
    assert.deepEqual(two.providers,['second-provider']);
    assert.deepEqual([one.running,one.reports,two.running,two.reports],[[a],[],[],[b]]);
    const stale=await post(admin,'write',edit(both,[]));
    assert.deepEqual(stale.machines.map(m=>[m.running,m.reports]),[[[],[]],[[],[]]]);
    for(const bad of [{capacity:9},{capacity:0.5},{running:['not-a-uuid']},{providers:['a/b']},
      {providers:['a','a']},{reports:Array.from({length:121},()=>randomUUID())}]){
      assert.equal((await send(admin,'pulse',{...pulse(a,'local-provider'),...bad})).statusCode,400);
    }
  });

  test('payload validation uses encoded bytes, returns no raw inputs and leaves the latest version intact',async()=>{
    const {admin,create,data,post,send,handler}=await fixture();
    const before=await create();
    const text='private draft';
    const content=JSON.stringify({...JSON.parse(data),events:[text,'⚓'.repeat(132000)]});
    const result=await send(admin,'write',{data:content,expected:before.revision});
    assert.equal(result.statusCode,413);
    assert.equal(result.body.includes(text),false);
    for(const invalid of [text,null,JSON.stringify({...JSON.parse(data),id:randomUUID()}),
      JSON.stringify({...JSON.parse(data),files:[text]}),edit(before,[{id:randomUUID(),stage:'claimed'}]).data]){
      assert.equal((await send(admin,'write',{expected:before.revision,data:invalid})).statusCode,400);
    }
    assert.equal((await handler({rawPath:'/v2'})).statusCode,404);
    assert.deepEqual(await post(admin,'read'),before);
  });

  test('a revocation racing an already authenticated save fences out that save',async()=>{
    const {admin,artist,store,send,post,pair,create}=await fixture();
    const current=await create();
    await pair();
    const commit=store.commit.bind(store);
    store.commit=async rows=>{
      if(rows.some(row=>row.pk.startsWith('board#')))await post(admin,'revoke',{key:artist.key});
      return commit(rows);
    };
    const attempt=await send(artist,'write',edit(current,[{id:randomUUID(),stage:'open'}]));
    assert.equal(attempt.statusCode,403);
    assert.deepEqual(await post(admin,'read'),current);
  });

  test('DynamoDB adapter uses consistent reads, bounded TTL and conditional transactions only',async()=>{
    // Exercise the same low-level v3 command construction as Lambda, without
    // loading AWS configuration or performing any network calls.
    const entries=new Map(),transactions=[];
    class GetItemCommand {constructor(input){this.input=input}}
    class TransactWriteItemsCommand {constructor(input){this.input=input}}
    class DynamoDBClient {
      async send(cmd){
        if(cmd instanceof GetItemCommand){
          assert.equal(cmd.input.ConsistentRead,true);
          assert.equal(cmd.input.TableName,'teams');
          return {Item:entries.get(cmd.input.Key.pk.S)};
        }
        assert.ok(cmd instanceof TransactWriteItemsCommand);
        const rows=cmd.input.TransactItems;
        const writes=[];
        for(const row of rows){
          const op=row.Put||row.ConditionCheck||row.Delete;
          assert.equal(op.TableName,'teams');
          const key=(op.Key||op.Item).pk.S,old=entries.get(key);
          const prior=op.ExpressionAttributeValues?.[':prior'].S;
          if(!old){
            assert.equal(op.ConditionExpression,'attribute_not_exists(pk)');
          }else{
            assert.equal(prior,old.etag.S);
            assert.equal(op.ExpressionAttributeNames['#tag'],'etag');
            if(row.Delete){
              assert.equal(op.ConditionExpression,'#tag = :prior AND #exp > :now');
              assert.equal(op.ExpressionAttributeNames['#exp'],'expires');
              assert.ok(Number(op.ExpressionAttributeValues[':now'].N)<Number(old.expires.N));
            }else assert.equal(op.ConditionExpression,'#tag = :prior');
          }
          if(row.Put)writes.push(()=>entries.set(key,op.Item));
          if(row.Delete)writes.push(()=>entries.delete(key));
        }
        transactions.push(rows);
        writes.forEach(apply=>apply());
      }
    }
    const store=dynamo('teams',{DynamoDBClient,GetItemCommand,TransactWriteItemsCommand});
    const {admin,artist,board,time,create,post,invite}=await fixture(store);
    const head=await create();
    await post(admin,'read');
    const code=await invite();
    const pk='invite#'+board+'#'+hash(code);
    assert.equal(Number(entries.get(pk).expires.N),Math.floor(time()/1000)+900);
    await post(artist,'join',{name:'Laptop',code});
    assert.equal(entries.has(pk),false);
    const update=await post(admin,'write',edit(head,[{id:randomUUID(),stage:'open'}]));
    assert.equal(entries.get('board#'+board).doc.S,update.data);
    assert.equal(entries.get('board#'+board).etag.S,update.revision);
    assert.deepEqual(transactions.map(rows=>rows.map(row=>Object.keys(row)[0])),[
      ['Put','Put','Put'],['Put','ConditionCheck'],['Put','Put','ConditionCheck'],
      ['Put','Delete','Put'],['Put','Put','Put'],
    ]);
    for(const rows of transactions){
      const nonce=rows[0].Put.Item;
      assert.match(nonce.pk.S,/^nonce#/);
      assert.equal(Number(nonce.expires.N),Math.floor(time()/1000)+300);
    }
  });

  test('unknown write outcomes are never replayed and failures do not reflect internal diagnostics',async()=>{
    let attempts=0;
    const store=memoryStore();
    store.commit=async()=>{attempts++;throw Error('simulated private diagnostic')};
    const {send,admin,data}=await fixture(store);
    const result=await send(admin,'create',{name:'Test',data});
    assert.equal(result.statusCode,503);
    assert.equal(result.body.includes('private diagnostic'),false);
    assert.equal(attempts,1);
  });
}
