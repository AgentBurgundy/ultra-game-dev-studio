// A local protocol model. A pickup changes a shared counter on the host.
// Each client has its own inbox, applied event IDs and copy of the counter.
export type PickupScenario={
  protocol:'pickup-v1'; lagMs:number; offlineTicks:number; loseReceipt:boolean; deduplicate:boolean;
};
export const pickupDefault:PickupScenario={
  protocol:'pickup-v1',lagMs:100,offlineTicks:30,loseReceipt:true,deduplicate:false,
};
export function pickupScenario(input:unknown):PickupScenario{
  const v=input as PickupScenario;
  if(v?.protocol!=='pickup-v1'||!Number.isInteger(v.lagMs)||v.lagMs<1||v.lagMs>500||
    !Number.isInteger(v.offlineTicks)||v.offlineTicks<1||v.offlineTicks>180||
    typeof v.loseReceipt!=='boolean'||typeof v.deduplicate!=='boolean')throw Error('Choose a valid pickup-v1 scenario.');
  return {protocol:v.protocol,lagMs:v.lagMs,offlineTicks:v.offlineTicks,loseReceipt:v.loseReceipt,deduplicate:v.deduplicate};
}

type Client='A'|'B';
type Packet={kind:'pickup'|'receipt'|'join';client:Client;id:number;tick:number};
export type PickupRequest={
  ordinal:number;tick:number;client:Client;kind:'reset'|'pickup'|'disconnect'|'reconnect';
  pickupId:number;deduplicate:boolean;
};
export type PickupReply={ordinal:number;client:Client;connected:boolean;coins:number};

// One handler per client, either in memory or inside a dedicated worker.
export function createPickupClient(){
  let coins=0,connected=true;
  const applied=new Set<number>();
  return ({kind,ordinal,client,pickupId,deduplicate}:PickupRequest):PickupReply=>{
    if(kind==='reset'){coins=0;connected=true;applied.clear()}
    if(kind==='disconnect')connected=false;
    if(kind==='reconnect')connected=true;
    if(kind==='pickup'&&connected&&(!deduplicate||!applied.has(pickupId))){
      applied.add(pickupId);coins++;
    }
    return {ordinal,client,connected,coins};
  };
}

// Only virtual ticks drive packet delivery. A slow worker delays wall-clock
// completion but cannot change the request order or the saved replay.
function* pickupSchedule(input:PickupScenario){
  const scenario=pickupScenario(input);
  const lag=Math.ceil(scenario.lagMs*60/1000);
  const grant=5, disconnect=grant+lag+1, reconnect=disconnect+scenario.offlineTicks;
  const host={coins:0,pending:new Set<Client>()};
  let ordinal=0;
  function* deliver(client:Client,kind:PickupRequest['kind'],tick:number,pickupId=0):Generator<PickupRequest,PickupReply,PickupReply>{
    const reply=yield {ordinal:++ordinal,client,tick,kind,pickupId,deduplicate:scenario.deduplicate};
    if(!reply||reply.ordinal!==ordinal||reply.client!==client||reply.connected!==(kind!=='disconnect')||
      !Number.isSafeInteger(reply.coins)||reply.coins<0)throw Error('Unexpected client reply at tick '+tick+'.');
    return reply;
  }
  const players={A:yield* deliver('A','reset',0),B:yield* deliver('B','reset',0)};
  const events:{tick:number;message:string}[]=[];
  const frames:{tick:number;host:number;a:number;b:number;online:boolean;checked:boolean}[]=[];
  const packets:Packet[]=[];
  let lost=false;
  for(let tick=0;tick<=reconnect+lag*3+2;tick++){
    const note=(message:string)=>events.push({tick,message});
    const send=(kind:Packet['kind'],client:Client,id:number)=>packets.push({kind,client,id,tick:tick+lag});
    if(tick===grant){
      host.coins++;
      note('Host grants pickup #17 once and broadcasts it.');
      for(const who of ['A','B'] as const){
        host.pending.add(who);send('pickup',who,17);
      }
    }
    if(tick===disconnect){players.B=yield* deliver('B','disconnect',tick);note('B disconnects.')}
    if(tick===reconnect){players.B=yield* deliver('B','reconnect',tick);send('join','B',17);note('B reconnects and requests missing events.')}
    while(packets[0]?.tick===tick){
      const {kind,client:who,id}=packets.shift()!;
      const player=players[who];
      if(kind==='join'){
        if(host.pending.has(who)){
          note('Host resends unacknowledged pickup #'+id+' to '+who+'.');
          send('pickup',who,id);
        }else note('Host has no missing receipts for '+who+'.');
      }else if(kind==='receipt'){
        host.pending.delete(who);note('Host receives confirmation from '+who+'.');
      }else if(player.connected){
        players[who]=yield* deliver(who,'pickup',tick,id);
        if(players[who].coins!==player.coins){
          note(who+' applies pickup #'+id+' · '+players[who].coins+' total.');
        }else note(who+' ignores duplicate pickup #'+id+'.');
        if(who==='B'&&scenario.loseReceipt&&!lost){
          lost=true;note('Dropped B’s first receipt.');
        }else send('receipt',who,id);
      }
    }
    // Do not flag in-flight updates or offline snapshots as state divergence.
    const checked=players.B.connected&&!packets.some(p=>p.kind!=='receipt');
    frames.push({tick,host:host.coins,a:players.A.coins,b:players.B.coins,online:players.B.connected,checked});
  }
  const first=frames.find(f=>f.checked&&(f.a!==f.host||f.b!==f.host));
  return {scenario,lag,disconnect,reconnect,frames,events,first};
}

export function simulatePickup(input:PickupScenario){
  const clients={A:createPickupClient(),B:createPickupClient()};
  const host=pickupSchedule(input);
  let next=host.next();
  while(!next.done)next=host.next(clients[next.value.client](next.value));
  return next.value;
}

function request(worker:Worker,packet:PickupRequest,signal?:AbortSignal){
  return new Promise<PickupReply>((resolve,reject)=>{
    const abort=()=>fail('Client run cancelled.');
    const timer=setTimeout(()=>fail('Client '+packet.client+' timed out.'),5000);
    function cleanup(){
      clearTimeout(timer);
      signal?.removeEventListener('abort',abort);
      worker.onmessage=null;worker.onerror=null;worker.onmessageerror=null;
    }
    function fail(message:string){cleanup();reject(Error(message))}
    worker.onmessage=e=>{cleanup();resolve(e.data)};
    worker.onerror=worker.onmessageerror=()=>fail('Client '+packet.client+' failed.');
    if(signal?.aborted){abort();return}
    signal?.addEventListener('abort',abort,{once:true});
    try{worker.postMessage(packet)}catch{fail('Could not send the client command.')}
  });
}

// A project's own code supplies a trusted factory for its implementation.
// Scenario files are data only and can never supply a worker or script path.
export async function runPickupWorkers(input:PickupScenario,spawn:(client:Client)=>Worker,signal?:AbortSignal){
  const host=pickupSchedule(input);
  const workers=new Map<Client,Worker>();
  let next=host.next();
  try{
    while(!next.done){
      const {client}=next.value;
      if(signal?.aborted)throw Error('Client run cancelled.');
      if(!workers.has(client)){
        const worker=spawn(client);
        if(worker===workers.get('A'))throw Error('Provide one dedicated worker per client.');
        workers.set(client,worker);
      }
      next=host.next(await request(workers.get(client)!,next.value,signal));
    }
    return next.value;
  }finally{
    await Promise.allSettled([...workers.values()].map(async worker=>worker.terminate()));
  }
}
