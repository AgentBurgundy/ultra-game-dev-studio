import {modelIssue} from './modelQuality.ts';

type ModelTask='rig'|'animation';

// Inspect the common, immutable copy rather than a lane's working input.
export function sourceIssue(data:ArrayBuffer,kind:ModelTask) {
  return modelIssue(data,kind==='animation'?'rigging':'model-3d');
}

export async function digestOf(data:ArrayBuffer) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)));
}

function stable(value:any):string {
  if(Array.isArray(value))return '['+value.map(stable).join(',')+']';
  if(value&&typeof value==='object')return '{'+Object.keys(value).filter(k=>!['name','extras'].includes(k))
    .sort().map(k=>JSON.stringify(k)+':'+stable(value[k])).join(',')+'}';
  return JSON.stringify(value)??'null';
}

// Compare the logical contents of dense accessors. Buffer offsets, unrelated
// metadata and byte stride often change when a DCC writes the file again.
async function describe(data:ArrayBuffer,keepRig:boolean) {
  const length=new DataView(data).getUint32(12,true),base=28+length;
  const doc=JSON.parse(new TextDecoder().decode(new Uint8Array(data,20,length)));
  const ids=new Map<number,string>();
  let budget=128*1024*1024;
  async function hash(id:number) {
    if(ids.has(id))return ids.get(id)!;
    const a=doc.accessors?.[id],v=doc.bufferViews?.[a?.bufferView];
    const components:Record<string,number>={SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT4:16};
    const width=components[a?.type]*({5121:1,5123:2,5125:4,5126:4} as Record<number,number>)[a?.componentType];
    const stride=v?.byteStride??width,off=(v?.byteOffset??0)+(a?.byteOffset??0);
    if(!width||!v||v.buffer!==0||a.sparse||!Number.isSafeInteger(stride)||stride<width||
      !Number.isSafeInteger(off)||off<0||!Number.isSafeInteger(a.count)||a.count<1||
      base+off+(a.count-1)*stride+width>data.byteLength||(budget-=a.count*width)<0)
      throw Error('Unsupported or oversized character data in accessor #'+id+'.');
    const raw=new Uint8Array(data,base+off,(a.count-1)*stride+width);
    const dense=new Uint8Array(a.count*width);
    if(stride===width)dense.set(raw);
    else for(let i=0;i<a.count;i++)dense.set(raw.subarray(i*stride,i*stride+width),i*width);
    const key=[a.type,a.componentType,!!a.normalized,...await digestOf(dense.buffer)].join('/');
    ids.set(id,key);
    return key;
  }
  const nodes=new Set<number>(),parents=new Map<number,number>();
  const stack:number[]=[...doc.scenes[doc.scene??0].nodes];
  while(stack.length){
    const id=stack.pop()!;
    if(nodes.has(id))throw Error('Invalid GLB hierarchy.');
    nodes.add(id);
    for(const child of doc.nodes[id].children??[]){parents.set(child,id);stack.push(child)}
  }
  function ancestry(id:number){
    const path=[];
    while(id!==undefined) {
      const n=doc.nodes[id];
      path.unshift([n.name??'',n.matrix??[n.translation??[0,0,0],n.rotation??[0,0,0,1],n.scale??[1,1,1]]]);
      if(path.length>512)throw Error('The joint hierarchy is too deep to compare.');
      id=parents.get(id)!;
    }
    return path;
  }
  const geometry:string[]=[],materials:string[]=[],bindings:string[]=[],motion:string[]=[];
  for(const id of nodes){
    const node=doc.nodes[id];
    if(node.mesh==null)continue;
    const skin=keepRig&&node.skin!=null?doc.skins[node.skin]:undefined;
    const bind=skin?stable([skin.joints.map(ancestry),skin.inverseBindMatrices!=null?await hash(skin.inverseBindMatrices):null]):'';
    for(const p of doc.meshes[node.mesh].primitives){
      const shape=stable([await hash(p.attributes.POSITION),p.indices==null?null:await hash(p.indices),p.mode??4]);
      geometry.push(shape);
      materials.push(stable([shape,p.material==null?null:doc.materials[p.material]]));
      if(keepRig){
        const weights=[];
        for(let i=0;p.attributes['JOINTS_'+i]!=null;i++){
          weights.push([await hash(p.attributes['JOINTS_'+i]),await hash(p.attributes['WEIGHTS_'+i])]);
        }
        bindings.push(stable([shape,bind,weights,ancestry(id)]));
      }
    }
  }
  for(const clip of doc.animations??[]){
    const tracks=[];
    for(const track of clip.channels??[]){
      if(!['rotation','translation','scale'].includes(track.target.path))continue;
      const s=clip.samplers[track.sampler];
      tracks.push(stable([doc.nodes[track.target.node]?.name??track.target.node,track.target.path,
        s.interpolation??'LINEAR',await hash(s.input),await hash(s.output)]));
    }
    motion.push(stable(tracks.sort()));
  }
  return {geometry:geometry.sort(),materials:materials.sort(),bindings:bindings.sort(),motion,
    first:doc.animations?.[0]?.name?.trim()};
}

export async function trialModelIssue(source:ArrayBuffer,result:ArrayBuffer,kind:ModelTask):Promise<string|undefined>{
  const original=sourceIssue(source,kind);
  if(original)return 'Invalid source · '+original;
  const issue=modelIssue(result,'animation',0);
  if(issue)return 'First take · '+issue;
  try{
    const before=await describe(source,kind==='animation');
    const after=await describe(result,kind==='animation');
    if(kind==='animation'&&!after.first)return 'Give the new first animation take a name.';
    const problems:string[]=[];
    for(const [key,label] of [['geometry','rest geometry'],['materials','material slots'],['bindings','joint hierarchy, bind pose or skin weights']] as const){
      if(before[key].length!==after[key].length||before[key].some((v,i)=>after[key][i]!==v))problems.push(label);
    }
    if(problems.length)return 'Source changed · '+problems.join(' · ')+'. Preserve these parts before importing.';
    if(before.motion.includes(after.motion[0]))return 'The first take repeats source motion. Export a new take first.';
  }catch(e){return 'Could not verify the original character. '+(e instanceof Error?e.message:'Check its GLB data.')}
}
