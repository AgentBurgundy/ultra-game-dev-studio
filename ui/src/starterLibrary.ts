import catalog from './starterPacks.json' with {type:'json'};
import {searchMotion} from './motionLibraryData.ts';

export const starterPacks=catalog.packs;
export type StarterPack=typeof starterPacks[number];
export type StarterCopy={paths:string[];manifest:string};

export function validStarterIds(value:unknown):value is string[]{
  return Array.isArray(value)&&value.length>0&&value.length<=starterPacks.length&&
    new Set(value).size===value.length&&value.every(id=>starterPacks.some(pack=>pack.id===id));
}

const words=(s:string)=>s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const generic=/^(?:a|an|the|of|and|in|with|for|my|me|can|you|find|show|free|cc0|bundled|starter|packs?|assets?|models?|3d|glb|game|prototype|poc|animations?|motions?|clips?)$/;
const terms=(s:string)=>[...new Set(words(s).filter(t=>!generic.test(t)))];
const aliases=new Map(Object.entries({
  running:'run',walking:'walk',jogging:'jog',fighting:'attack',casting:'cast',carrying:'carry',
  race:'runner',racing:'runner',avatar:'hero',protagonist:'hero',trader:'merchant',wooded:'forest',
}));
const index=starterPacks.map(pack=>({
  pack,tags:words([pack.id,pack.name,pack.skeleton,...pack.tags].join(' ')),clips:words(pack.clips.join(' ')),
}));

// Rank each part of a scene independently. A "forest with slimes" can use
// two packs, even though neither one covers the whole phrase.
export function searchStarters(query:string,limit=starterPacks.length):StarterPack[]{
  const cc0=/\bcc0\b/i.test(query),worldKit=/\bworld[ -]kit\b/i.test(query);
  const keys=terms(query.replace(/\b(?:world[ -]kit|cc0[ -]1\.0)\b/gi,' ')).map(t=>aliases.get(t)??t);
  const omit=new Set(Array.from(query.toLowerCase().matchAll(/\b(?:no|not|without|avoid|skip|exclude)\s+(?:(?:a|an|the|any)\s+)?(\w+)/g),m=>m[1]));
  const animated=/\b(?:animations?|motion|clips?)\b/i.test(query)&&!keys.length;
  return index.filter(({pack})=>(!cc0||pack.license.startsWith('CC0'))&&(!worldKit||pack.base==='world-kit/')).map(({pack,tags,clips})=>{
    const matches=(t:string)=>tags.includes(t)||tags.some(tag=>t===tag+'s');
    const score=[...omit].some(matches)?0:keys.reduce((n,t)=>n+(matches(t)?6:clips.includes(t)?4:
      tags.some(tag=>t.length>=3&&tag.startsWith(t))?2:0),0);
    return {pack,score};
  }).filter(({pack,score})=>keys.length?score>0:!animated||pack.clips.length>0)
    .sort((a,b)=>b.score-a.score).slice(0,Math.max(0,limit)).map(hit=>hit.pack);
}

export function starterEvidence(query:string){
  const keys=terms(query).slice(0,8);
  const hits=searchMotion(keys.join(' '));
  const motions=hits.length?hits:keys.flatMap(t=>searchMotion(t).slice(0,2));
  const byPack=[...new Set(motions.map(m=>m.pack))].slice(0,4);
  return {
    bundled:{packs:searchStarters(query).map(({id,name,source,license,description,skeleton,joints,clips,files})=>
      ({id,name,source,license,description,skeleton,joints:joints.length,clips,files:files.length}))},
    separateMotionSources:byPack.map(pack=>({
      name:pack.name,source:pack.source,author:pack.author,license:pack.license,rig:pack.rig,total:pack.clips.length,
      samples:motions.filter(m=>m.pack===pack).slice(0,5).map(({clip})=>clip),
    })),
    note:'Bundled packs are available offline. Separate motion sources require a download and rig mapping. No project files changed.',
  };
}

const header='Build a first playable prototype using these bundled 3D assets and their matching clips. Keep existing characters and rigs intact.';
export function starterRequest(packIds:string[]){
  if(!validStarterIds(packIds))throw Error('Choose one or more starter packs.');
  return header+'\nStarter packs: '+packIds.join(', ');
}
// Only read the structured picker draft on the current developer turn.
// Chat, filenames and Director prose cannot authorize copying an asset.
export function starterSelection(text:string){
  const [first,line]=text.trim().split(/\r?\n/);
  if(first!==header||!line?.startsWith('Starter packs: '))return;
  const ids=line.slice('Starter packs: '.length).split(',').map(s=>s.trim());
  return validStarterIds(ids)?ids:undefined;
}
export const isStarterRequest=(text:string)=>!!starterSelection(text);

export function starterNames(ids:string[]){
  return starterPacks.filter(pack=>ids.includes(pack.id)).map(pack=>pack.name).join(', ');
}

// Rebuild paths from the same bundled catalog as the installer. A copied
// game's local manifest and model-provided strings are never prompt sources.
export function starterFiles(packIds:string[]):StarterCopy{
  if(!validStarterIds(packIds))throw Error('Unknown or duplicate starter pack. Choose the packs again.');
  const folder='Art/Prototype/';
  const paths=starterPacks.filter(p=>packIds.includes(p.id)).flatMap(p=>p.files.map(f=>folder+f.split('/').pop()));
  return {paths,manifest:folder+[...packIds].sort().join('-')+'.json'};
}

export function starterBrief(packIds:string[]){
  const {manifest}=starterFiles(packIds);
  const selected=starterPacks.filter(p=>packIds.includes(p.id));
  return [
    'Bundled prototype assets. Read '+manifest+' for the complete project-relative GLB paths and clip names. Preserve these sources and existing characters, rigs and bindings.',
    ...selected.map(p=>p.name+' · '+(p.base==='world-kit/'?'World Kit':p.source)+' · '+p.license+' · '+p.description+
      (p.clips.length?' '+p.files.map(f=>f.split('/').pop()).join(' + ')+' · '+p.skeleton+' · '+p.clips.length+' clips including '+p.clips.slice(0,4).join(', ')+'.':' Static scenery.')),
    selected.some(p=>p.clips.length)&&'Use each rig’s own clips. Bind matching clips to live gameplay states. Verify joint targets, transitions, contacts and restart in play.',
    'Use these assets directly in the playable slice. Skip new concept, model, rig and clip production. Verify actual imports and runtime use. Report any missing assets or unsupported moves.',
  ].filter(Boolean).join('\n');
}
