import assert from 'node:assert/strict';
import {test} from 'node:test';
import {budgetNotice,coverage,pendingWorkers,projectCoverage,workerBreakdown,workerSummary} from '../ui/src/workerAccounts.ts';
import {activeApprovals,changeApprovals} from '../ui/src/workerPermissions.ts';

test('stop one background game without affecting the selected game, or explicitly stop all',async()=>{
  const calls=[];
  const grants=[{project_id:1,build_id:null},{project_id:2,build_id:30}];
  const invoke=async(method,args)=>{
    calls.push([method,args]);
    if(method==='worker_approval_projects')return grants;
    if(method==='set_worker_auto_approve')return args.enabled;
  };
  const active={projectId:2,buildId:30};
  const before=await activeApprovals(invoke);
  const after=await changeApprovals(before,{action:'disable',projectId:1},active,invoke);
  assert.deepEqual(after,[grants[1]]);
  assert.deepEqual(calls.at(-1),['set_worker_auto_approve',{projectId:1,enabled:false,buildId:undefined}]);
  assert.deepEqual(await changeApprovals(after,{action:'stopAll'},active,invoke),[]);
  assert.deepEqual(calls.at(-1),['stop_worker_approvals',{}]);
});

test('build confirmation cannot silently become a project-wide grant or apply after switching',async()=>{
  const enable={action:'enable',projectId:8,buildId:42};
  const calls=[];
  const invoke=async(method,args)=>{calls.push([method,args]);return args.enabled};
  for(const stale of [{projectId:8},{projectId:8,buildId:43},{projectId:9,buildId:42}]){
    await assert.rejects(changeApprovals([],enable,stale,invoke),/changed/);
  }
  assert.deepEqual(calls,[]);
  assert.deepEqual(await changeApprovals([],enable,{projectId:8,buildId:42},invoke),[{project_id:8,build_id:42}]);
  assert.deepEqual(calls,[['set_worker_auto_approve',{projectId:8,enabled:true,buildId:42}]]);
  await assert.rejects(activeApprovals(async()=>[{project_id:8}]),/verify/);
  await assert.rejects(changeApprovals([],enable,{projectId:8,buildId:42},async()=>false),/confirm/);
});

test('one project choice covers routine requests across builds and cannot silently widen',async()=>{
  const calls=[];
  const invoke=async(method,args)=>{calls.push([method,args]);return method==='enable_worker_routine'||args.enabled};
  const change={action:'routine',projectId:8};
  await assert.rejects(changeApprovals([],change,{projectId:7},invoke),/changed/);
  const grants=await changeApprovals([],change,{projectId:8,buildId:42},invoke);
  assert.deepEqual(grants,[{project_id:8,build_id:null,routine:true}]);
  assert.deepEqual(calls,[['enable_worker_routine',{projectId:8}]]);
  await assert.rejects(changeApprovals([],change,{projectId:8},async method=>{
    assert.equal(method,'enable_worker_routine');
    throw Error('Unsupported command');
  }),/Unsupported/);
  await assert.rejects(changeApprovals(grants,{action:'enable',projectId:8},{projectId:8,buildId:43},invoke),/changed/);
  assert.equal(calls.length,1);
  assert.deepEqual(await activeApprovals(async()=>grants),grants);
  for(const patch of [{routine:'yes'},{build_id:42}]){
    await assert.rejects(activeApprovals(async()=>[{...grants[0],...patch}]),/verify/);
  }
  assert.deepEqual(await changeApprovals(grants,{action:'disable',projectId:8},{projectId:7},invoke),[]);
});

const job=(job_id,fields={})=>({
  job_id,build_id:10,build_slot:0,started:100,ended:110,role:'code',status:'review',
  applied:false,agent:'PRIVATE_AGENT',trial:null,turns:1,unpriced_turns:0,missing_turns:0,cost_usd:1,
  ...fields,
});
const plan=job(10,{build_id:null,build_slot:null,role:'orchestrator'});
const ledger=(attempts,fields={})=>({
  attempts,total_turns:attempts.length,total_cost_usd:attempts.length,missing_turns:0,unpriced_turns:0,...fields,
});

test('project and model coverage distinguish free, partly priced, absent and unpriced turns',()=>{
  assert.equal(coverage({turns:1,cost_usd:0}).estimated_usd,0);
  assert.equal(coverage({turns:0,cost_usd:0}).estimated_usd,null);
  assert.equal(coverage({turns:1,cost_usd:0,missing_turns:1}).estimated_usd,null);
  assert.equal(coverage({turns:1,cost_usd:0,unpriced_turns:1}).estimated_usd,null);
  const mixed=coverage({turns:2,cost_usd:0.5,priced:false,unpriced_turns:1,missing_turns:0});
  assert.deepEqual(mixed,{turns:2,priced_turns:1,estimated_usd:0.5,unpriced_turns:1,missing_turns:0});
  assert.deepEqual(projectCoverage(ledger([],{total_turns:2,total_cost_usd:0.5,unpriced_turns:1})),mixed);
});

test('running work excludes interrupted jobs and reported tasks, budget advice separates blockers',()=>{
  const waiting={ended:null,status:'running',turns:0,cost_usd:0};
  const log=ledger([job(3,waiting),job(4,{...waiting,status:'interrupted'}),job(5,{...waiting,turns:1})]);
  assert.equal(pendingWorkers(log),1);
  assert.equal(budgetNotice(0,200,2,2,true),'');
  assert.equal(budgetNotice(10,7.99,0,0,true),'');
  assert.equal(budgetNotice(10,8,0,0,false),'');
  assert.match(budgetNotice(10,8,0,0,true),/one at a time/);
  assert.match(budgetNotice(10,10,0,0,true),/raise the limit/);
  assert.match(budgetNotice(10,1,1,0,true),/unknown model prices/);
  assert.match(budgetNotice(10,1,0,1,true),/missing reports/);
});

test('retry costs roll up to their accepted assignment and reconcile with unrelated usage',()=>{
  const source=ledger([job(13,{cost_usd:3,accepted:true}),job(12,{cost_usd:0,missing_turns:1}),job(11),plan],
    {total_turns:6,total_cost_usd:5.5,unpriced_turns:1,missing_turns:1});
  const summary=workerSummary(source,7,()=>null);
  const change=summary.changes[0];
  assert.equal(change.accepted_job_id,13);
  assert.equal(change.estimated_usd,4);
  assert.equal(change.completed_seconds,30);
  assert.equal(change.missing_turns,1);
  assert.deepEqual(change.attempts.map(a=>a.attempt),[1,2,3]);
  assert.deepEqual(change.attempts.map(a=>a.result),['Rejected or replaced','Rejected or replaced','Accepted in build']);
  assert.equal(change.attempts[1].estimated_usd,null);
  assert.equal(summary.other_usage.estimated_usd,0.5);
  assert.equal(summary.other_usage.unpriced_turns,1);
  const sum=summary.changes.reduce((total,row)=>total+(row.estimated_usd??0),summary.other_usage.estimated_usd);
  assert.equal(sum,summary.reported.estimated_usd);
  for(const filter of ['accepted','retries','role/'+change.role]){
    const selected=workerBreakdown(summary,filter);
    assert.equal(selected.attempts,3);
    assert.equal(selected.estimated_usd,4);
    assert.equal(selected.seconds,30);
    assert.equal(selected.missing_turns,1);
  }
  assert.equal(workerBreakdown(summary,'build/10').estimated_usd,5);
  assert.equal(workerBreakdown(summary,'trials').estimated_usd,null);
  assert.doesNotMatch(JSON.stringify(summary),/PRIVATE/);
});

test('missing or unrelated plan state cannot imply acceptance, and trial exports redact names and paths',()=>{
  const trial='PRIVATE_TRIAL_ID-A';
  const source=ledger([plan,job(11),job(12,{build_id:null,build_slot:null,role:'PRIVATE_ROLE',trial})]);
  const read=key=>JSON.stringify(key==='trials-7'?
    [{project:7,id:trial,A:{job:12,imported:'C:/PRIVATE_PROJECT/file.glb'}}]:
    {id:10,project:8,complete:true,links:{0:11}});
  const {changes}=workerSummary(source,7,read);
  assert.equal(changes[0].accepted_job_id,12);
  assert.equal(changes[0].trial,'Trial 1 · A');
  assert.equal(changes[0].role,'Worker');
  assert.equal(changes[1].accepted_job_id,null);
  assert.doesNotMatch(JSON.stringify(changes),/PRIVATE/);
  const broken=workerSummary(source,7,()=>'{bad json');
  assert.ok(broken.changes.every(c=>c.accepted_job_id===null));
});

test('native checkpoints survive lost browser state and override stale accepted links',()=>{
  const source=ledger([plan,job(11,{accepted:false}),job(12,{build_slot:1,accepted:true})]);
  const {changes}=workerSummary(source,7,()=>JSON.stringify({project:7,id:10,complete:true,links:{0:11}}));
  assert.equal(changes[0].accepted_job_id,12);
  assert.equal(changes[1].accepted_job_id,null);
  assert.equal(changes[1].attempts[0].result,'Rejected or replaced');
});
