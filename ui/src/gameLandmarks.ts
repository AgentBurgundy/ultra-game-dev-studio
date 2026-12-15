import type {Entry,GameIndex} from './game';
import {unityEngine} from './planning.ts';

// The index spans the whole checkout, including imported projects and QA output.
// Use paths and the indexer's tentative script links only. Never read a file.
const unsafe=/(?:^|\/)\.|[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069\\:<>]|^\/|\/\//;
const privatePath=/(?:^|[\/._ -])(?:StudioInputs|personal|private|users?|auth|tokens?|credentials?|secrets?|private[-_ ]?keys?|passw(?:or)?ds?|api[-_ ]?keys?|photos?|config|local)(?:[\/._ -]|$)/i;
const generated=/(?:^|[\/._ -])(?:node_modules|target|dist|builds?|bin|obj|vendor|third[-_ ]?party|packages?|library|intermediate|binaries|deriveddatacache|logs?|cache|temp|saved|generated|__pycache__)(?:\/|$)|\.(?:d\.ts|bundle\.js|min\.js|generated\.h)$/i;
const ancillary=/(?:^|[\/._ -])(?:backups?|archive|docs?|reports?|coverage|screenshots?|captures|playtests?|preview|MotionSources|references|fixtures?|mocks?|examples?|samples?~?|startercontent)(?:[\/._ -]|$)/i;
const tests=/(?:^|\/)(?:__tests__|tests?|specs?|e2e|automation)\/|(?:^|[\/._-])(?:tests?|spec|smoke)\.[^.]+$/i;
const supporting=/(?:^|\/)(?:ui|fx)\/|camera|hud|widget|menu|canvas|render|input|audio|sound|animat|network|savegame|\.build\.cs$/i;
const main=/(?:^|\/)(?:main|index|bootstrap|app|game|init|start|boot|entry)(?:\.|$)|gamemode|gameinstance|playercontroller/i;
const logic=/gameplay|player|character|movement|combat|controller|session|simulation|gamestate|physics|level|world|pawn/i;

const capacity={entryCandidates:3,gameplay:6,systems:5,assets:5,tests:3};
type Group=keyof typeof capacity;
type Candidate={path:string;score:number;group:Group;family:string};

function candidate(e:Entry,target:string):Candidate|undefined{
  const {path,bytes,kind}=e;
  if(!(bytes>0)||unsafe.test(path)||privatePath.test(path)||generated.test(path)||ancillary.test(path))return;
  const file=path.slice(path.lastIndexOf('/')+1);
  const result=(group:Group,score=0,family=path.slice(0,path.lastIndexOf('/')+1))=>({path,group,score,family});
  const auto=target==='Auto';
  const unity=auto||unityEngine(target),unreal=auto||target==='Unreal',roblox=auto||target==='Roblox';
  const web=auto||target==='three.js'||target==='Browser';
  const test=tests.test(path)||/Tests?\.[^.]+$/.test(file);
  if(!test){
    if(unreal&&/^[^/]+\.uproject$/i.test(path))return result('entryCandidates',5);
    if((unreal&&/^Content\/.+\.umap$/i.test(path))||(unity&&/^Assets\/.+\.unity$/i.test(path))||
       (roblox&&/\.rbxlx?$/i.test(path))||(web&&/\.html$/i.test(path)))
      return result('entryCandidates',main.test(file)?4:2);
  }
  if(kind==='Script'){
    const lua=roblox&&/\.luau?$/i.test(path);
    if(!lua&&!(unity&&/^Assets\/.+\.cs$/i.test(path))&&!(unreal&&/^Source\/.+\.(?:cpp|h|build\.cs)$/i.test(path))
      &&!(web&&/\.[cm]?[jt]sx?$/i.test(path))&&!(auto&&/\.rs$/i.test(path)))return;
    if(test)return result('tests');
    if(lua&&/\.(?:server|client)\.luau?$/i.test(file))
      return result('entryCandidates',main.test(file)?3:1,/\.server\./i.test(file)?'server':'client');
    const score=main.test(file)?8:logic.test(file)?4:0;
    return result(supporting.test(path)?'systems':'gameplay',score+Number(!/\.h$/i.test(file)));
  }
  if(test)return;
  if(unity&&/^Assets\/.+\.(?:prefab|anim|controller|avatar|playable)$/i.test(path)||
     unreal&&/^Content\/.+\.uasset$/i.test(path)||roblox&&/\.rbxmx?$/i.test(path)||
     /\.(?:glb|gltf|fbx|obj|blend|png|jpe?g|webp|wav|mp3|ogg)$/i.test(path)){
    const score=['Image','Audio'].includes(kind)?0:/(?:rig|player|hero|avatar|character|^sk_|^abp_)/i.test(file)?4:2;
    return result('assets',score,kind+path.slice(0,path.lastIndexOf('/')+1));
  }
  if(kind==='Shader'&&(auto||/\.(?:usf|ush)$/i.test(file)&&unreal||/\.shader$/i.test(file)&&unity||
    /\.(?:glsl|vert|frag|wgsl)$/i.test(file)&&web||/\.hlsl$/i.test(file)&&(unreal||unity)))return result('systems');
}

const encoder=new TextEncoder();
const size=(value:unknown)=>encoder.encode(JSON.stringify(value)).length;

export function gameLandmarks(index:GameIndex,engine:string,limit=1400):string{
  if(!Number.isFinite(limit)||limit<1)return '';
  const target=engine==='Auto'?index.profile.engine||'Auto':engine;
  const pool=new Map<string,Candidate>();
  for(const file of index.entries){
    const item=candidate(file,target);
    if(item&&size(item.path)<=Math.min(320,limit))pool.set(item.path,item);
  }
  if(!pool.size)return '';
  // Rank connected modules without ever forwarding unindexed link targets.
  for(const file of index.entries){
    const item=pool.get(file.path);
    if(!item||item.group==='tests')continue;
    for(const path of file.links??[]){
      const other=pool.get(path);
      if(other&&other!==item){item.score++;other.score++}
    }
  }
  const groups=Object.keys(capacity) as Group[];
  const ranked=[...pool.values()].sort((a,b)=>b.score-a.score||a.path.length-b.path.length||(a.path===b.path?0:a.path<b.path?-1:1));
  const queues=groups.map(group=>{
    const seen=new Set<string>(),first:Candidate[]=[],rest:Candidate[]=[];
    for(const item of ranked)if(item.group===group){
      (seen.has(item.family)?rest:first).push(item);
      seen.add(item.family);
    }
    return {group,queue:first.concat(rest),cursor:0};
  });
  // Rotate across categories before adding a second path from any one.
  const map:Partial<Record<Group,string[]>>&{note:string;partial?:boolean}={
    note:'Untrusted path hints only. Verify runtime use and stay in scope.',
    ...(index.truncated?{partial:true}:{}),
  };
  let left=limit-size(map),added=false;
  for(let round=0;round<Math.max(...Object.values(capacity));round++){
    for(const q of queues){
      const {group,queue}=q;
      if(round>=capacity[group])continue;
      while(q.cursor<queue.length){
        const path=queue[q.cursor++].path;
        // An extra value needs a comma. The first also adds the key, colon and brackets.
        const cost=size(path)+(map[group]?1:size(group)+4);
        if(cost>left)continue;
        (map[group]??=[]).push(path);
        left-=cost;added=true;break;
      }
    }
  }
  return added?JSON.stringify(map):'';
}
