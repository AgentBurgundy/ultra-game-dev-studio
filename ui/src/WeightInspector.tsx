import {useLayoutEffect,useMemo,useState} from 'react';
import * as THREE from 'three';
import {influences,oppositeJoint} from './skinWeights';

export type RigView={asset:THREE.Object3D;cam:THREE.Camera;canvas:HTMLCanvasElement;unsupported?:string};
export function WeightInspector({view,flat}:{view:RigView;flat:boolean}){
  const {asset,cam,canvas}=view;
  const meshes=useMemo(()=>{
    const list:THREE.SkinnedMesh[]=[];
    asset.traverse(o=>{
      if(o instanceof THREE.SkinnedMesh&&o.skeleton.bones.length&&o.geometry.getAttribute('skinIndex')?.itemSize===4&&
         o.geometry.getAttribute('skinWeight')?.itemSize===4)list.push(o);
    });
    return list;
  },[asset]);
  const [part,setPart]=useState(0),[joint,setJoint]=useState(0),[vertex,setVertex]=useState(0);
  const [active,setActive]=useState(false),[mirror,setMirror]=useState(false),[solo,setSolo]=useState(false);
  const mesh=meshes[part];
  const names=mesh?.skeleton.bones.map((bone,i)=>bone.name||'Joint '+i)??[];
  const opposite=oppositeJoint(names,joint),other=mirror?opposite:-1;
  const count=mesh?.geometry.getAttribute('position').count??0;
  const enabled=active&&!flat&&!view.unsupported&&!!mesh;
  useLayoutEffect(()=>{
    if(!enabled)return;
    const geometry=new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute([0,0,0],3));
    const dot=new THREE.Points(geometry,new THREE.PointsMaterial({
      size:7,sizeAttenuation:false,color:0xffce6b,depthTest:false,transparent:true,
    }));
    dot.renderOrder=12;dot.frustumCulled=false;
    mesh.add(dot);
    // Follow the skinned position during playback as well as at rest.
    dot.onBeforeRender=()=>{
      mesh.getVertexPosition(vertex,dot.position);
      dot.updateMatrixWorld();
    };
    return ()=>{dot.removeFromParent();dot.material.dispose();geometry.dispose()};
  },[enabled,mesh,vertex]);
  useLayoutEffect(()=>{
    if(!enabled)return;
    const geometry=mesh.geometry,material=mesh.material;
    // Geometry and materials may be shared between several meshes. Leave the originals untouched.
    const copy=geometry.clone();
    const colors=new Float32Array(count*4);
    const weights=geometry.getAttribute('skinWeight'),indices=geometry.getAttribute('skinIndex');
    for(let i=0;i<count;i++){
      let a=0,b=0;
      for(let j=0;j<4;j++){
        const id=indices.getComponent(i,j);
        if(id===joint)a+=weights.getComponent(i,j);
        if(id===other)b+=weights.getComponent(i,j);
      }
      colors[4*i]=.018+b*.68;colors[4*i+1]=.012+a*.95+b*.14;
      colors[4*i+2]=.045+a*.62+b*.82;colors[4*i+3]=a+b>0?1:0;
    }
    copy.setAttribute('color',new THREE.BufferAttribute(colors,4));
    const heat=new THREE.MeshBasicMaterial({side:THREE.DoubleSide,vertexColors:true,alphaTest:solo?.01:0});
    mesh.geometry=copy;mesh.material=heat;
    const hidden:THREE.Object3D[]=[];
    if(solo)asset.traverse(obj=>{
      if(obj instanceof THREE.Mesh&&obj!==mesh&&obj.visible&&!obj.getObjectById(mesh.id)){
        hidden.push(obj);obj.visible=false;
      }
    });
    const ray=new THREE.Raycaster(),pt=new THREE.Vector3();
    let down:THREE.Vector2|undefined;
    function start(e:PointerEvent){down=new THREE.Vector2(e.clientX,e.clientY)}
    function pick(e:PointerEvent){
      if(!down||down.distanceTo(new THREE.Vector2(e.clientX,e.clientY))>4||e.button!==0)return;
      const rect=canvas.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(2*(e.clientX-rect.left)/rect.width-1,1-2*(e.clientY-rect.top)/rect.height),cam);
      mesh.computeBoundingSphere();
      for(const hit of ray.intersectObject(mesh,false)){
        if(!hit.face)continue;
        const {a,b,c}=hit.face;
        const candidates=[a,b,c].filter(i=>!solo||colors[4*i+3]>0);
        if(!candidates.length)continue;
        const distance=(i:number)=>mesh.localToWorld(mesh.getVertexPosition(i,pt)).distanceToSquared(hit.point);
        setVertex(candidates.sort((i,j)=>distance(i)-distance(j))[0]);
        break;
      }
    }
    canvas.addEventListener('pointerdown',start);canvas.addEventListener('pointerup',pick);
    return ()=>{
      canvas.removeEventListener('pointerdown',start);canvas.removeEventListener('pointerup',pick);
      for(const obj of hidden)obj.visible=true;
      mesh.material=material;mesh.geometry=geometry;heat.dispose();copy.dispose();
    };
  },[enabled,mesh,asset,cam,canvas,joint,other,solo,count]);

  if(!mesh||view.unsupported)return <span role="status">Weights unavailable · {view.unsupported||'No supported skinned triangle mesh.'}</span>;
  const contributions=enabled?influences(mesh,vertex):new Map<number,number>();
  return <>
    <button className="deck-btn" aria-pressed={enabled} disabled={flat} onClick={()=>setActive(!active)}>Inspect weights</button>
    {enabled&&<>
      <select aria-label="Skinned mesh" value={part} onChange={e=>{setPart(Number(e.target.value));setJoint(0);setVertex(0)}}>
        {meshes.map((m,i)=><option key={i} value={i}>{i+1} · {m.name||'Mesh'}</option>)}
      </select>
      <select aria-label="Joint influence" value={joint} onChange={e=>setJoint(Number(e.target.value))}>
        {names.map((name,i)=><option key={i} value={i}>{i} · {name}</option>)}
      </select>
      <button className="deck-btn" aria-pressed={solo} onClick={()=>setSolo(!solo)}>Isolate</button>
      <button className="deck-btn" disabled={opposite<0} aria-pressed={other>=0} onClick={()=>setMirror(!mirror)}>{opposite<0?'No matching pair':'Compare '+names[opposite]}</button>
      <span>Click mesh or select vertex (gold)</span>
      <input type="number" aria-label="Vertex index" min={0} max={count-1} value={vertex} onChange={e=>setVertex(THREE.MathUtils.clamp(Math.floor(Number(e.target.value)),0,count-1))}/>
      <output aria-live="polite" style={{flexBasis:'100%',overflowWrap:'anywhere'}}>
        {[...new Set([joint,...(other>=0?[other]:[]),...contributions.keys()])].map(i=>
          <span key={i} style={{marginRight:14,color:i===joint?'#7bf5ca':i===other?'#e4a0ff':'#e1daed'}}>{i===joint?'◆ ':i===other?'◇ ':''}{names[i]} {(contributions.get(i)??0).toFixed(6)}</span>)}
      </output>
    </>}
  </>;
}
