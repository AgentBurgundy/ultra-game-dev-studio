import {useEffect,useState} from 'react';
import type {Job} from './specialists';
import {call} from './game';
import {recheckFrames,type FrameStates} from './qaEvidence';

// Polls of the build board replace job objects frequently. Check once per
// opened comparison or explicit refresh, never on each render or board poll.
export function useFrameChecks(job:Job|undefined,paths:string[],open:boolean){
  const [epoch,update]=useState(0);
  const [result,set]=useState<{key:string;checks:FrameStates}>();
  const key=JSON.stringify([job?.spec.project_id,job?.id,paths,epoch,open]);
  useEffect(()=>{
    if(!open||!job||!paths.length){set(undefined);return}
    let closed=false;
    void recheckFrames(job,paths,path=>call<ArrayBuffer>('read_asset',{projectId:job.spec.project_id,path}))
      .then(checks=>{if(!closed)set({key,checks})});
    return ()=>{closed=true};
  },[key]);
  return {checks:result?.key===key?result.checks:undefined,recheck:()=>update(n=>n+1)};
}
