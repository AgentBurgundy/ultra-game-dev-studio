import {useState} from 'react';
import {call} from './game';
import './buildCheckpoint.css';

export type FileCheckpoint={stamp:string;skipped:number;files:number;sealed:boolean};
type Props={planId:number;projectId:number;snapshot:FileCheckpoint;disabled:boolean;refresh:()=>void};
type FileRow={path:string;kind:string;before:number|null;after:number|null;conflict:boolean;original?:string;current?:string;original_asset?:string;current_asset?:string};
type Result={restored:string[];conflicts:string[]};
const size=(n:number|null)=>n==null?'Absent':n<1024?n+' B':(n/1024).toFixed(1)+' KB';
function AssetPreview({data,label}:{data?:string;label:string}){
  if(!data)return null;
  if(data.startsWith('data:image/'))return <img src={data} alt={label}/>;
  if(data.startsWith('data:audio/'))return <audio controls src={data} aria-label={label}/>;
  return <small>{data}</small>;
}
export function BuildCheckpoint({planId,projectId,snapshot,disabled,refresh}:Props){
  const [files,list]=useState<FileRow[]>(),[selection,choose]=useState<string[]>([]),[detail,preview]=useState<FileRow>();
  const [busy,work]=useState(false),[confirm,ask]=useState(false),[message,note]=useState('');
  const args={projectId,planId,stamp:snapshot.stamp};
  async function run(action:()=>Promise<void>){
    if(busy)return;
    work(true);note('');
    try{await action()}catch(e){note(String(e))}
    finally{work(false)}
  }
  async function load(){
    ask(false);choose([]);preview(undefined);
    list(await call<FileRow[]>('checkpoint_preview',args));
  }
  async function restore(){
    if(disabled||!confirm||!selection.length)return;
    const result=await call<Result>('checkpoint_restore',{...args,paths:selection});
    note(result.restored.length+' restored. '+(result.conflicts.length?result.conflicts.length+' changed or unavailable. Left untouched. ':'')+
      'Recheck the game before relying on earlier build results.');
    refresh();await load();
  }
  const count=files?.length??snapshot.files;
  if(!snapshot.sealed)return <p className="build-note">Recording eligible files for undo{snapshot.skipped?' · '+snapshot.skipped+' omitted':''}</p>;
  if(!count&&!snapshot.skipped&&!files)return null;
  return <details className="build-checkpoint" onToggle={e=>{if(e.currentTarget.open)void run(load)}}>
    <summary>Review &amp; undo files · {count}{snapshot.skipped?' · '+snapshot.skipped+' omitted':''}</summary>
    <p>Changes observed in the assigned folders during this build. Review any edits made alongside Studio. Restore uses the files on disk before the build, including uncommitted edits.</p>
    <small>Local history covers the latest three builds, eligible code and game assets up to 32 MB each and 128 MB per snapshot. Hidden files and generated folders are excluded.</small>
    {files&&files.length>0&&<div className="undo-file-list">
      {files.map(row=><div key={row.path} className="undo-file">
        <input type="checkbox" aria-label={'Restore '+row.path} disabled={busy||disabled||row.conflict||confirm}
          checked={selection.includes(row.path)} onChange={e=>choose(e.target.checked?[...selection,row.path]:selection.filter(p=>p!==row.path))}/>
        <button type="button" disabled={busy} onClick={()=>void run(async()=>preview((await call<FileRow[]>('checkpoint_preview',{...args,path:row.path}))[0]))}>
          <strong>{row.path}</strong><small>{row.kind} · {row.conflict?'Changed since build or unavailable · protected':
            row.before===null?'Added · undo removes file':row.after===null?'Deleted · undo restores file':'Modified'} · {size(row.before)} → {size(row.after)}</small>
        </button>
      </div>)}
    </div>}
    {detail&&<div className="undo-preview"><b>{detail.path}</b>
      <div><div><small>Before build · {size(detail.before)}</small>{detail.original!=null&&<pre>{detail.original}</pre>}
        <AssetPreview data={detail.original_asset} label="Before build"/></div>
        <div><small>On disk · {size(detail.after)}</small>{detail.current!=null&&<pre>{detail.current}</pre>}
          <AssetPreview data={detail.current_asset} label="On disk"/></div></div>
      {(detail.original!=null||detail.current!=null)&&<small>First 8,000 characters per version</small>}
    </div>}
    {confirm&&<p>Restore {selection.length} selected file{selection.length===1?'':'s'}? Newly created files will be removed. Studio will skip any file changed after the build.</p>}
    <div className="undo-controls">
      <button type="button" className="deck-btn" disabled={busy} onClick={()=>void run(load)}>{confirm?'Cancel':'Refresh'}</button>
      <button type="button" className="deck-btn" disabled={busy||disabled||!selection.length}
        onClick={()=>confirm?void run(restore):ask(true)}>{confirm?'Confirm restore':'Restore selected · '+selection.length}</button>
    </div>
    {busy&&<small role="status">Checking files…</small>}
    {message&&<p role="status">{message}</p>}
  </details>;
}
