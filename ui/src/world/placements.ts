import {facade,place,rotate,snap,type Edits,type Place} from './layout.ts';
import {distance,quantize,type Ground} from './route.ts';
import type {Piece} from './kit.ts';

export type PlacementGrid='Free'|'0.5 m'|'1 m'|'Sockets';
export const spacing=(mode:PlacementGrid)=>parseFloat(mode)||0;

// Selecting a child still moves the complete assembly. Detach it explicitly to edit it alone.
export function rootKey(items:Place[],key:string){
  const parents=new Map(items.map(p=>[p.key,p.parent]));
  for(let i=0;i<items.length;i++){
    const parent=parents.get(key);
    if(!parent)return key;
    key=parent;
  }
  return key;
}
export function members(items:Place[],keys:string[]){
  const roots=new Set(keys.map(k=>rootKey(items,k)));
  const children=new Map<string,Place[]>();
  for(const p of items)if(p.parent){
    const list=children.get(p.parent)??[];
    list.push(p);
    children.set(p.parent,list);
  }
  const result=items.filter(p=>roots.has(p.key));
  for(const p of result)for(const child of children.get(p.key)??[])if(!roots.has(child.key)){
    roots.add(child.key);result.push(child);
  }
  return result;
}
export function socketsOf(p:Place,kit:Map<string,Piece>){
  return p.kind==='building'?facade:kit.get(p.id)?.sockets??[];
}
export function anchors(items:Place[],kit:Map<string,Piece>,exclude:string[]=[]){
  const occupied=new Set(items.filter(p=>p.parent&&p.socket&&!exclude.includes(p.key)).map(p=>p.parent+':'+p.socket));
  return items.flatMap(host=>exclude.includes(host.key)?[]:socketsOf(host,kit).flatMap((s,i,all)=>{
    if(occupied.has(host.key+':'+s.name)||all.findIndex(a=>a.name===s.name)!==i)return [];
    const point=snap(host,s,host);
    return [{host,s,point}];
  }));
}
export function destination(p:Place,at:Ground,mode:PlacementGrid,targets:ReturnType<typeof anchors>){
  const dest={...p,...quantize(at,spacing(mode)),parent:undefined,socket:undefined};
  if(mode==='Sockets'){
    let radius=1.25,closest;
    for(const t of targets){
      const d=distance(at,t.point);
      if(d<radius){closest=t;radius=d}
    }
    if(closest)return snap(closest.host,closest.s,dest);
  }
  return dest;
}
export function drop(items:Place[],kit:Map<string,Piece>,asset:Piece,key:string,at:Ground,mode:PlacementGrid){
  return destination(place(asset,key,at.x,at.z),at,mode,mode==='Sockets'?anchors(items,kit):[]);
}

// Capture one immutable delta for a whole assembly, including nested socket chains.
export function transform(items:Place[],kit:Map<string,Piece>,keys:string[],to:Place|null):Edits{
  const group=members(items,keys),pivot=group.find(p=>p.key===rootKey(items,keys[0]));
  const edits:Edits={};
  if(!pivot)return edits;
  if(!to){for(const p of group)edits[p.key]=null;return edits}
  const dt=to.turn-pivot.turn;
  for(const p of group){
    const parent=p.parent&&edits[p.parent];
    if(parent){
      const socket=socketsOf(parent,kit).find(s=>s.name===p.socket);
      edits[p.key]=socket?snap(parent,socket,p):{...p,x:parent.x,y:parent.y,z:parent.z,turn:parent.turn};
    }else if(p===pivot)edits[p.key]=to;
    else {
      const [x,z]=rotate(p.x-pivot.x,p.z-pivot.z,dt);
      edits[p.key]={...p,x:to.x+x,y:p.y+to.y-pivot.y,z:to.z+z,turn:(p.turn+dt+8)%8};
    }
  }
  return edits;
}

export type History<T>={undo:T[];present:T;redo:T[]};
export function historyStep<T>(h:History<T>,direction:'undo'|'redo'):History<T>{
  const from=h[direction];
  if(!from.length)return h;
  const to=direction==='undo'?'redo':'undo';
  return {...h,[direction]:from.slice(0,-1),[to]:[...h[to],h.present],present:from[from.length-1]};
}
export function remember<T>(h:History<T>,next:T):History<T>{
  return {undo:[...h.undo.slice(-49),h.present],present:next,redo:[]};
}
