import type {Spec} from './specialists';
import {accessDefaults,accessTests} from './playtestMetrics.ts';

export type AccessName=typeof accessTests[number][0];
type StorageReader=Pick<Storage,'getItem'>;
export const accessKey=(projectId:number)=>'access-cases-'+projectId;
export function accessSelection(projectId:number,brief='',storage?:StorageReader):AccessName[]{
  let choices:unknown;
  try{choices=JSON.parse((storage??localStorage).getItem(accessKey(projectId))??'[]')}catch{choices=[]}
  const required=accessDefaults(brief);
  return accessTests.map(([name])=>name).filter(name=>required.includes(name)||Array.isArray(choices)&&choices.includes(name));
}
export function validAccess(value:unknown):value is AccessName[]{
  return Array.isArray(value)&&value.length<=accessTests.length&&value.length===new Set(value).size&&
    value.every(label=>accessTests.some(([name])=>name===label));
}
export function accessPrompt(names?:AccessName[]){
  if(!names?.length)return '';
  return [
    'Test each selected accessibility requirement in this build. Use one line per case, replacing the status with observed, failed or untested. Include the action and actual outcome. Leave subjective suitability to a human reviewer.',
    ...accessTests.filter(([label])=>names.includes(label)).map(([label,check])=>'Access '+label+': observed | '+check)
  ].join('\n');
}

// The assignment editor can also launch a playtester directly, outside the
// Director plan. Never let an observation from the prior run count here.
export function withAccessChecks(spec:Spec,brief='',storage?:StorageReader):Spec{
  if(spec.role!=='review'||spec.qa?.access!==undefined)return spec;
  const access=accessSelection(spec.project_id,brief,storage);
  return access.length?{...spec,qa:{...spec.qa,access},prompt:spec.prompt+'\n\n'+accessPrompt(access)}:spec;
}

type AccessResult={name:AccessName;check:string;status:'observed'|'failed'|'untested';detail:string};
export function accessResults(names:AccessName[]|undefined,lines:string[]):AccessResult[]{
  return accessTests.filter(([name])=>names?.includes(name)).map(([name,check])=>{
    const prefix='Access '+name+':';
    const records=lines.filter(s=>s.toLowerCase().startsWith(prefix.toLowerCase())).map(s=>s.slice(prefix.length).trim());
    const failed=records.find(s=>/^failed\b/i.test(s));
    if(failed)return {name,check,status:'failed',detail:failed.replace(/^failed\s*\|?\s*/i,'')};
    if(records.length>1)return {name,check,status:'untested',detail:'Conflicting or repeated results'};
    const match=records[0]?.match(/^(observed|untested)\s*\|\s*(.+)$/i);
    const detail=match?.[2]?.trim()??'';
    const incomplete=!match||match[1].toLowerCase()!=='observed'||detail===check||detail.length<8||
      /\b(untested|unverified|unknown|not (?:run|checked|available|tested))\b/i.test(detail);
    return {name,check,status:incomplete?'untested':'observed',detail};
  });
}
