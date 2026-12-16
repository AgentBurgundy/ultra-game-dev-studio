import type {CustomAgent} from '../customAgents';
import type {TeamBrief} from '../team';
import type {AgentStatus,ConnectInfo,Project} from '../types';
import type {GameIndex} from '../game';
import type {useBoard} from '../deck';
import type {Machine} from './aws';

export type Work={title:string;goal:string;role:string;scope:string;acceptance:string;depends:string[]};
export type Ticket=Work&{
  id:string;stage:'open'|'claimed'|'review'|'done';owner:string;device:string;claim:string;
  result:string;revision:string;updated:number;notes:{by:string;text:string;at:number}[];
  target?:string;targetProvider?:string;
};
export type Workspace={
  version:1; id:string; name:string; engine:string; brief:TeamBrief|null; templates:CustomAgent[];
  tasks:Ticket[]; events:{actor:string;at:number;text:string}[];
};
export type Fleet={key:string;owner:boolean;endpoint:string;paidThrough:number;machines:Machine[];capacity:number;
  providers:string[];available:string[];problem:string};
export type Session={
  project:Project; index:GameIndex|null; jobs:ReturnType<typeof useBoard>;
  agents:AgentStatus[]; catalogs:Record<string,ConnectInfo>; preferred:string;
  space:Workspace; actor:string; device:string; repo:string; writable:boolean; busy:boolean;
  fleet?:Fleet;
  change:(description:string,mutate:(copy:Workspace)=>void)=>Promise<Workspace>;
  refresh:()=>void; inspect:(jobId:number)=>void;
};
export type Suggestion=Work & {id:string};
