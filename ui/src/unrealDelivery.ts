import type {Entry} from './game';

const paths=(scope:string)=>scope.split(',').map(s=>s.trim().replace(/\\/g,'/').replace(/\/+$/,'').toLowerCase()).filter(Boolean);
const native=/\.(?:cpp|h|uasset)$/i;
const tool=/^Tools\/Unreal\/.+\.py$/i;
const test=/(?:^|\/)(?:tests?|automation)(?:\/|$)|(?:tests?|spec)\.(cpp|h|py)$/i;

// Classify the assigned outputs, never an input GLB mentioned in the brief.
// Artist export folders (including generated Content/Rigs and Animations)
// keep their normal mesh/clip validation unless native outputs are specified.
export function unrealSourceWork(engine:string,role:string,scope:string){
  if(engine!=='Unreal'||!['rigging','animation','technical-art'].includes(role))return false;
  const assigned=paths(scope);
  return assigned.length>0&&assigned.every(p=>/^(source|tools\/unreal|content)(\/|$)/.test(p))&&
    !assigned.some(p=>/\.(glb|gltf|fbx|blend|anim)$/.test(p))&&
    assigned.some(p=>p.startsWith('source/')||p.startsWith('tools/unreal/')||native.test(p));
}

export function unrealOutputs(scope:string,entries:Entry[]){
  const assigned=paths(scope);
  return entries.filter(f=>{
    if(!f.bytes||!native.test(f.path)&&!tool.test(f.path))return false;
    const p=f.path.toLowerCase();
    return assigned.some(a=>p===a||p.startsWith(a+'/'));
  });
}

export function unrealSourceIssue(scope:string,entries:Entry[],since?:number){
  const files=unrealOutputs(scope,entries);
  const assigned=paths(scope);
  for(const path of assigned){
    if((native.test(path)||tool.test(path))&&!files.some(f=>f.path.toLowerCase()===path))
      return 'Missing Unreal delivery · '+path;
  }
  const implementation=files.filter(f=>!test.test(f.path));
  if(assigned.some(p=>p.startsWith('tools/unreal/')&&!test.test(p))&&
     !implementation.some(f=>/^Tools\/Unreal\//i.test(f.path)))
    return 'No implementation found in the assigned Unreal tools folder. Check the import or conversion script.';
  if(assigned.some(p=>p.startsWith('source/')&&!test.test(p))&&
     !implementation.some(f=>/^Source\//i.test(f.path)&&native.test(f.path)))
    return 'No native implementation found in '+scope+'. Check the assigned source paths.';
  if(!implementation.length)return 'No Unreal implementation, asset or import script found in '+scope+'.';
  if(since!==undefined&&!implementation.some(f=>f.modified!=null&&f.modified>=since))
    return 'No revised Unreal implementation found in '+scope+'.';
}

// Prefer actual implementations and import scripts to tests and linked inputs.
export function unrealHandoff(scope:string,entries:Entry[]){
  const files=unrealOutputs(scope,entries).filter(f=>!test.test(f.path)).map(f=>f.path);
  const scripts=files.filter(p=>tool.test(p));
  const source=files.filter(p=>!tool.test(p));
  return [...new Set([...source.slice(0,3),...scripts,...source])];
}
