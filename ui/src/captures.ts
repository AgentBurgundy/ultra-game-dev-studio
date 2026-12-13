import type {Entry,GameIndex} from './game';

export type Gallery={task:number;plan:number};
export const captured=(f:Entry)=>f.kind==='Image'&&/(?:^|\/)(?:playtests?\/captures|screenshots?)\//i.test(f.path);
export function frameGroup(f:Entry){
  const m=f.path.match(/(?:^|\/)playtests?\/captures\/(task|plan)-(\d+)\//i);
  return m?(m[1].toLowerCase()==='task'?'Task #':'Plan #')+m[2]:'Other screenshots';
}
export function frames(index:GameIndex|null){
  return (index?.entries||[]).filter(captured).sort((a,b)=>b.path.localeCompare(a.path,undefined,{numeric:true}));
}
export function runFrames(all:Entry[],run:Gallery){
  return all.filter(f=>['Task #'+run.task,'Plan #'+run.plan].includes(frameGroup(f)));
}
