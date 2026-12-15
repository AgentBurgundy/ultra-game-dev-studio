import * as T from 'three';

// Apply the built-in skinning chunks before the user's vertex displacement.
// This affects only the preview program. Source text stays portable, and a
// shader that supplies its own skinning remains in charge of its deformation.
export function skinVertex(source:string){
  if(/#include\s*<skinning_vertex>|\bskinIndex\b/.test(source))return source;
  const main=/\bvoid\s+main\s*\(\s*(?:void)?\s*\)\s*\{/;
  const code=source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,s=>' '.repeat(s.length));
  const match=main.exec(code);
  if(!match)return source;
  const end=match.index+match[0].length;
  return source.slice(0,match.index)+'\n'+[
    '#ifdef USE_SKINNING',
    '#include <skinning_pars_vertex>',
    'void studioPreviewPose(out vec3 p,out vec3 n){',
    'vec3 transformed=position;',
    'vec3 objectNormal=normal;',
    '#include <skinbase_vertex>',
    '#include <skinnormal_vertex>',
    '#include <skinning_vertex>',
    'p=transformed; n=objectNormal;',
    '}',
    '#endif',
    source.slice(match.index,end),
    '#ifdef USE_SKINNING',
    'vec3 position, normal;',
    'studioPreviewPose(position, normal);',
    '#endif',
    ''
  ].join('\n')+source.slice(end);
}

export function bindModel(scene:T.Object3D,animations:T.AnimationClip[],shader:T.Material){
  const meshes:{mesh:T.Mesh;original:T.Material|T.Material[];offset:number}[]=[];
  const slots:string[]=[];
  scene.traverse(node=>{
    if(!(node instanceof T.Mesh))return;
    meshes.push({mesh:node,original:node.material,offset:slots.length});
    for(const m of [node.material].flat())slots.push((node.name||'Mesh '+meshes.length)+' · '+(m.name||'Slot '+(slots.length+1)));
  });
  if(!meshes.length)throw Error('This asset contains no meshes.');
  const holder=new T.Group();
  const bounds=new T.Box3().setFromObject(scene);
  const span=bounds.getSize(new T.Vector3());
  const size=Math.max(span.x,span.y,span.z);
  if(!Number.isFinite(size)||!size)throw Error('This asset has no visible bounds.');
  holder.scale.setScalar(1.85/size);
  holder.position.copy(bounds.getCenter(new T.Vector3())).multiplyScalar(-holder.scale.x);
  holder.position.y+=0.95;
  holder.add(scene);
  const mixer=new T.AnimationMixer(scene);
  const clips=animations.map((a,i)=>a.name||'Clip '+(i+1));
  function select(slot:number|null){
    for(const {mesh,original,offset} of meshes){
      const index=slot===null?-1:slot-offset;
      if(Array.isArray(original)){
        mesh.material=index>=0&&index<original.length?original.map((m,i)=>i===index?shader:m):original;
      }else mesh.material=index===0?shader:original;
    }
  }
  return {holder,slots,clips,select,mixer,
    play(index:number,time:number){
      mixer.stopAllAction();
      if(animations[index]){
        mixer.clipAction(animations[index]).reset().play();
        mixer.setTime(time);
      }
    },
    dispose(){
      mixer.stopAllAction();
      mixer.uncacheRoot(scene);
      select(null);
      holder.remove(scene);
    }
  };
}
