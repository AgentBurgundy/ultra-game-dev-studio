import { DEFAULT_VERTEX, GAME_FRAME, SHADER_TEMPLATES, type MeshKind, type ShaderTemplate } from './shaderdata.ts';
import {assetPath,validBindings,type Bindings} from './shaderControls.ts';

export type ShaderDraft = {
  kind: 'shader';
  version: 1;
  name: string;
  template: string;
  vertex: string;
  fragment: string;
  colorA: string;
  colorB: string;
  param: number;
  mesh: MeshKind;
  speed: number;
  playing: boolean;
  grid: boolean;
  spin: boolean;
  bindings?: Bindings;
  model?: string;
  slot?: number;
  clip?: number;
};

export const shaderLimit = 128 * 1024;
export const meshOptions: {id: MeshKind;label: string}[] = [
  {id:'sphere',label:'Sphere'}, {id:'cube',label:'Cube'}, {id:'plane',label:'Plane'},
  {id:'knot',label:'Knot'}, {id:'character',label:'Character'},
];
export const rates = [0.25, 0.5, 1, 1.5, 2];
export const findTemplate = (id: string | null) => id===GAME_FRAME.id?GAME_FRAME:SHADER_TEMPLATES.find(t => t.id === id);
export function lastMeshTemplate(key:string){
  try{
    const previous=localStorage.getItem(key+':last-mesh');
    return SHADER_TEMPLATES.find(t=>t.id===previous)??SHADER_TEMPLATES[0];
  }catch{return SHADER_TEMPLATES[0]}
}

export function freshShader(t: ShaderTemplate): ShaderDraft {
  return {
    kind:'shader',version:1,name:t.title,template:t.id,mesh:t.mesh,
    vertex:t.vertex ?? DEFAULT_VERTEX,fragment:t.fragment,
    colorA:t.colorA,colorB:t.colorB,param:t.id===GAME_FRAME.id?0.8:0.5,speed:1,playing:true,grid:t.id!==GAME_FRAME.id,spin:false,
  };
}

export function parseShader(json: string | null): ShaderDraft | undefined {
  if (!json) return;
  try {
    const s = JSON.parse(json);
    if (s?.kind !== 'shader' || s.version !== 1 || !findTemplate(s.template) ||
      typeof s.name !== 'string' || s.name.length > 80 ||
      typeof s.vertex !== 'string' || typeof s.fragment !== 'string' ||
      s.bindings!==undefined&&!validBindings(s.bindings) ||
      s.template===GAME_FRAME.id&&(s.mesh!=='plane'||s.model!==undefined||s.bindings?.uGame!==undefined) ||
      s.model!==undefined&&(!assetPath(s.model)||!/\.glb$/i.test(s.model)) ||
      [s.slot,s.clip].some(n=>n!==undefined&&(!Number.isSafeInteger(n)||n<0)) ||
      ![s.colorA, s.colorB].every(c => typeof c === 'string' && /^#[\da-f]{6}$/i.test(c)) ||
      !Number.isFinite(s.param) || s.param < 0 || s.param > 1 ||
      !meshOptions.some(m => m.id === s.mesh) || !rates.includes(s.speed) ||
      ![s.playing, s.grid, s.spin].every(v => typeof v === 'boolean')) return;
    const {kind,version,name,template,vertex,fragment,colorA,colorB,param,mesh,speed,playing,grid,spin,bindings,model,slot,clip}=s;
    return {kind,version,name,template,vertex,fragment,colorA,colorB,param,mesh,speed,playing,grid,spin,
      ...(bindings&&{bindings}),...(model&&{model,slot:slot??0,clip:clip??0})};
  } catch {
    return;
  }
}

// One scratch copy per template. A saved piece receives its own revision key
// from the workspace, so editing it never changes the general lab drafts.
export function loadShader(key: string, initial?: string, template?: ShaderTemplate) {
  const piece = parseShader(initial ?? null);
  const warning = initial && !piece ? 'This piece is not a supported shader. Showing a local draft.' : '';
  try {
    const t = template ?? findTemplate(localStorage.getItem(key)) ?? findTemplate(piece?.template ?? null) ?? SHADER_TEMPLATES[0];
    const local = parseShader(localStorage.getItem(key + ':' + t.id));
    const draft = local?.template === t.id ? local : piece?.template === t.id ? piece : freshShader(t);
    return {draft,warning};
  } catch {
    return {
      draft:piece && (!template || piece.template === template.id) ? piece : freshShader(template ?? SHADER_TEMPLATES[0]),
      warning:'Local storage unavailable. Save a copy before leaving.',
    };
  }
}

export function shaderFileStem(draft: ShaderDraft) {
  const name = draft.name.trim();
  // Keep existing template exports at their original project-relative paths.
  if (name === findTemplate(draft.template)?.title) return draft.template;
  return name.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').slice(0,68).replace(/^-+|-+$/g, '') || draft.template;
}
