import {direction,fillDetails,getDetails,parseReply,validDetails} from './design.ts';
import {compileBrief,parsePlan,planObject,roleOf,sliceDetails,type Job,type Spec} from './specialists.ts';
import {blockedReport} from './workflow.ts';
import type {GameIndex} from './game';
import type {Project} from './types';

export function importDetailsSpec(project:Project,game:GameIndex,agent:string,model:string|null):Spec{
  const engine=game.profile.engine;
  const goal='Fill game details · '+project.name;
  const task='Read the game’s design documents, project metadata, entry scene and representative gameplay code as evidence. Summarize the playable experience, the repeated player actions, rewards, controls and visual direction. Distinguish game title from folder name. Report only supported facts. End with the requested details object.';
  return {project_id:project.id,role:'import',agent,model,engine,scope:'',goal,effort:roleOf('import').effort,
    prompt:compileBrief('import',engine,game.profile,direction(getDetails(project.id)),task,'')};
}

export function applyJobDetails(id:number,job:Job){
  if(job.spec.project_id!==id||job.status!=='review'||blockedReport(job))return;
  if(job.spec.role==='import'){
    const fields=parseReply(job.reply).suggestions;
    if(fields&&Object.keys(fields).length)fillDetails(id,fields,job);
  }else if(job.spec.role==='orchestrator'&&parsePlan(job.reply).some(t=>t.role!=='review')){
    const data=planObject(job.reply);
    // A dedicated design object supersedes the more technical slice fields.
    // Legacy plans can still describe the game's style and central moment.
    const slice=sliceDetails(job.reply),saved=getDetails(id);
    const fields=validDetails({pitch:!saved.pitch&&slice.moment,art:!saved.art&&slice.style,...validDetails(data.details)});
    if(Object.keys(fields).length)fillDetails(id,fields,job);
  }
}
