import type {GameIndex} from './game';
import type {Project} from './types';
import type {PreviewTab} from './previews';

export type Screen=PreviewTab|'director'|'deck'|'map'|'verify'|'pieces'|'lab'|'post'|'shader';
export const screens:[Screen,string][]=[
  ['director','Director'],['pieces','Game pieces'],['lab','Test lab'],['deck','Command deck'],['map','Game map'],['verify','Playtests'],
  ['chat','Direct chat'],['prompts','Prompt library'],['files','Project files'],
  ['3d','3D models'],['rig','Rig & animation'],['sprite','Sprite sheets'],['shader','Shader lab'],['post','Post-processing'],['code','Code']
];
export const pages=(project:boolean)=>screens.filter(([id])=>project?!['3d','sprite'].includes(id):id!=='files');
export type Destination={page:Screen;title:string;hint:string;category:string;file?:string;project?:number};
const aliases:Partial<Record<Screen,string>>={
  director:'game details team models planning',deck:'agents tasks approvals queue',
  lab:'compare benchmark test suite side by side generation models rigging animations concept art',
  pieces:'effects components workshop features library vfx individual parts',post:'postprocessing post processing studio grade color grading bloom vignette effects',
  shader:'glsl material vertex fragment effects',
  verify:'QA checks tests',files:'assets artwork references shaders sprites models',
  code:'scripts source',rig:'free animations library motion clips download CC0'
};

export type FindScope='all'|'pages'|'projects'|'files';
export function hitKey(hit:Destination,project:number|null){
  if(hit.file)return 'file:'+project+':'+hit.file;
  return hit.project?'project:'+hit.project:'page:'+hit.page;
}

const normalize=(s:string)=>s.replace(/\\/g,'/').toLowerCase();
const compact=(s:string)=>s.replace(/[\s_.-]+/g,'');
const initials=(name:string)=>name.replace(/([a-z0-9])([A-Z])/g,'$1 $2').split(/[\s_.-]+/).map(part=>part[0]).join('').toLowerCase();

export function findDestinations(query:string,project:number|null,projects:Project[],index:GameIndex|null,
  scope:FindScope='all',recent:readonly string[]=[]){
  const search=normalize(query.trim()).replace(/^\.\//,'');
  const root=projects.find(p=>p.id===project)?.path;
  const prefix=root&&normalize(root).replace(/\/?$/,'/');
  // A pasted absolute path can only resolve to a file in the current index.
  const fromRoot=prefix&&search.startsWith(prefix);
  const relative=fromRoot?search.slice(prefix.length):search;
  const terms=relative.split(/\s+/);
  const joined=compact(relative);
  const acronym=/^[a-z]{2,8}$/.test(relative);
  const matches:{hit:Destination;score:number}[]=[];
  function add(hit:Destination){
    if(!search){
      const rank=recent.indexOf(hitKey(hit,project));
      if(rank===-1&&hit.file&&scope==='all')return;
      matches.push({hit,score:rank===-1?recent.length:rank});
      return;
    }
    const title=normalize(hit.title);
    if(fromRoot&&!hit.file)return;
    const target=hit.file?normalize(hit.file):normalize([title,hit.hint,hit.project?'':aliases[hit.page]].join(' '));
    const text=target+' '+hit.category.toLowerCase();
    const stem=hit.file?hit.title.replace(/\.[^.]+$/,''):hit.title;
    let score:number;
    if(title===relative||target===relative||hit.project&&normalize(hit.hint)===search)score=0;
    else if(stem.toLowerCase()===relative)score=1;
    else if(title.startsWith(relative))score=2;
    else if(title.includes(relative)||joined&&compact(title).includes(joined))score=3;
    else if(acronym&&initials(stem)===relative)score=4;
    else if(terms.every(t=>text.includes(t)))score=5;
    else if(joined&&compact(target).includes(joined))score=6;
    else return;
    matches.push({hit,score});
  }
  if(scope==='all'||scope==='pages'){
    for(const [page,title] of pages(!!project))add({page,title,hint:'',category:'Page'});
  }
  if(scope==='all'||scope==='projects'){
    for(const p of projects)if(p.id!==project)add({page:'director',project:p.id,title:p.name,hint:p.path,category:'Project'});
  }
  if(project&&index&&(scope==='files'||scope==='all'&&(search||recent.length))){
    for(const file of index.entries){
      const slash=file.path.lastIndexOf('/');
      add({page:'files',file:file.path,title:file.path.slice(slash+1),hint:file.path.slice(0,slash+1),category:file.kind});
    }
  }
  matches.sort((a,b)=>a.score-b.score);
  return {hits:matches.slice(0,32).map(m=>m.hit),total:matches.length};
}

export function results(query:string,project:number|null,projects:Project[],index:GameIndex|null){
  return findDestinations(query,project,projects,index).hits;
}
