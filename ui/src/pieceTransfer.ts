import {byteSize,latest,newPiece,pieceTypes,type Piece,type Kind,type Version} from './pieces.ts';
import {parsePost,serializePost} from './postStudioData.ts';
import {parseShader} from './shaderDraft.ts';
import {parseEvent} from './eventDesign.ts';
import {assetPath} from './shaderControls.ts';

export const packageLimit=4*1024*1024;
type Preview={summary:string;colors:string[]};
export type PiecePackage={
  format:'ultra-piece';version:1;id:string;kind:Kind;name:string;
  versions:Version[];dependencies:string[];preview:Preview;
};

// Derive metadata from the validated content in every version. The package
// never includes a chat, unsaved draft, dispatch history or source screenshot.
function settings(kind:Kind,text:string,dependencies:Set<string>):{content:string;preview:Preview}{
  if(!text)return {content:'',preview:{summary:'Brief only',colors:[]}};
  if(kind==='post'){
    const look=parsePost(text);
    if(look)return {content:serializePost(look),preview:{summary:look.id+' · '+look.values.mix+'% mix',colors:[]}};
  }
  if(kind==='shader'){
    const s=parseShader(text);
    if(s){
      if(s.model)dependencies.add(s.model);
      const colors=[s.colorA,s.colorB];
      for(const value of Object.values(s.bindings??{})){
        if(typeof value!=='string'||!value)continue;
        if(value.startsWith('#')&&value.length===7)colors.push(value);
        else dependencies.add(value);
      }
      return {content:JSON.stringify(s,null,2),preview:{summary:s.template+' · '+(s.model||s.mesh),colors}};
    }
  }
  if(kind==='effect'||kind==='audio'){
    const e=parseEvent(text,kind);
    const colors:string[]=[];
    if(e.format==='studio-cue-v1'){
      for(const l of e.layers)if(l.source==='file')dependencies.add(l.path);
    }else colors.push(...e.layers.map(l=>l.color));
    // The event editor owns these fields. Drop unknown data even if a future
    // format adds UI state to a layer.
    const keys=['format','name','event','voices','spacingMs','layers','source','path','level','delayMs','startMs','endMs','loop','enabled',
      'seed','sweepMs','mode','blend','color','count','lifeMs','speed','gravity','spread','size','opacity'];
    return {content:JSON.stringify(e,keys,2),preview:{summary:e.event+' · '+e.layers.length+' layers',colors}};
  }
  throw Error('This piece contains unsupported settings.');
}

function build(data:Pick<Piece,'id'|'name'|'kind'|'versions'>):PiecePackage{
  const {kind,name,id}=data;
  if(typeof id!=='string'||!/^[\w-]{1,96}$/.test(id)||typeof name!=='string'||name.length>80||
    typeof kind!=='string'||!Object.prototype.hasOwnProperty.call(pieceTypes,kind)||
    !Array.isArray(data.versions)||!data.versions.length||data.versions.length>2048)throw Error('Invalid piece identity or history.');
  const deps=new Set<string>();
  let preview:Preview={summary:'',colors:[]};
  const versions=data.versions.map(v=>{
    if(!Number.isSafeInteger(v?.at)||v.at<0||v.at>8640000000000000||typeof v.brief!=='string'||v.brief.length>5000||
      typeof v.content!=='string'||byteSize(v.content)>128*1024)throw Error('Invalid or oversized piece version.');
    const clean=settings(kind,v.content,deps);
    if(byteSize(clean.content)>128*1024)throw Error('A piece version is larger than 128 KiB.');
    preview=clean.preview;
    return {at:v.at,brief:v.brief,content:clean.content};
  });
  const dependencies=[...deps].sort();
  if(!dependencies.every(assetPath))throw Error('A dependency is outside the project.');
  const pkg:PiecePackage={format:'ultra-piece',version:1,id,kind,name,versions,dependencies,preview};
  if(byteSize(JSON.stringify(pkg))>packageLimit)throw Error('The package exceeds 4 MiB.');
  return pkg;
}

export function packagePiece(p:Piece):PiecePackage{
  if(p.brief!==latest(p).brief)throw Error('Save the brief as a version before sharing.');
  return build(p);
}

export function readPackage(text:string):PiecePackage{
  if(byteSize(text)>packageLimit)throw Error('The package exceeds 4 MiB.');
  const raw=JSON.parse(text);
  if(raw?.format!=='ultra-piece'||raw.version!==1)throw Error('Choose a supported Studio piece package.');
  const pkg=build(raw);
  if(JSON.stringify(pkg.dependencies)!==JSON.stringify(raw.dependencies))throw Error('The project dependency list does not match the piece.');
  return pkg;
}

// Updates can only append to an exact shared history. A divergent local edit
// can still be imported as a fork without losing either branch.
export function updateAllowed(pkg:PiecePackage,current:Piece){
  if(current.id!==pkg.id||pkg.kind!==current.kind||pkg.versions.length<=current.versions.length||current.brief!==latest(current).brief)return false;
  const saved=build(current);
  return saved.versions.every((v,i)=>v.at===pkg.versions[i].at&&v.content===pkg.versions[i].content&&v.brief===pkg.versions[i].brief);
}

export function receivePiece(pkg:PiecePackage,mode:'import'|'fork'|'update',current?:Piece):Piece{
  if(mode==='import'&&current)throw Error('This piece already exists. Import a fork instead.');
  const versions=structuredClone(pkg.versions);
  const brief=versions[versions.length-1].brief;
  if(mode==='update'){
    if(!current||!updateAllowed(pkg,current))throw Error('The local history differs. Import a fork instead.');
    return {...current,name:pkg.name,brief,versions:[...current.versions,...versions.slice(current.versions.length)]};
  }
  const fresh=newPiece(pkg.kind,pkg.name);
  return {...fresh,id:mode==='fork'?fresh.id:pkg.id,brief,versions};
}
