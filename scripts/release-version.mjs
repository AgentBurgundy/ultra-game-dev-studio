import {readFileSync,writeFileSync,appendFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

// Stamp only the runner's checkout. Never create version-bump commits.
const packageVersion=/(\bname = "ultra-game-dev-studio"\r?\nversion = ")(\d+\.\d+\.\d+)(")/;
const jsonVersion=/^([ \t]+"version":\s*")(\d+\.\d+\.\d+)(")/m;
const manifests=[
  ['src-tauri/Cargo.toml',packageVersion],
  ['src-tauri/Cargo.lock',packageVersion],
  ['src-tauri/tauri.conf.json',jsonVersion],
  ['ui/package.json',jsonVersion],
  ['ui/package-lock.json',jsonVersion, /("packages":\s*\{\s*"":\s*\{[^{}]*?"version":\s*")(\d+\.\d+\.\d+)(")/],
];

export function stamp(root,{version,run}={}){
  const sources=manifests.map(([name,...patterns])=>{
    const path=resolve(root,name);
    return {path,patterns,text:readFileSync(path,'utf8')};
  });
  const current=sources[0].text.match(packageVersion)?.[2];
  if(!current)throw Error('Missing Cargo package version');
  if(run!==undefined){
    if(!/^[1-9]\d*$/.test(String(run)))throw Error('Invalid release run number');
    const [major,minor,patch]=current.split('.').map(Number);
    version=[major,minor,patch+Number(run)].join('.');
  }
  const target=version??current;
  if(!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(target)||target.split('.').some(n=>+n>65535))
    throw Error('Choose a three-part Windows version with components up to 65535.');
  for(const f of sources){
    for(const pattern of f.patterns){
      const match=f.text.match(pattern);
      if(!match||match[2]!==current)throw Error('Inconsistent version in '+f.path);
      f.text=f.text.replace(pattern,(_,prefix,old,suffix)=>prefix+target+suffix);
    }
  }
  if(target!==current)for(const f of sources)writeFileSync(f.path,f.text);
  return target;
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const ci=process.argv[2]==='--ci';
  const version=stamp(fileURLToPath(new URL('..',import.meta.url)),ci?{run:process.env.GITHUB_RUN_NUMBER||''}:{version:process.argv[2]});
  if(ci)appendFileSync(process.env.GITHUB_OUTPUT,'version='+version+'\n');
  console.log(version);
}
