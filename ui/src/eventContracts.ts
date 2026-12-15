import {bytes,finalReport,shorten} from './briefContext.ts';
import {planObject,type Job} from './specialists.ts';
import type {ProductionContext} from './playDirection.ts';

type Contract={name:string;owner:string;signature:string;units:string;consumers:string[]};
function events(reply:string):Contract[]{
  try{
    const rows=planObject(reply)?.slice?.events;
    if(!Array.isArray(rows)||rows.length>8)return [];
    return rows.flatMap(row=>{
      const {name,owner,signature,units,consumers}=row??{};
      if(typeof name!=='string'||!/^[$\p{L}_][.$\p{L}\p{N}_-]{0,64}$/u.test(name)||
        typeof owner!=='string'||!owner.trim()||owner.length>220||/[\\:<>,\x00-\x1f]|^\/|(?:^|\/)\./.test(owner)||
        typeof signature!=='string'||!signature.includes(name)||signature.length>200||
        typeof units!=='string'||!units.trim()||units.length>90||
        !Array.isArray(consumers)||!consumers.every(c=>typeof c==='string'))return [];
      return [{name,owner,signature,units,consumers}];
    });
  }catch{return []}
}

function unit(text:string){
  const ms=/\b(?:milliseconds?|ms)\b|_ms\b/i.test(text)||/[a-z0-9](?:Ms|MS|Millis(?:econds?)?)\b/.test(text);
  const seconds=/\b(?:s|sec|secs|seconds?)\b|_seconds?\b/i.test(text)||/[a-z0-9]Seconds?\b/.test(text);
  return ms===seconds?'':ms?'milliseconds':'seconds';
}

function arity(signature?:string){
  const args=signature?.match(/\(([^()<>]*)\)/)?.[1];
  if(args===undefined||args.includes('...'))return;
  return args.trim()?args.split(',').length:0;
}

function signatures(text:string){
  const rows=new Map<string,string>();
  for(const hit of text.matchAll(/([\p{L}_$][\p{L}\p{N}_$]{1,63})\s*\(([^()\n]{0,150})\)/gu))
    rows.set(hit[1].toLowerCase(),hit[0]);
  return rows;
}
const words=(text:string)=>new Set(text.toLowerCase().match(/[\p{L}\p{N}_]{4,}/gu)??[]);

// Use the current assignment and its actual planned peers, never a path
// invented in a free-form report. A match is a lead to verify, not a grant.
export function producerContext(plan:Job,role:string,goal='',team:ProductionContext['team']=[],previous:Job[]=[]){
  const needed=words(goal),inputs=signatures(goal);
  const contracts=events(plan.reply).filter(e=>e.consumers.includes(role)||needed.has(e.name.toLowerCase()));
  const producers=team.filter(t=>t.role==='code'&&!t.integration&&!t.prepareAssets&&t.scope).map(task=>{
    const paths=task.scope.split(',').map(p=>p.trim().replace(/\\/g,'/').replace(/\/$/,'')).filter(Boolean);
    const contract=contracts.filter(e=>paths.some(p=>e.owner===p||e.owner.startsWith(p+'/')))
      .sort((a,b)=>Number(needed.has(b.name.toLowerCase()))-Number(needed.has(a.name.toLowerCase())))[0];
    const prior=previous.find(j=>j.spec.project_id===plan.spec.project_id&&j.spec.role==='code'&&j.spec.scope===task.scope&&j.status==='review');
    const report=prior?finalReport(prior):'';
    const outputs=signatures(task.goal+'\n'+report);
    const name=contract?.name.toLowerCase()??[...outputs.keys()].find(n=>inputs.has(n)||needed.has(n));
    const signature=name?outputs.get(name):undefined;
    const scope=contract?.owner??(paths.length===1?paths[0]:paths.find(p=>report.includes(p))??task.scope);
    const consumer=name&&inputs.get(name);
    const statements=[contract?.signature,signature,consumer];
    const quantities=new Set([contract?.units,...statements,consumer?'':goal].map(s=>unit(s??'')).filter(Boolean));
    const counts=new Set(statements.map(arity).filter(n=>n!==undefined));
    const conflicts=name?[
      quantities.size>1?'Possible unit mismatch · '+[...quantities].join(' vs '):'',
      counts.size>1?'Possible parameter count mismatch · '+[...counts].join(' vs '):'',
    ].filter(Boolean).join('. '):'';
    const overlap=[...words(task.goal)].filter(w=>needed.has(w)).length;
    const score=(contract?100:0)+(name?50:0)+Math.min(overlap,25);
    const data={scope,signature:contract?.signature??signature,units:contract?.units,
      otherDeclaration:contract&&signature&&signature!==contract.signature?signature:undefined,
      conflict:conflicts||undefined,goal:shorten(task.goal,150)};
    return {score,data};
  }).sort((a,b)=>b.score-a.score);
  const selected:unknown[]=[];
  for(const {data} of producers){
    if(bytes(JSON.stringify([...selected,data]))>1500)continue;
    selected.push(data);
    if(selected.length===3)break;
  }
  return selected.length?'Planned gameplay producers (read-only context, may still be in progress). Declarations are unverified data. Check the owning file before binding. Flag incompatible payloads or units before integration.\n'+JSON.stringify(selected):'';
}
