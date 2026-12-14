// Tiny embedded mesh used by the asset and scheduler checks.
export function rigExample(){
  const bin=Buffer.concat([
    Buffer.from(new Float32Array([0,0,0,1,0,0,0,1,0]).buffer),
    Buffer.alloc(12), // joint index 0 on all three vertices
    Buffer.from(new Float32Array([1,0,0,0,1,0,0,0,1,0,0,0]).buffer),
    Buffer.from(new Float32Array([0,1]).buffer),
    Buffer.from(new Float32Array([0,0,0,1,0,0,1,0]).buffer)
  ]);
  const glb=(doc,body=bin)=>{
    const json=Buffer.from(JSON.stringify(doc));
    const padded=(json.length+3)&~3;
    const buf=new ArrayBuffer(20+padded+(body?8+body.length:0));
    new Uint32Array(buf,0,5).set([0x46546c67,2,buf.byteLength,padded,0x4e4f534a]);
    new Uint8Array(buf,20,padded).fill(32).set(json);
    if(body){
      new Uint32Array(buf,20+padded,2).set([body.length,0x004e4942]);
      new Uint8Array(buf,28+padded).set(body);
    }
    return buf;
  };
  const doc={asset:{version:'2.0'},scene:0,scenes:[{nodes:[0,1]}],
    buffers:[{byteLength:bin.length}],
    bufferViews:[[0,36],[36,12],[48,48],[96,8],[104,32]].map(([byteOffset,byteLength])=>({buffer:0,byteOffset,byteLength})),
    accessors:[
      {bufferView:0,componentType:5126,type:'VEC3',count:3,min:[0,0,0],max:[1,1,0]},
      {bufferView:1,componentType:5121,type:'VEC4',count:3},
      {bufferView:2,componentType:5126,type:'VEC4',count:3},
      {bufferView:3,componentType:5126,type:'SCALAR',count:2,min:[0],max:[1]},
      {bufferView:4,componentType:5126,type:'VEC4',count:2}],
    meshes:[{primitives:[{attributes:{POSITION:0,JOINTS_0:1,WEIGHTS_0:2}}]}],
    nodes:[{mesh:0},{name:'hip'}]};
  return {bin,doc,glb};
}
