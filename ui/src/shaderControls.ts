export type Bindings = Record<string,string|number>;
export type Control =
  | {name:string;kind:'float';min:number;max:number;step:number;value:number}
  | {name:string;kind:'color'|'texture';value:string};
const builtin=new Set(['uTime','uResolution','uParam','uColorA','uColorB',...Object.getOwnPropertyNames(Object.prototype)]);

export function assetPath(value:unknown):value is string {
  return typeof value==='string' && value.length>0 && value.length<=1024 &&
    !/[:\\\x00-\x1f<>|?*"]/.test(value) && !value.split('/').some(p=>!p||p.startsWith('.'));
}

export function validBindings(values:unknown){
  return !!values && typeof values==='object' && !Array.isArray(values) &&
    Object.entries(values).every(([key,value])=>/^[A-Za-z_]\w*$/.test(key)&&!builtin.has(key)&&
      (Number.isFinite(value)||value===''||typeof value==='string'&&(/^#[a-f\d]{6}$/i.test(value)||
        assetPath(value)&&/\.(?:png|jpe?g|webp)$/i.test(value))));
}

// Read an optional same-line annotation without ever evaluating shader text.
// Declarations shared by both stages produce a single uniform.
export function shaderControls(vertex:string,fragment:string,values:Bindings={}):Control[]{
  const result:Control[]=[];
  const seen=new Set(builtin);
  const code=(vertex+'\n'+fragment).replace(/\/\*[\s\S]*?\*\//g,' ');
  for(const line of code.split(/\r?\n/)){
    const [source,note='']=line.split('//',2);
    const declarations=[...source.matchAll(/\buniform\s+(?:(?:lowp|mediump|highp)\s+)?(float|vec3|sampler2D)\s+([a-zA-Z_]\w*(?:\s*,\s*[a-zA-Z_]\w*)*)\s*;/g)];
    for(const [,type,names] of declarations){
      const hint=declarations[declarations.length-1][2]===names?note:'';
      for(const name of names.split(/\s*,\s*/)){
        if(seen.has(name))continue;
        seen.add(name);
        const value=values[name];
        if(type==='float'){
          const args=hint.match(/@range\s*\(([^)]+)\)/i)?.[1].split(',').map(Number)??[];
          const [min,max]=Number.isFinite(args[0])&&Number.isFinite(args[1])&&args[1]>args[0]&&
            Number.isFinite(args[1]-args[0])?[args[0],args[1]]:[0,1];
          const initial=Number.isFinite(args[2])?args[2]:min;
          const step=Number.isFinite(args[3])&&args[3]>0?args[3]:(max-min)/100;
          result.push({name,kind:'float',min,max,step,value:Math.max(min,Math.min(max,typeof value==='number'&&Number.isFinite(value)?value:initial))});
        }else if(type==='vec3'){
          const fallback=hint.match(/@color\s*\(?\s*(#[a-f\d]{6})/i)?.[1]??'#ffffff';
          result.push({name,kind:'color',value:typeof value==='string'&&/^#[a-f\d]{6}$/i.test(value)?value:fallback});
        }else result.push({name,kind:'texture',value:assetPath(value)&&/\.(png|jpe?g|webp)$/i.test(value)?value:''});
      }
    }
  }
  return result;
}

export function bindingValues(controls:Control[]):Bindings {
  return Object.fromEntries(controls.map(c=>[c.name,c.value]));
}
