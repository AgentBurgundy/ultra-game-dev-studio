'use strict';
// No persistent browser storage for messages, screenshots or the pairing code.
const $=id=>document.getElementById(id);
const code=location.hash.slice(1);
if(location.hash)history.replaceState(null,'','/');
const local=location.protocol==='http:';
const anywhere=location.hostname?.endsWith('.trycloudflare.com');
const wifi=local&&code.match(/^wifi\.([a-f0-9]{32})\.([a-f0-9]{64})\.([a-f0-9]{64})$/);
const lan=wifi?localClient(wifi[1],wifi[2],wifi[3]):null;
const trouble=local?'Check that both devices are on the same trusted network. If the browser blocks local connections, choose Anywhere.':
  anywhere?'Check your internet connection and keep Studio open. Scan a new QR code if pairing ended.':'Check Tailscale and the desktop app.';
if(local||anywhere){
  $('pairing').hidden=true;$('installHelp').hidden=true;
  $('pairHelp').textContent='Start a new pairing in Studio and scan the QR code. '+trouble;
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let lostAt=0;
let data,nonce,tab='chat',online=false,busy=false,polling=false,timer,last='',view=0;
const el=(tag,text,cls)=>{
  const node=document.createElement(tag);
  if(text!==undefined)node.textContent=text;
  if(cls)node.className=cls;
  return node;
};
function button(text,fn,cls){
  const item=el('button',text,cls);
  item.type='button';item.onclick=fn;return item;
}
function notice(text=''){
  $('alert').textContent=text;$('alert').hidden=!text;
}
function connection(ok,label){
  online=ok;
  $('live').textContent=label;$('live').classList.toggle('online',ok);
  $('studio').classList.toggle('offline',!ok);
  updateComposer();
}
async function api(action){
  if(local){
    if(!lan)throw Object.assign(Error('Scan the QR code in Studio.'),{status:401});
    return lan(action);
  }
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),18000);
  try{
    const response=await fetch('/api',{method:'POST',mode:'same-origin',credentials:'same-origin',redirect:'error',
      headers:{'Content-Type':'application/json','X-Studio':'mobile'},body:JSON.stringify(action),
      cache:'no-store',signal:controller.signal});
    const body=await response.json();
    if(!response.ok||body.result?.error)throw Object.assign(new Error(body.error||body.result.error),{status:response.status});
    return body;
  }finally{clearTimeout(timer)}
}
function forget(){
  data=nonce=undefined;view++;last='';
  $('studio').hidden=true;$('pair').hidden=false;$('name').textContent='Mobile remote';
  $('dialog').close();$('message').value='';
  for(const id of ['summary','chat','team','art','content','actions'])$(id).replaceChildren();
  connection(false,'Pair phone');
}
async function pair(pin){
  if(busy)return;
  busy=true;notice('');
  try{
    await api({kind:'pair',code:pin});
    $('code').value='';
    busy=false;await poll();
  }catch(e){forget();notice(e.status?e.message:trouble)}
  finally{busy=false}
}
$('pairing').onsubmit=e=>{e.preventDefault();void pair($('code').value.trim())};
function schedule(ms){
  clearTimeout(timer);
  if(!document.hidden)timer=setTimeout(poll,ms);
}
async function poll(){
  if(polling||busy)return schedule(800);
  polling=true;
  try{
    const body=await api({kind:'state'});
    if(busy)return;
    if(!online)notice('');
    lostAt=0;data=body.result;nonce=body.nonce;
    $('pair').hidden=true;$('studio').hidden=false;
    $('name').textContent=data.project;
    connection(true,'Live');
    render();
  }catch(e){
    if(e.status===401||e.status===410){lostAt=0;forget();if(e.status===410)notice(e.message);return}
    lostAt=lostAt||Date.now();
    if(Date.now()-lostAt>=15000)forget();
    connection(false,'Offline');
    notice('Reconnecting… '+trouble);
  }finally{
    polling=false;
    if($('pair').hidden||lostAt)schedule(online?2100:4000);
  }
}
async function act(action){
  if(busy||!online)return;
  busy=true;notice('');updateComposer();
  $('dialog').close();
  try{
    while(polling)await sleep(60);
    const reply=await api({...action,nonce});
    nonce=reply.nonce;
    if(action.kind==='message'){$('message').value='';$('mode').value='chat'}
    if(['art','resume','stop'].includes(action.kind))select('team');
  }catch(e){
    notice(e.status?e.message:'Response lost. Check the team before sending again.');
  }finally{busy=false;updateComposer();void poll()}
}
function confirmAction(title,detail,buttons){
  $('title').textContent=title;
  $('content').replaceChildren(detail);
  $('actions').replaceChildren(button('Cancel',()=>$('dialog').close()),...buttons);
  $('dialog').showModal();
}
function updateComposer(){
  const blocked=!online?'Waiting for the desktop…':busy?'Sending…':data?.blocked;
  $('send').disabled=!!blocked||!$('message').value.trim();
  $('mode').disabled=busy;$('message').readOnly=busy;
  $('hint').textContent=blocked||($('mode').value==='direct'?'May start work using your desktop budget.':[data?.provider,data?.model].filter(Boolean).join(' · '));
  $('send').textContent=$('mode').value==='direct'?'Review':'Send';
}
$('mode').onchange=$('message').oninput=updateComposer;
$('composer').onsubmit=e=>{
  e.preventDefault();
  const text=$('message').value.trim();
  if(!text||busy||!online||data.blocked)return;
  const direct=$('mode').value==='direct';
  const send=()=>act({kind:'message',text,direct});
  if(!direct)return void send();
  const detail=el('div');
  detail.append(el('p',text),el('small','The desktop Director can start or stop tasks, edit game files and use paid model credits.'));
  confirmAction('Direct the team?',detail,[button('Send request',send,'primary')]);
};

function addMessage(who,text,stream=false){
  const item=el('article',undefined,who==='you'?'you':'director');
  if(who!=='you')item.append(el('b','Director'));
  // Treat all agent and project content as text, including apparent HTML.
  const p=el('p');
  for(const [i,part] of text.split('**').entries())p.append(i%2?el('strong',part):document.createTextNode(part));
  if(stream)p.className='stream';
  item.append(p);$('chat').append(item);
}
function renderChat(){
  const chat=$('chat');chat.replaceChildren();
  if(!data.lines.length&&!data.pending)addMessage('director','What should we work on in '+data.project+'? Ask about the current build or choose Direct team to send an instruction.');
  for(const line of data.lines)addMessage(line.who,line.text);
  if(data.pending){
    addMessage('you',data.pending);
    addMessage('director',data.partial||'Thinking…',true);
  }
  if(data.error)chat.append(el('p',data.error,'warning'));
}
function renderTeam(){
  const team=$('team');team.replaceChildren();
  for(const p of data.approvals){
    const review=el('article',undefined,'attention');
    review.append(el('b',p.role+' · Approval needed'),el('p',p.title));
    review.append(button('Review request',()=>{
      const detail=el('div');
      detail.append(el('pre',p.detail));
      if(!p.options.length)detail.append(el('p','Complete this request on your desktop.'));
      confirmAction(p.role+' · Task '+p.job,detail,p.options.map(o=>
        button(o.name|| (o.allow?'Allow once':'Decline'),()=>act({kind:'permission',job:p.job,request:p.request,option:o.id}),o.allow?'primary':'danger')));
    }));
    team.append(review);
  }
  if(data.issue)team.append(el('p',data.issue,'warning'));
  if(!data.tasks.length)team.append(el('p','No assignments yet. Send a request in Director to get started.','muted'));
  for(const task of data.tasks){
    const item=el('article',undefined,'task');
    const top=el('div');
    top.append(el('b',task.name),el('small',task.status));
    item.append(top,el('p',task.summary));
    if(task.model)item.append(el('small',task.model));
    if(task.report)item.append(el('p',task.report,'report'));
    team.append(item);
  }
  const id=data.active||data.paused;
  if(id){
    const stop=!!data.active;
    const label=stop?'Stop build':'Resume build';
    team.append(button(label,()=>confirmAction(label+'?',el('p',stop?'Stop active tasks in build #'+id+'? Work already written will remain.':'Continue build #'+id+' using your desktop agents and budget.'),[button(label,()=>act({kind:stop?'stop':'resume',job:id}),stop?'danger':'primary')]),stop?'danger':'primary'));
  }
}

function renderArt(){
  const gallery=$('art');gallery.replaceChildren();
  const revision=data.revision,job=data.plan,version=++view;
  const pending=[];
  let remaining=data.art.length;
  const approve=button('Approve artwork',()=>confirmAction('Approve these references?',el('p','Production will continue with this artwork.'),
    [button('Approve and continue',()=>act({kind:'art',job,revision}),'primary')]),'primary');
  approve.disabled=true;
  for(const [label,paths] of [['Concept review',data.art],['Playtest screenshots',data.captures]]){
    if(!paths.length)continue;
    gallery.append(el('h2',label));
    for(const path of paths){
      const name=path.split('/').pop();
      const target=button('Loading '+name+'…',()=>{},'preview');
      target.disabled=true;
      gallery.append(target);
      pending.push(async()=>{
        try{
          const {result}=await api({kind:'picture',path});
          if(view!==version)return;
          const img=el('img');img.alt=name;img.src=result.src;await img.decode();
          target.replaceChildren(img,el('small',name));target.disabled=false;
          target.onclick=()=>confirmAction(name,img.cloneNode(),[]);
          if(label==='Concept review'){remaining--;approve.disabled=remaining>0}
        }catch{target.textContent='Preview unavailable · '+name}
      });
    }
    if(label==='Concept review'){
      gallery.append(approve,button('Ask for changes',()=>{
        const edit=el('textarea');edit.placeholder='What should change?';edit.maxLength=1500;edit.rows=4;
        const revise=button('Send feedback',()=>act({kind:'art',job,revision,text:edit.value.trim()}),'primary');
        revise.disabled=true;edit.oninput=()=>{revise.disabled=!edit.value.trim()};
        confirmAction('Revise concept art',edit,[revise]);
      }));
    }
  }
  if(!pending.length)gallery.append(el('p','Concept reviews and playtest screenshots will appear here.','muted'));
  void (async()=>{for(const load of pending){if(view!==version)return;await load()}})();
}

function render(){
  const count=data.approvals.length,review=data.art.length;
  $('teamTab').textContent=count?'Team · '+count:'Team';
  $('artTab').textContent=review?'Gallery · '+review:'Gallery';
  const summary=button(data.status+'  ·  '+data.tasks.length+' tasks',()=>select(count?'team':review?'art':'team'),count||review?'attention':'');
  $('summary').replaceChildren(summary);
  const key=JSON.stringify(tab==='chat'?[data.lines,data.pending,data.partial,data.error]:tab==='team'?[data.approvals,data.tasks,data.issue,data.active,data.paused]:[data.art,data.revision,data.captures]);
  if(last===key)return;
  const scroll=$('scroll'),stick=tab==='chat'&&(!last||scroll.scrollHeight-scroll.clientHeight-scroll.scrollTop<100);
  last=key;
  if(tab==='chat')renderChat();else if(tab==='team')renderTeam();else renderArt();
  if(stick)scroll.scrollTop=scroll.scrollHeight;
}
function select(page){
  view++;last='';tab=page;
  for(const key of ['chat','team','art']){
    $(key+'Tab').setAttribute('aria-pressed',String(key===tab));
    $(key).hidden=key!==tab;
  }
  $('composer').hidden=tab!=='chat';$('scroll').scrollTop=0;
  if(data)render();
}
for(const page of ['chat','team','art'])$(page+'Tab').onclick=()=>select(page);
select('chat');
document.addEventListener('visibilitychange',()=>{if(document.hidden)clearTimeout(timer);else void poll()});
window.addEventListener('online',()=>void poll());
if(!local&&(/^\d{8}$/.test(code)||/^[0-9a-f]{64}$/.test(code)))void pair(code);
else if(local&&!lan)forget();
else void poll();
