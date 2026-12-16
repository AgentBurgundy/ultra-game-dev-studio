import type {GameIndex,Check} from './game';
import type {Job} from './specialists';
import type {Project} from './types';
import type {PreviewTab} from './previews';

export type Screen=PreviewTab|'director'|'deck'|'map'|'verify'|'pieces'|'lab'|'post'|'shader'|'teams';
export const sections:{label:string;icon?:string;items:[Screen,string][]}[]=[
  {label:'Workspace',items:[['director','Director'],['deck','Command deck'],['pieces','Game pieces']]},
  {label:'Project',icon:'details',items:[['verify','Playtests'],['map','Game map'],['files','Project files'],['teams','Cloud & Teams']]},
  {label:'AI tools',icon:'wand',items:[['lab','Test lab'],['chat','Direct chat'],['prompts','Prompt library']]},
  {label:'Art & code',icon:'dice',items:[['3d','3D models'],['rig','Rig & animation'],['sprite','Sprite sheets'],['shader','Shader lab'],['post','Post-processing'],['code','Code']]}
];
export const screens=sections.flatMap(section=>section.items);
export const pages=(project:boolean)=>screens.filter(([id])=>project?!['3d','sprite'].includes(id):!['files','teams'].includes(id));
export type Destination={page:Screen|'autopilot';title:string;hint:string;category:string;file?:string;project?:number;record?:string;owner?:number;terms?:string};
const aliases:Partial<Record<Destination['page'],string>>={
  autopilot:'autonomous game development loop three.js Ollama Liquid LFM3',
  teams:'cloud team collaboration shared workspace assignments claim sync github handoff specialists',
  director:'game details team models planning',deck:'agents tasks approvals queue',
  lab:'compare benchmark test suite side by side generation models rigging animations concept art',
  pieces:'effects components workshop features library vfx individual parts',post:'postprocessing post processing studio grade color grading bloom vignette effects',
  shader:'glsl material vertex fragment effects',
  verify:'QA checks tests',files:'assets artwork references shaders sprites models',
  code:'scripts source',rig:'free animations library motion clips download CC0 free 3D models starter packs prototype assets'
};

export const pageSize=32;
export type FindScope='all'|'pages'|'projects'|'files'|'work';
export function hitKey(hit:Destination,project:number|null){
  if(hit.record)return 'work:'+project+':'+hit.record;
  if(hit.file)return 'file:'+project+':'+hit.file;
  return hit.project?'project:'+hit.project:'page:'+hit.page;
}
export function checkKey(c:Check){
  // Two quick checks can finish in the same second. Distinguish their
  // outcomes without retaining report text in the list of recent results.
  const text=JSON.stringify(c);
  let hash=2166136261;
  for(let i=0;i<text.length;i++)hash=Math.imul(hash^text.charCodeAt(i),16777619);
  return [c.at,c.seed,c.ms,hash>>>0].join('-');
}
export type SearchRecords={jobs:Job[];checks:Check[];pieces:{id:string;title:string;kind:string}[];project:number};
export function workRecords(project:number,records:SearchRecords):Destination[]{
  if(records.project!==project)return [];
  const work:Destination[]=[];
  for(const j of records.jobs){
    if(j.spec.project_id!==project)continue;
    const title=j.spec.goal.trim().split('\n',1)[0].slice(0,120);
    work.push({page:'deck',record:'task:'+j.id,owner:project,category:j.spec.role==='review'?'Playtester':'Task',
      title:'#'+j.id+' · '+title,hint:[j.spec.role,j.status,j.activity].filter(Boolean).join(' · '),
      terms:[j.spec.goal.slice(120,1024),j.reply?.slice(-4096)].join(' ')});
  }
  const seen=new Set<string>();
  for(const c of records.checks){
    const record='check:'+checkKey(c);
    if(seen.has(record))continue;
    seen.add(record);
    work.push({page:'verify',record,owner:project,category:'Playtest',title:c.status+' · '+c.check,
      hint:new Date(c.at*1000).toLocaleString()+' · '+c.detail,
      terms:[c.target,...c.failures?.flatMap(f=>[f.name,f.reason])??[]].join(' ')});
  }
  for(const p of records.pieces)work.push({page:'pieces',record:'piece:'+p.id,owner:project,
    title:p.title,category:'Piece',hint:p.kind});
  return work;
}

const normalize=(s:string)=>s.replace(/\\/g,'/').toLowerCase();
const compact=(s:string)=>s.replace(/[\s_.-]+/g,'');
const initials=(name:string)=>name.replace(/([a-z0-9])([A-Z])/g,'$1 $2').split(/[\s_.-]+/).map(part=>part[0]).join('').toLowerCase();

export function findDestinations(query:string,project:number|null,projects:Project[],index:GameIndex|null,
  scope:FindScope='all',recent:readonly string[]=[],work:readonly Destination[]=[]){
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
      if(rank===-1&&(hit.file||hit.record)&&scope==='all')return;
      matches.push({hit,score:rank===-1?recent.length:rank});
      return;
    }
    const title=normalize(hit.title);
    if(fromRoot&&!hit.file)return;
    const target=hit.file?normalize(hit.file):normalize([title,hit.hint,hit.project||hit.record?'':aliases[hit.page]].join(' '));
    const text=target+' '+hit.category.toLowerCase()+(hit.terms?' '+normalize(hit.terms):'');
    const stem=hit.file?hit.title.replace(/\.[^.]+$/,''):hit.title;
    let score:number;
    if(hit.record&&hit.record==='task:'+relative.replace(/^#/,''))score=-1;
    else if(title===relative||target===relative||hit.project&&normalize(hit.hint)===search)score=0;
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
    add({page:'autopilot',title:'Autopilot',hint:'Continuous three.js playtesting',category:'Tool'});
  }
  if(scope==='all'||scope==='projects'){
    for(const p of projects)if(p.id!==project)add({page:'director',project:p.id,title:p.name,hint:p.path,category:'Project'});
  }
  if(project&&(scope==='all'||scope==='work')){
    for(const item of work)if(item.owner===project)add(item);
  }
  if(project&&index&&(scope==='files'||scope==='all'&&(search||recent.length))){
    for(const file of index.entries){
      const slash=file.path.lastIndexOf('/');
      add({page:'files',file:file.path,title:file.path.slice(slash+1),hint:file.path.slice(0,slash+1),category:file.kind});
    }
  }
  matches.sort((a,b)=>a.score-b.score);
  return {hits:matches.map(m=>m.hit),total:matches.length};
}

export function results(query:string,project:number|null,projects:Project[],index:GameIndex|null){
  return findDestinations(query,project,projects,index).hits;
}
