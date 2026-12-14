'use strict';
// The pairing key and session token never go in the HTTP signaling request.
// They are sent only over the data channel pinned to the QR fingerprint.
function localClient(ticket,hash,initial){
  let key=initial,connection;
  async function connect(){
    if(typeof RTCPeerConnection==='undefined')throw Error('Use Anywhere on this phone.');
    const pc=new RTCPeerConnection({iceServers:[]});
    const channel=pc.createDataChannel('ultra',{ordered:true});
    const pending=new Map();
    let sequence=0;
    const end=()=>{
      connection=undefined;
      channel.onclose=null;
      for(const entry of pending.values()){clearTimeout(entry.timer);entry.reject(Error('Connection closed.'))}
      pending.clear();
      pc.close();
    };
    function request(action){
      return new Promise((resolve,reject)=>{
        if(channel.readyState!=='open'){reject(Error('Channel closed.'));end();return}
        const id=++sequence;
        const timer=setTimeout(end,18000);
        pending.set(id,{body:'',timer,resolve,reject});
        channel.send(JSON.stringify({id,action}));
      });
    }
    channel.onmessage=e=>{
      try{
        const {id,chunk,end:done}=JSON.parse(e.data);
        const entry=pending.get(id);
        if(!entry||typeof chunk!=='string'||entry.body.length>10000000){end();return}
        entry.body+=chunk;
        if(!done)return;
        const result=JSON.parse(entry.body);
        clearTimeout(entry.timer);pending.delete(id);
        if(result.error)entry.reject(Object.assign(Error(result.error),{status:409}));
        else entry.resolve(result);
      }catch{end()}
    };
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),12000);
    try{
      const offer=await pc.createOffer();
      await pc.setLocalDescription(offer);
      const response=await fetch('/signal',{method:'POST',mode:'same-origin',credentials:'omit',redirect:'error',
        headers:{'Content-Type':'application/json','X-Studio':'mobile'},cache:'no-store',
        body:JSON.stringify({ticket,offer:offer.sdp}),signal:controller.signal});
      const {result}=await response.json();
      if(response.status===403)throw Object.assign(Error('Scan the current QR code in Studio.'),{status:410});
      if(!response.ok||!result?.answer)throw Error('Link expired or no local connection.');
      const sdp=result.answer;
      const fingerprints=[...sdp.matchAll(/^a=fingerprint:([^\r\n]*)/gim)];
      if(fingerprints.length!==1||fingerprints[0][1].toLowerCase().replace(/:/g,'')!=='sha-256 '+hash)
        throw Error('The desktop identity changed.');
      await pc.setRemoteDescription({type:'answer',sdp});
      if(channel.readyState!=='open')await new Promise((resolve,reject)=>{
        const wait=setTimeout(()=>reject(Error('No local connection.')),9500);
        channel.onopen=()=>{clearTimeout(wait);resolve()};
        channel.onclose=()=>{clearTimeout(wait);reject(Error('Pairing closed.'))};
      });
      channel.onclose=end;
      const auth=await request({kind:'pair',code:key}).catch(e=>{
        if(e.status===409)e.status=410;
        throw e;
      });
      key=auth.token;
      return request;
    }catch(e){end();throw e}
    finally{clearTimeout(timer)}
  }
  return async action=>{
    const request=await (connection??=connect().catch(e=>{connection=undefined;throw e}));
    return {result:await request(action)};
  };
}
