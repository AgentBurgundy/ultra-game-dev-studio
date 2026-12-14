import type {Piece,Vec,Socket} from './kit.ts';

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
  const [plaster,trim,roof,,,lamp]=palettes[s.theme],height=2.6*floors;
  const parts=[box(0,height/2,0,4,height,3.6,plaster),box(0,1,.0+1.85,.88,2,.15,trim)];
  for(const i of [-1,1])for(const j of [-1,1])parts.push(box(i*1.96,height/2,j*1.76,.19,height,.19,trim));
  for(let n=0;n<floors;n++){
    parts.push(box(0,2.6*n+.12,0,4.15,.24,3.79,trim));
    for(const i of [-1,1])parts.push(box(i*1.24,n*2.6+1.44,1.85,.86,1.12,.18,trim),
      box(i*1.24,n*2.6+1.44,1.96,.66,.86,.06,lamp,true),box(i*1.24,n*2.6+1.44,2,.07,.88,.05,trim));
  }
  const old=['Medieval','Fantasy'].includes(s.theme);
  for(let i=0;i<(old?6:2);i++)parts.push(box(0,height+.14+i*.28,0,4.56-i*.7,.28,4.16,s.weather==='snow'?'#e7efff':i?roof:trim));
  if(!old)parts.push(box(0,height+.31,2.1,3.8,.14,.08,lamp,true),box(1,height+.94,-.77,1,.82,1.4,trim));
  return {key,id:'',kind:'building',x,y:0,z,turn,solid:true,door:true,w:4.16,d:4,h:height+(old?1.68:1.35),parts};
}
export function generate(s:Settings,kit:Map<string,Piece>,edits:Edits={}){
  let n=s.seed|0;
  const random=()=>((n=Math.imul(n,1664525)+1013904223|0)>>>0)/4294967296;
  const places:Place[]=[],r=s.radius,half=r*8+4,span=half*2;
  const [,trim,,grass,road,light]=palettes[s.theme];
  const ground=s.weather==='snow'||s.season==='winter'?'#ccdbe8':s.season==='autumn'?'#c18b56':grass;
  const floor=(key:string,x:number,z:number,w:number,d:number,y:number,color:string)=>{
    places.push({key,kind:'floor',x,y,z,turn:0,w,h:.2,d,solid:false,id:'',parts:[box(0,-.1,0,w,.2,d,color)]});
  };
  floor('base',0,0,span,span,-.025,ground);
  // Continuous lanes meet at the town square. Keep street geometry coplanar without overlap.
  floor('avenue',0,0,5,span,0,road);
  for(const i of [-1,1])floor('cross'+i,i*(half+2.5)/2,0,half-2.5,5,0,road);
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
  const all=new Map(places.map(p=>[p.key,p]));
  for(const [key,p] of Object.entries(edits))if(p)all.set(key,p);else all.delete(key);
  const items=[...all.values()].filter(p=>!p.parent||all.has(p.parent)).map(p=>{
    const parent=p.parent&&all.get(p.parent);
    if(!parent||!p.socket)return p;
    const sockets=parent.kind==='building'?facade:kit.get(parent.id)?.sockets;
    const socket=sockets?.find(a=>a.name===p.socket);
    return socket?snap(parent,socket,p):p;
  });
  const [elevation,ppu,steps]=looks[s.look];
  const sky=s.time==='day'?'#a5dfee':s.time==='sunset'?'#efab8b':'#232342';
  const ambient=s.time==='night'?.34:s.time==='sunset'?.77:1.05;
  const markers=[{name:'Spawn',x:0,z:half-2},{name:'North gate',x:0,z:2-half},{name:'East gate',x:half-2,z:0},
    {name:'West gate',x:2-half,z:0},{name:'Square',x:0,z:2}];
  return {version:1,settings:s,half,sky,ambient,markers,items,camera:{elevation,ppu,steps,turn:s.turn,pixel:ppu<=48}};
}

export function bounds(p:Place){
  const a=p.turn*Math.PI/4,c=Math.abs(Math.cos(a)),s=Math.abs(Math.sin(a));
  return {x:p.x,z:p.z,w:(p.w*c+p.d*s)/2,d:(p.d*c+p.w*s)/2};
}
export type Finding={level:'error'|'warning';message:string;key:string;x:number;z:number};
export function audit(w:World,triangles:Record<string,number>={}){
  const findings:Finding[]=[],solids=w.items.filter(p=>p.solid),boxes=solids.map(bounds),r=w.settings.clearance;
  const add=(p:{x:number;z:number;key?:string},message:string,level:Finding['level']='error')=>
    findings.push({message,level,key:p.key??'',x:p.x,z:p.z});
  const goals=[...w.markers];
  for(let i=0;i<solids.length;i++){
    const p=solids[i],a=boxes[i];
    if(Math.abs(a.x)+a.w>w.half||Math.abs(a.z)+a.d>w.half)add(p,'Outside the map');
    if(p.door){const [x,z]=rotate(0,3,p.turn);goals.push({x:p.x+x,z:p.z+z,name:p.key+' door'})}
    for(let j=0;j<i;j++){
      const q=solids[j],b=boxes[j];
      if(q.key===p.parent||p.key===q.parent||p.parent&&q.parent===p.parent)continue;
      if(q.y+q.h<=p.y||p.y+p.h<=q.y)continue;
      if(Math.abs(a.x-b.x)<a.w+b.w-.02&&Math.abs(a.z-b.z)<a.d+b.d-.02)add(p,'Footprint intersects '+q.key);
    }
  }
  const half=w.half*2,N=half*2+1,grid=new Uint8Array(N*N);
  // Inflate ground obstacles by the player's radius before flooding a half-unit grid.
  const ix=(x:number)=>Math.round(x*2)+half;
  for(const [i,b] of boxes.entries()){
    if(solids[i].y>1.8||solids[i].y+solids[i].h<=0)continue;
    for(let v=Math.max(1,Math.ceil((b.z-b.d-r)*2)+half);v<=Math.min(N-2,Math.floor((b.z+b.d+r)*2)+half);v++)
      for(let u=Math.max(1,Math.ceil((b.x-b.w-r)*2)+half);u<=Math.min(N-2,Math.floor((b.x+b.w+r)*2)+half);u++)grid[v*N+u]=1;
  }
  const index=(g:{x:number;z:number})=>ix(g.x)+ix(g.z)*N;
  const spawn=index(goals[0]),queue:number[]=[];
  if(!grid[spawn]){queue.push(spawn);grid[spawn]=2}
  for(let i=0;i<queue.length;i++)for(const d of [-1,1,-N,N]){
    const k=queue[i]+d;
    if(k<=N||k>=N*(N-1)||k%N===0||k%N===N-1||grid[k])continue;
    grid[k]=2;queue.push(k);
  }
  for(const g of goals)if(grid[index(g)]!==2)add(g,'No walking route to '+g.name);
  const views=Array.from({length:8},(_,turn)=>{
    const [dx,dz]=rotate(0,1,turn),slope=Math.tan(w.camera.elevation*Math.PI/180);
    const blockedBy=solids.filter((p,i)=>{
      const x=p.x,z=p.z-2,t=x*dx+z*dz;
      return t>0&&Math.abs(x*dz-z*dx)<Math.abs(dz)*boxes[i].w+Math.abs(dx)*boxes[i].d&&p.h+p.y>1.5+t*slope;
    }).map(p=>p.key);
    return {turn,blockedBy};
  });
  if(views.every(v=>v.blockedBy.length))add(goals[4],'Square hidden from all eight directions','warning');
  const tris=w.items.reduce((n,p)=>n+p.parts.length*12+(triangles[p.id]??0)+
    (w.settings.loadouts?.[p.id]??[]).reduce((sum,id)=>sum+(triangles[id]??0),0),0);
  if(tris>w.settings.budget)add(goals[0],'Scene exceeds the triangle budget','warning');
  // Ordered traversal pads are opt-in. Check edge-to-edge gaps, independently of the ground flood.
  const pads=solids.filter(p=>p.kind==='jump');
  for(let i=1;i<pads.length;i++){
    const a=bounds(pads[i-1]),b=bounds(pads[i]);
    const gap=Math.hypot(Math.max(0,Math.abs(a.x-b.x)-a.w-b.w),Math.max(0,Math.abs(a.z-b.z)-a.d-b.d));
    if(gap>w.settings.jump)add(pads[i],'Jump from '+pads[i-1].key+' spans '+round(gap)+' units');
  }
  return {seed:w.settings.seed,findings,views,triangles:tris,reachable:goals.filter(g=>grid[index(g)]===2).length,goals:goals.length,walkableArea:queue.length/4};
}
