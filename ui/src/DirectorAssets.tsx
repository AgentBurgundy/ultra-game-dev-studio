import {lazy,Suspense,useEffect,useMemo,useRef,useState} from 'react';
import {call,type Entry,type GameIndex} from './game';
import {Icon,ICONS} from './kit';
import {CopyText} from './CopyText';
import {isMotionSource} from './motionLibraryData';
import {captured,frames,frameGroup,runFrames,type Gallery} from './captures';
export {frames} from './captures';

const Preview=lazy(()=>import('./assetpreview').then(m=>({default:m.AssetPreview})));
const name=(path:string)=>path.split('/').pop()!;
const ref=(e:Entry)=>e.kind==='Image'&&/references?\//i.test(e.path);
const sprite=(e:Entry)=>e.kind==='Image'&&!ref(e)&&/sprite|atlas|tileset/i.test(e.path);
export const artFile=(e:Entry)=>['Image','GLB','Model','Shader','Animation'].includes(e.kind)&&!captured(e);
const filters={
  'All art':artFile,
  'References':ref,
  '3D models':(e:Entry)=>['GLB','Model','Animation'].includes(e.kind),
  'Images':(e:Entry)=>e.kind==='Image'&&!captured(e),
  'Sprite sheets':sprite,
  'Screenshots':captured,
  'Code':(e:Entry)=>['Web','Stylesheet','Script','Shader'].includes(e.kind),
  'Scenes':(e:Entry)=>e.kind==='Scene',
  'Audio':(e:Entry)=>e.kind==='Audio',
  'Shaders':(e:Entry)=>e.kind==='Shader',
  'All files':(_:Entry)=>true
};
type Filter=keyof typeof filters;
const fileSize=(e:Entry)=>e.bytes>=1048576?(e.bytes/1048576).toFixed(1)+' MB':Math.ceil(e.bytes/1024)+' KB';

export function Picture({id,path}:{id:number;path:string}){
  const [url,setUrl]=useState('');
  useEffect(()=>{
    let closed=false,src='';
    call<ArrayBuffer>('read_asset',{projectId:id,path}).then(b=>{
      if(!closed){src=URL.createObjectURL(new Blob([b]));setUrl(src)}
    }).catch(()=>{if(!closed)setUrl('error')});
    return ()=>{closed=true;if(src)URL.revokeObjectURL(src)};
  },[id,path]);
  return url==='error'?<small>Preview unavailable</small>:url?<img src={url} alt={name(path)} onError={()=>setUrl('error')}/>:<span>Loading…</span>;
}
function AudioPreview({id,path}:{id:number;path:string}){
  const [url,setUrl]=useState('');
  const [error,setError]=useState('');
  useEffect(()=>{
    let disposed=false,src='';
    const type=/\.mp3$/i.test(path)?'audio/mpeg':/\.ogg$/i.test(path)?'audio/ogg':'audio/wav';
    call<ArrayBuffer>('read_asset',{projectId:id,path}).then(data=>{
      if(disposed)return;
      src=URL.createObjectURL(new Blob([data],{type}));
      setUrl(src);
    }).catch(e=>{if(!disposed)setError(String(e))});
    return ()=>{disposed=true;if(src)URL.revokeObjectURL(src)};
  },[id,path]);
  return <div className="file-blank"><Icon d="M10 18V5l10-2v13M10 18a3 3 0 1 1-3-3h3M20 16a3 3 0 1 1-3-3h3" size={38}/>
    {error||!url?<span>{error||'Loading audio…'}</span>:
      <audio aria-label={name(path)} controls preload="metadata" src={url}
        onError={()=>setError('This audio format cannot be played on this device.')}/>}
  </div>;
}
function Source({id,path}:{id:number;path:string}){
  const [code,setCode]=useState('Loading…');
  useEffect(()=>{let live=true;call<string>('read_source',{projectId:id,path}).then(s=>{if(live)setCode(s)}).catch(e=>{if(live)setCode(String(e))});return ()=>{live=false}},[id,path]);
  return <pre>{code}</pre>;
}

type Branch={folders:Map<string,Branch>;files:Entry[];count:number};
const branch=():Branch=>({folders:new Map(),files:[],count:0});
function tree(files:Entry[]){
  const root=branch();
  for(const f of files){
    let parent=root;
    for(const folder of f.path.split('/').slice(0,-1)){
      if(!parent.folders.has(folder))parent.folders.set(folder,branch());
      parent=parent.folders.get(folder)!;
      parent.count++;
    }
    parent.files.push(f);
  }
  return root;
}
type TreeProps={node:Branch;chosen?:string;open:(e:Entry)=>void;expanded:boolean};
function FolderTree({node,chosen,open,expanded}:TreeProps){
  const [limit,more]=useState(60);
  return <>
    {Array.from(node.folders,([folder,child])=><Folder key={folder} name={folder} node={child} chosen={chosen} open={open} expanded={expanded}/>)}
    {node.files.slice(0,limit).map(e=><button key={e.path} className="file-row" aria-pressed={e.path===chosen} title={e.path} onClick={()=>open(e)}>
      <i>{e.path.split('.').pop()}</i><span>{name(e.path)}</span><small>{fileSize(e)}</small>
    </button>)}
    {node.files.length>limit&&<button className="deck-btn" onClick={()=>more(limit+60)}>Show more</button>}
  </>;
}
function Folder({name:folder,...props}:TreeProps&{name:string}){
  const [shown,toggle]=useState(props.expanded||props.node.count<=12);
  return <div className="file-branch">
    <button className="file-row folder" aria-expanded={shown} onClick={()=>toggle(!shown)}>
      <Icon d="M9 6l6 6-6 6" size={12}/><Icon d={ICONS.folder} size={16}/><span>{folder}</span><small>{props.node.count}</small>
    </button>
    {shown&&<div><FolderTree {...props}/></div>}
  </div>;
}

type FileProps={id:number;index:GameIndex|null;refresh:()=>void};
type Mode='files'|'3d'|'rig'|'sprite'|'shader';
type ExplorerProps=FileProps&{mode?:Mode;target?:string;ask?:(input:string)=>void;editor?:()=>void;openMotion?:()=>void};
export function FileContent({id,selected,rig=false,sheet=false}:{id:number;selected:Entry;rig?:boolean;sheet?:boolean}){
  return <Suspense fallback={<p>Loading…</p>}>
    {selected.kind==='Audio'?<AudioPreview id={id} path={selected.path}/>:
     ['Shader','Script','Web','Stylesheet','Cinematic'].includes(selected.kind)?<Source id={id} path={selected.path}/>:
     selected.kind==='Image'&&!sheet?<Picture id={id} path={selected.path}/>:
     ['GLB','Image'].includes(selected.kind)?<Preview projectId={id} path={selected.path} mode={selected.kind==='Image'?'sprite':rig?'rig':'3d'}/>:
     <p>{selected.kind} · {fileSize(selected)}<br/>{selected.kind==='Model'?'Export an embedded GLB for a 3D preview.':'Open the game folder to view this file in its editor.'}</p>}
  </Suspense>;
}
export function ProjectFiles({id,index,refresh,mode,target,ask,editor,openMotion}:ExplorerProps){
  const initial:Record<Mode,Filter>={files:'All art','3d':'3D models',rig:'3D models',sprite:'Sprite sheets',shader:'Shaders'};
  const [filter,pick]=useState<Filter>(target?'All files':(mode==='files'&&index&&!index.entries.some(artFile)?'All files':initial[mode||'files']));
  const [query,search]=useState('');
  const [path,select]=useState(target);
  const [rig,showRig]=useState(mode==='rig');
  const [sheet,showSheet]=useState(mode==='sprite');
  const dialog=useRef<HTMLDialogElement>(null);
  const browserRef=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(target)browserRef.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'});
  },[target,index]);
  const [revision,reload]=useState(0);
  const files=useMemo(()=>(index?.entries||[]).filter(e=>filters[filter](e)&&e.path.toLowerCase().includes(query.toLowerCase().trim()))
    .sort((a,b)=>a.path.localeCompare(b.path,undefined,{numeric:true})),[index,filter,query]);
  const root=useMemo(()=>tree(files),[files]);
  const stale=!!path&&!query&&target===path&&!!index&&!files.some(e=>e.path===path);
  const selected=files.find(e=>e.path===path)||(mode&&!stale?((filter==='All art'&&files.find(ref))||files[0]):undefined);
  function open(e:Entry){
    select(e.path);showRig(mode==='rig');showSheet(sprite(e));
    if(!mode&&!dialog.current?.open)dialog.current?.showModal();
  }
  const preview=selected&&<div className="file-view" key={selected.path+'-'+selected.bytes+'-'+revision}>
    <header><strong title={selected.path}>{name(selected.path)}</strong>
      {selected.kind==='GLB'&&<button className="deck-btn" onClick={()=>showRig(!rig)}>{rig?'Model':'Rig'}</button>}
      {selected.kind==='Image'&&<button className="deck-btn" onClick={()=>showSheet(!sheet)}>{sheet?'Still image':'Sprite grid'}</button>}
      {!mode&&<button className="iconbtn" aria-label="Close preview" onClick={()=>dialog.current?.close()}><Icon d={ICONS.x}/></button>}
    </header>
    <FileContent id={id} selected={selected} rig={rig} sheet={sheet}/>
    <footer><span>{selected.path}</span><CopyText value={selected.path} label="Copy path"/>
      {ask&&!isMotionSource(selected.path)&&<button className="deck-btn" onClick={()=>{
        dialog.current?.close();
        ask('Update the project file '+selected.path+'. Preserve existing references. Here’s what I want to change — ');
      }}>Draft change</button>}
    </footer>
  </div>;
  const browser=<div className="file-browser">
    {mode==='rig'&&openMotion&&<button className="deck-btn open-motion-library" onClick={openMotion}>Free animations</button>}
    <div className="file-tools">
      <select aria-label="File type" value={filter} onChange={e=>{pick(e.target.value as Filter);select(undefined);showSheet(e.target.value==='Sprite sheets');showRig(false)}}>
        {Object.keys(filters).map(f=><option key={f}>{f}</option>)}
      </select>
      <span>{files.length} file{files.length===1?'':'s'}</span>
      <button className="iconbtn" onClick={()=>{refresh();reload(n=>n+1)}} title="Refresh project files" aria-label="Refresh project files"><Icon d={ICONS.refresh}/></button>
    </div>
    <input type="search" aria-label="Search project files" placeholder="Find a file or folder" value={query} onChange={e=>search(e.target.value)}
      onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing&&files[0])open(files[0])}}/>
    <div className="file-tree" ref={browserRef} aria-label="Project folders">
      <FolderTree key={filter+!!query} node={root} open={open} chosen={selected?.path} expanded={!!query||!!target||files.length<60}/>
      {!files.length&&<p>{!index?'Scanning project…':query?'No matching files.':filter==='All art'?'No artwork in this project yet.':'No files of this type yet.'}</p>}
      {!files.length&&filter!=='All files'&&<button className="deck-btn" onClick={()=>{pick('All files');search('')}}>Browse all files</button>}
      {!files.length&&!query&&filter==='All art'&&ask&&<button className="deck-btn" onClick={()=>ask('Build the missing game assets. Use a reference sheet and create the production assets that match the game’s art direction. Preserve existing gameplay.')}>Ask Director for assets</button>}
      {index?.truncated&&<p>Showing a partial project scan.</p>}
    </div>
    {editor&&<button className="deck-btn" onClick={editor}>Create a shader</button>}
  </div>;
  return mode?<section className="project-files" aria-label="Project files">{browser}{preview||<div className="file-blank"><Icon d={ICONS.folder} size={38}/>{stale?'This file is no longer in the project scan.':'Select a project file to preview'}</div>}</section>:
    <>{browser}<dialog ref={dialog} className="asset-dialog" onClose={()=>select(undefined)}>{preview}</dialog></>;
}
export function DirectorAssets({id,index,tests,testing,refresh,ask,gallery}:FileProps&{tests:boolean;testing:boolean;ask:(input:string)=>void;gallery?:Gallery}){
  const [selected,select]=useState<Entry>();
  const [pinned,pin]=useState<Entry>();
  const [limit,expand]=useState(16);
  const [group,setGroup]=useState(gallery?'This playtest':'All screenshots');
  const dialog=useRef<HTMLDialogElement>(null);
  const all=useMemo(()=>frames(index),[index]);
  if(!tests)return <ProjectFiles id={id} index={index} refresh={refresh} ask={ask}/>;
  const groups=Array.from(new Set(all.map(frameGroup)));
  const sequence=group==='All screenshots'?all:group==='This playtest'&&gallery?runFrames(all,gallery):all.filter(f=>frameGroup(f)===group);
  const position=sequence.findIndex(f=>f.path===selected?.path);
  const comparing=pinned&&pinned.path!==selected?.path;
  function step(d:number){
    if(sequence.length>1)select(sequence[(position+d+sequence.length)%sequence.length]);
  }
  return <div className="details-scroll production-files">
    <div className="file-count"><span>{testing?'Watching the playtest…':sequence.length+' screenshot'+(sequence.length===1?'':'s')}</span>
      <button className="iconbtn" onClick={refresh} title="Refresh playtests" aria-label="Refresh playtests"><Icon d={ICONS.refresh}/></button>
    </div>
    {(gallery||groups.length>1)&&<select value={group} aria-label="Filter screenshots by playtest" onChange={e=>{setGroup(e.target.value);expand(16)}}>
      {gallery&&<option value="This playtest">Playtest #{gallery.task}</option>}
      <option>All screenshots</option>
      {groups.map(g=><option key={g}>{g}</option>)}
    </select>}
    {pinned&&<div className="frame-pin">Pinned · {frameGroup(pinned)} / {name(pinned.path)}
      <button className="iconbtn" aria-label="Unpin screenshot" onClick={()=>pin(undefined)}><Icon d={ICONS.x}/></button>
    </div>}
    {!sequence.length&&<p>{testing?'Waiting for the first game frame.':gallery&&group==='This playtest'?'No screenshots recorded for this playtest.':'No screenshots yet. The Playtester saves game frames here when it can run the game.'}</p>}
    {sequence.slice(0,limit).map(f=><button key={f.path} className="asset-link frame-link" title={f.path} onClick={()=>{select(f);dialog.current?.showModal()}}>
      <Picture id={id} path={f.path}/><span>{name(f.path)}<small>{frameGroup(f)} · {fileSize(f)}</small></span>
    </button>)}
    {sequence.length>limit&&<button className="deck-btn" onClick={()=>expand(n=>n+16)}>Show more</button>}
    <dialog ref={dialog} className="asset-dialog" aria-label="Playtest screenshots" onClose={()=>select(undefined)} onKeyDown={e=>{
      if(e.key==='ArrowLeft')step(-1);if(e.key==='ArrowRight')step(1);
    }}>
      {selected&&<div>
        <header><strong title={selected.path}>{selected.path}</strong>
          {sequence.length>1&&<><span>{position+1} / {sequence.length}</span>
            <button className="iconbtn" aria-label="Previous screenshot" onClick={()=>step(-1)}>‹</button>
            <button className="iconbtn" aria-label="Next screenshot" onClick={()=>step(1)}>›</button></>}
          <button className="iconbtn" aria-label="Close preview" onClick={()=>dialog.current?.close()}><Icon d={ICONS.x}/></button>
        </header>
        <div className="frame-compare">
          {comparing&&pinned&&<figure><Picture key={pinned.path} id={id} path={pinned.path}/><figcaption>Pinned · {frameGroup(pinned)} / {name(pinned.path)}</figcaption></figure>}
          <figure><Picture key={selected.path} id={id} path={selected.path}/><figcaption>{frameGroup(selected)} / {name(selected.path)}</figcaption></figure>
        </div>
        <footer className="frame-actions">
          <button className="deck-btn" onClick={()=>pin(pinned?undefined:selected)}>{pinned?'Unpin':'Pin to compare'}</button>
          {pinned&&!comparing&&<span>Choose another frame or playtest to compare.</span>}
          <CopyText value={selected.path} label="Copy path"/>
          <button className="deck-btn" onClick={()=>{
            dialog.current?.close();
            ask('Fix the issue shown in the game capture at '+selected.path+'. '+(comparing&&pinned?'Compare it with '+pinned.path+'. ':'')+'Reproduce and verify in the running game. The issue is ');
          }}>Draft fix</button>
        </footer>
      </div>}
    </dialog>
  </div>;
}
