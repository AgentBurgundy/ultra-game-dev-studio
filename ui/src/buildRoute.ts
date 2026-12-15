type Row={item:{role:string;integration?:boolean};waiting:number[];kind:string;label:string;problem?:string|false};

// waiting contains one-based plan positions, not assignment slots or task IDs.
// Walk only dependencies that really gate integration. Independent artwork
// must not obscure an unresolved issue on the route to a playable build.
export function buildRoute(rows:Row[],engine:string,entry?:string){
  const owner=rows.findIndex(r=>r.item.integration);
  if(owner<0)return;
  const integration=rows[owner];
  if(integration.kind==='done'){
    if(!rows.some(r=>r.item.role==='review'&&r.kind==='queued'))return;
    const packaged=engine==='Unreal'||engine.startsWith('Unity');
    if(entry&&(!packaged||!/\.(?:uproject|umap|unity|cs|cpp)$/i.test(entry)))return;
    return {steps:[owner],reason:packaged?'Missing packaged '+engine+' player. Verify the launch target before QA.':'Missing game entry point. Verify a launch target before QA.',repair:true};
  }
  const queue=[[owner]],seen=new Set<number>();
  let working:number[]|undefined;
  while(queue.length){
    const path=queue.shift()!;
    const n=path[0],row=rows[n];
    if(!row||seen.has(n))continue;
    seen.add(n);
    if(row.kind==='attention'||row.kind==='approval')
      return {steps:path,reason:row.problem||row.label,repair:false};
    if(!row.waiting.length&&!working)working=path;
    for(const position of row.waiting)if(!seen.has(position-1))queue.push([position-1,...path]);
  }
  const art=rows.findIndex(r=>r.kind==='approval'&&r.item.role==='concept');
  if(art>=0)return {steps:[art,owner],reason:rows[art].label,repair:false};
  if(working&&working.length>1)return {steps:working,reason:rows[working[0]].label,repair:false};
}
