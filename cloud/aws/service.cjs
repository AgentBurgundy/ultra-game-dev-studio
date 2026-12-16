'use strict';

// One signed request per invocation. Neither provider credentials nor game files
// are part of this protocol. All mutations, including spent nonces and consumed
// invitations, commit together. Expiration checks do not depend on TTL cleanup.
const {createHash,createPublicKey,randomUUID,verify}=require('node:crypto');
const hash=value=>createHash('sha256').update(value).digest('hex');
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value);
const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const provider=value=>typeof value==='string'&&/^[A-Za-z0-9._-]{1,64}$/.test(value);
const list=(a,max,test)=>Array.isArray(a)&&a.length<=max&&new Set(a).size===a.length&&a.every(test);
const object=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const fields=(x,names)=>object(x)&&names.length===Object.keys(x).length&&names.every(n=>Object.hasOwn(x,n));
const commands={access:[],create:['name','data'],join:['name','code'],read:[],write:['expected','data'],
  invite:['digest'],revoke:['key'],pulse:['providers','capacity','running','reports']};
class Failure extends Error {
  constructor(status,message){super(message);this.status=status}
}
function required(ok,message='Invalid team request.'){
  if(!ok)throw new Failure(400,message);
}
function access(ok){
  if(!ok)throw new Failure(403,'Check the machine, board and invitation. Access denied.');
}
function conflict(message='The team has changed. Refresh before continuing.'){
  throw new Failure(409,message);
}
function parse(raw){
  try{return JSON.parse(raw)}catch{throw new Failure(400,'Invalid team document.')}
}
function decode(s,bytes){
  required(typeof s==='string'&&s.length<=128);
  const data=Buffer.from(s,'base64');
  required(data.length===bytes&&data.toString('base64')===s);
  return data;
}
function authenticate(event,now){
  const ctx=event.requestContext;
  if(ctx?.http?.method!=='POST'||event.rawPath!=='/v1')throw new Failure(404,'Unknown team route.');
  required(typeof ctx.domainName==='string'&&ctx.domainName&&typeof event.body==='string'&&
    Buffer.byteLength(event.body)<=2*1024*1024);
  const envelope=parse(event.isBase64Encoded?Buffer.from(event.body,'base64').toString():event.body);
  required(fields(envelope,['publicKey','message','signature'])&&typeof envelope.message==='string');
  const {message}=envelope;
  const der=decode(envelope.publicKey,91),signature=decode(envelope.signature,64);
  let key;
  try{key=createPublicKey({key:der,type:'spki',format:'der'})}catch{access(false)}
  access(key.asymmetricKeyType==='ec'&&key.asymmetricKeyDetails?.namedCurve==='prime256v1'&&
    key.export({type:'spki',format:'der'}).equals(der)&&
    verify('sha256',Buffer.from(message),{key,dsaEncoding:'ieee-p1363'},signature));
  const req=parse(message);
  required(object(req)&&typeof req.action==='string'&&Object.hasOwn(commands,req.action)&&
    fields(req,['action','board','aud','at','nonce',...commands[req.action]])&&uuid(req.nonce)&&uuid(req.board));
  access(req.aud==='https://'+ctx.domainName+'/v1');
  if(!Number.isSafeInteger(req.at)||Math.abs(now-req.at)>120000)
    throw new Failure(403,'Check this computer’s clock and try again.');
  return {req,key:hash(der)};
}

// A team consists of trusted writers. Studio validates the complete portable
// board schema. The server also binds its identity and bounds the payload.
function boardClaims(data,id){
  required(typeof data==='string');
  if(Buffer.byteLength(data)>384*1024)throw new Failure(413,'Use a board up to 384 KiB.');
  const doc=parse(data);
  required(fields(doc,['version','id','name','engine','brief','templates','tasks','events'])&&
    doc.version===1&&doc.id===id&&typeof doc.name==='string'&&doc.name.trim()&&doc.name.length<=100&&
    typeof doc.engine==='string'&&(doc.brief===null||object(doc.brief))&&
    Array.isArray(doc.tasks)&&doc.tasks.length<=120&&Array.isArray(doc.templates)&&doc.templates.length<=16&&
    Array.isArray(doc.events)&&doc.events.length<=80,'Check the board format and project ID.');
  const claims={},seen=new Set();
  for(const t of doc.tasks){
    required(object(t)&&uuid(t.id)&&!seen.has(t.id)&&['claimed','open','review','done'].includes(t.stage));
    seen.add(t.id);
    if(t.stage==='claimed'){
      required(typeof t.owner==='string'&&/^[\w-]{1,64}$/.test(t.owner)&&uuid(t.device)&&uuid(t.claim));
      claims[t.id]={owner:t.owner,claim:t.claim};
    }
  }
  return claims;
}

// An etag belongs to one storage row. In particular, a heartbeat changes the
// roster's etag but never the revision carried by a developer's edited board.
const put=(pk,value,prior,expires)=>({pk,op:'put',value,prior,expires,etag:randomUUID()});
const check=(pk,prior)=>({pk,op:'check',prior});
function dynamo(table,sdk=require('@aws-sdk/client-dynamodb')){
  const {DynamoDBClient,GetItemCommand,TransactWriteItemsCommand}=sdk;
  const client=new DynamoDBClient({});
  const key=pk=>({pk:{S:pk}});
  function operation(row){
    const {op,pk,prior,expires,etag,value}=row;
    const args={TableName:table,ConditionExpression:'attribute_not_exists(pk)'};
    if(prior){
      args.ConditionExpression='#tag = :prior';
      args.ExpressionAttributeNames={'#tag':'etag'};
      args.ExpressionAttributeValues={':prior':{S:prior}};
    }
    if(op==='consume'){
      args.ConditionExpression+=' AND #exp > :now';
      args.ExpressionAttributeNames['#exp']='expires';
      args.ExpressionAttributeValues[':now']={N:String(row.now)};
      return {Delete:{...args,Key:key(pk)}};
    }
    if(op==='check')return {ConditionCheck:{...args,Key:key(pk)}};
    const Item={...key(pk),etag:{S:etag},doc:{S:value}};
    if(expires)Item.expires={N:String(expires)};
    return {Put:{...args,Item}};
  }
  return {
    async get(pk){
      const {Item}=await client.send(new GetItemCommand({TableName:table,Key:key(pk),ConsistentRead:true}));
      return Item&&{etag:Item.etag.S,value:Item.doc.S,expires:Number(Item.expires?.N)};
    },
    async commit(rows){
      try{
        await client.send(new TransactWriteItemsCommand({TransactItems:rows.map(operation),ClientRequestToken:randomUUID()}));
        return true;
      }catch(e){
        if(e.name==='TransactionCanceledException'||e.name==='TransactionConflictException')return false;
        throw e;
      }
    },
  };
}

async function run(store,ownerKey,auth,now){
  const {req:r,key}=auth;
  const {action,board}=r;
  const seconds=Math.floor(now/1000);
  const nonce='nonce#'+key+'#'+r.nonce;
  const meta='team#'+board,doc='board#'+board;
  const invitation=d=>'invite#'+board+'#'+d;
  const rows=[put(nonce,'1',undefined,seconds+300)];
  const current=await store.get(meta);
  const team=current?JSON.parse(current.value):{machines:[],claims:{}};
  let self=team.machines.find(m=>m.key===key);
  if(action==='create'||action==='join'){
    if(action==='create'){
      access(key===ownerKey);
      if(current)conflict('This board is already published. Reconnect to open it.');
    }else{
      access(current&&digest(r.code));
      const pk=invitation(hash(r.code));
      const invite=await store.get(pk);
      access(invite&&Number.isSafeInteger(invite.expires));
      if(invite.expires<=seconds)throw new Failure(410,'This invitation expired.');
      rows.push({op:'consume',pk,prior:invite.etag,now:seconds});
    }
    const login='pc-'+key.slice(0,12);
    if(team.machines.some(m=>m.login===login))conflict('This machine has already joined. Reconnect to the board.');
    required(typeof r.name==='string'&&/^[A-Za-z0-9][A-Za-z0-9 _.-]{0,31}$/.test(r.name),'Check the machine name.');
    required(team.machines.length<16,'This board has reached its 16 machine limit.');
    self={key,login,name:r.name,owner:action==='create',seen:now,providers:[],capacity:0,running:[],reports:[]};
    team.machines.push(self);
  }
  access(self);
  let data,changed=false;
  switch(action){
    case 'invite':
      access(self.owner);
      required(digest(r.digest));
      rows.push(put(invitation(r.digest),'1',undefined,seconds+900));
      break;
    case 'revoke':
      access(self.owner&&r.key!==key);
      required(digest(r.key)&&team.machines.some(m=>m.key===r.key),'This machine is no longer connected.');
      team.machines=team.machines.filter(m=>m.key!==r.key);
      changed=true;
      break;
    case 'pulse':{
      required(list(r.providers,16,provider)&&Number.isInteger(r.capacity)&&r.capacity>=0&&r.capacity<=8&&
        list(r.running,120,uuid)&&list(r.reports,120,uuid),'Check the machine capacity and available providers.');
      const owned=id=>team.claims[id]?.owner===self.login;
      Object.assign(self,{providers:r.providers,seen:now,capacity:r.capacity,
        running:r.running.filter(owned),reports:r.reports.filter(owned)});
      changed=true;
      break;
    }
    case 'create':
    case 'write':{
      if(action==='write'&&r.expected!==team.revision)conflict();
      const claims=boardClaims(r.data,board);
      for(const [id,c] of Object.entries(claims)){
        const held=team.claims[id];
        access(c.owner===self.login||held?.owner===c.owner&&held.claim===c.claim);
      }
      for(const m of team.machines){
        const keep=id=>claims[id]?.owner===m.login&&claims[id].claim===team.claims[id]?.claim;
        m.running=m.running.filter(keep);
        m.reports=m.reports.filter(keep);
      }
      data=r.data;
      const update=put(doc,data,team.revision);
      rows.push(update);
      team.revision=update.etag;
      team.claims=claims;
      changed=true;
      break;
    }
    case 'join':
    case 'read':{
      changed=action==='join';
      const snapshot=await store.get(doc);
      if(snapshot?.etag!==team.revision)return;
      data=snapshot.value;
      break;
    }
  }
  rows.push(changed?put(meta,JSON.stringify(team),current?.etag):check(meta,current.etag));
  if(!await store.commit(rows)){
    if(await store.get(nonce))conflict('This signed request has already been used.');
    return;
  }
  if(action==='invite'||action==='revoke')return {ok:true};
  const reply={revision:team.revision,machines:team.machines};
  return action==='pulse'?reply:{...reply,data,owner:self.owner,login:self.login};
}

function response(statusCode,value){
  return {statusCode,headers:{'content-type':'application/json','cache-control':'no-store'},body:JSON.stringify(value)};
}
function makeHandler({store,ownerKey,paidThrough,now=Date.now}){
  // The stack operator sets one paid period for this workspace. Never take a
  // timestamp or an activation flag from a client, a board or an invitation.
  const until=(typeof paidThrough==='string'||Number.isSafeInteger(paidThrough))&&
    /^[1-9][0-9]{9}$/.test(paidThrough)?Number(paidThrough):0;
  function activeTime(){
    const at=now();
    if(!Number.isSafeInteger(at)||at<0||at>=until*1000)
      throw new Failure(402,'This workspace needs an active Ultra Teams subscription.');
    return at;
  }
  // Recheck after asynchronous reads and before committing any changes.
  const paidStore={
    get(pk){activeTime();return store.get(pk)},
    commit(rows){activeTime();return store.commit(rows)},
  };
  return async event=>{
    try{
      const auth=authenticate(event,now());
      // A machine checking an endpoint may not be a member yet. Return only
      // the workspace deadline and reveal nothing about any board or machine.
      if(auth.req.action==='access'){
        activeTime();
        return response(200,{paidThrough:until});
      }
      // Only repeat after a failed atomic condition. A new revision, removed
      // device, spent invite or conflicting claim is rechecked on every retry.
      for(let attempt=0;attempt<5;attempt++){
        if(attempt)await new Promise(resolve=>setTimeout(resolve,Math.random()*20*attempt));
        const result=await run(paidStore,ownerKey,auth,activeTime());
        if(result)return response(200,{...result,paidThrough:until});
      }
      conflict();
    }catch(e){
      if(e instanceof Failure)return response(e.status,{error:e.message});
      return response(503,{error:'Could not verify the team update. Refresh before trying again.'});
    }
  };
}
let live;
exports.makeHandler=makeHandler;
exports.dynamo=dynamo;
exports.handler=async event=>{
  live??=makeHandler({store:dynamo(process.env.TABLE_NAME),ownerKey:process.env.OWNER_KEY,
    paidThrough:process.env.PAID_THROUGH});
  return live(event);
};
