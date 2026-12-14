// LAN HTTP carries only WebRTC negotiation. The QR's private fragment
// supplies a pinned DTLS fingerprint and a separate one-use pairing key.
export function fingerprint(sdp:string){
  const value=sdp.match(/^a=fingerprint:sha-256 ([0-9a-f:]+)\r?$/im)?.[1].replace(/:/g,'').toLowerCase();
  if(!value||value.length!==64)throw Error('No browser fingerprint available. Choose Anywhere.');
  return value;
}
export async function makeIdentity(){
  if(typeof RTCPeerConnection==='undefined'||!RTCPeerConnection.generateCertificate)
    throw Error('This desktop browser cannot host a local data channel. Choose Anywhere.');
  const algorithm:EcKeyGenParams={name:'ECDSA',namedCurve:'P-256'};
  const cert=await RTCPeerConnection.generateCertificate(algorithm);
  const pc=new RTCPeerConnection({iceServers:[],certificates:[cert]});
  try{
    pc.createDataChannel('ultra');
    return {cert,hash:fingerprint((await pc.createOffer()).sdp||'')};
  }finally{pc.close()}
}

export function offerOnly(sdp:string){
  // The phone initiates ICE checks. Do not let the signaling request
  // direct desktop connectivity checks to any other machine.
  if(!sdp.startsWith('v=0\r\n')||sdp.length>16000||sdp.replace(/\r\n/g,'').match(/[\r\n\0]/))throw Error('Invalid offer.');
  const lines=sdp.split('\r\n');
  const media=lines.filter(l=>l.startsWith('m='));
  if(media.length!==1||!/^m=application \d+ UDP\/DTLS\/SCTP webrtc-datachannel$/.test(media[0]))throw Error('Expected a data channel.');
  return lines.filter(l=>!/^a=(candidate|remote-candidates|end-of-candidates)/i.test(l)).join('\r\n');
}
export function localAnswer(sdp:string,ip:string){
  // WebView2 may conceal host addresses with mDNS. The phone already
  // knows the selected interface from the QR address. Expose only that IP.
  let count=0;
  const lines=sdp.split('\r\n').flatMap(line=>{
    if(/^c=IN /.test(line))return ['c=IN IP4 '+ip];
    if(!line.startsWith('a=candidate:'))return [line];
    const parts=line.split(' ');
    if(parts[2]?.toLowerCase()!=='udp'||parts[7]!=='host'||(parts[4]!==ip&&!parts[4]?.endsWith('.local')))return [];
    parts[4]=ip;count++;
    return [parts.join(' ')];
  });
  if(!count)throw Error('No local data channel. Choose Anywhere.');
  return lines.join('\r\n');
}
async function send(channel:RTCDataChannel,id:number,result:unknown){
  // Screenshots can exceed one SCTP message. Bound queued bytes as well.
  const body=JSON.stringify(result);
  for(let i=0;i<body.length;i+=6000){
    while(channel.bufferedAmount>256*1024&&channel.readyState==='open')await new Promise(r=>setTimeout(r,20));
    if(channel.readyState!=='open')return;
    channel.send(JSON.stringify({id,chunk:body.slice(i,i+6000),end:i+6000>=body.length}));
  }
}

export function lanHost(identity:Awaited<ReturnType<typeof makeIdentity>>,ip:string,
  authenticate:(key:string)=>Promise<string>,dispatch:(action:any)=>Promise<unknown>,touch:()=>void){
  const peers=new Map<RTCPeerConnection,()=>void>();
  let active:RTCPeerConnection|undefined;
  let closed=false;
  async function answer(offer:string){
    if(closed||peers.size>=3)throw Error('Local connection is busy.');
    const sdp=offerOnly(offer);
    const pc=new RTCPeerConnection({iceServers:[],certificates:[identity.cert]});
    const drop=()=>{clearTimeout(deadline);if(peers.delete(pc))pc.close()};
    const deadline=setTimeout(()=>{if(pc!==active)drop()},24000);
    peers.set(pc,drop);
    pc.onconnectionstatechange=()=>{if(pc.connectionState==='failed')drop()};
    pc.ondatachannel=({channel})=>{
      if(channel.label!=='ultra'||!channel.ordered||!peers.has(pc)){channel.close();return}
      pc.ondatachannel=null;
      let prev=0,ready=false,outstanding=0;
      let work=Promise.resolve();
      channel.onclose=drop;
      channel.onmessage=e=>{
        if(closed||typeof e.data!=='string'||e.data.length>24000||++outstanding>5){drop();return}
        work=work.then(async()=>{
          if(closed||!peers.has(pc))return;
          const {id,action}=JSON.parse(e.data);
          if(!Number.isSafeInteger(id)||id!==++prev||!action?.kind){drop();return}
          let result;
          try{
            if(!ready){
              if(action.kind!=='pair'||typeof action.code!=='string'){drop();return}
              const token=await authenticate(action.code);
              if(closed||!peers.has(pc))return;
              if(active&&active!==pc)peers.get(active)?.();
              active=pc;ready=true;clearTimeout(deadline);
              result={token};
            }else{
              if(pc!==active){drop();return}
              result=await dispatch(action);
            }
            touch();
          }catch(err){result={error:String(err).replace(/^Error: /,'').slice(0,420)}}
          await send(channel,id,result);
          outstanding--;
        }).catch(drop);
      };
    };
    try{
      await pc.setRemoteDescription({type:'offer',sdp});
      await pc.setLocalDescription(await pc.createAnswer());
      if(pc.iceGatheringState!=='complete')await new Promise<void>(resolve=>{
        const timer=setTimeout(resolve,1800);
        pc.onicegatheringstatechange=()=>{if(pc.iceGatheringState==='complete'){clearTimeout(timer);resolve()}};
      });
      const answer=localAnswer(pc.localDescription!.sdp,ip);
      if(fingerprint(answer)!==identity.hash)throw Error('Local identity changed. Pair again.');
      return {answer};
    }catch(e){clearTimeout(deadline);drop();throw e}
  }
  return {answer,close(){closed=true;for(const drop of peers.values())drop();peers.clear()}};
}
