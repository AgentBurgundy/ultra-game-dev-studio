// Studio signs a request on this computer. AWS keys and provider credentials
// are never needed by this transport.
export type Machine={
  key:string;name:string;login:string;owner:boolean;seen:number;
  providers:string[];capacity:number;running:string[];reports:string[];
};
export type AwsBoard={data:string;revision:string;login:string;owner:boolean;machines:Machine[];paidThrough:number};
type Action='create'|'join'|'read'|'write'|'pulse'|'invite'|'revoke';
export class InviteRejected extends Error{}
export class AwsPlanError extends Error{
  constructor(){super('Hosted sync is off. An active Ultra Teams workspace is required. Ask the owner to activate or renew the plan.')}
}
export function paidNow(value:unknown):value is number{
  return typeof value==='number'&&Number.isSafeInteger(value)&&value<=9999999999&&value*1000>Date.now();
}
// The client uses this short-lived, in-memory check to avoid sending board data
// before activation. Lambda independently authorizes every operation.
const plans=new Map<string,number>();
export function forgetAwsPlan(endpoint:string,board:string){
  plans.delete(awsEndpoint(endpoint)+'#'+board);
}
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const encoder=new TextEncoder();
const hex=(bytes:Uint8Array)=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
const base64=(data:ArrayBuffer)=>btoa(String.fromCharCode(...new Uint8Array(data)));
const digest=async(data:BufferSource)=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',data)));

export function awsEndpoint(input:string){
  // Validate the raw spelling before URL parsing can collapse path segments,
  // remove backslashes or normalize unicode characters in a host name.
  const match=typeof input==='string'&&/^(https:\/\/[a-z0-9]{10}\.execute-api\.[a-z]{2}(?:-[a-z]+){1,3}-[1-9]\d?\.amazonaws\.com)(?:\/v1)?\/?$/.exec(input.trim());
  if(!match)throw Error('Use the full HTTPS setup link for your Ultra Teams workspace.');
  return match[1]+'/v1';
}

const store='identity',slot='p256';
function lookup(db:IDBDatabase,candidate?:CryptoKeyPair){
  // Key generation must run outside the transaction. A second window could
  // have enrolled in the meantime, so recheck and insert in one transaction.
  return new Promise<CryptoKeyPair|undefined>((resolve,reject)=>{
    const tx=db.transaction(store,candidate?'readwrite':'readonly');
    const keys=tx.objectStore(store),request=keys.get(slot);
    request.onsuccess=()=>{
      if(request.result===undefined&&candidate){
        try{keys.add(candidate,slot)}catch{tx.abort()}
      }
    };
    tx.onabort=()=>reject(tx.error);
    tx.oncomplete=()=>resolve(request.result===undefined?candidate:request.result);
  });
}

async function identity(){
  try{
    const db=await new Promise<IDBDatabase>((resolve,reject)=>{
      const request=indexedDB.open('UltraTeamMachine',1);
      request.onupgradeneeded=()=>request.result.createObjectStore(store);
      request.onerror=()=>reject(request.error);
      request.onsuccess=()=>resolve(request.result);
    });
    try{
      const pair=await lookup(db)??await lookup(db,await crypto.subtle.generateKey(
        {name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']));
      if(!pair||pair.privateKey.type!=='private'||pair.privateKey.extractable)throw Error();
      const spki=await crypto.subtle.exportKey('spki',pair.publicKey);
      return {spki,signer:pair.privateKey};
    }finally{db.close()}
  }catch{
    throw Error('Studio could not open its local signing key. Check device storage and restart Studio.');
  }
}

export async function awsIdentity(){
  return digest((await identity()).spki);
}

export async function inviteCode(){
  const code=hex(crypto.getRandomValues(new Uint8Array(32)));
  return {code,digest:await digest(encoder.encode(code))};
}

const failed='Studio couldn’t verify the team response. Refresh the board before trying again.';
const status:Record<number,string>={
  400:'Ultra Teams couldn’t process this request. Refresh the board and try again.',
  401:'Studio couldn’t verify this computer. Check its clock and team access.',
  403:'This computer couldn’t access the team. Check its clock and confirm access with the owner.',
  404:'Workspace unavailable. Check the setup link or ask the owner for a new invite.',
  409:'The team changed. Refresh the board before trying again.',
  410:'This invite expired. Ask the owner for a fresh link.',
  413:'The board is too large. Shorten the assignments or notes.',
  429:'Ultra Teams is busy. Wait a moment and refresh the board.',
};
function machine(m:Machine){
  const ids=(arr:string[])=>Array.isArray(arr)&&arr.length<=120&&arr.every(s=>typeof s==='string'&&uuid.test(s));
  return m&&typeof m.key==='string'&&/^[a-f0-9]{64}$/.test(m.key)&&
    typeof m.name==='string'&&/^[a-z0-9][a-z0-9 _.-]{0,31}$/i.test(m.name)&&
    typeof m.login==='string'&&/^[\w-]{1,64}$/.test(m.login)&&typeof m.owner==='boolean'&&
    Number.isSafeInteger(m.seen)&&m.seen>=0&&Number.isInteger(m.capacity)&&m.capacity>=0&&m.capacity<=8&&
    Array.isArray(m.providers)&&m.providers.length<=16&&m.providers.every(p=>typeof p==='string'&&/^[\w.-]{1,64}$/.test(p))&&
    ids(m.running)&&ids(m.reports);
}
function responseOk(action:Action|'access',value:AwsBoard&{ok?:boolean}){
  if(action==='access')return Object.keys(value).length===1;
  if(action==='invite'||action==='revoke')return value?.ok===true;
  if(!value||typeof value.revision!=='string'||!value.revision.length||value.revision.length>128||
    !Array.isArray(value.machines)||value.machines.length>16||!value.machines.every(machine))return false;
  if(new Set(value.machines.map(m=>m.key)).size!==value.machines.length||
    new Set(value.machines.map(m=>m.login)).size!==value.machines.length)return false;
  return action==='pulse'||typeof value.data==='string'&&typeof value.owner==='boolean'&&
    typeof value.login==='string'&&/^[\w-]{1,64}$/.test(value.login);
}

// Allow an escaped 384 KiB board and its roster. Check decompressed bytes
// before JSON parsing even if the selected API sends no Content-Length.
async function readResponse(response:Response){
  const reader=response.body?.getReader();
  if(!reader)throw Error(failed);
  const decoder=new TextDecoder('utf-8',{fatal:true});
  let bytes=0,text='';
  for(;;){
    const chunk=await reader.read();
    if(chunk.done)return JSON.parse(text+decoder.decode());
    bytes+=chunk.value.length;
    if(bytes>1024*1024){
      await reader.cancel();
      throw Error(failed);
    }
    text+=decoder.decode(chunk.value,{stream:true});
  }
}

export async function checkAwsPlan(endpoint:string,board:string){
  try{return (await signedRequest(endpoint,board,'access',{})).paidThrough as number}
  catch(e){forgetAwsPlan(endpoint,board);throw e}
}
export function awsRequest<T=AwsBoard>(endpoint:string,board:string,action:Action,params:Record<string,unknown>={}):Promise<T>{
  return signedRequest(endpoint,board,action,params);
}
async function signedRequest(endpoint:string,board:string,action:Action|'access',params:Record<string,unknown>){
  const aud=awsEndpoint(endpoint);
  params={...params};
  if(typeof board!=='string'||!uuid.test(board)||Object.keys(params).some(k=>['aud','at','nonce','board','action','toJSON','__proto__','paidThrough'].includes(k)))
    throw Error('Invalid team request. Check the board ID or ask the owner for a new invite.');
  const key=aud+'#'+board;
  if(action!=='access'&&!paidNow(plans.get(key)))throw new AwsPlanError();
  const {spki,signer}=await identity();
  const message=JSON.stringify({aud,at:Date.now(),nonce:crypto.randomUUID(),board,action,...params});
  const signature=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},signer,encoder.encode(message));
  if(action!=='access'&&!paidNow(plans.get(key)))throw new AwsPlanError();
  const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),20000);
  try{
    const response=await fetch(aud,{
      method:'POST',mode:'cors',credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',
      headers:{'Content-Type':'application/json'},signal:abort.signal,
      body:JSON.stringify({publicKey:base64(spki),message,signature:base64(signature)}),
    }).catch(()=>null);
    if(!response)throw Error('Couldn’t reach Ultra Teams. Check your connection and refresh before retrying.');
    // Never echo remote errors or retry a write whose outcome is uncertain.
    if(response.status===402){plans.delete(key);throw new AwsPlanError()}
    if(action==='create'&&response.status===403)throw Error('Use the computer registered to the workspace owner. Check the setup link and this computer’s clock.');
    if(action==='create'&&response.status===409)throw Error('This board may already be online. Cancel setup and choose Reconnect.');
    if(action==='join'&&response.status===403)throw new InviteRejected('This invitation is invalid or already used. Ask the owner for a fresh link.');
    if(action==='join'&&response.status===410)throw new InviteRejected(status[410]);
    if(action==='join'&&response.status===409)throw Error('This computer may already be a member. Try Reconnect in Cloud sync or ask the owner for a new link.');
    if(response.status!==200)throw Error(status[response.status]??failed);
    const result=await readResponse(response).catch(()=>null);
    if(!paidNow(result?.paidThrough)){plans.delete(key);throw new AwsPlanError()}
    if(!responseOk(action,result))throw Error(failed);
    if(action==='access'||plans.has(key))plans.set(key,result.paidThrough);
    return result;
  }finally{clearTimeout(timer)}
}
