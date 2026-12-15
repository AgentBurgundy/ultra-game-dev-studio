export type Ground={x:number;z:number};
export type Waypoint=Ground&{id:string;kind:'spawn'|'bend'|'objective'};
export type Plot=Ground&{id:string;size:number};
export type Route={points:Waypoint[];edges:{from:string;to:string}[];zones:Plot[];width:number;serial:number};
export type Pen='path'|'spawn'|'objective'|'reserve'|'move';
export const blankRoute:Route={points:[],edges:[],zones:[],width:3,serial:0};
export const distance=(a:Ground,b:Ground)=>Math.hypot(a.x-b.x,a.z-b.z);
export function quantize(p:Ground,grid:number):Ground {
  const snap=(n:number)=>Math.round(n/(grid||.01))*(grid||.01);
  return {x:snap(p.x),z:snap(p.z)};
}

export function trace(route:Route,pen:Pen,cursor:string,at:Ground,size=4){
  const active=route.points.find(p=>p.id===cursor);
  if(pen==='move'){
    const move=<T extends {id:string}>(p:T)=>p.id===cursor?{...p,...at}:p;
    return {route:{...route,points:route.points.map(move),zones:route.zones.map(move)},cursor};
  }
  const next=route.serial+1;
  if(pen==='reserve'){
    const id='zone_'+next;
    return {route:{...route,serial:next,zones:[...route.zones,{...at,size,id}]},cursor:id};
  }
  const nearby=route.points.find(p=>distance(p,at)<.55);
  const spawn=route.points.find(p=>p.kind==='spawn');
  if(pen==='spawn'&&spawn){
    return {route:{...route,points:route.points.map(p=>p===spawn?{...p,...at}:p)},cursor:spawn.id};
  }
  const kind=pen==='objective'?'objective':spawn?'bend':'spawn';
  const point:Waypoint=nearby??{...at,kind,id:kind==='spawn'?'spawn':kind+'_'+next};
  const points=nearby?route.points.map(p=>p===nearby&&pen==='objective'&&p.kind==='bend'?{...p,kind:'objective' as const}:p)
    :[...route.points,point];
  const connect=active&&active.id!==point.id&&pen!=='spawn'&&!route.edges.some(e=>
    e.from===cursor&&e.to===point.id||e.from===point.id&&e.to===cursor);
  const edges=connect?[...route.edges,{from:cursor,to:point.id}]:route.edges;
  return {route:{...route,serial:nearby?route.serial:next,points,edges},cursor:point.id};
}

export function erase(route:Route,id:string):Route{
  return {...route,points:route.points.filter(p=>p.id!==id),zones:route.zones.filter(z=>z.id!==id),
    edges:route.edges.filter(e=>e.from!==id&&e.to!==id)};
}
export function segments(route:Route){
  const points=new Map(route.points.map(p=>[p.id,p]));
  return route.edges.flatMap(e=>{
    const a=points.get(e.from),b=points.get(e.to);
    return a&&b&&distance(a,b)>.001?[{a,b}]:[];
  });
}

// Interval of a finite horizontal segment inside an axis-aligned footprint.
export function through(a:Ground,b:Ground,box:Ground&{w:number;d:number},margin=0){
  let enter=0,exit=1;
  for(const axis of ['x','z'] as const){
    const delta=b[axis]-a[axis],offset=box[axis]-a[axis],r=margin+(axis==='x'?box.w:box.d);
    if(!delta){if(Math.abs(offset)>r)return;continue}
    const first=(offset-r)/delta,last=(offset+r)/delta;
    enter=Math.max(enter,Math.min(first,last));
    exit=Math.min(exit,Math.max(first,last));
    if(exit<enter)return;
  }
  return {enter,exit};
}

export function reserved(route:Route,clearance:number){
  const paths=segments(route),r=Math.max(route.width/2,clearance+.25);
  return (b:Ground&{w:number;d:number})=>route.zones.some(p=>Math.abs(b.x-p.x)<b.w+p.size/2&&Math.abs(b.z-p.z)<b.d+p.size/2)||
    route.points.some(p=>Math.abs(b.x-p.x)<b.w+r&&Math.abs(b.z-p.z)<b.d+r)||
    paths.some(({a,b:to})=>through(a,to,b,r));
}
