import {useEffect,useMemo,useState} from 'react';
import {call,type Draft,type GameIndex} from './game';
import {Icon,ICONS} from './kit';
import {Skyline,Portrait} from './pixel';
import {excerpt,type Line} from './design';

type Slot='cover'|'icon';
type Picks=Partial<Record<Slot,string>>;
function loadPicks(id:number):Picks {
  try {return JSON.parse(localStorage.getItem('art-'+id)||'{}')??{}}catch{return {}}
}

export function brandDraft(title:string,lines:Line[],provider?:string):Draft{
  return {role:'branding',scope:'Branding',agent:provider,
    goal:'Design a cohesive icon and wide cover for '+title+'. Use the saved art direction and the most distinctive playable moment. Create the actual image files in Branding/. Keep existing versions.\n'+
      (lines.length?'Design discussion for reference only\n'+excerpt(lines,2000):'')};
}

export function autoArt(images:string[],slot:Slot) {
  // Only adopt deliberately named branding files. Never display arbitrary game textures.
  const pattern=new RegExp('^branding/'+slot+'(?:-(\\d+))?\\.(png|webp|jpe?g)$','i');
  let latest=-1,chosen='';
  for(const path of images){
    const match=path.match(pattern);
    if(match&&Number(match[1]||0)>latest){chosen=path;latest=Number(match[1]||0)}
  }
  return chosen;
}

function useImage(projectId:number,path:string,index:GameIndex|null){
  const key=JSON.stringify([projectId,path]);
  const [data,setData]=useState({key:'',url:'',error:''});
  useEffect(()=>{
    if(!projectId||!path||!index)return;
    let alive=true,url='';
    const fail=()=>{if(alive)setData({key,url:'',error:'Could not load '+path})};
    const img=new Image();
    call<ArrayBuffer>('read_asset',{projectId,path}).then(bytes=>{
      if(!alive)return;
      url=URL.createObjectURL(new Blob([bytes]));
      img.onerror=fail;
      img.onload=()=>{if(alive)setData({key,url,error:''})};
      img.src=url;
    }).catch(fail);
    return ()=>{alive=false;img.onerror=img.onload=null;if(url)URL.revokeObjectURL(url)};
  },[key,index]);
  return key===data.key&&index?data:{url:'',error:''};
}

export function useBranding(id:number,index:GameIndex|null,refresh:()=>void){
  const [state,setState]=useState(()=>({id,picks:loadPicks(id)}));
  if(state.id!==id)setState({id,picks:loadPicks(id)});
  const [err,setError]=useState('');
  const images=useMemo(()=>index?.entries.filter(e=>e.kind==='Image'&&e.bytes<=32*1024*1024)
    .map(e=>e.path).sort((a,b)=>Number(/^branding\//i.test(b))-Number(/^branding\//i.test(a)))??[],[index]);
  const picks=state.id===id?state.picks:{};
  function pick(slot:Slot,path:string){
    const next={...picks,[slot]:path};
    try{localStorage.setItem('art-'+id,JSON.stringify(next));setState({id,picks:next});setError('')}
    catch{setError('Could not save the artwork selection.')}
  }
  const path=(slot:Slot)=>picks[slot]==='-'?'':picks[slot]||autoArt(images,slot);
  const cover=useImage(id,path('cover'),index),icon=useImage(id,path('icon'),index);
  return {cover:cover.url,icon:icon.url,images,pick,picks,refresh,error:err||cover.error||icon.error};
}
export type Branding=ReturnType<typeof useBranding>;

export function Banner({art,deck=false}:{art:Branding;deck?:boolean}){
  return art.cover?<img className="project-cover" alt="" src={art.cover}/>:<Skyline deck={deck}/>;
}

export function Artwork({art,create,working}:{art:Branding;create:()=>void;working:boolean}){
  return <section className="art-section">
    {(art.icon||art.cover)&&<div className="art-preview">
      {art.cover&&<Banner art={art}/>}
      {art.icon&&<img className="art-badge" alt="Project icon" src={art.icon}/>}
    </div>}
    <div className="art-actions"><Portrait role="branding" size={28}/>
      <button className="deck-btn make-brand" disabled={working} onClick={create}><Icon d={ICONS.spark}/>{working?'Creating art…':art.cover||art.icon?'New artwork':'Create artwork'}</button>
      <button className="iconbtn" title="Rescan project images" aria-label="Rescan project images" onClick={art.refresh}><Icon d={ICONS.refresh}/></button>
    </div>
    <details className="art-choices">
      <summary>Choose project images</summary>
      {(['cover','icon'] as const).map(slot=><label key={slot}>{slot==='cover'?'Cover':'Icon'}
        <select value={art.picks[slot]||''} onChange={e=>art.pick(slot,e.target.value)}>
          <option value="">Auto · Branding/{slot}.png</option>
          <option value="-">Studio default</option>
          {art.images.map(path=><option key={path} value={path}>{path}</option>)}
        </select>
      </label>)}
      <small>Auto uses the latest numbered version. Add PNG, JPG or WebP files up to 32 MB to your project and rescan.</small>
    </details>
    {art.error&&<small role="alert">{art.error}</small>}
  </section>;
}
