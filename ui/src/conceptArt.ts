// Multiple views of a subject can stay together. Unrelated assets need
// independent files so downstream artists can open a specific reference.
export const conceptLimit=24;
export const conceptDirection='Use an authorized 2D image generator. Create a separate original PNG for each distinct subject. Give each character, enemy type, important prop and location its own image with a descriptive filename. Keep multiple angles or poses of the same subject together when useful. Keep the palette, scale and materials consistent across files. Never combine unrelated subjects in a montage or duplicate a sheet under several names. Deliver only the requested subjects.';

export function subjectNames(input:unknown):string[]{
  if(!Array.isArray(input))return [];
  const names=new Map<string,string>();
  for(const item of input){
    if(typeof item!=='string')continue;
    const clean=item.normalize().replace(/\.png$/i,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
    const label=Array.from(clean).slice(0,48).join('').trim();
    if(label&&!names.has(label.toLowerCase()))names.set(label.toLowerCase(),label);
  }
  return [...names.values()];
}

export function conceptFiles(step:{scope:string;subjects?:string[]}){
  return (step.subjects??[]).map((name,i)=>step.scope+'/'+String(i+1).padStart(2,'0')+'-'+name.replace(/ /g,'-')+'.png');
}

export function conceptLabel(path:string){
  const stem=path.split('/').pop()!.replace(/\.[^.]+$/,'');
  return stem.replace(/^\d+[-_ ]+/,'').replace(/[-_]+/g,' ').replace(/([a-z])([A-Z])/g,'$1 $2').trim()||stem;
}

export function conceptIssue(expected:string[],files:{references:string[];distinct:number}){
  const missing=expected.filter(p=>!files.references.includes(p));
  if(missing.length)return 'Missing or unreadable concepts · '+missing.map(conceptLabel).join(', ')+'. Each subject needs its own image at least 256 px on each side.';
  if(files.distinct<files.references.length)return 'Some concepts use identical images. Supply a different image for each subject.';
  if(!files.references.length)return 'No readable concept images were found. Check image generation and continue to retry.';
  return '';
}
