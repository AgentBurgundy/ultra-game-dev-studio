// Production subset: one embedded, uncompressed GLB buffer, ordinary dense
// accessors. Inspect values, not just counts. This is not a renderer or a
// substitute for importing the model and checking the game camera.
const uint=(n:number)=>Number.isSafeInteger(n)&&n>=0;
function requireData(ok:unknown,reason:string):asserts ok{
  if(!ok)throw Error(reason);
}
export function modelIssue(bytes:ArrayBuffer,role:string,take?:number):string|undefined{
  try{
    const v=new DataView(bytes);
    const u32=(i:number)=>v.getUint32(i,true);
    const bin=20+u32(12);
    requireData(u32(0)===0x46546c67&&u32(4)===2&&u32(8)===v.byteLength&&u32(16)===0x4e4f534a&&
      bin%4===0&&u32(bin+4)===0x004e4942&&bin+8+u32(bin)===v.byteLength,'Expected a complete GLB 2.0 export.');
    const doc=JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,20,u32(12))));
    const length=doc.buffers?.[0]?.byteLength;
    requireData(doc.asset?.version==='2.0'&&doc.buffers.length===1&&uint(length)&&length>0&&length<=u32(bin)&&u32(bin)-length<=3&&
       !doc.buffers[0].uri&&!doc.images?.some((i:any)=>i.uri&&!i.uri.startsWith('data:')),'Embed all resources in the GLB.');
    // Cap work even if a malformed document repeatedly references the same view.
    let budget=32_000_000;
    function data(index:number,type:'SCALAR'|'VEC3'|'VEC4'|'MAT4',allowed:number[],normalized=false){
      const a=doc.accessors?.[index],view=doc.bufferViews?.[a?.bufferView];
      requireData(uint(index)&&a?.type===type&&uint(a.count)&&a.count&&!a.sparse&&uint(a.bufferView)&&view?.buffer===0&&
        allowed.includes(a.componentType)&&!!a.normalized===(normalized&&a.componentType!==5126),
        'Invalid '+type+' accessor #'+index+'. Use dense uncompressed tracks and geometry.');
      const kind=a.componentType;
      const size=kind===5121?1:kind===5123?2:4;
      const width={SCALAR:1,VEC3:3,VEC4:4,MAT4:16}[type];
      const stride=view.byteStride??width*size,offset=a.byteOffset??0,start=view.byteOffset??0;
      requireData(uint(start)&&uint(view.byteLength)&&start+view.byteLength<=length&&uint(offset)&&
        uint(stride)&&stride>=width*size&&stride%size===0&&(start+offset)%size===0&&
        offset+(a.count-1)*stride+width*size<=view.byteLength,'Invalid data bounds for accessor #'+index+'.');
      budget-=a.count*width;
      requireData(budget>=0,'Split the export into smaller assets for inspection.');
      const base=bin+8+start+offset;
      const read=(i:number,k=0):number=>{
        const p=base+stride*i+size*k;
        if(kind===5126)return v.getFloat32(p,true);
        const n=kind===5121?v.getUint8(p):kind===5123?v.getUint16(p,true):v.getUint32(p,true);
        return normalized?n/(kind===5121?255:65535):n;
      };
      return {count:a.count as number,read};
    }
    const skin=role==='rigging'||role==='animation';
    const nodes=new Set<number>();
    const pending=[...(doc.scenes?.[doc.scene??0]?.nodes??[])];
    while(pending.length){
      const id=pending.pop();
      requireData(uint(id)&&doc.nodes?.[id]&&!nodes.has(id),'Invalid node tree in the active scene.');
      nodes.add(id);
      for(const child of doc.nodes[id].children??[])pending.push(child);
    }
    const bound=new Set<number>();
    let mesh=false;
    for(const id of nodes){
      const node=doc.nodes[id];
      if(node.mesh==null||skin&&node.skin==null)continue;
      const primitives=doc.meshes?.[node.mesh]?.primitives;
      requireData(uint(node.mesh)&&primitives?.length,'Missing mesh primitives.');
      const joints:number[]=doc.skins?.[node.skin]?.joints;
      if(skin){
        requireData(uint(node.skin)&&Array.isArray(joints)&&joints.length,'No joints bound to node '+id+'.');
        const seen=new Set<number>();
        for(const j of joints){
          requireData(nodes.has(j)&&!seen.has(j),'Duplicate or disconnected skin joint #'+j+'.');
          seen.add(j);
        }
        const inv=doc.skins[node.skin].inverseBindMatrices;
        if(inv!=null){
          const matrices=data(inv,'MAT4',[5126]);
          requireData(matrices.count>=joints.length,'Missing inverse bind matrices.');
          for(let i=0;i<joints.length;i++)for(let k=0;k<16;k++)requireData(Number.isFinite(matrices.read(i,k)),'Invalid inverse bind matrix.');
        }
      }
      for(const p of primitives){
        const attr=p.attributes;
        const pos=data(attr.POSITION,'VEC3',[5126]);
        for(let i=0;i<pos.count;i++)for(let k=0;k<3;k++)requireData(Number.isFinite(pos.read(i,k)),'Non-finite vertex position.');
        const idx=p.indices==null?{count:pos.count,read:(i:number)=>i}:data(p.indices,'SCALAR',[5121,5123,5125]);
        const mode=p.mode??4;
        requireData([4,5,6].includes(mode)&&idx.count>=3&&(mode!==4||idx.count%3===0),'Export complete triangles.');
        let area=false;
        for(let i=0;i<idx.count;i++){
          const c=idx.read(i);
          requireData(c<pos.count,'Triangle index outside vertex buffer.');
          if(area||i<2||mode===4&&i%3!==2)continue;
          const a=idx.read(mode===6?0:i-2),b=idx.read(i-1);
          const x=pos.read(b)-pos.read(a),y=pos.read(b,1)-pos.read(a,1),z=pos.read(b,2)-pos.read(a,2);
          const u=pos.read(c)-pos.read(a),w=pos.read(c,1)-pos.read(a,1),t=pos.read(c,2)-pos.read(a,2);
          area=y*t!==z*w||z*u!==x*t||x*w!==y*u;
        }
        requireData(area,'Collapsed mesh. No triangle with visible area.');
        mesh=true;
        if(!skin)continue;
        const sets=[];
        for(let n=0;n===0||attr['JOINTS_'+n]!=null||attr['WEIGHTS_'+n]!=null;n++){
          const j=data(attr['JOINTS_'+n],'VEC4',[5121,5123]);
          const w=data(attr['WEIGHTS_'+n],'VEC4',[5121,5123,5126],true);
          requireData(j.count===pos.count&&w.count===pos.count,'Skin attribute counts differ from vertex count.');
          sets.push({j,w});
        }
        for(let i=0;i<pos.count;i++){
          let sum=0;
          for(const {j,w} of sets)for(let k=0;k<4;k++){
            const joint=j.read(i,k),weight=w.read(i,k);
            requireData(joint<joints.length,'Vertex '+i+' references joint '+joint+' outside its skin.');
            requireData(weight>=0&&weight<=1,'Invalid weight for joint '+joint+' on vertex '+i+'.');
            if(weight)bound.add(joints[joint]);
            sum+=weight;
          }
          requireData(Math.abs(sum-1)<.01,'Normalize skin weights on vertex '+i+'.');
        }
      }
    }
    requireData(mesh,skin?'No skinned mesh in the active scene.':'No mesh in the active scene.');
    if(role!=='animation')return;
    // Parent motion also drives weighted descendants.
    const parents=new Map<number,number>();
    for(const id of nodes)for(const c of doc.nodes[id].children??[])parents.set(c,id);
    for(const id of bound)if(parents.has(id))bound.add(parents.get(id)!);
    let movement=false;
    if(take!==undefined)requireData(doc.animations?.[take],'Missing deformation test clip.');
    for(const clip of take===undefined?doc.animations??[]:[doc.animations[take]]){
      const targets=new Set<string>();
      for(const track of clip.channels??[]){
        const {node,path}=track.target;
        if(!['translation','rotation','scale'].includes(path))continue;
        const key=node+'-'+path;
        requireData(nodes.has(node)&&!targets.has(key),'Unknown or duplicate animation target.');
        targets.add(key);
        const s=clip.samplers[track.sampler],cubic=s.interpolation==='CUBICSPLINE',rotation=path==='rotation';
        requireData(['LINEAR','STEP','CUBICSPLINE'].includes(s.interpolation??'LINEAR'),'Unknown interpolation mode.');
        const times=data(s.input,'SCALAR',[5126]);
        const values=data(s.output,rotation?'VEC4':'VEC3',[5126],rotation);
        requireData(values.count===times.count*(cubic?3:1),'Mismatched animation sample counts.');
        let prev=-1;
        for(let i=0;i<times.count;i++){
          const t=times.read(i);
          requireData(t>=0&&Number.isFinite(t)&&t>prev,'Key times must be finite, nonnegative and strictly increasing.');
          prev=t;
          let norm=0,diff=0,opposite=0;
          for(let k=0;k<(rotation?4:3);k++){
            const value=values.read(cubic?i*3+1:i,k),first=values.read(cubic?1:0,k);
            requireData(Number.isFinite(value),'Non-finite animation value.');
            norm+=value*value;diff+=(value-first)**2;opposite+=(value+first)**2;
            if(cubic){
              const incoming=values.read(i*3,k),outgoing=values.read(i*3+2,k);
              requireData(Number.isFinite(incoming)&&Number.isFinite(outgoing),'Invalid animation tangent.');
              if(bound.has(node)&&(i>0&&incoming!==0||i+1<times.count&&outgoing!==0))movement=true;
            }
          }
          if(rotation)requireData(Math.abs(norm-1)<.002,'Rotation keys must be unit quaternions.');
          // q and -q are the same orientation.
          if(bound.has(node)&&diff>1e-12&&(!rotation||opposite>1e-12))movement=true;
        }
      }
    }
    requireData(movement,'No changing motion on the weighted skeleton. Check bindings and export keyframes.');
  }catch(error){return error instanceof Error?error.message:'Unreadable GLB.'}
}
export const validModel=(bytes:ArrayBuffer,role:string)=>!modelIssue(bytes,role);
