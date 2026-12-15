import type {Job} from './specialists';

// Model discovery is free. Only count a returned message as a successful turn.
export function providerProof(id:string,project:number|null,jobs:Job[],turn?:string,repliedAt=0){
  const tasks=jobs.filter(j=>j.spec.agent===id&&j.spec.project_id===project)
    .sort((a,b)=>(b.ended??b.started)-(a.ended??a.started)||b.id-a.id);
  const good=tasks.find(j=>j.status==='review'&&j.reply.trim());
  const latest=tasks.find(j=>j.status==='failed'||j.status==='review');
  const last=repliedAt>(good?.ended??good?.started??0)*1000?'Direct chat · '+new Date(repliedAt).toLocaleString():
    !repliedAt&&turn==='Replied'?'Direct chat · this session':
    good?'Task #'+good.id+' · '+new Date((good.ended??good.started)*1000).toLocaleString():'None recorded here';
  const failure=turn==='Failed'||turn==='No reply'?'Direct chat '+(turn==='Failed'?'failed':'returned no reply')+'. Check sign-in, model access and quota, then try again.':
    latest?.status==='failed'&&!latest.reply.trim()&&repliedAt<(latest.ended??latest.started)*1000?'Task #'+latest.id+' failed without a reply. Review its activity in Command deck and check model access.':'';
  return {last,failure};
}
