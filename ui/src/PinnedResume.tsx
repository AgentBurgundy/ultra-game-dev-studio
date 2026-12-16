import {useEffect,useState} from 'react';
import {call} from './game';
import {getDetails} from './design';
import {buildEngine} from './planning';
import type {Job} from './specialists';
import {blockedReport,jobLabel,taskTitle} from './workflow';
import {teamPlanning} from './collab/jobs.ts';

type Player={path:string;archive?:string;build_id?:string;planId?:number};
type Target=Player&{kind:string;archives?:string[]};
type Progress={links?:Record<string,number>;missing?:Record<string,string>;review?:string;
  deliveries?:Record<string,{path?:string;result?:string}>;
  complete?:boolean;stopped?:boolean;issue?:string;player?:Player;savedPlayer?:Player;entry?:string};
function progress(j:Job):Progress{
  const saved=(j as Job&{run_state?:{state?:Progress}}).run_state?.state;
  if(saved)return saved;
  try{return JSON.parse(localStorage.getItem('run-plan-'+j.spec.project_id+'-'+j.id+'-'+j.started)||'{}')||{}}
  catch{return {}}
}
function summarize(projectId:number,jobs:Job[]){
  const rows=jobs.filter(j=>j.spec.project_id===projectId).sort((a,b)=>(b.ended??b.started)-(a.ended??a.started)||b.id-a.id);
  const plans=rows.filter(j=>j.spec.role==='orchestrator'&&!teamPlanning(j)).sort((a,b)=>b.id-a.id);
  const plan=plans[0],run=plan&&progress(plan);
  const links=new Set(Object.values(run?.links??{}));
  const current=rows.filter(j=>!plan||j.id>plan.id&&!run?.links||links.has(j.id)||j.id===plan.id||j.id===rows[0]?.id);
  const action=current.find(j=>j.approvals?.length)||current.find(j=>run?.missing?.[j.id]||j.tree&&!j.applied||
    j.status==='failed'||j.status==='interrupted'||blockedReport(j)||run?.review==='pending'&&j.spec.role==='concept')||
    (run&&!run.complete&&!run.stopped&&run.issue?plan:undefined);
  const label=action&&(run?.missing?.[action.id]?'Missing output':action===plan&&run?.issue?'Review build':jobLabel(action,run?.review==='pending'));
  const history=plans.map(j=>({...progress(j),planId:j.id}));
  const changes=Object.assign({},...history.map(r=>r.deliveries??{})) as NonNullable<Progress['deliveries']>;
  const latest=rows.find(j=>changes[j.id]?.path&&['changed','newly created'].includes(changes[j.id].result||''))??
    rows.find(j=>j.status==='review'&&!blockedReport(j)&&(!j.tree||j.applied))??rows[0];
  const previous=history.find(r=>r.savedPlayer?.build_id)??history.find(r=>r.complete&&r.player?.build_id);
  const saved=previous?.savedPlayer??previous?.player;
  const engine=buildEngine(localStorage.getItem('engine-'+projectId)||'Auto',getDetails(projectId).planning,plan?.spec.engine||latest?.spec.engine||'Auto');
  return {latest,change:latest&&changes[latest.id]?.path,action,label,engine,previous:saved&&{...saved,planId:previous?.planId}};
}

// Look up a saved player independently from the newest plan. Validate its
// identity again on launch, without hashing every pinned game's packages here.
export function PinnedResume({projectId,view}:{projectId:number;view:(job:number)=>void}){
  const [state,setState]=useState<ReturnType<typeof summarize>>();
  const [player,setPlayer]=useState<Player|null>();
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    let active=true;
    async function read(){
      try{
        const summary=summarize(projectId,await call<Job[]>('list_jobs',{projectId}));
        if(!active)return;
        setState(summary);
        const {engine,previous}=summary;
        const pinned=engine==='Unreal'&&previous?.archive?previous:undefined;
        const found=await call<Target|null>('latest_build',{projectId,engine,archive:pinned?.archive});
        if(!active)return;
        if(pinned&&found&&found.archive===pinned.archive&&found.path===pinned.path)setPlayer(pinned);
        else setPlayer(found&&!found.kind.endsWith(' project')?found:null);
      }catch{if(active)setError('Open this game to check its history and build.')}
    }
    void read();
    return ()=>{active=false};
  },[projectId]);
  async function play(){
    if(!state||!player||busy)return;
    setBusy(true);setError('');
    try{
      const {engine}=state;
      const {path,archive,build_id}=player;
      if(build_id&&player.planId&&archive){
        await call('launch_saved',{projectId,planId:player.planId,buildId:build_id});
        return;
      }
      const target=await call<Target|null>('latest_build',{projectId,engine,archive,verify:!!archive});
      if(!target||target.path!==path||build_id&&target.build_id!==build_id||target.kind.endsWith(' project'))
        throw Error('The saved build changed. Open this project to choose its current build.');
      await call('launch_latest',{projectId,engine,archive,expected:path,buildId:target.build_id});
    }catch(e){setError(String(e))}
    finally{setBusy(false)}
  }
  const {latest,change,action,label}=state??{};
  return <div className="pinned-resume">
    {latest?<button className="pin-latest" title={taskTitle(latest)} onClick={()=>view(latest.id)}>Latest · #{latest.id} {change||taskTitle(latest)}</button>:
      !error&&<span>{state?'No tasks yet':'Reading history…'}</span>}
    {action&&<button className="pin-review" onClick={()=>view(action.id)}>{label} · #{action.id}</button>}
    {player?<button className="pin-play" title={player.path} disabled={busy} onClick={play}>{busy?'Checking…':player.build_id?'Play saved build':'Play latest'}</button>:
      player===null&&<span>No player found</span>}
    {error&&<span role="alert">{error}</span>}
  </div>;
}
