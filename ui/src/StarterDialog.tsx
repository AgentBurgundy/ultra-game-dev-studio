import {useEffect,useRef,useState} from 'react';
import {LocalModel} from './assetpreview';
import {CopyText} from './CopyText';
import {Icon,ICONS} from './kit';
import {Glyph} from './PixelBrand';
import {previewClip,prototypeDraft,prototypeIdeas} from './starterDraft';
import {searchStarters,starterPacks} from './starterLibrary';
import AssetThumbnail from './world/AssetThumbnail';
import {bundledAsset} from './world/assets';
import type {Asset} from './world/kit';

type Props={sample:boolean;draft:(request:string)=>boolean;close:()=>void};
const modelName=(file:string)=>file.split('/').pop()!.replace(/\.glb$/,'').replace(/_a\b/,'').replace(/_/g,' ');
const samplePacks=[...starterPacks].sort((a,b)=>Number(b.id==='robot')-Number(a.id==='robot'));
const sampleIdeas=[...prototypeIdeas].sort((a,b)=>Number(b.ids.includes('robot'))-Number(a.ids.includes('robot')));

function Model({asset,source,clip}:{asset:Asset;source?:Asset;clip?:string}){
  const [data,setData]=useState<{model:ArrayBuffer;clips?:ArrayBuffer}>();
  const [failed,fail]=useState(false);
  useEffect(()=>{
    let active=true;
    Promise.all([asset.file.arrayBuffer(),source?.file.arrayBuffer()]).then(([model,clips])=>{
      if(active)setData({model,clips});
    }).catch(()=>{if(active)fail(true)});
    return ()=>{active=false};
  },[asset,source]);
  if(!data)return <span role="status">{failed?'Preview unavailable':'Opening model…'}</span>;
  return <LocalModel data={data.model} matchingClips={data.clips} clipName={clip} rig={false}/>;
}

export default function StarterDialog({sample,draft,close}:Props){
  const packs=sample?samplePacks:starterPacks;
  const dialog=useRef<HTMLDialogElement>(null);
  const input=useRef<HTMLTextAreaElement>(null);
  const [kit,setKit]=useState<Map<string,Asset>>();
  const [idea,write]=useState('');
  const [chosen,choose]=useState([packs[0].id]);
  const [pack,inspect]=useState(packs[0]);
  const [clips,pick]=useState<Record<string,string>>({});
  const [model,setModel]=useState(0);
  const [blocked,block]=useState(false);
  const matches=idea.trim()?searchStarters(idea):[];
  const request=prototypeDraft(idea,chosen,clips);
  const path=pack.files[model],asset=kit?.get(path);
  const animated=pack.clips.length>0;
  const clip=animated?clips[pack.id]||previewClip(pack):undefined;
  const source=animated&&pack.files[1]?kit?.get(pack.files[1]):undefined;

  useEffect(()=>{
    const el=dialog.current!;
    el.showModal();input.current?.focus();
    const controller=new AbortController();
    // Keep unrelated packs usable if a single preview file is missing.
    const assets=new Map<string,Asset>();
    Promise.allSettled(starterPacks.flatMap(p=>p.files.map(async(file,i)=>{
      const asset=await bundledAsset(p.id+'-'+i,{file},p.source,p.base,controller.signal);
      assets.set(file,asset);
    }))).then(()=>{if(!controller.signal.aborted)setKit(assets)});
    return ()=>{controller.abort();el.close()};
  },[]);
  function show(p:typeof pack){
    inspect(p);setModel(0);
  }
  function toggle(p:typeof pack){
    if(chosen.includes(p.id))choose(chosen.filter(id=>id!==p.id));
    else {choose([...chosen,p.id]);show(p)}
  }
  function submit(){
    if(!request)return;
    if(draft(request))close();
    else block(true);
  }
  return <dialog className="starter-dialog" ref={dialog} aria-labelledby="starter-title"
    onCancel={close} onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close()}}}>
    <header>
      <Glyph name="3d" size={24}/><h2 id="starter-title">Prototype with free assets</h2>
      <span>{packs.length} bundled packs</span>
      <button type="button" className="iconbtn" aria-label="Close prototype picker" onClick={close}><Icon d={ICONS.x} size={19}/></button>
    </header>
    <section className="starter-idea">
      <label htmlFor="starter-idea">What should the player do?</label>
      <div className="starter-examples">
        {(sample?sampleIdeas:prototypeIdeas).map(example=><button key={example.name} title={example.idea} onClick={()=>{
          write(example.idea);choose(example.ids);pick({});show(starterPacks.find(p=>p.id===example.ids[0])!);
          input.current?.focus();
        }}>{example.name}</button>)}
      </div>
      <textarea ref={input} id="starter-idea" maxLength={2000} rows={2} value={idea}
        placeholder="Describe a goal and a challenge, or try an example above."
        onChange={e=>{write(e.target.value);block(false)}}
        onKeyDown={e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)&&!e.nativeEvent.isComposing)submit()}}/>
    </section>
    <section className="starter-packs" aria-label="Bundled packs">
      <div className="starter-match">
        <strong>{chosen.length} of {starterPacks.length} selected</strong>
        <button className="deck-btn" disabled={!matches.length} onClick={()=>{
          choose(matches.map(p=>p.id));show(matches[0]);
        }}>{idea.trim()&&!matches.length?'No matches':'Match packs'}</button>
      </div>
      {packs.map(p=>{
        const thumb=kit?.get(p.files[0]);
        return <div className="starter-row" key={p.id} data-preview={p===pack}>
          <input type="checkbox" aria-label={'Include '+p.name} checked={chosen.includes(p.id)} onChange={()=>toggle(p)}/>
          <button onClick={()=>show(p)} aria-label={'Preview '+p.name} aria-pressed={p===pack}>
            {thumb?<AssetThumbnail asset={thumb}/>:<Glyph name="3d" size={26}/>}
            <span>{p.name}<small>{clips[p.id]?'Clip · '+clips[p.id].replace(/_/g,' '):
              p.clips.length?p.joints.length+' joints · '+p.clips.length+' clips':p.files.length+' models'}</small></span>
            <Icon d="M9 6l6 6-6 6" size={15}/>
          </button>
        </div>;
      })}
    </section>
    <section className="starter-preview" aria-label="Pack preview">
      <div><strong>{pack.name}<small title={pack.source}>{pack.base==='world-kit/'?'World Kit · ':''}{pack.license}</small></strong>
        {animated?<select aria-label="Preferred animation" value={clips[pack.id]||''}
          onChange={e=>pick({...clips,[pack.id]:e.target.value})}>
          <option value="">Auto · preview {previewClip(pack)}</option>
          {pack.clips.map(name=><option key={name} value={name}>{name.replace(/_/g,' ')}</option>)}
        </select>:<select aria-label="Preview model" value={model} onChange={e=>setModel(Number(e.target.value))}>
          {pack.files.map((file,i)=><option key={file} value={i}>{modelName(file)}</option>)}
        </select>}
      </div>
      <div className="starter-stage">
        {asset?<Model key={path} asset={asset} source={source} clip={clip}/>:<span role="status">{kit?'Preview unavailable':'Loading models…'}</span>}
      </div>
      <div>
        <p>{pack.description}</p>
        <button className="deck-btn" aria-pressed={chosen.includes(pack.id)} onClick={()=>toggle(pack)}>
          {chosen.includes(pack.id)?'Included':'+ Include pack'}
        </button>
      </div>
    </section>
    <footer>
      {blocked?<><p role="alert">Finish the open work in Director first. Copy this draft to keep your choices.</p>
        {request&&<CopyText value={request} label="Copy draft"/>}</>:
        <p>{sample?'Review the request and choose a game folder in Director.':'Review the request in Director. Packs are copied when you build.'}</p>}
      <button className="launch" disabled={!request} onClick={submit}>
        <Glyph name="director" size={16}/>Draft in Director
      </button>
    </footer>
  </dialog>;
}
