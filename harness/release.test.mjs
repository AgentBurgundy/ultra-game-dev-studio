import {test} from 'node:test';
import assert from 'node:assert/strict';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {mkdtempSync,rmSync,mkdirSync,copyFileSync,readFileSync,writeFileSync} from 'node:fs';
import {stamp} from '../scripts/release-version.mjs';

const root=fileURLToPath(new URL('..',import.meta.url));
const manifests=['src-tauri/Cargo.toml','src-tauri/Cargo.lock','src-tauri/tauri.conf.json','ui/package.json','ui/package-lock.json'];
function fixture(t){
  const dir=mkdtempSync(join(tmpdir(),'studio-release-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  for(const path of manifests){
    mkdirSync(dirname(join(dir,path)),{recursive:true});
    copyFileSync(join(root,path),join(dir,path));
  }
  return dir;
}

test('each main run stamps all manifests including the npm root package',t=>{
  const dir=fixture(t);
  assert.equal(stamp(dir),stamp(root));
  stamp(dir,{version:'0.3.0'});
  assert.equal(stamp(dir,{run:12}),'0.3.12');
  assert.equal(stamp(dir),'0.3.12');
  const lock=JSON.parse(readFileSync(join(dir,'ui/package-lock.json'),'utf8'));
  assert.equal(lock.version,'0.3.12');
  assert.equal(lock.packages[''].version,'0.3.12');
  for(const run of ['','1;echo',0,-1,65536])assert.throws(()=>stamp(dir,{run}));
});

test('a broken lock file prevents partial or inconsistent stamps',t=>{
  const dir=fixture(t);
  const path=join(dir,'src-tauri/Cargo.toml');
  const original=readFileSync(path,'utf8');
  writeFileSync(join(dir,'ui/package-lock.json'),'{}');
  assert.throws(()=>stamp(dir,{run:1}),/Inconsistent/);
  assert.equal(readFileSync(path,'utf8'),original);
});

test('release, updater and packaging agree on the stable public download name',()=>{
  for(const file of ['.github/workflows/release.yml','scripts/package-windows.ps1','src-tauri/src/updates.rs']){
    assert.match(readFileSync(join(root,file),'utf8'),/Ultra-Studio-Latest\.exe/);
  }
  const workflow=readFileSync(join(root,'.github/workflows/release.yml'),'utf8');
  assert.match(workflow,/push:\s+branches: \[main\]/);
  assert.match(workflow,/--target "\$GITHUB_SHA"/);
  assert.match(workflow,/needs: checks/);
});

test('pull requests use read-only checks and only upstream main can start a release',()=>{
  const ci=readFileSync(join(root,'.github/workflows/ci.yml'),'utf8');
  assert.match(ci,/^  pull_request:/m);
  assert.match(ci,/^permissions:\s+contents: read/m);
  assert.doesNotMatch(ci,/^\s*pull_request_target:|\bsecrets[.\[:]|:\s*write\b/m);
  for(const step of ci.split(/^\s*- (?:uses|name):/m)){
    if(step.trimStart().startsWith('actions/checkout@'))assert.match(step,/persist-credentials: false/);
  }
  const release=readFileSync(join(root,'.github/workflows/release.yml'),'utf8');
  assert.doesNotMatch(release,/^\s*pull_request(?:_target)?:/m);
  assert.match(release,/if: github\.repository == 'AgentBurgundy\/ultra-game-dev-studio' && github\.ref == 'refs\/heads\/main'/);
  assert.match(release,/publish:\s+needs: checks/);
});

test('external actions in desktop checks and publishing use full commit SHAs',()=>{
  for(const file of ['ci.yml','release.yml']){
    const workflow=readFileSync(join(root,'.github/workflows',file),'utf8');
    const actions=workflow.matchAll(/^\s*(?:- )?uses:\s*([^\s#]+)/gm);
    for(const [,action] of actions){
      if(action.startsWith('./'))continue;
      assert.match(action,/@[a-f0-9]{40}$/,file+' must pin '+action);
    }
  }
});

test('every desktop package has a stable download, updater target and release asset',()=>{
  const files=['README.md','scripts/package-unix.sh','src-tauri/src/updates.rs','.github/workflows/release.yml'];
  for(const name of ['Ultra-Studio-Linux-x64.deb','Ultra-Studio-Linux-x64.tar.gz','Ultra-Studio-macOS-universal.dmg']){
    for(const file of files)assert.ok(readFileSync(join(root,file),'utf8').includes(name),file+' must reference '+name);
  }
  const macScript=readFileSync(join(root,'scripts/package-unix.sh'),'utf8');
  assert.match(macScript,/lipo "\$executable" -verify_arch x86_64 arm64\s*$/m);
  const workflow=readFileSync(join(root,'.github/workflows/ci.yml'),'utf8');
  for(const platform of ['windows','linux','macos'])assert.ok(workflow.includes('platform: '+platform));
  assert.match(workflow,/macos-\d+-intel[\s\S]*?hdiutil attach[\s\S]*?node scripts\/smoke-unix\.mjs/);
});

test('the standalone app and each distribution carry the project MIT license',()=>{
  const read=file=>readFileSync(join(root,file),'utf8');
  const license=read('LICENSE');
  assert.match(license,/^MIT License\r?\n\r?\nCopyright \(c\) 2026 Ultra Game Dev Studio contributors/);
  assert.ok(license.includes('copies or substantial portions of the Software.'));
  assert.match(read('src-tauri/Cargo.toml'),/^license = "MIT"$/m);
  assert.equal(JSON.parse(read('ui/package.json')).license,'MIT');
  assert.equal(JSON.parse(read('ui/package-lock.json')).packages[''].license,'MIT');
  assert.ok(read('ui/src/StudioUpdates.tsx').includes('../../LICENSE?raw'));
  assert.match(read('scripts/package-windows.ps1'),/Compress-Archive .*'LICENSE'/);
  assert.match(read('scripts/release.ps1'),/Copy-Item .*'LICENSE'.*\$stage/);
  const unix=read('scripts/package-unix.sh');
  for(const destination of ['/usr/share/doc/$bin/copyright','/Ultra-Studio/LICENSE','/Resources/LICENSE']){
    assert.ok(unix.split('\n').some(line=>line.includes('LICENSE ')&&line.includes(destination)),destination);
  }
});
