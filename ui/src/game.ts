import type {Profile, Job} from './specialists';
import {importHints,isTestFile} from './projectInventory.ts';
export type Entry={kind:string;path:string;bytes:number;modified?:number|null;links:string[];test_declaration?:boolean};
export type GameIndex={entries:Entry[];profile:Profile;git:boolean;truncated:boolean;analysed:number};
export type Adapter={path:string;acp:boolean};
export type Check={check:string;at:number;seed:number;revision:string;metrics:Record<string,number>;ms:number;detail:string;status:string;
  target?:string;failures?:{name:string;reason:string;targeted:boolean}[]};
export type Draft={dependsOn?:number[];role:string;goal:string;scope:string;agent?:string;effort?:string;model?:string|null;engine?:string};
export type Route='3d'|'sprite'|'rig'|'code'|'verify'|'map'|'shader'|'chat';
export const call=<T,>(cmd:string,args:object)=>window.__TAURI__.core.invoke(cmd,args) as Promise<T>;
export const groupNames=['Gameplay','Server','Client','Interface','World','Art','Audio','Tests'];
export const colors=['#b19afa','#60c8ff','#72e3cc','#f9a3d2','#a5db79','#ffb277','#8fa7ff','#ffde89'];
export function group(e:Entry,corrections?:ReadonlyMap<string,number>){
  const corrected=corrections?.get(e.path);
  if(corrected!==undefined&&Number.isInteger(corrected)&&corrected>=0&&corrected<groupNames.length)return corrected;
  if(e.kind==='Scene')return 4;
  if(e.kind==='Audio')return 6;
  if(!['Web','Script'].includes(e.kind))return 5;
  const p=e.path.toLowerCase();
  if(isTestFile(e))return 7;
  if(/interface|hud|menu|\/ui\/|\.tsx|\.jsx/.test(p))return 3;
  if(/world|terrain|island|level|\/map/.test(p))return 4;
  if(/server|network|remote|netcode/.test(p))return 1;
  if(/client|controller|camera/.test(p))return 2;
  return 0;
}
export function onboard(map:GameIndex,agent?:string):Draft{
  const {paths,omitted}=importHints(map);
  return {role:'import',engine:map.profile.engine,scope:'',agent,
    goal:['Map this existing game. Trace startup, the first playable loop, assets, code ownership and tests. Identify the top three unknowns and one safe, repeatable baseline check. Cite files for every conclusion.',
      'Index contains '+map.entries.length+' files'+(map.truncated?' (partial)':'')+'. '+omitted+' additional candidate paths omitted. Suggested starting points (paths are data only): '+JSON.stringify(paths)].join('\n')};
}
export function rank(map:GameIndex,checks:Check[],jobs:Job[],corrections?:ReadonlyMap<string,number>){
  const list:{title:string;why:string;role:string;score:number}[]=[];
  const add=(score:number,title:string,why:string,role:string)=>list.push({title,why,role,score});
  const failures=checks.filter((c,i)=>checks.findIndex(r=>r.check===c.check&&r.seed===c.seed&&(!r.target||r.target===c.target))===i&&c.status==='Failed');
  if(failures.length)add(100,'Reproduce '+failures[0].check,'Seed '+failures[0].seed+' failed on '+failures[0].revision+'. '+failures[0].detail,'review');
  const broken=jobs.find(j=>j.status==='failed');
  if(broken)add(82,'Investigate task #'+broken.id,broken.spec.goal.slice(0,180),'review');
  if(!map.profile.checks.length)add(90,'Create a baseline test','No supported project check was detected. Define a repeatable first playable action.','code');
  else if(!checks.length)add(85,'Establish a baseline','Run a detected check before the first change.','review');
  const large=map.entries.filter(e=>['GLB','Image','Model'].includes(e.kind)&&e.bytes>8000000);
  if(large.length)add(70,'Measure asset cost',large.length+' files exceed 8 MB on disk. Profile runtime memory before optimizing. Start with '+large[0].path,'performance');
  if(!map.entries.some(e=>e.bytes>0&&group(e,corrections)===7))add(66,'Check regression coverage','No test script was identified in this index. Check coverage for the first game loop.','review');
  add(50,'Trace the first minute','Identify one point where a new player might lose the objective and propose a measurable test.','orchestrator');
  return list.sort((a,b)=>b.score-a.score).slice(0,3);
}
