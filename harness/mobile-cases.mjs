import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const read=file=>readFileSync(new URL('../src-tauri/phone/'+file,import.meta.url),'utf8');

test('phone page pairs once, sends chat and requires confirmation for team commands',async()=>{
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
  ids.mode.value='chat';
  const requests=[];
  const state={project:'Snow',tasks:[],approvals:[],art:[],captures:[],lines:[{who:'director',text:'<img onerror=bad>'}]};
  const ctx={
    document:{getElementById:id=>ids[id],createElement:()=>new Element(),createTextNode:text=>text,addEventListener(){}},
    window:{addEventListener(){}},location:{hash:'#87654321'},history:{replaceState(...args){ctx.path=args[2]}},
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
  assert.deepEqual(requests,[{kind:'pair',code:'87654321'},{kind:'state'}]);
  assert.equal(ids.name.textContent,'Snow');
  assert.equal(ids.chat.children[0].children[1].children[0],'<img onerror=bad>');
  ids.message.value='What is running?';
  ids.composer.onsubmit({preventDefault(){}});
  await tick();
  assert.deepEqual(requests[2],{kind:'message',direct:false,text:'What is running?',nonce:'n2'});
  ids.message.value='Build it';ids.mode.value='direct';
  ids.composer.onsubmit({preventDefault(){}});
  assert.equal(ids.dialog.open,true);
  assert.equal(requests.length,4);
  await ids.actions.children[1].onclick();
  await tick();
  assert.deepEqual(requests[4],{kind:'message',direct:true,text:'Build it',nonce:'n4'});
  assert.equal(ids.mode.value,'chat');
});
