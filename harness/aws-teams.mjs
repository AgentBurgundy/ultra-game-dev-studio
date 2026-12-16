// node harness/aws-teams.mjs
// Two disposable Studio installations, WebCrypto signatures, real Lambda handler
// and a local, conditional memory store. No AWS SDK, provider tokens or external IO.
import assert from 'node:assert/strict';
import {makeHandler} from '../cloud/aws/service.cjs';
import {memoryStore} from '../cloud/aws/service.test.cjs';
import {testTeams} from './teams-browser.mjs';

const domainName='abc1234567.execute-api.us-east-1.amazonaws.com';
const endpoint='https://'+domainName+'/v1';
const fixture=`
  import {awsIdentity} from './src/collab/aws.ts';
  import {teamEvidence} from './src/collab/workspace.ts';
  import {useTeamInvites,IncomingInvite} from './src/collab/IncomingInvite';
  // installMock has already supplied the only invoke bridge. Exercise the
  // desktop-only controls while retaining the isolated mock jobs and projects.
  window.__TAURI__.preview=false;
  window.openedTeams=0;
  window.fixtureTeams=function DesktopTeams(props){
    const invitation=useTeamInvites();
    return <>
      <IncomingInvite invitation={invitation} pid={props.project.id} game={props.project.name}
        openTeams={()=>window.openedTeams++}/>
      <Teams {...props} invitation={invitation}/>
    </>;
  };
  window.fingerprint=awsIdentity;
  const invokeMock=window.__TAURI__.core.invoke;
  window.sampleLink=()=>['ultrastudio:','','join',${JSON.stringify(domainName.split('.')[0])},'us-east-1',
    crypto.randomUUID(),crypto.randomUUID().replaceAll('-','').repeat(2)].join('/');
  let launchInvite=location.search==='?native'?window.sampleLink():null;
  window.projectId=async()=>(await invokeMock('list_projects'))[0].id;
  window.directorConnected=async()=>(await teamEvidence(await window.projectId(),'')).connected;
  // Never read or write the user's clipboard, including on browser startup.
  const clipboard=window.fixtureClipboard={text:'',reads:0,writes:0,blocked:false};
  Object.defineProperty(navigator,'clipboard',{value:{
    async readText(){
      clipboard.reads++;
      if(clipboard.blocked)throw new DOMException('Clipboard disabled','NotAllowedError');
      return clipboard.text;
    },
    async writeText(value){
      if(clipboard.blocked)throw new DOMException('Clipboard disabled','NotAllowedError');
      clipboard.writes++;
      clipboard.text=value;
    },
  }});
  window.launches=[];
  window.__TAURI__.core.invoke=(cmd,args)=>{
    if(cmd==='take_team_invite'&&launchInvite){
      const link=launchInvite;
      launchInvite=null;
      return Promise.resolve(link);
    }
    if(cmd==='team_links_enabled')return Promise.resolve(false);
    if(cmd==='enable_team_links')return Promise.reject(Error('Protocol registration disabled in the fixture'));
    if(cmd==='start_job')window.launches.push({agent:args.spec.agent,scope:args.spec.scope});
    return invokeMock(cmd,args);
  };
  const local=window.fetch.bind(window);
  window.fetch=(url,init)=>{
    if(url!==${JSON.stringify(endpoint)}||init.method!=='POST'||init.credentials!=='omit'||init.redirect!=='error')
      throw Error('Unexpected network request in the AWS fixture');
    return local('/v1',init);
  };
`;

const requests=[],reported=new Set(),running=new Set();
let handle,board;
async function post(body){
  // Forward the original signed envelope without parsing and rewriting it.
  const result=await handle({rawPath:'/v1',requestContext:{domainName,http:{method:'POST'}},body});
  const message=JSON.parse(JSON.parse(body).message);
  const {action}=message;
  if(action==='access')assert.deepEqual(Object.keys(message).sort(),['action','at','aud','board','nonce'],
    'The plan check cannot include invitation codes, machine names or board contents');
  requests.push([action,result.statusCode]);
  if(result.statusCode===200){
    const data=JSON.parse(result.body);
    if(action==='create'||action==='write')board=JSON.parse(data.data);
    if(action==='pulse')for(const machine of data.machines){
      machine.running.forEach(id=>running.add(id));
      machine.reports.forEach(id=>reported.add(id));
    }
  }
  return result;
}
const refresh='.ct-head button[aria-label="Refresh board"]';
const quickJoin='.ct-head .ct-quick-join';
const address='.ct-pc-pair input[placeholder^="https"]';
const clipboardReads=pc=>pc.evaluate(()=>window.fixtureClipboard.reads);
async function localOnly(pc){
  await pc.wait('independent local board',()=>document.querySelector('.ct-location')?.innerText.startsWith('Local board'));
  assert.equal(await pc.evaluate(()=>window.directorConnected()),false,'Director should only see the local board');
}
async function checkSavedLinks(pc){
  const pid=await pc.evaluate(()=>window.projectId());
  const key='ultra-team-'+pid+'-link';
  const login='pc-'+(await pc.evaluate(()=>window.fingerprint())).slice(0,12);
  const link={repo:'AWS · '+domainName.split('.')[0],endpoint,login,id:crypto.randomUUID()};
  const now=Math.floor(Date.now()/1000);
  for(const saved of [link,{...link,paidThrough:now-60},{...link,paidThrough:now+3600}]){
    const before=requests.length;
    const seed=()=>pc.evaluate(([key,value])=>localStorage.setItem(key,JSON.stringify(value)),[key,saved]);
    await seed();
    // Director can inspect the project even before someone opens Cloud & Teams.
    assert.equal(await pc.evaluate(()=>window.directorConnected()),false);
    await seed();
    await pc.open();
    await localOnly(pc);
    await pc.click(refresh);
    await localOnly(pc);
    if(saved.paidThrough>now)
      assert.deepEqual(requests.slice(before),[['access',402],['access',402]],
        'A forged future expiry cannot unlock Director or Studio. Both must recheck before reading');
    else assert.equal(requests.length,before,'Legacy or expired links must not start hosted sync');
  }
}
async function ownMachine(pc,key){
  await pc.wait('auto-named machine',name=>document.querySelector('.ct-pc-row[data-here="true"] strong')?.textContent===name,
    'Studio '+key.slice(0,6));
}
async function privateInvite(pc,invite){
  const code=invite.split('/').at(-1);
  assert.equal(await pc.evaluate(c=>[JSON.stringify(localStorage),JSON.stringify(sessionStorage),location.href,
    document.body.innerText,...[...document.querySelectorAll('textarea,input')].map(el=>el.value)].some(s=>s.includes(c)),code),
    false,'Invite codes must not appear in storage, URLs or the page after copying or joining');
}
async function joinFromClipboard(pc,invite){
  await pc.evaluate(value=>{window.fixtureClipboard.text=value},invite);
  assert.equal(await clipboardReads(pc),0,'No clipboard reads before the user asks to join');
  await pc.click(quickJoin);
  await pc.wait('one clipboard read',()=>window.fixtureClipboard.reads===1);
}
async function checkClipboardRetry(pc){
  const before=requests.length;
  await pc.evaluate(()=>{window.fixtureClipboard.blocked=true});
  await pc.click('.ct-head .ct-invite-copy');
  await pc.wait('clipboard fallback',pc.find,'Try copying again');
  assert.equal(await pc.evaluate(()=>!!document.querySelector('.ct-invite-link')),false,
    'A denied copy must keep the one-time link hidden');
  await pc.capture('copy-blocked');
  await pc.evaluate(()=>{window.fixtureClipboard.blocked=false});
  await pc.click('Try copying again');
  await pc.wait('copy retry',()=>window.fixtureClipboard.writes===1);
  await privateInvite(pc,await pc.evaluate(()=>window.fixtureClipboard.text));
  assert.deepEqual(requests.slice(before).filter(([action])=>action==='invite'),[['invite',200]],
    'Retrying a blocked clipboard copy should reuse the same invitation');
}
async function checkUnpaidJoin(pc){
  const fake=await pc.evaluate(()=>window.sampleLink());
  const before=requests.length;
  await joinFromClipboard(pc,fake);
  await pc.wait('unpaid invitation refused',()=>!!document.querySelector('.ct-shell [role="alert"]'));
  await localOnly(pc);
  await privateInvite(pc,fake);
  assert.deepEqual(requests.slice(before),[['access',402]],'Unpaid join must never submit the invitation');
  await pc.open();
  await localOnly(pc);
  await pc.evaluate(()=>{window.fixtureClipboard.blocked=true});
  await pc.click(quickJoin);
  const input='.ct-join-panel input[aria-label="Team invite"]';
  await pc.wait('manual invite fallback',s=>!!document.querySelector(s),input);
  await pc.capture('manual');
  await pc.input(input,fake);
  assert.equal(requests.length,before+1,'No remote lookup while entering a link');
  await pc.click('.ct-join-panel button[type="submit"]');
  await pc.wait('manual unpaid invitation refused',s=>!document.querySelector(s)&&!!document.querySelector('.ct-join-panel [role="alert"]'),input);
  await localOnly(pc);
  assert.deepEqual(requests.slice(before+1),[['access',402]]);
  await pc.open();
  await localOnly(pc);
  // A paste anywhere in Studio offers to join, but cannot silently enroll
  // the active game, change pages or trigger a remote lookup.
  await pc.evaluate(text=>{
    const data=new DataTransfer();
    data.setData('text/plain',text);
    document.body.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
  },fake);
  await pc.wait('invite banner',()=>!!document.querySelector('.studio-invite'));
  assert.equal(await pc.evaluate(()=>window.openedTeams),0);
  assert.equal(requests.length,before+2);
  await privateInvite(pc,fake);
  await pc.capture('paste');
  await pc.click('.studio-invite button:first-of-type');
  await pc.wait('pasted invitation refused',()=>window.openedTeams===1&&!!document.querySelector('.ct-shell [role="alert"]'));
  assert.equal(await clipboardReads(pc),0,'Pasted links do not require clipboard access');
  await localOnly(pc);
  assert.deepEqual(requests.slice(before+2),[['access',402]]);
  // Deliver a synthetic OS launch link through mock IPC. The URL contains
  // no invitation and reviewing or dismissing it grants no permissions.
  await pc.open('?native');
  await pc.wait('native launch review',()=>!!document.querySelector('.studio-invite'));
  await pc.click('Dismiss');
  await pc.wait('native launch dismissed',()=>!document.querySelector('.studio-invite'));
  assert.equal(await clipboardReads(pc),0);
  assert.equal(await pc.evaluate(()=>window.openedTeams),0);
  assert.equal(requests.length,before+3);
  await pc.open();
  await localOnly(pc);
}
async function setSlots(pc,count){
  await pc.evaluate(value=>{
    const field=document.querySelector('.ct-pc-sharing select');
    field.value=String(value);
    field.dispatchEvent(new Event('change',{bubbles:true}));
  },count);
  await pc.click('Save availability');
}
async function offer(pc,provider){
  assert.equal(await pc.evaluate(()=>document.querySelector('.ct-pc-sharing select')?.value),'0','Availability should be opt in');
  await pc.click('.ct-pc-sharing input[value="'+provider+'"]');
  await setSlots(pc,1);
  await pc.wait('availability published',()=>document.querySelector('.ct-pc-row[data-here="true"] .ct-pc-status')?.textContent.includes('1 of 1'));
}
async function runLocal(pc,assignment){
  await pc.click('Run ready');
  await pc.wait('local worker preview',()=>!!document.querySelector('.ct-batch-card input:enabled'));
  assert.deepEqual(await pc.evaluate(()=>[...document.querySelectorAll('.ct-batch-card strong')].map(el=>el.textContent)),
    [assignment.title],'Batch must only include work claimed here');
  await pc.click('Select all ready');
  assert.equal(await pc.evaluate(()=>window.launches.length),0,'Routing and selecting work cannot launch a worker');
  await pc.capture('preview');
  await pc.click('Run selected (1)');
  await pc.wait('local dispatch',()=>document.querySelector('.ct-batch-actions')?.innerText.includes('1 started'));
  assert.deepEqual(await pc.evaluate(()=>window.launches),[{agent:assignment.targetProvider,scope:assignment.scope}]);
  await pc.click('.ct-close');
  await pc.wait('local report',title=>[...document.querySelectorAll('.ct-ticket')].some(t=>
    t.querySelector('strong').textContent===title&&t.innerText.includes('Report ready')),assignment.title);
}

await testTeams(async machine=>{
  const [host,guest]=await Promise.all([machine('desktop-'),machine('laptop-')]);
  const machines=[host,guest];
  await Promise.all(machines.map(async(pc,i)=>{
    await pc.send('Emulation.setDeviceMetricsOverride',{width:i?810:1170,height:i?630:842,deviceScaleFactor:1,mobile:false});
    await pc.open();
    await pc.wait('local board',pc.find,'Plan with Director');
    await localOnly(pc);
    assert.equal(await clipboardReads(pc),0,'Startup must not read the clipboard');
  }));
  const [ownerKey,guestKey]=await Promise.all(machines.map(pc=>pc.evaluate(()=>window.fingerprint())));
  assert.notEqual(ownerKey,guestKey,'Each profile needs an independent IndexedDB signing key');
  const store=memoryStore(),inactive=makeHandler({store,ownerKey});
  handle=inactive;
  await host.click('Plan with Director');
  await host.click('Try checkpoint example');
  await host.click('Add 4 assignments');
  await host.tickets(4);
  await guest.tickets(0);
  await host.click('Cloud sync');
  await host.capture('off');
  assert.equal(await host.evaluate(()=>!!document.querySelector('.ct-pc-pair,.ct-pc-roster,.ct-owner-key code')),false);
  await host.click('.ct-advanced > summary');
  await host.click('.ct-owner-key > summary');
  await host.wait('owner identity',key=>document.querySelector('.ct-owner-key code')?.textContent===key,ownerKey);
  await host.click('.ct-owner-key > summary');
  await host.wait('owner identity hidden',()=>!document.querySelector('.ct-owner-key code'));
  await host.click('.ct-advanced > summary');
  await host.click('Start a team');
  assert.equal(await host.evaluate(()=>document.querySelector('.ct-pc-pair button[type=submit]')?.disabled),true);
  await host.input(address,endpoint);
  assert.equal(requests.length,0,'Entering an endpoint alone must leave cloud traffic off');
  await host.click('Create team');
  await host.wait('unpaid workspace',()=>!!document.querySelector('.ct-pc-pair [role="alert"]'));
  await host.capture('unpaid');
  await localOnly(host);
  assert.deepEqual(requests,[['access',402]],'An unpaid workspace may only check its plan');
  await checkUnpaidJoin(guest);
  await checkSavedLinks(guest);
  assert.equal(store.rows.size,0,'An unpaid plan check must not create board or machine records');
  await host.open();
  await localOnly(host);
  await host.tickets(4);
  handle=makeHandler({store,ownerKey,paidThrough:Math.floor(Date.now()/1000)+3600});
  await host.click('Cloud sync');
  await host.click('Start a team');
  await host.input(address,endpoint);
  assert.equal(await host.evaluate(()=>JSON.parse(document.querySelector('.ct-pc-pair pre').textContent).tasks.length),4);
  await host.capture('publish');
  const creating=requests.length;
  await host.click('Create team');
  await ownMachine(host,ownerKey);
  assert.deepEqual(requests.slice(creating,creating+2),[['access',200],['create',200]]);
  assert.equal(board.tasks.length,4);
  await offer(host,'codex');
  await host.click('Copy invite link');
  await host.wait('one-time link copied',()=>window.fixtureClipboard.writes===1&&
    document.querySelector('.ct-pc-invite .ct-invite-copy')?.textContent.includes('Invite link copied'));
  const invitation=await host.evaluate(()=>window.fixtureClipboard.text);
  assert.ok(invitation.startsWith('ultrastudio://join/')&&invitation.includes('/'+board.id+'/')&&
    /^[0-9a-f]{64}$/.test(invitation.split('/').at(-1)),'Expected a single-use Studio link for this board');
  await privateInvite(host,invitation);
  assert.equal(await clipboardReads(host),0,'Hosting must not read the clipboard');
  await guest.capture('join');
  const joining=requests.length;
  await joinFromClipboard(guest,invitation);
  await ownMachine(guest,guestKey);
  assert.deepEqual(requests.slice(joining).filter(([action])=>action!=='pulse'),[['access',200],['join',200]]);
  assert.equal(await guest.evaluate(()=>window.launches.length),0,'Joining should never start a local worker');
  assert.equal(await guest.evaluate(()=>window.teamCalls.includes('enable_team_links')),false,
    'Joining must not change the operating system’s link handling');
  assert.equal(await guest.evaluate(()=>!!document.querySelector('.ct-invite-copy')),false,'Only the owner can invite');
  await privateInvite(guest,invitation);
  // Disconnecting keeps the membership. Reconnect from the same installation
  // using the retained non-secret board coordinates without another invitation.
  await guest.click('Disconnect…');
  await guest.click('Disconnect this device');
  await guest.wait('separate local board',guest.find,'Plan with Director');
  await guest.tickets(0);
  await guest.click('Cloud sync');
  await guest.click('Reconnect');
  await ownMachine(guest,guestKey);
  assert.equal(await clipboardReads(guest),1,'Reconnect must use the previous membership without rereading the clipboard');
  await offer(guest,'claude');
  await host.click(refresh);
  await host.wait('two slots',()=>document.querySelector('.ct-pc-roster')?.innerText.includes('2 free slots'));
  await host.capture('roster');
  await guest.evaluate(()=>document.querySelector('.ct-shell').scrollTop=0);
  await guest.capture('roster');
  // Re-open the project on the original installation and check its IDB key
  // and local board link survived, then offer work to the two machines.
  await host.open();
  await host.tickets(4);
  assert.equal(await host.evaluate(()=>window.fingerprint()),ownerKey);
  await checkClipboardRetry(host);
  await host.click('Distribute ready');
  await host.wait('two offers',()=>document.querySelectorAll('.ct-routes .ct-route-row').length===2);
  await host.capture('routes');
  await host.click('Send to machines');
  await host.wait('routes saved',()=>!document.querySelector('.ct-routes'));
  assert.deepEqual(board.tasks.map(t=>t.stage),['open','open','open','open']);
  const routed=board.tasks.filter(t=>t.target);
  assert.equal(routed.length,2,'Dependent work should wait');
  const tasks=[ownerKey,guestKey].map(key=>routed.find(t=>t.target===key));
  assert.deepEqual(tasks.map(t=>t?.targetProvider),['codex','claude']);
  await host.click('Claim ready');
  await host.wait('one assignment claimed',()=>document.querySelectorAll('.ct-lane[data-stage="claimed"] .ct-ticket').length===1);
  assert.deepEqual(board.tasks.filter(t=>t.stage==='claimed').map(t=>t.id),[tasks[0].id]);
  await guest.click('Assignments');
  await guest.tickets(4);
  await guest.click(refresh);
  await guest.wait('desktop claim',()=>!!document.querySelector('.ct-lane[data-stage="claimed"] .ct-ticket'));
  await guest.click('Claim ready');
  const twoClaims=()=>document.querySelectorAll('.ct-lane[data-stage="claimed"] .ct-ticket').length===2;
  await guest.wait('both claims',twoClaims);
  await host.click(refresh);
  await host.wait('both claims',twoClaims);
  const claimed=board;
  assert.equal(new Set(claimed.tasks.filter(t=>t.stage==='claimed').map(t=>t.owner)).size,2);
  await Promise.all(machines.map((pc,i)=>runLocal(pc,tasks[i])));
  await Promise.all(machines.map(async pc=>{
    await pc.click('Cloud sync');
    await pc.wait('report status published',()=>document.querySelector('.ct-pc-row[data-here="true"]')?.innerText.includes('Report ready'));
  }));
  const ids=new Set(tasks.map(t=>t.id));
  assert.deepEqual(running,ids);
  assert.deepEqual(reported,ids);
  assert.deepEqual(board,claimed,'Worker output must remain local until submitted for review');
  await host.click(refresh);
  await host.wait('two report summaries',()=>[...document.querySelectorAll('.ct-pc-row')].filter(row=>row.innerText.includes('Report ready')).length===2);
  await host.capture('reports');
  // Only the explicitly submitted summary crosses machines. Accepting one
  // handoff cannot start integration while the other dependency is outstanding.
  const summary='Checked the checkpoint indicator on activation and retry.';
  const position=board.tasks.filter(t=>t.stage==='claimed').findIndex(t=>t.id===tasks[1].id)+1;
  await guest.click('Assignments');
  await guest.click('.ct-lane[data-stage="claimed"] .ct-ticket:nth-of-type('+position+')');
  await guest.click('Prepare handoff');
  await guest.input('.ct-detail textarea[maxlength="3000"]',summary);
  await guest.click('Submit for review');
  await guest.wait('guest handoff',()=>!!document.querySelector('.ct-lane[data-stage="review"] .ct-ticket'));
  assert.deepEqual(board.tasks.map(t=>t.result).filter(Boolean),[summary]);
  // The guest handoff can change the height of the live machine rows.
  // Navigate via the fixed tab instead of a moving button below those rows.
  await host.click('Assignments');
  await host.tickets(4);
  await host.click(refresh);
  await host.click('.ct-lane[data-stage="review"] .ct-ticket');
  await host.wait('published summary',text=>document.querySelector('.ct-detail')?.innerText.includes(text),summary);
  await host.capture('handoff');
  await host.click('Accept handoff…');
  await host.click('Confirm acceptance');
  await host.wait('handoff accepted',()=>!!document.querySelector('.ct-lane[data-stage="done"] .ct-ticket'));
  assert.equal(board.tasks.find(t=>t.id===tasks[1].id)?.stage,'done');
  assert.equal(await host.evaluate(()=>document.querySelectorAll('.ct-lane[data-stage="open"] .ct-wait').length),2);
  assert.equal(await host.evaluate(()=>window.launches.length),1);
  await host.click('Cloud sync');
  await host.click('Revoke…');
  await host.click('Confirm revocation');
  await host.wait('revocation',()=>document.querySelectorAll('.ct-pc-row').length===1);
  await guest.open();
  await guest.wait('revoked installation refused',guest.find,'Disconnect and open local board');
  assert.ok(requests.some(([action,status])=>action==='read'&&status===403));
  await guest.click('Disconnect and open local board');
  await guest.wait('independent local board',guest.find,'Plan with Director');
  await guest.tickets(0);
  // A revoked guest cannot regain access by replaying the consumed invitation.
  await joinFromClipboard(guest,invitation);
  await guest.wait('reused invitation rejected',()=>document.querySelector('.ct-join-panel [role="alert"]')?.textContent.includes('fresh link'));
  await privateInvite(guest,invitation);
  assert.ok(requests.some(([action,status])=>action==='join'&&status===403));
  for(const action of ['access','create','join','invite','write','pulse','read','revoke'])
    assert.ok(requests.some(([name,status])=>name===action&&status===200),'Missing successful '+action);
  // Shorten the subscription on the service while the owner's local receipt is still valid.
  // Trigger a heartbeat by changing the offer. Let it finish on the real clock so that
  // virtual time cannot race WebCrypto, the loopback response, or the fetch timeout.
  const first=requests.length;
  handle=inactive;
  await setSlots(host,0);
  await localOnly(host);
  const deadline=await host.evaluate(()=>Date.now()+51000);
  await host.send('Emulation.setVirtualTimePolicy',{policy:'pauseIfNetworkFetchesPending',budget:55000});
  await host.wait('two heartbeat intervals',end=>Date.now()>=end,deadline);
  await localOnly(host);
  assert.deepEqual(requests.slice(first),[['pulse',402]],'Expired billing should stop hosted traffic after the first denial');
  assert.equal(await host.evaluate(()=>!!document.querySelector('.ct-pc-roster')),false);
  assert.equal(await host.evaluate(async()=>localStorage.getItem('ultra-team-'+(await window.projectId())+'-link')),null);
  console.log('Verified local defaults, paid access, private one-click pairing, routing, handoffs, revocation and expiry.');
},{name:'aws-teams',fixture,post});
