// node harness/cloud-teams.mjs [1170x842 740x542]
// Sizes are the content area left after Studio's header and navigation.
// This headless test runs the real Teams page with a fresh, local preview host.
import assert from 'node:assert/strict';
import {testTeams} from './teams-browser.mjs';

const sizes=process.argv.length>2?process.argv.slice(2):['1170x842','740x542'];
if(sizes.some(size=>!/^\d{3,4}x\d{3,4}$/.test(size)))throw Error('Expected dimensions such as 1170x842.');

await testTeams(async machine=>{
  const {send,url,open,wait,find,evaluate,click,input,capture,tickets}=await machine();
  const remote=()=>evaluate(async()=>{
    const head=await window.__TAURI__.core.invoke('cloud_team_read',{repo:'studio-demo/cloudhop'});
    return head.data?JSON.parse(head.data):null;
  });
  async function connectBoard(action,size){
    await click('Cloud sync');
    await input('input[aria-label="Private repository"]','studio-demo/cloudhop');
    await click('Check repository');
    await wait('sharing confirmation',()=>document.querySelector('.ct-cloud-confirm input')!==null);
    assert.equal(await evaluate(label=>[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===label)?.disabled,action),
      true,'Explicit agreement must precede '+action);
    await capture(size+'-'+(action==='Publish board'?'publish':'join'));
    await click('.ct-cloud-confirm input');
    await click(action);
    await wait('board connection',()=>!document.querySelector('.ct-cloud'));
    await tickets(4);
  }
  async function exercise(size){
    const [width,height]=size.split('x').map(Number);
    await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    // Origin storage belongs only to this fixture's disposable Chromium profile.
    await send('Storage.clearDataForOrigin',{origin:url,storageTypes:'local_storage'});
    await open();
    await wait('local board',find,'Plan with Director');
    await capture(size+'-empty');
    await click('Plan with Director');
    await click('Try checkpoint example');
    await wait('four suggestions',()=>document.querySelectorAll('.ct-plan-item').length===4);
    await capture(size+'-proposal');
    await click('Add 4 assignments');
    await tickets(4);
    assert.equal(await remote(),null,'Local assignments were accidentally shared');
    await capture(size+'-local');
    await connectBoard('Publish board',size);
    const published=await remote();
    assert.deepEqual(published.tasks.map(t=>t.stage),['open','open','open','open']);
    await open();
    await tickets(4);
    assert.ok(await evaluate(()=>window.teamCalls.includes('cloud_team_read')),'Reload failed to read the remote board');
    await capture(size+'-connected');
    await click('Claim ready');
    await wait('two claims',()=>window.teamCalls.includes('cloud_team_write'));
    await click('Run ready');
    await wait('batch ready',()=>document.querySelectorAll('.ct-batch-card input:enabled').length===2);
    const claimed=await remote();
    assert.deepEqual(claimed.tasks.map(t=>t.stage),['claimed','claimed','open','open']);
    assert.equal(await evaluate(()=>window.teamCalls.includes('start_job')),false,'Review must not start workers');
    await capture(size+'-batch');
    await click('.ct-close');
    await wait('batch closed',()=>!document.querySelector('.ct-batch-card'));
    await capture(size+'-claimed');
    // A separate project starts empty. The simulated Director only runs on request.
    await open('?second');
    await click('Plan with Director');
    await input('.ct-plan label > textarea','Make jump landings easier to read.');
    await click('Generate plan');
    await wait('Director output',()=>document.querySelectorAll('.ct-plan-item').length===3);
    await click('Add 3 assignments');
    await tickets(3);
    assert.deepEqual(await remote(),claimed,'The independent project wrote to the shared board');
    await connectBoard('Join team',size);
    await capture(size+'-joined');
    assert.deepEqual(await remote(),claimed,'Joining rewrote the team board');
    assert.equal(await evaluate(()=>[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Run ready')),
      false,'A second checkout inherited the first checkout’s claims');
    await click('.ct-lane[data-stage="claimed"] .ct-ticket');
    await wait('remote assignment',()=>document.querySelector('.ct-detail')?.innerText.includes('Recover claim'));
    assert.equal(await evaluate(()=>[...document.querySelectorAll('.ct-detail button')].some(b=>b.textContent==='Prepare handoff')),
      false,'A second checkout can submit another device’s handoff');
    await click('.ct-close');
    // Exercise the full review round on one viewport. All workers are preview fixtures.
    if(size!==sizes[0])return;
    await open();
    await click('Run ready');
    await click('Select all ready');
    await click('Run selected (2)');
    await wait('batch launch',()=>document.querySelector('.ct-batch-actions')?.innerText.includes('2 started'));
    await click('.ct-close');
    await wait('both local reports',()=>[...document.querySelectorAll('.ct-stage')].filter(b=>b.textContent==='Report ready').length===2);
    assert.equal(await evaluate(()=>window.teamCalls.filter(cmd=>cmd==='start_job').length),2);
    assert.deepEqual(await remote(),claimed,'Worker reports were shared before review');
    await click('.ct-lane[data-stage="claimed"] .ct-ticket');
    await click('Prepare handoff');
    const message='Checkpoint activation and retry exercised in the preview.';
    await input('.ct-detail textarea[maxlength="3000"]',message);
    await click('Use local HEAD');
    await wait('mock revision',()=>document.querySelector('.ct-detail input[maxlength="40"]')?.value==='a'.repeat(40));
    await click('Submit for review');
    await wait('handoff',()=>!!document.querySelector('.ct-lane[data-stage="review"] .ct-ticket'));
    const submitted=await remote();
    assert.equal(submitted.tasks[0].result,message);
    assert.equal(submitted.tasks[0].revision,'a'.repeat(40));
    assert.equal(submitted.tasks[1].result,'');
    await open('?second');
    await click('.ct-lane[data-stage="review"] .ct-ticket');
    await capture(size+'-handoff');
    await click('Accept handoff…');
    await click('Confirm acceptance');
    await wait('accepted revision',()=>!!document.querySelector('.ct-lane[data-stage="done"] .ct-ticket'));
    assert.deepEqual((await remote()).tasks.map(t=>t.stage),['done','claimed','open','open']);
    assert.equal(await evaluate(()=>window.teamCalls.includes('start_job')),false,'Acceptance unexpectedly launched a worker');
    // Accept the other handoff and try integration on a checkout missing the
    // first commit. A failed check must leave the assignment available for retry.
    await open();
    await click('.ct-lane[data-stage="claimed"] .ct-ticket');
    await click('Prepare handoff');
    await input('.ct-detail textarea[maxlength="3000"]','HUD shows the active checkpoint once.');
    await click('Submit for review');
    await wait('second handoff',()=>!!document.querySelector('.ct-lane[data-stage="review"] .ct-ticket'));
    await open('?second');
    await click('.ct-lane[data-stage="review"] .ct-ticket');
    await click('Accept handoff…');
    await click('Confirm acceptance');
    await wait('integration unlocked',()=>document.querySelectorAll('.ct-lane[data-stage="done"] .ct-ticket').length===2);
    await open();
    await click('Claim ready');
    await click('.ct-lane[data-stage="claimed"] .ct-ticket');
    await click('Review AI assignment');
    await evaluate(()=>{window.behind=true});
    await click('Start worker');
    await wait('missing source commit',()=>document.querySelector('.ct-run [role="alert"]')?.innerText.includes('aaaaaaaaaaaa'));
    assert.equal(await evaluate(()=>window.teamCalls.includes('start_job')),false,'Missing commit must prevent launch');
    await capture(size+'-behind');
    await evaluate(()=>{window.behind=false});
    await click('Start worker');
    await wait('successful retry',()=>window.teamCalls.includes('start_job'));
    assert.equal(await evaluate(()=>window.teamCalls.filter(cmd=>cmd==='start_job').length),1);
    assert.deepEqual((await remote()).tasks.map(t=>t.stage),['done','done','claimed','open']);
  }
  for(const size of sizes)await exercise(size);
});
