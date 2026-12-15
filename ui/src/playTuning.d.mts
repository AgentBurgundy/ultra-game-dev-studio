import type {Tuning,tuningDiff} from './playTrace';
type Diff=ReturnType<typeof tuningDiff>;
export function tuningSession(
  session:{build:string;route:string;setting:Tuning},
  adapter:{read:()=>number;write:(value:number)=>void}
):{
  preview:(value:number)=>number;
  previewDiff:(diff:Diff)=>number;
  restore:()=>number;
  accept:(diff:Diff)=>number;
};
