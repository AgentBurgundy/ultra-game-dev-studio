import {call} from './game.ts';

const binary=['png','jpg','jpeg','webp','wav','mp3','ogg','pdf','glb'];
const text=['txt','md','csv','json','yaml','yml','lua','luau','cs','js','jsx','ts','tsx','mjs','gd','glsl','vert','frag','hlsl','shader','wgsl','html','css','py','rs','svg','obj','gltf'];
export const accept=[...binary,...text].map(ext=>'.'+ext).join(',');
export const isArt=(file:{name:string})=>/\.(png|jpe?g|webp)$/i.test(file.name);
export const fileQuestion='What do you notice about these attachments?';
export const providedPrefix='Art/References/Provided/';
export const providedName=(path:string)=>path.slice(providedPrefix.length).replace(/^[a-f0-9]{64}-/,'');

export function checkFiles(files:Pick<File,'name'|'size'>[]){
  if(files.length>6)throw Error('Attach up to six files at once.');
  let size=0;
  for(const f of files){
    const ext=f.name.split('.').pop()!.toLowerCase();
    if(!f.name.includes('.')||f.name.startsWith('.')||/[\\/:]/.test(f.name)||!binary.includes(ext)&&!text.includes(ext))
      throw Error('Unsupported file '+f.name+'. Choose an image, sound, PDF, GLB, text or source file.');
    if(!f.size)throw Error(f.name+' is empty.');
    if(text.includes(ext)&&f.size>256*1024)throw Error('Text and source files can be up to 256 KB each.');
    if(f.size>8*1024*1024)throw Error(f.name+' exceeds 8 MB.');
    size+=f.size;
  }
  if(size>12*1024*1024)throw Error('Attachments can total up to 12 MB.');
}

export async function readFiles(files:File[]){
  checkFiles(files);
  return Promise.all(files.map(async file=>{
    if(isArt(file)){
      const url=URL.createObjectURL(file);
      try{
        const image=new Image();
        image.src=url;
        await image.decode();
      }catch{throw Error('Cannot open '+file.name+'. Choose a valid PNG, JPEG or WebP.')}
      finally{URL.revokeObjectURL(url)}
    }
    const data=await new Promise<string>((resolve,reject)=>{
      const reader=new FileReader();
      reader.onerror=reader.onabort=()=>reject(Error('Cannot read '+file.name+'. Reattach it and try again.'));
      reader.onload=()=>resolve(String(reader.result).split(',')[1]);
      reader.readAsDataURL(file);
    });
    return {name:file.name,data};
  }));
}

export async function saveInputs(projectId:number,files:File[],art:boolean){
  if(!files.length)return [];
  return call<string[]>('save_inputs',{projectId,attachments:await readFiles(files),art});
}

export function loadArt(id:number):string[]{
  try{
    const paths=JSON.parse(localStorage.getItem('provided-'+id)||'[]');
    if(Array.isArray(paths))return paths.filter(p=>typeof p==='string'&&p.startsWith(providedPrefix)&&isArt({name:p})).slice(0,6);
  }catch{ /* Keep the project usable if preferences are damaged. */ }
  return [];
}
export function storeArt(id:number,paths:string[]){
  if(paths.length)localStorage.setItem('provided-'+id,JSON.stringify(paths));
  else localStorage.removeItem('provided-'+id);
}
