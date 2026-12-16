import * as T from 'three';
import {arc,bounds,place,type Finding,type Place,type Survey,type World} from './layout.ts';
import {anchors,destination,members,rootKey,spacing,transform,type PlacementGrid} from './placements.ts';
import {quantize,segments,type Ground} from './route.ts';
import type {Piece} from './kit.ts';

export type PaletteDrag=(id:string,x:number,y:number,commit:boolean)=>void;
export type View={walk:boolean;finding?:Finding};
export type MapTools={
  mode:'Layout'|'Route'|'Checks'|'Overview';kit:Map<string,Piece>;grid:PlacementGrid;placing:string;cursor:string;
  view:View;survey:Survey;coverage:boolean;selection:string[];gridVisible?:boolean;
  select:(key:string,extend:boolean)=>void;move:(keys:string[],to:Place)=>void;
  place:(id:string,at:Ground)=>void;draw:(at:Ground)=>void;
  palette:{current:PaletteDrag|undefined};
};

function guides(world:World,t:MapTools,root:T.Scene,targets:ReturnType<typeof anchors>){
  const layer=new T.Group();
  root.add(layer);
  const paint=(color:number,opacity=1)=>new T.MeshBasicMaterial({color,transparent:true,opacity,depthWrite:false,depthTest:false});
  const point=(p:Ground,y=.1)=>new T.Vector3(p.x,y,p.z);
  function dot(at:Ground,color:number,size:number,height=.1){
    const m=new T.Mesh(new T.SphereGeometry(size,12,8),paint(color));
    m.position.copy(point(at,height));m.renderOrder=7;layer.add(m);
  }
  function line(pts:T.Vector3[],color:number,width=.06){
    const geo=new T.TubeGeometry(new T.CatmullRomCurve3(pts),Math.max(2,pts.length),width,6,false);
    const m=new T.Mesh(geo,paint(color));m.renderOrder=5;layer.add(m);
  }
  if(t.mode==='Layout'&&t.grid==='Sockets'){
    for(const a of targets)dot(a.point,0x80fff2,.15,a.point.y+.1);
  }
  if(t.gridVisible&&(t.mode==='Layout'||t.mode==='Route')){
    const step=spacing(t.grid)||1;
    const grid=new T.GridHelper(world.half*2,world.half*2/step,0x40376a,0xf4f3ff);
    grid.position.y=.045;grid.material.transparent=true;grid.material.opacity=.18;grid.material.depthWrite=false;
    layer.add(grid);
  }
  const route=world.settings.route,check=t.mode==='Checks';
  if(route&&(check||t.mode==='Route')){
    for(const z of route.zones){
      const m=new T.Mesh(new T.PlaneGeometry(z.size,z.size),paint(z.id===t.cursor?0xffc82e:0xff6192,.38));
      m.rotation.x=-Math.PI/2;m.position.copy(point(z));m.renderOrder=3;layer.add(m);
      const b=z.size/2,pts=[[-b,-b],[-b,b],[b,b],[b,-b],[-b,-b]];
      for(let i=0;i<4;i++)line(pts.slice(i,i+2).map(([x,y])=>point({x:z.x+x,z:z.z+y})),0xff6192);
    }
    for(const {a,b} of segments(route))line([point(a),point(b)],0x69f1e6);
    for(const p of route.points){
      if(p.kind==='bend')dot(p,0x4be4d1,.23);
      if(t.mode==='Route'&&p.id===t.cursor)dot(p,0xffca52,.38,.3);
    }
  }
  if(check||t.mode==='Route')for(const p of world.markers){
    const color=p.id==='spawn'?0x65ffc5:0xffdd8a;
    line([point(p,0),point(p,1.2)],color);
    dot(p,color,.25,1.2);
  }
  const {survey}=t;
  if(check&&t.coverage&&survey.coverage){
    const {grid,N}=survey.coverage,rgba=new Uint8Array(grid.length*4);
    grid.forEach((s,i)=>rgba.set(s===2?[37,246,198,72]:s===1?[236,84,93,75]:[242,166,52,130],i*4));
    const texture=new T.DataTexture(rgba,N,N);
    texture.flipY=true;texture.needsUpdate=true;
    const m=new T.Mesh(new T.PlaneGeometry(N/2,N/2),new T.MeshBasicMaterial({map:texture,transparent:true,depthWrite:false}));
    m.position.y=.04;m.rotation.x=-Math.PI/2;layer.add(m);
  }
  if(check){
    for(const j of survey.jumps)line(Array.from({length:33},(_,n)=>{
      const a=arc(j,n/32);return point(a,a.y+.1);
    }),j.blocked?0xff4968:0x52fff5,.09);
    const f=t.view.finding;
    if(f){
      if(f.from&&(f.x!==f.from.x||f.z!==f.from.z))line([point(f.from,.3),point(f,.3)],0xff795d);
      dot(f,0xff4968,.25,.55);
    }
  }
  return ()=>{
    layer.removeFromParent();
    layer.traverse(n=>{
      if(!(n instanceof T.Mesh||n instanceof T.GridHelper))return;
      n.geometry.dispose();n.material.map?.dispose();n.material.dispose();
    });
  };
}

export type MapState={focus:T.Vector3;zoom:number;visit?:View};
export function mapTools(element:HTMLCanvasElement,scene:T.Scene,camera:T.OrthographicCamera,world:World,
  nodes:Map<string,T.Group>,tools:()=>MapTools,state:MapState,solo:boolean,span:number,redraw:(shadows?:boolean)=>void=()=>{}){
  const eye=new T.PerspectiveCamera(68,1,.035,300),plane=new T.Plane(new T.Vector3(0,1,0),0);
  const keys=new Set<string>(),cursor=new T.Box3Helper(new T.Box3(),0x61fff1);
  const fill=new T.Mesh(new T.BoxGeometry(2,2,2),new T.MeshBasicMaterial({
    color:0x61fff1,depthWrite:false,depthTest:false,transparent:true,opacity:.17
  }));
  cursor.visible=false;cursor.renderOrder=9;fill.renderOrder=8;
  for(const m of [cursor.material].flat()){m.depthTest=false;m.transparent=true}
  cursor.add(fill);scene.add(cursor);
  const selectable=[...nodes.values()].filter(n=>n.userData.placement.kind!=='floor');
  const outlines:T.Box3Helper[]=[];
  let last:MapTools|undefined,removeGuides=()=>{},candidates:ReturnType<typeof anchors>=[];
  let yaw=0,pitch=-.12;
  const walking=()=>!solo&&tools().mode==='Checks'&&tools().view.walk;
  const screen=(x:number,y:number)=>{
    const rect=element.getBoundingClientRect();
    if(x<rect.left||x>rect.right||y<rect.top||y>rect.bottom)return;
    const ray=new T.Raycaster();
    ray.setFromCamera(new T.Vector2((x-rect.left)*2/rect.width-1,1-(y-rect.top)*2/rect.height),camera);
    const hit=ray.ray.intersectPlane(plane,new T.Vector3());
    if(hit)return {ray,at:{x:hit.x,z:hit.z}};
  };
  const pick=(ray:T.Raycaster)=>{
    for(const hit of ray.intersectObjects(selectable,true)){
      let n=hit.object;
      while(n.parent&&!n.userData.placement)n=n.parent;
      if(n.userData.placement&&n.userData.placement.kind!=='floor')return rootKey(world.items,n.name);
    }
    return '';
  };
  function hideCursor(){
    if(cursor.visible){cursor.visible=false;redraw()}
    if(element.style)element.style.cursor=!solo&&(tools().mode==='Route'||tools().mode==='Layout'&&tools().placing)?'crosshair':'';
  }
  function preview(id:string,at:Ground){
    const t=tools(),p=t.kit.get(id),grid=t.mode==='Route'&&t.grid==='Sockets'?'Free':t.grid;
    const pos=p?destination(place(p,'',at.x,at.z),at,grid,candidates):undefined;
    const base=pos?bounds(pos):{...quantize(at,spacing(grid)),w:.275,d:.275};
    const height=pos?.h??.12;
    cursor.box.setFromCenterAndSize(new T.Vector3(base.x,(pos?.y??0)+height/2,base.z),new T.Vector3(base.w*2,height,base.d*2));
    cursor.visible=true;fill.visible=true;redraw();
  }
  const dragPalette:PaletteDrag=(id,x,y,commit)=>{
    const pt=screen(x,y),t=tools();
    if(t.mode!=='Layout'||!pt||!id){hideCursor();return}
    if(commit){hideCursor();t.place(id,pt.at)}
    else preview(id,pt.at);
  };
  const palette=tools().palette;
  if(!solo)palette.current=dragPalette;
  let drag:{x:number;y:number;x0:number;y0:number;at:Ground;keys:string[];hit:string;root?:Place;targets:typeof candidates;
    moved:boolean;to?:Place;id:number;pan:boolean}|undefined;
  function down(e:PointerEvent){
    if(drag||e.button>1)return;
    const pt=screen(e.clientX,e.clientY);
    if(!pt)return;
    element.focus({preventScroll:true});
    element.setPointerCapture(e.pointerId);
    const t=tools(),pan=solo||e.button===1||e.altKey||t.mode==='Checks'||t.mode==='Overview';
    const hit=pan||t.mode==='Route'||t.placing?'':pick(pt.ray);
    const selection=t.selection.includes(hit)?[hit,...t.selection.filter(k=>k!==hit)]:[hit];
    const root=hit?world.items.find(p=>p.key===hit):undefined;
    hideCursor();
    drag={x:e.clientX,y:e.clientY,x0:e.clientX,y0:e.clientY,at:pt.at,keys:selection,hit,root,moved:false,id:e.pointerId,pan,
      targets:root&&t.grid==='Sockets'?anchors(world.items,t.kit,members(world.items,selection).map(p=>p.key)):[]};
  }
  function position(group:Place[]){
    for(const p of group){
      const n=nodes.get(p.key);
      if(n){n.position.set(p.x,p.y,p.z);n.rotation.y=p.turn*Math.PI/4;n.updateMatrixWorld()}
    }
    for(const box of outlines)box.box.setFromObject(nodes.get(box.userData.key)!);
    redraw(true);
  }
  // Translate the camera along the ground so rotating the view preserves the same pivot.
  function pan(dx:number,dy:number){
    const scale=span/element.clientHeight/state.zoom;
    const normal=new T.Vector3(0,0,1).applyQuaternion(camera.quaternion);
    const up=camera.up.clone().addScaledVector(normal,-camera.up.y/normal.y);
    state.focus.addScaledVector(new T.Vector3(1,0,0).applyQuaternion(camera.quaternion),dx*scale);
    state.focus.addScaledVector(up,dy*scale);
    redraw();
  }
  function move(e:PointerEvent){
    const t=tools(),pt=screen(e.clientX,e.clientY);
    if(!drag){
      if(!pt||solo||t.mode==='Checks'||t.mode==='Overview')return;
      if(t.mode==='Route'||t.placing)preview(t.placing,pt.at);
      else {
        const hit=pick(pt.ray),node=nodes.get(hit);
        if(!node){hideCursor();return}
        if(element.style)element.style.cursor='move';
        if(t.selection.includes(hit)){if(cursor.visible){cursor.visible=false;redraw()}return}
        if(cursor.visible&&!fill.visible&&cursor.userData.key===hit)return;
        cursor.userData.key=hit;cursor.box.setFromObject(node);
        cursor.visible=true;fill.visible=false;redraw();
      }
      return;
    }
    if(drag.id!==e.pointerId)return;
    if(!drag.moved&&Math.hypot(e.clientX-drag.x0,e.clientY-drag.y0)<4)return;
    drag.moved=true;
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
    if(walking()){yaw+=dx*.006;pitch=T.MathUtils.clamp(pitch-dy*.006,-1.2,1.2)}
    else if(drag.root&&pt){
      const p=drag.root;
      drag.to=destination(p,{x:p.x+pt.at.x-drag.at.x,z:p.z+pt.at.z-drag.at.z},t.grid,drag.targets);
      position(Object.values(transform(world.items,t.kit,drag.keys,drag.to)).filter((v):v is Place=>!!v));
    }else if(!drag.root)pan(-dx,dy);
    drag.x=e.clientX;drag.y=e.clientY;
  }
  function finish(e:PointerEvent){
    if(!drag||drag.id!==e.pointerId)return;
    const t=tools(),d=drag;drag=undefined;
    const pt=screen(e.clientX,e.clientY);
    if(e.type!=='pointerup'||!pt){if(d.root)position(world.items);return}
    if(d.pan)return;
    if(d.moved){if(d.to)t.move(d.keys,d.to);return}
    if(t.mode==='Route')t.draw(pt.at);
    else if(t.placing)t.place(t.placing,pt.at);
    else t.select(d.hit,e.shiftKey);
  }
  function zoomBy(factor:number,dx=0,dy=0){
    const next=T.MathUtils.clamp(state.zoom*factor,.28,10);
    const ratio=1-state.zoom/next;
    pan(dx*ratio,dy*ratio);
    state.zoom=next;
  }
  const wheel=(e:WheelEvent)=>{
    e.preventDefault();
    if(walking()||drag)return;
    const rect=element.getBoundingClientRect();
    const dy=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?rect.height:1);
    zoomBy(Math.exp(-dy*.0015),e.clientX-rect.left-rect.width/2,rect.top+rect.height/2-e.clientY);
  };
  const handleKey=(e:KeyboardEvent)=>{
    if(!walking()||e.ctrlKey||e.altKey||e.metaKey||!['KeyA','KeyD','KeyW','KeyS','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code))return;
    e.preventDefault();e.stopPropagation();
    if(e.type==='keyup')keys.delete(e.code);else keys.add(e.code);
  };
  element.addEventListener('wheel',wheel,{passive:false});
  element.onpointerdown=down;element.onpointermove=move;element.onpointerup=finish;
  element.onpointercancel=finish;element.onlostpointercapture=finish;
  element.onpointerleave=hideCursor;
  element.onkeydown=element.onkeyup=handleKey;
  element.onblur=()=>keys.clear();
  function disposeOutlines(){for(const box of outlines){box.removeFromParent();box.dispose()}outlines.length=0}
  function frame(dt:number,aspect:number,height=span){
    span=height;
    const t=tools();
    if(solo)return;
    if(!last||last.mode!==t.mode||last.cursor!==t.cursor||last.coverage!==t.coverage||last.grid!==t.grid||
      last.view!==t.view||last.survey!==t.survey||last.gridVisible!==t.gridVisible){
      removeGuides();redraw();
      candidates=t.grid==='Sockets'?anchors(world.items,t.kit):[];
      removeGuides=guides(world,t,scene,candidates);
    }
    if(last?.placing!==t.placing||last?.mode!==t.mode||last?.grid!==t.grid||last?.selection!==t.selection)hideCursor();
    if(!last||last.mode!==t.mode||last.selection!==t.selection||last.view!==t.view){
      disposeOutlines();redraw();
      const ids=t.mode==='Layout'?t.selection:t.mode==='Checks'&&t.view.finding?.key?[t.view.finding.key]:[];
      for(const p of members(world.items,ids)){
        const node=nodes.get(p.key);if(!node)continue;
        const box=new T.Box3Helper(new T.Box3().setFromObject(node),t.mode==='Checks'?0xff224a:0xffe77a);
        for(const m of [box.material].flat()){m.depthTest=false;m.transparent=true}
        box.renderOrder=9;box.userData.key=p.key;
        scene.add(box);outlines.push(box);
      }
    }
    if(state.visit!==t.view||(!last&&walking())){
      state.visit=t.view;keys.clear();
      const f=t.view.finding;
      if(walking()){
        const at=f??world.markers[0];
        const dx=at.x-(f?.from?.x??at.x),dz=at.z-(f?.from?.z??at.z);
        yaw=dx||dz?Math.atan2(dx,-dz):0;pitch=-.18;
        const height=f?.from&&'y' in f.from?Number(f.from.y):0;
        eye.position.set(at.x-(f?Math.sin(yaw)*3:0),1.6+height,at.z+(f?Math.cos(yaw)*3:0));
        element.focus({preventScroll:true});
      }else if(f){
        state.focus.set(f.x,.7,f.z);state.zoom=T.MathUtils.clamp(span/10,.4,8);
      }
    }
    last=t;
    if(!walking())return;
    yaw+=dt*1.9*(+keys.has('ArrowRight')-+keys.has('ArrowLeft'));
    const ahead=+(keys.has('KeyW')||keys.has('ArrowUp'))-+(keys.has('KeyS')||keys.has('ArrowDown'));
    const side=+keys.has('KeyD')-+keys.has('KeyA'),stride=dt*4/Math.max(1,Math.hypot(side,ahead));
    const x=eye.position.x+stride*(Math.sin(yaw)*ahead+Math.cos(yaw)*side),z=eye.position.z+stride*(-Math.cos(yaw)*ahead+Math.sin(yaw)*side);
    const cov=t.survey.coverage;
    if(cov&&Math.abs(x)<world.half&&Math.abs(z)<world.half){
      const offset=world.half*2;
      if(cov.grid[Math.round(2*x)+offset+(Math.round(2*z)+offset)*cov.N]!==1)eye.position.set(x,eye.position.y,z);
    }
    eye.rotation.set(pitch,-yaw,0,'YXZ');
    eye.aspect=aspect;eye.updateProjectionMatrix();
    return eye;
  }
  function dispose(){
    if(palette.current===dragPalette)palette.current=undefined;
    hideCursor();cursor.removeFromParent();cursor.dispose();fill.geometry.dispose();fill.material.dispose();
    removeGuides();disposeOutlines();
    element.removeEventListener('wheel',wheel);
    element.onpointerdown=element.onpointermove=element.onpointerup=element.onpointercancel=element.onlostpointercapture=element.onpointerleave=null;
    element.onkeydown=element.onkeyup=element.onblur=null;
    if(element.style)element.style.cursor='';
  }
  return {frame,zoomBy,dispose};
}
