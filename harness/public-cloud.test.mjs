import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {copyFileSync,mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';

const script=fileURLToPath(new URL('../scripts/check-public-cloud.mjs',import.meta.url));
const template='cloud/aws/ultra-teams.json';
const host=id=>id+'.execute-api.us-east-1.amazonaws.com';
function fixture(t){
  const cwd=mkdtempSync(join(tmpdir(),'studio-public-cloud-'));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  const git=(...args)=>execFileSync('git',args,{cwd,encoding:'utf8',stdio:'pipe'});
  git('init','-q');
  copyFileSync(new URL('../.gitignore',import.meta.url),join(cwd,'.gitignore'));
  const save=(file,text)=>{
    mkdirSync(dirname(join(cwd,file)),{recursive:true});
    writeFileSync(join(cwd,file),text);
  };
  const stack={
    Parameters:{OwnerKey:{Type:'String'},PaidThrough:{Type:'String',Default:'0'}},
    Resources:{TeamService:{Properties:{Environment:{Variables:{
      OWNER_KEY:{Ref:'OwnerKey'},PAID_THROUGH:{Ref:'PaidThrough'},
    }}}}},
  };
  const check=(...args)=>{
    save(template,JSON.stringify(stack));
    const {status,stdout,stderr}=spawnSync(process.execPath,[script,...args],{cwd,encoding:'utf8'});
    return {status,output:stdout+stderr};
  };
  return {check,git,save,stack};
}

test('public defaults and isolated fixtures pass, personal downloads stay untracked',t=>{
  const {check,save,git}=fixture(t);
  save('harness/aws-teams.mjs',host('abc1234567'));
  for(const path of ['ultra-teams (1).json','.aws/credentials','cloud/aws/outputs.json',
    'UltraTeam.json','CODEX_HANDOFF.md','spikes/dbcheck.py'])save(path,'local');
  assert.equal(check().status,0);
  assert.deepEqual(git('ls-files','--others','--exclude-standard').trim().split('\n'),
    ['.gitignore',template,'harness/aws-teams.mjs']);
  git('add','--force','.aws/credentials');
  const result=check();
  assert.equal(result.status,1);
  assert.match(result.output,/private file/);
});

test('the deployment template requires unbound ownership and paid hosting off',t=>{
  const {check,stack,save}=fixture(t);
  stack.Parameters.OwnerKey.Default='e'.repeat(64);
  assert.equal(check().status,1);
  save('other-name.json',JSON.stringify(stack));
  delete stack.Parameters.OwnerKey.Default;
  assert.equal(check().status,1);
  save('other-name.json','{}');
  stack.Parameters.PaidThrough.Default='9'.repeat(10);
  assert.equal(check().status,1);
  stack.Parameters.PaidThrough.Default='0';
  stack.Resources.TeamService.Properties.Environment.Variables.PAID_THROUGH='9'.repeat(10);
  assert.equal(check().status,1);
  delete stack.Parameters.PaidThrough;
  assert.equal(check().status,1);
});

test('release builds reject injected endpoints, service tokens and bundled deployment templates',t=>{
  const {check,save}=fixture(t);
  assert.equal(check('--desktop').status,1);
  save('ui/dist/index.html','<main>Studio</main>');
  const asset='ui/dist/assets/chunk.js';
  save(asset,'export const demo=true');
  assert.equal(check('--desktop').status,0);
  for(const text of [host('a'.repeat(10)), 'sk_live_'+'b'.repeat(24),'AWSTemplateFormatVersion']){
    save(asset,text);
    const result=check('--desktop');
    assert.equal(result.status,1);
    assert.ok(!result.output.includes(text));
  }
});

test('deployment, invitation and signing material are blocked without revealing matches',t=>{
  const {check,save}=fixture(t);
  const cases=[
    [host('0'.repeat(10)),'deployment endpoint'],
    [['ultra-team-v1','example.invalid','demo','e'.repeat(64)].join('|'),'team invitation'],
    [['arn','aws','cloudformation','us-east-1','0'.repeat(12),'stack/demo'].join(':'),'AWS account ARN'],
    ['AWS_ACCOUNT_ID='+'0'.repeat(12),'AWS account ID'],
    ['OwnerKey = '+'a'.repeat(64),'machine fingerprint'],
    ['ASIA'+'A'.repeat(16),'AWS key'],
    ['-----BEGIN '+'PRIVATE KEY-----','private key'],
  ];
  for(const [data,label] of cases){
    save('notes.md',data);
    const {status,output}=check();
    assert.equal(status,1);
    assert.ok(output.includes(label),label);
    assert.ok(!output.includes(data));
  }
});

test('an unstaged fix cannot mask private data in the index',t=>{
  const {check,git,save}=fixture(t);
  const file='ui/example.ts';
  const fixtureHost=host('abc1234567');
  save(file,fixtureHost);
  git('add',file);
  save(file,'fixed');
  const {status,output}=check();
  assert.equal(status,1);
  assert.match(output,/index ui\/example\.ts \(AWS deployment endpoint\)/);
  assert.ok(!output.includes(fixtureHost));
  git('add',file);
  assert.equal(check().status,0);
});

test('private links and previous invitations stay out of sources and release bundles in all copied forms',t=>{
  const {check,save,git}=fixture(t);
  save('ui/dist/index.html','<main>Studio</main>');
  const code='f'.repeat(64),board=crypto.randomUUID(),api='a'.repeat(10);
  const link=['ultrastudio:','','join',api,'us-east-1',board,code].join('/');
  const legacy=['ultra-team-v1','https://'+host(api)+'/v1',board,code].join('|');
  save('notes.md',encodeURIComponent(link));
  git('add','notes.md');
  save('notes.md','fixed');
  const staged=check();
  assert.equal(staged.status,1);
  assert.match(staged.output,/index notes\.md \(team invitation\)/);
  assert.ok(!staged.output.includes(code));
  git('add','notes.md');
  for(const value of [link,legacy]){
    for(const text of [value,encodeURIComponent(value),encodeURIComponent(encodeURIComponent(value)),
      value.replaceAll('/','\\/').replaceAll('|','\\u007c')]){
      save('ui/dist/assets/chunk.js',text);
      const {status,output}=check('--desktop');
      assert.equal(status,1);
      assert.match(output,/team invitation/);
      assert.ok(!output.includes(code));
    }
  }
});
