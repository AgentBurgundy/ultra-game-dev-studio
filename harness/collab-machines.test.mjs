import {test} from 'node:test';
import assert from 'node:assert/strict';
import {addItems,blocked,claim,newSpace,parseSpace,snapshot} from '../ui/src/collab/board.ts';
import {checkpointExample} from '../ui/src/collab/planner.ts';
import {applyRoutes,canTake,clearRoute,distribute,formatInvite,online,parseInvite,slots} from '../ui/src/collab/machinePolicy.ts';

const now=200000;
function sample(){
  const space=newSpace('Dock','Unreal');
  addItems(space,checkpointExample(space,null));
  const machines=['desktop','laptop'].map((name,i)=>({
    name,login:'pc-'+name,key:(i?'b':'a').repeat(64),owner:!i,seen:now,
    capacity:1,providers:[i?'p2':'p1'],running:[],reports:[],
  }));
  return {space,machines};
}
test('distribution spreads ready work over named machines and preserves the correct destination through reload',()=>{
  const {space,machines}=sample();
  const routes=distribute(space,machines,now);
  assert.equal(routes.length,2);
  assert.equal(space.tasks[0].target,undefined);
  applyRoutes(space,machines,routes,now);
  const s=parseSpace(snapshot(space));
  const t=s.tasks[1],device=crypto.randomUUID();
  assert.equal(t.targetProvider,'p2');
  assert.equal(canTake(machines[0],t),false);
  assert.equal(canTake(machines[1],t),true);
  assert.equal(canTake({...machines[1],capacity:0},t),false);
  assert.equal(canTake({...machines[1],providers:['other']},t),false);
  assert.throws(()=>claim(s,t,machines[0].login,device,machines[0].key));
  assert.throws(()=>claim(s,t,machines[1].login,device));
  assert.equal(slots(s,machines[1],now),0);
  claim(s,t,machines[1].login,device,machines[1].key);
  assert.throws(()=>clearRoute(t));
  assert.equal(slots(s,{...machines[1],reports:[t.id]},now),1);
  assert.ok(blocked(s,s.tasks[2]));
});
test('routing rejects stale slots, duplicate recipients beyond capacity and unavailable providers atomically',()=>{
  const {space,machines}=sample();
  const routes=distribute(space,machines,now);
  const first=routes[0];
  assert.throws(()=>applyRoutes(space,machines,[first,{...first,id:routes[1].id}],now));
  assert.throws(()=>applyRoutes(space,machines,[first,{...routes[1],provider:'unknown'}],now));
  assert.throws(()=>applyRoutes(space,machines,routes,now+90000));
  assert.equal(online(machines[0],now+90000),false);
  assert.ok(space.tasks.every(t=>!t.target));
  machines[1].capacity=0;
  assert.deepEqual(distribute(space,machines,now).map(r=>r.provider),['p1','']);
});
test('routing avoids overlapping work and a removed machine can be cleared and rerouted',()=>{
  const {space,machines}=sample();
  const [a,b]=space.tasks;
  b.scope=a.scope.toUpperCase()+'/Subfolder';
  const routes=distribute(space,machines,now);
  assert.equal(routes.length,1);
  applyRoutes(space,machines,routes,now);
  assert.match(blocked(space,b),/Shared files/);
  clearRoute(a);
  assert.equal(blocked(space,b),'');
  assert.equal(distribute(space,[machines[1]],now)[0].key,machines[1].key);
});
const endpoint='https://abcdef1234.execute-api.eu-west-1.amazonaws.com/v1',code='c'.repeat(64);
const board=['a'.repeat(8),'abcd','4000','8000','b'.repeat(12)].join('-');
const link=['ultrastudio:','','join','abcdef1234','eu-west-1',board,code].join('/');
const legacy=['ultra-team-v1',endpoint,board,code].join('|');
test('single-use links round trip through canonical endpoints and accept previous invitations',()=>{
  assert.equal(formatInvite(endpoint+'/',board,code),link);
  for(const value of [link,legacy,'\n'+legacy+' '])assert.deepEqual(parseInvite(value),{endpoint,board,code});
  assert.throws(()=>parseInvite(legacy.replace(endpoint,'https://example.com/v1')));
  assert.throws(()=>parseInvite(legacy.slice(0,-1)));
  assert.throws(()=>parseInvite(legacy+'|extra'));
  assert.throws(()=>parseInvite(legacy+'|'));
  assert.throws(()=>formatInvite('https://example.com/v1',board,code));
  assert.throws(()=>formatInvite(endpoint,board.toUpperCase(),code));
  assert.throws(()=>formatInvite(endpoint,board,code.toUpperCase()));
});
test('links reject noncanonical spellings, redirects, extra fields and truncated secrets without echoing the code',()=>{
  for(const value of [
    link+'/',link+'?next=example.com',link+'#fragment',link+' ',link.slice(0,-1),link+code,
    link.replace('ultrastudio:','https:'),link.replace('join','JOIN'),link.replace('join','host/../join'),
    link.replace('join','join@example.com'),link.replace('/','\\'),link.replace('/','%2f'),
    link.replace('abcdef1234','abcdef123'),link.replace('abcdef1234','ABCDEf1234'),
    link.replace('eu-west-1','eu-west-0'),link.replace('eu-west-1','eu-west-1.example.com'),
    link.replace(board,board.toUpperCase()),link.replace(board,'broken'),link.replace(code,code.toUpperCase()),
    encodeURIComponent(link),
  ])assert.throws(()=>parseInvite(value),error=>!error.message.includes(code));
});
test('links and previous invitations cannot leak through board snapshots even when escaped',()=>{
  const {space}=sample();
  for(const value of [link,legacy]){
    for(const text of [value,encodeURIComponent(value),encodeURIComponent(encodeURIComponent(value)),
      value.replaceAll('/','\\/').replaceAll('|','\\u007c')]){
      space.tasks[0].goal='Please join '+text;
      assert.throws(()=>snapshot(space),error=>/invitation/.test(error.message)&&!error.message.includes(code));
    }
  }
});
