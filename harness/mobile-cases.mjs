import {lanHost,offerOnly,localAnswer,fingerprint} from '../ui/src/mobileLan.ts';
import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const read=file=>readFileSync(new URL('../src-tauri/phone/'+file,import.meta.url),'utf8');

for(const away of [false,true])test((away?'Anywhere':'Tailscale')+' pairs once and confirms every message to the same Director',async()=>{
  // Run the shipped client against an in-memory desktop without controlling a browser.
  class Element {
    value='';textContent='';children=[];classList={toggle(){}};
    append(...nodes){this.children.push(...nodes)}
    replaceChildren(...nodes){this.children=nodes}
    setAttribute(){}
    showModal(){this.open=true}
    close(){this.open=false}
  }
  const ids=Object.fromEntries([...read('index.html').matchAll(/id="([^"]+)"/g)].map(m=>[m[1],new Element()]));
  assert.equal(ids.mode,undefined);
  const requests=[];
  const state={project:'Snow',tasks:[],approvals:[],art:[],captures:[],lines:[{who:'director',text:'<img onerror=bad>'}]};
  const secret=away?'a'.repeat(64):'87654321';
  const ctx={
    document:{getElementById:id=>ids[id],createElement:()=>new Element(),createTextNode:text=>text,addEventListener(){}},
    window:{addEventListener(){}},location:{protocol:'https:',hostname:away?'example.trycloudflare.com':'desktop.example.ts.net',hash:'#'+secret},history:{replaceState(...args){ctx.path=args[2]}},
    clearTimeout(){},setTimeout(){},AbortController,
    fetch:async(url,opts)=>{
      assert.equal(url,'/api');assert.equal(opts.headers['X-Studio'],'mobile');
      const body=JSON.parse(opts.body);requests.push(body);
      return {ok:true,json:async()=>({nonce:'n'+requests.length,result:body.kind==='state'?state:{ok:true}})};
    }
  };
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  runInNewContext(read('phone.js'),ctx);
  await tick();
  assert.equal(ctx.path,'/');
  assert.deepEqual(requests,[{kind:'pair',code:secret},{kind:'state'}]);
  assert.equal(ids.name.textContent,'Snow');
  assert.equal(ids.chat.children[0].children[1].children[0],'<img onerror=bad>');
  ids.message.value='What is running?';
  ids.composer.onsubmit({preventDefault(){}});
  assert.equal(ids.dialog.open,true);
  assert.equal(requests.length,2);
  await ids.actions.children[1].onclick();
  await tick();
  assert.deepEqual(requests[2],{kind:'message',direct:true,text:'What is running?',nonce:'n2'});
  ids.message.value='Build it';
  ids.composer.onsubmit({preventDefault(){}});
  assert.equal(ids.dialog.open,true);
  assert.equal(requests.length,4);
  await ids.actions.children[1].onclick();
  await tick();
  assert.deepEqual(requests[4],{kind:'message',direct:true,text:'Build it',nonce:'n4'});
  assert.equal(ids.dialog.open,false);
});
const hash='ab'.repeat(32);
const sdp='v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n'+
  'a=fingerprint:sha-256 '+hash.toUpperCase().match(/../g).join(':')+'\r\n'+
  'a=candidate:1 1 udp 10 masked.local 10000 typ host\r\n'+
  'a=candidate:2 1 udp 20 10.1.2.3 20000 typ host\r\n';
test('Wi-Fi signaling is data only and advertises just the selected address',()=>{
  assert.equal(fingerprint(sdp),hash);
  assert.equal(offerOnly(sdp).includes('candidate'),false);
  assert.throws(()=>offerOnly(sdp+'m=video 0 UDP/TLS/RTP/SAVPF 98\r\n'));
  const answer=localAnswer(sdp,'192.168.1.2');
  assert.ok(answer.includes('192.168.1.2')&&!answer.includes('10.1.2.3')&&!answer.includes('masked.local'));
});
test('Wi-Fi transport pins the desktop, pairs over the data channel and reassembles screenshots',async()=>{
  const logs=[],actions=[];
  const key='b'.repeat(64),ticket='a'.repeat(32);
  let pc,channel;
  class Desktop {
    constructor(){pc=this}
    async setRemoteDescription({sdp}){assert.ok(!sdp.includes('candidate:'))}
    async createAnswer(){return {sdp}}
    async setLocalDescription(desc){this.localDescription=desc;this.iceGatheringState='complete'}
    close(){}
  }
  class Phone {
    createDataChannel(label){
      channel={label,ordered:true,readyState:'connecting',send:data=>queueMicrotask(()=>this.desktop.onmessage({data}))};
      return channel;
    }
    async createOffer(){return {sdp}}
    async setLocalDescription(){}
    async setRemoteDescription({sdp}){
      assert.ok(sdp.includes('192.168.1.2'));
      channel.readyState='open';
      this.desktop={label:'ultra',ordered:true,readyState:'open',send:data=>queueMicrotask(()=>channel.onmessage({data}))};
      pc.ondatachannel({channel:this.desktop});
    }
    close(){}
  }
  const before=globalThis.RTCPeerConnection;
  globalThis.RTCPeerConnection=Desktop;
  const host=lanHost({hash,cert:{}},'192.168.1.2',async code=>{
    assert.equal(code,key);return 'private-token';
  },async action=>{actions.push(action.kind);return {src:'a'.repeat(51000)}},()=>{});
  try{
    const ctx={RTCPeerConnection:Phone,setTimeout,clearTimeout,AbortController,fetch:async(url,opts)=>{
      assert.equal(url,'/signal');
      logs.push(opts.body);
      const body=JSON.parse(opts.body);
      assert.equal(body.ticket,ticket);
      const result=await host.answer(body.offer);
      return {ok:true,json:async()=>({result})};
    }};
    runInNewContext(read('lan.js'),ctx);
    await assert.rejects(ctx.localClient(ticket,'e'.repeat(64),key)({kind:'state'}),/identity/);
    const send=ctx.localClient(ticket,hash,key);
    const result=await send({kind:'picture',path:'private game screenshot'});
    assert.equal(result.result.src.length,51000);
    assert.deepEqual(actions,['picture']);
    assert.ok(logs.every(raw=>!raw.includes(key)&&!raw.includes('private')));
  }finally{host.close();globalThis.RTCPeerConnection=before}
});
