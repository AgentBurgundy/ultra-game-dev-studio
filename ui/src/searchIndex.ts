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

export function results(query:string,project:number|null,projects:Project[],index:GameIndex|null){
  const list:Destination[]=pages(!!project).map(([page,title])=>({page,title,hint:'',category:'Page'}));
  for(const p of projects){
    if(p.id!==project)list.push({page:'director',project:p.id,title:p.name,hint:p.path,category:'Project'});
  }
  const search=query.trim().replace(/\\/g,'/').toLowerCase();
  if(!search)return list.slice(0,32);
  const parts=search.split(/\s+/);
  const normalize=(s:string)=>s.toLowerCase().replace(/\\/g,'/');
  if(project&&index)for(const file of index.entries){
    const path=normalize(file.path+' '+file.kind);
    if(!parts.every(word=>path.includes(word)))continue;
    const slash=file.path.lastIndexOf('/');
    list.push({page:'files',file:file.path,title:file.path.slice(slash+1),hint:file.path.slice(0,slash+1),category:file.kind});
  }
  return list.map(item=>{
    const title=normalize(item.title);
    const target=normalize(item.file||[item.title,item.hint,item.project?'':aliases[item.page]].join(' '));
    const full=target+' '+item.category.toLowerCase();
    const score=title===search||target===search?0:title.startsWith(search)?1:title.includes(search)?2:parts.every(word=>full.includes(word))?3:4;
    return {item,score};
  }).filter(hit=>hit.score<4).sort((a,b)=>a.score-b.score).slice(0,32).map(hit=>hit.item);
}
