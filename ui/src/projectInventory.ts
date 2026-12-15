import type {Entry,GameIndex} from './game';

// Classifications are only for navigation and planning. No entry here
// authorizes a launch, marks a build playable, or changes engine selection.
export function isTestFile(e:Entry){
  return !!e.test_declaration||/(?:^|\/)(?:__tests__|tests?|specs?|e2e|automation|benchmarks?)\//i.test(e.path)||
    /(?:^|[\/._-])(?:tests?|spec|smoke|benchmark)(?:[._-]|$)/i.test(e.path)||
    /(?:Tests?|Spec|Benchmark)\.[^.]+$/.test(e.path);
}

export function sourceCandidate(e:Entry){
  return e.bytes>0&&['Scene','Script','Web'].includes(e.kind)&&
    !/(?:^|\/)\.|[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069\\:<>]|^\/|\/\//.test(e.path)&&
    !/(?:^|[\/._ -])(?:StudioInputs|personal|private|users?|auth|tokens?|credentials?|secrets?|private[-_ ]?keys?|passw(?:or)?ds?|api[-_ ]?keys?)(?:[\/._ -]|$)/i.test(e.path)&&
    !/(?:^|\/)(?:node_modules|cache|generated|dist|builds?|backups?|playtests?|captures|reports?|vendor|thirdparty|library|binaries|intermediate)\//i.test(e.path);
}
const support=/(?:^|\/)(?:tools?|scripts\/tools|utilities|docs?|samples?~?|examples?|__fixtures__|fixtures?|__mocks__|editor|vendor|thirdparty|plugins?)\/|\.(?:config\.[a-z]+|d\.ts|build\.cs|target\.cs)$/i;
function launchCandidate(e:Entry){
  if(isTestFile(e)||support.test(e.path))return false;
  if(e.kind==='Web')return /(?:^|\/)(?:index|game|play|main)\.html$/i.test(e.path);
  return e.kind==='Scene'&&/\.(?:unity|rbxlx?|tscn|umap)$/i.test(e.path)||
    e.kind==='Script'&&/\.(?:server|client)\.luau?$/i.test(e.path);
}

export function inventory(index:GameIndex|null,hint?:string){
  let source=false,game=false,target=false,selected='';
  for(const e of index?.entries??[]){
    if(!sourceCandidate(e))continue;
    source=true;
    if(hint&&e.path===hint)selected=hint;
    if(launchCandidate(e)){target=true;game=true;continue}
    if(isTestFile(e)||support.test(e.path))continue;
    if(e.kind==='Scene'&&/^[^/]+\.uproject$/i.test(e.path))game=true;
    if(e.kind==='Script'&&(/(?:^|\/)(?:gameplay|games?|player|characters?|controllers?|levels?|world|combat|physics|gamemode|gamestate)(?:[\/._-]|controller|manager|loop|state|session|movement|pawn)/i.test(e.path)||
      /(?:^|\/)(?:main|init|bootstrap)\.[a-z]+$/i.test(e.path)&&(index?.profile?.engine??'Auto')!=='Auto'))game=true;
  }
  return {source,game:game||!!selected,target,selected};
}

export function importHints(index:GameIndex,limit=1300){
  const files=index.entries.filter(sourceCandidate);
  const incoming=new Map<string,number>();
  for(const file of files)for(const path of file.links??[])incoming.set(path,(incoming.get(path)??0)+1);
  const ranked=files.map(e=>({
    path:e.path,
    priority:isTestFile(e)||support.test(e.path)?0:launchCandidate(e)?
      /(?:^|\/)(?:main|start|boot|entry|index|game)\./i.test(e.path)?4:3:
      /(?:^|\/)(?:main|game|init|bootstrap)\.|\.uproject$/i.test(e.path)?2:1,
    links:(incoming.get(e.path)??0)+(e.links?.length??0),
  })).sort((a,b)=>b.priority-a.priority||b.links-a.links||a.path.length-b.path.length);
  const encoder=new TextEncoder(),paths:string[]=[];
  let left=limit-2;
  for(const {path} of ranked){
    const cost=encoder.encode(JSON.stringify(path)).length+Number(paths.length>0);
    if(cost>left)continue;
    paths.push(path);
    left-=cost;
    if(paths.length===10)break;
  }
  return {paths,omitted:files.length-paths.length};
}
