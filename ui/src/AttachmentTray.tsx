import {useEffect,useRef,useState,type ClipboardEvent,type DragEvent,type ReactNode} from 'react';
import {Icon,ICONS} from './kit';
import {accept,checkFiles,isArt,providedName} from './attachments';
import {Picture} from './DirectorAssets';
import './attachments.css';

const clip='M21 11.5 12 20.5a6 6 0 0 1-8.5-8.5L13 2.5a4 4 0 0 1 5.7 5.7L9 18a2 2 0 0 1-2.8-2.8L15 6.4';
function Thumbnail({file}:{file:File}){
  const [url,setUrl]=useState('');
  useEffect(()=>{
    const src=URL.createObjectURL(file);
    setUrl(src);
    return ()=>URL.revokeObjectURL(src);
  },[file]);
  return url?<img src={url} alt=""/>:null;
}

export function SentFiles({names}:{names?:string[]}){
  return Array.isArray(names)&&names.length?<div className="sent-files">{names.map((name,i)=>
    <span key={i}><Icon d={clip} size={13}/>{String(name)}</span>)}</div>:null;
}

export function useAttachments(files:File[],change:(next:File[])=>void,disabled:boolean,context:string|number){
  const picker=useRef<HTMLInputElement>(null);
  const [error,report]=useState('');
  const [over,setOver]=useState(false);
  useEffect(()=>{report('');setOver(false)},[context]);
  function add(items:FileList){
    if(disabled||!items.length)return;
    const next=[...files,...Array.from(items)];
    try{
      checkFiles(next);
      change(next);report('');
    }catch(e){report(e instanceof Error?e.message:String(e))}
  }
  const events={
    'data-dragging':over,
    onPaste(e:ClipboardEvent<HTMLDivElement>){
      if(e.clipboardData.files.length){e.preventDefault();add(e.clipboardData.files)}
    },
    onDragOver(e:DragEvent<HTMLDivElement>){
      if(e.dataTransfer.types.includes('Files')){e.preventDefault();setOver(!disabled)}
    },
    onDragLeave(e:DragEvent<HTMLDivElement>){
      if(!(e.relatedTarget instanceof Node)||!e.currentTarget.contains(e.relatedTarget))setOver(false);
    },
    onDrop(e:DragEvent<HTMLDivElement>){
      setOver(false);
      if(e.dataTransfer.files.length){e.preventDefault();add(e.dataTransfer.files)}
    }
  };
  const button=<><input type="file" hidden ref={picker} multiple accept={accept} disabled={disabled}
    onChange={e=>{if(e.target.files)add(e.target.files);e.target.value=''}}/>
    <button type="button" className="iconbtn attach-btn" aria-label="Attach images or files"
      title="Attach, paste or drop images, audio, PDFs, GLBs, text or code · 6 files · 8 MB each · 12 MB total · text up to 256 KB"
      disabled={disabled} onClick={()=>picker.current?.click()}><Icon d={clip} size={18}/></button></>;
  const tray=(hint:string,action?:ReactNode)=><>
    {error&&<div role="alert" className="attachment-error">{error}<button onClick={()=>report('')} aria-label="Dismiss file error"><Icon d={ICONS.x}/></button></div>}
    {!!files.length&&<div className="attached">
      <div className="attached-list">{files.map((file,i)=><span key={i} title={file.name}>
        {isArt(file)?<Thumbnail file={file}/>:<Icon d={clip}/>}
        <span>{file.name}</span>
        <button aria-label={'Remove '+file.name} disabled={disabled} onClick={()=>{change(files.filter((_,n)=>n!==i));report('')}}><Icon d={ICONS.x} size={13}/></button>
      </span>)}</div>
      <div className="attached-hint">{action}<span>{hint}</span></div>
    </div>}
  </>;
  return {events,button,tray};
}

export function ProvidedArt({id,paths,busy,remove,attach}:{id:number;paths:string[];busy:boolean;remove:(path:string)=>void;attach:(path:string)=>void}){
  if(!paths.length)return null;
  return <section className="provided-art">
    <strong>Your concept art</strong>
    <p>New builds use these images and skip concept generation. Removing a reference keeps the project copy.</p>
    {paths.map(path=><div key={path}>
      <Picture id={id} path={path}/><span title={path}>{providedName(path)}</span>
      <button aria-label={'Attach '+providedName(path)+' to chat'} disabled={busy} title="Attach to chat" onClick={()=>attach(path)}><Icon d={clip}/></button>
      <button aria-label={'Unpin '+providedName(path)} disabled={busy} title="Remove from future builds" onClick={()=>remove(path)}><Icon d={ICONS.x}/></button>
    </div>)}
  </section>;
}
