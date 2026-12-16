import type {Piece,Socket} from './kit.ts';
import {distance,reserved,segments,through,type Ground,type Route} from './route.ts';

export const looks={
  'Isometric pixel':[32,34,5],'HD-2D':[26,48,8],'Retro pixel':[35,18,4],'Hand-drawn 2D':[90,32,0],
  'Stylized low-poly':[38,64,0],'Cel-shaded':[29,64,4],'Realistic':[30,96,0]
} as const;
export const palettes={
  Medieval:['#efe1bc','#7a4843','#ba5447','#85a469','#d3b48a','#ffc86a'],
  Cyberpunk:['#463067','#241f43','#9656dc','#22354f','#48517b','#48fff0'],
  'Modern city':['#cad2d0','#485575','#527990','#639486','#888c9b','#ffcb66'],
  'Sci-fi':['#b7d7ee','#203350','#4562a3','#647396','#8da7cf','#77ffdc'],
  Fantasy:['#ffcb97','#533c64','#6754b3','#69ad8f','#f1c599','#ffb945'],
  Racing:['#e3e8fc','#182539','#ed424f','#578759','#51596b','#f3e048']
};
export const categories=['Building','Tree','Street lamp','Shrub','Landmark','Door prop'] as const;
export type Category=typeof categories[number];
export type Settings={seed:number;radius:number;theme:keyof typeof palettes;look:keyof typeof looks;turn:number;
  route?:Route;
  replacements?:Partial<Record<Category,string>>;
  loadouts?:Record<string,string[]>;
  season:'summer'|'autumn'|'winter'|'spring';time:'day'|'sunset'|'night';weather:'clear'|'rain'|'snow';
  clearance:number;budget:number;jump:number;density:number;unit:number};
export const defaults:Settings={seed:2048,radius:2,theme:'Medieval',look:'Isometric pixel',turn:1,season:'summer',
  time:'sunset',weather:'clear',clearance:.45,budget:400000,jump:2,density:.85,unit:3.5};
export type Box={x:number;y:number;z:number;w:number;h:number;d:number;color:string;glow:boolean};
export type Place={key:string;id:string;x:number;y:number;z:number;turn:number;solid:boolean;w:number;h:number;d:number;
  kind:string;parts:Box[];parent?:string;socket?:string;door?:boolean};
export type World=ReturnType<typeof generate>;
export type Edits=Record<string,Place|null>;
const round=(x:number)=>Math.round(x*1000)/1000;
export function rotate(x:number,z:number,t:number){
  const a=t*Math.PI/4;
  return [round(x*Math.cos(a)+z*Math.sin(a)),round(z*Math.cos(a)-x*Math.sin(a))];
}
export function place(p:Piece,key:string,x:number,z:number,turn=0):Place{
  return {key,id:p.id,x,y:0,z,turn,solid:!p.walkable,kind:p.slot,w:p.width,h:p.height,d:p.depth,parts:[]};
}
export function snap(host:Place,s:Socket,guest:Place){
  const [x,z]=rotate(s.at[0],s.at[2],host.turn);
  return {...guest,x:round(host.x+x),y:round(host.y+s.at[1]),z:round(host.z+z),parent:host.key,socket:s.name,
    turn:(host.turn+Math.round(Math.atan2(s.facing[0],s.facing[2])*4/Math.PI)+8)%8};
}
export const facade:Socket[]=[{name:'beside_door',at:[1.45,0,2.35],facing:[0,0,1]},{name:'wall_base',at:[-1.4,0,2.35],facing:[0,0,1]}];
const box=(x:number,y:number,z:number,w:number,h:number,d:number,color:string,glow=false)=>({x,y,z,w,h,d,color,glow});
function house(key:string,x:number,z:number,turn:number,floors:number,s:Settings):Place{
  const [plaster,trim,tile,,,lamp]=palettes[s.theme],height=2.6*floors;
  // Keep colour choices independent from the seeded sequence of lots and props.
  const roof=s.theme==='Medieval'?[tile,'#46747d','#c47445','#92414a'][Math.abs(x/8+3*z/8+floors)%4]:tile;
  const parts=[box(0,height/2,0,4,height,3.6,plaster),box(0,1,1.85,.88,2,.15,trim)];
  const old=['Medieval','Fantasy'].includes(s.theme);
  for(const i of [-1,1])for(const j of [-1,1])parts.push(box(i*1.96,height/2,j*1.76,.19,height,.19,trim));
  for(let n=0;n<floors;n++){
    const y=n*2.6+1.44;
    parts.push(box(0,2.6*n+.12,0,4.15,.24,3.79,trim));
    for(const i of [-1,1])parts.push(box(i*1.24,y,1.85,.86,1.12,.18,trim),
      box(i*1.24,y,1.96,.66,.86,.06,lamp,true),box(i*1.24,y,2,.07,.88,.05,trim),
      box(i*2,y,0,.12,1.15,old?1.3:2.7,trim),box(i*2.05,y,0,.04,.85,old?1.02:2.4,lamp,true),
      box(i*2.07,y,0,.02,.89,.1,trim),box(i*1.24,y,-1.82,.86,1.12,.12,trim),
      box(i*1.24,y,-1.89,.66,.86,.04,lamp,true));
  }
  for(let i=0;i<(old?6:2);i++)parts.push(box(0,height+.14+i*.28,0,4.56-i*.7,.28,4.16,s.weather==='snow'?'#e7efff':i?roof:trim));
  if(old)parts.push(box(0,height/2,-1.83,.18,height,.13,trim),
    box(1.28,height+.98,-.96,.57,1.1,.58,trim),box(1.28,height+1.58,-.96,.77,.2,.78,roof));
  else parts.push(box(0,height+.31,2.1,3.8,.14,.08,lamp,true),box(1,height+.94,-.77,1,.82,1.4,trim));
  return {key,id:'',kind:'building',x,y:0,z,turn,solid:true,door:true,w:4.16,d:4,h:height+(old?1.68:1.35),parts};
}
export function generate(s:Settings,kit:Map<string,Piece>,edits:Edits={}){
  let n=s.seed|0;
  const random=()=>((n=Math.imul(n,1664525)+1013904223|0)>>>0)/4294967296;
  const places:Place[]=[],r=s.radius,half=r*8+4,span=half*2;
  const [paving,trim,,grass,road,light]=palettes[s.theme];
  const ground=s.weather==='snow'||s.season==='winter'?'#ccdbe8':s.season==='autumn'?'#c18b56':grass;
  const floor=(key:string,x:number,z:number,w:number,d:number,y:number,color:string,turn=0,parts=[box(0,-.1,0,w,.2,d,color)])=>{
    places.push({key,kind:'floor',x,y,z,turn,w,h:.2,d,solid:false,id:'',parts});
  };
  floor('base',0,0,span,span,-.025,ground);
  const route=s.route,paths=route?segments(route):[];
  if(route&&paths.length){
    for(const {a,b} of paths){
      const turn=Math.atan2(b.x-a.x,b.z-a.z)*4/Math.PI;
      floor('lane_'+a.id+'_'+b.id,(a.x+b.x)/2,(a.z+b.z)/2,route.width,distance(a,b)+route.width,0,road,turn);
    }
  }else{
    // Build the verge and road flush, retaining the original street footprint.
    const length=half-2.5,mid=(half+2.5)/2;
    const street=(offset:number,across=false)=>{
      const strip=(x:number,w:number,color:string)=>across?box(offset,-.1,x,length,.2,w,color):box(x,-.1,offset,w,.2,length,color);
      return [strip(0,4,road),strip(-2.25,.5,paving),strip(2.25,.5,paving)];
    };
    floor('avenue',0,0,5,span,0,road,0,[...street(-mid),box(0,-.1,0,5,.2,5,road),...street(mid)]);
    for(const i of [-1,1])floor('cross'+i,i*mid,0,length,5,0,road,0,street(0,true));
  }
  const put=(id:string,key:string,x:number,z:number,t=0,parent?:string)=>{
    const p=kit.get(id);
    if(p)places.push({...place(p,key,x,z,t),parent});
  };
  const market=s.theme==='Medieval'||s.theme==='Fantasy';
  const resolve=(kind:Category,id:string)=>s.replacements?.[kind]||id;
  for(let a=-r;a<=r;a++)for(let b=-r;b<=r;b++){
    if(!a||!b)continue;
    const x=a*8,z=b*8,k='lot'+a+'_'+b,turn=Math.abs(a)<Math.abs(b)?a>0?6:2:b>0?4:0;
    if(random()>s.density||a===-1&&b===-1){
      const tree='tree_birch_a'+(s.season==='summer'?'':'_'+s.season);
      put(resolve('Tree',tree),k,x,z);put('rock_a',k+'_rock',x+2.4,z+1.6);continue;
    }
    if(a===1&&b===-1&&market){
      put('stall_frame_a',k,x,z);put('stall_cloth_red_a',k+'_cloth',x,z,0,k);put('stall_goods_produce_a',k+'_fruit',x,z,0,k);
    }else{
      const built=house(k,x,z,turn,1+Math.floor(random()*(market?2:3)),s);
      const replacement=kit.get(resolve('Building',''));
      const h=replacement?place(replacement,k,x,z,turn):built;
      places.push(h);
      const prop=kit.get(resolve('Door prop',market&&random()<.5?'barrel_a':'crate_a'));
      const anchor=replacement?replacement.sockets.find(socket=>socket.name==='beside_door'):facade[0];
      if(prop&&anchor)places.push(snap(h,anchor,place(prop,k+'_store',0,0)));
    }
    put(resolve('Shrub','bush_round_a'),k+'_garden',x-3.1,z-2.65,2);
  }
  for(const a of [-1,1])for(const b of [-1,1])put(resolve('Street lamp','lamppost_a'),'lamp'+a+'_'+b,3*a,3*b);
  if(market||s.replacements?.Landmark)put(resolve('Landmark','fountain_a'),'square',0,0);
  else places.push({key:'square',id:'',kind:'beacon',x:0,y:0,z:0,turn:0,solid:true,w:2,d:2,h:4.6,
    parts:[box(0,.25,0,2,.5,2,trim),box(0,2.2,0,.6,3.5,.6,light,true),box(0,4.2,0,1,.7,1,trim)]});
  // Reserve space after consuming the seed so drawing a path only changes nearby lots.
  // Frozen groups have their own children in edits, independent of this seed's recipe.
  const keepClear=route&&reserved(route,s.clearance);
  const all=new Map(places.filter(p=>p.kind==='floor'||!(p.parent&&p.parent in edits)&&!keepClear?.(bounds(p))).map(p=>[p.key,p]));
  for(const [key,p] of Object.entries(edits))if(p)all.set(key,p);else all.delete(key);
  const resolved=new Map<string,Place>();
  const visiting=new Set<string>();
  function resolveHost(p:Place):Place|undefined{
    if(resolved.has(p.key))return resolved.get(p.key);
    if(visiting.has(p.key))return;
    visiting.add(p.key);
    if(p.parent){
      const raw=all.get(p.parent),parent=raw&&resolveHost(raw);
      if(!parent)return;
      const sockets=parent.kind==='building'?facade:kit.get(parent.id)?.sockets;
      const socket=sockets?.find(a=>a.name===p.socket);
      p=socket?snap(parent,socket,p):{...p,x:parent.x,y:parent.y,z:parent.z,turn:parent.turn};
    }
    resolved.set(p.key,p);
    return p;
  }
  const items=[...all.values()].map(resolveHost).filter((p):p is Place=>!!p);
  const [elevation,ppu,steps]=looks[s.look];
  const sky=s.time==='day'?'#a5dfee':s.time==='sunset'?'#efab8b':'#232342';
  const ambient=s.time==='night'?.34:s.time==='sunset'?.77:1.05;
  const start=route?.points.find(p=>p.kind==='spawn');
  const markers=[{id:'spawn',name:'Spawn',x:start?.x??0,z:start?.z??half-2}];
  if(!route?.points.length)markers.push({id:'north',name:'North gate',x:0,z:2-half},{id:'east',name:'East gate',x:half-2,z:0},
    {id:'west',name:'West gate',x:2-half,z:0},{id:'square',name:'Square',x:0,z:2});
  else for(const p of route.points)if(p.kind==='objective')markers.push({id:p.id,name:'Objective '+p.id.split('_').pop(),x:p.x,z:p.z});
  return {version:1,settings:s,half,sky,ambient,markers,items,camera:{elevation,ppu,steps,turn:s.turn,pixel:ppu<=48}};
}

export function bounds(p:Place){
  const a=p.turn*Math.PI/4,c=Math.abs(Math.cos(a)),s=Math.abs(Math.sin(a));
  return {x:p.x,z:p.z,w:(p.w*c+p.d*s)/2,d:(p.d*c+p.w*s)/2};
}
export type Finding=Ground&{level:'error'|'warning';message:string;key:string;from?:Ground;blocker?:string};
export type Jump={from:Ground&{y:number};to:Ground&{y:number};gap:number;blocked:boolean};
export function arc(j:Jump,t:number){
  const {from:a,to:b}=j;
  return {x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t+4*t*(1-t),z:a.z+(b.z-a.z)*t};
}
export function audit(w:World,triangles:Record<string,number>={},showCoverage=false){
  const findings:Finding[]=[],solids=w.items.filter(p=>p.solid),boxes=solids.map(bounds),r=w.settings.clearance;
  const add=(p:Ground&{key?:string},message:string,level:Finding['level']='error',from?:Ground,blocker?:string)=>
    findings.push({message,level,key:blocker??p.key??'',x:p.x,z:p.z,from,blocker});
  const goals=[...w.markers];
  for(let i=0;i<solids.length;i++){
    const p=solids[i],a=boxes[i];
    if(Math.abs(a.x)+a.w>w.half||Math.abs(a.z)+a.d>w.half)add(p,'Outside the map');
    if(p.door){const [x,z]=rotate(0,3,p.turn);goals.push({x:p.x+x,z:p.z+z,id:p.key+'_door',name:p.key+' door'})}
    for(let j=0;j<i;j++){
      const q=solids[j],b=boxes[j];
      if(q.key===p.parent||p.key===q.parent||p.parent&&q.parent===p.parent)continue;
      if(q.y+q.h<=p.y||p.y+p.h<=q.y)continue;
      if(Math.abs(a.x-b.x)<a.w+b.w-.02&&Math.abs(a.z-b.z)<a.d+b.d-.02)add(p,'Footprint intersects '+q.key,'error',undefined,p.key);
    }
  }
  const half=w.half*2,N=half*2+1,grid=new Uint8Array(N*N);
  // Inflate ground obstacles by the player's radius before flooding a half-unit grid.
  const ix=(x:number)=>Math.round(x*2)+half;
  const walkers=boxes.flatMap((b,i)=>solids[i].y>1.8||solids[i].y+solids[i].h<=0?[]:[{b,p:solids[i]}]);
  for(const {b} of walkers){
    for(let v=Math.max(1,Math.ceil((b.z-b.d-r)*2)+half);v<=Math.min(N-2,Math.floor((b.z+b.d+r)*2)+half);v++)
      for(let u=Math.max(1,Math.ceil((b.x-b.w-r)*2)+half);u<=Math.min(N-2,Math.floor((b.x+b.w+r)*2)+half);u++)grid[v*N+u]=1;
  }
  const index=(g:Ground)=>ix(g.x)>0&&ix(g.x)<N-1&&ix(g.z)>0&&ix(g.z)<N-1?ix(g.x)+ix(g.z)*N:-1;
  const spawn=index(goals[0]),queue:number[]=[];
  if(spawn>=0&&!grid[spawn]){queue.push(spawn);grid[spawn]=2}
  for(let i=0;i<queue.length;i++)for(const d of [-1,1,-N,N]){
    const k=queue[i]+d;
    if(k<=N||k>=N*(N-1)||k%N===0||k%N===N-1||grid[k])continue;
    grid[k]=2;queue.push(k);
  }
  // Inspect the gap from the nearest cell the player can actually reach.
  for(const g of goals)if(grid[index(g)]!==2){
    let from:Ground=goals[0],best=Infinity;
    for(const k of queue){
      const point={x:(k%N-half)/2,z:(Math.floor(k/N)-half)/2};
      const d=distance(point,g);
      if(d<best){best=d;from=point}
    }
    let blocker,first=Infinity;
    for(const {p,b} of walkers){
      const hit=through(from,g,b,r);
      if(hit&&hit.enter<first){first=hit.enter;blocker=p.key}
    }
    add(g,'No walking route to '+g.name,'error',from,blocker);
  }
  const lookout=goals.find(p=>p.id==='square')??goals.find(p=>p.id!=='spawn'&&!p.id.endsWith('_door'))??goals[0];
  const views=Array.from({length:8},(_,turn)=>{
    const [dx,dz]=rotate(0,1,turn),slope=Math.tan(w.camera.elevation*Math.PI/180);
    const blockedBy=solids.filter((p,i)=>{
      const x=p.x-lookout.x,z=p.z-lookout.z,t=x*dx+z*dz;
      return t>0&&Math.abs(x*dz-z*dx)<Math.abs(dz)*boxes[i].w+Math.abs(dx)*boxes[i].d&&p.h+p.y>1.5+t*slope;
    }).sort((a,b)=>(a.x-b.x)*dx+(a.z-b.z)*dz).map(p=>p.key);
    return {turn,blockedBy};
  });
  if(views.every(v=>v.blockedBy.length))add(lookout,lookout.name+' hidden from all eight directions','warning',undefined,views[w.settings.turn]?.blockedBy[0]);
  const tris=w.items.reduce((n,p)=>n+p.parts.length*12+(triangles[p.id]??0)+
    (w.settings.loadouts?.[p.id]??[]).reduce((sum,id)=>sum+(triangles[id]??0),0),0);
  if(tris>w.settings.budget)add(goals[0],'Scene exceeds the triangle budget','warning');
  // Ordered traversal pads are opt-in. Check edge-to-edge gaps, independently of the ground flood.
  const pads=solids.filter(p=>p.kind==='jump'),jumps:Jump[]=[];
  for(let i=1;i<pads.length;i++){
    const a=bounds(pads[i-1]),b=bounds(pads[i]);
    const gap=Math.hypot(Math.max(0,Math.abs(a.x-b.x)-a.w-b.w),Math.max(0,Math.abs(a.z-b.z)-a.d-b.d));
    const edge=(a:number,b:number,ar:number,br:number)=>{
      if(Math.abs(a-b)>=ar+br)return a+Math.sign(b-a)*ar;
      return (Math.max(a-ar,b-br)+Math.min(a+ar,b+br))/2;
    };
    const jump:Jump={gap:round(gap),blocked:gap>w.settings.jump,
      from:{x:edge(a.x,b.x,a.w,b.w),z:edge(a.z,b.z,a.d,b.d),y:pads[i-1].y+pads[i-1].h},
      to:{x:edge(b.x,a.x,b.w,a.w),z:edge(b.z,a.z,b.d,a.d),y:pads[i].y+pads[i].h}};
    let blocker,first=Infinity;
    for(const [k,p] of solids.entries()){
      if(p===pads[i-1]||p===pads[i])continue;
      const t=through(jump.from,jump.to,boxes[k],r);
      if(!t||t.enter>=first)continue;
      const y0=arc(jump,t.enter).y,y1=arc(jump,t.exit).y;
      const peak=arc(jump,Math.max(t.enter,Math.min(t.exit,.5+(jump.to.y-jump.from.y)/8))).y;
      if(Math.min(y0,y1)<p.y+p.h&&peak+1.8>p.y){blocker=p.key;first=t.enter}
    }
    if(jump.blocked||blocker){
      jump.blocked=true;
      add({...jump.to,key:pads[i].key},'Jump from '+pads[i-1].key+' spans '+jump.gap+' units'+(blocker?' · blocked by '+blocker:''),'error',jump.from,blocker);
    }
    jumps.push(jump);
  }
  return {seed:w.settings.seed,estimate:true,findings,views,lookout,jumps,triangles:tris,reachable:goals.filter(g=>grid[index(g)]===2).length,
    goals:goals.length,walkableArea:queue.length/4,coverage:showCoverage?{grid,N}:undefined};
}
export type Survey=ReturnType<typeof audit>;
