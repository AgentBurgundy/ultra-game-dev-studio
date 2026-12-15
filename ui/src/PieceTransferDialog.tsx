import {useEffect,useRef,useState} from 'react';
import {pieceTypes,readPiece,titleOf,type Piece} from './pieces.ts';
import {packageLimit,packagePiece,readPackage,receivePiece,updateAllowed,type PiecePackage} from './pieceTransfer.ts';
import {parsePost} from './postStudioData';
import {renderSample} from './postStudioScene';
import {createPostRenderer} from './postStudioRender';
import type {GameIndex} from './game';

function GradePreview({content}:{content:string}){
  const node=useRef<HTMLDivElement>(null);
  const [error,fail]=useState(false);
  useEffect(()=>{
    let renderer:ReturnType<typeof createPostRenderer>|undefined;
    try{
      const look=parsePost(content);
      if(!look)return;
      const sample=document.createElement('canvas');
      renderSample(sample);
      renderer=createPostRenderer(node.current!);
      renderer.setSource(sample,[],[]);
      renderer.render(look);
    }catch{fail(true)}
    return ()=>renderer?.dispose();
  },[content]);
  return <div className="piece-grade-preview" ref={node}>{error&&<small>Sample preview unavailable.</small>}</div>;
}

type Props={source:File|Piece;game:GameIndex|null;onCancel:()=>void;onAccept:(piece:Piece)=>void};
export default function PieceTransfer({source,game,onCancel,onAccept}:Props){
  const dialog=useRef<HTMLDialogElement>(null);
  const [error,fail]=useState('');
  const [pkg,set]=useState<PiecePackage>();
  const [local,setLocal]=useState<Piece>();
  const incoming=source instanceof File;
  useEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    let closed=false;
    void (async()=>{
      if(source instanceof File&&source.size>packageLimit)throw Error('Choose a package up to 4 MiB.');
      const parsed=source instanceof File?readPackage(await source.text()):packagePiece(source);
      if(closed)return;
      if(source instanceof File)setLocal(readPiece(parsed.id));
      set(parsed);
    })().catch(e=>{if(!closed)fail(String(e))});
    return ()=>{closed=true;el.close()};
  },[source]);

  function accept(mode:'import'|'fork'|'update'){
    try{
      if(pkg)onAccept(receivePiece(pkg,mode,readPiece(pkg.id)));
    }catch(e){fail(String(e))}
  }
  function download(){
    if(!pkg)return;
    try{
      const a=document.createElement('a');
      const url=URL.createObjectURL(new Blob([JSON.stringify(pkg)],{type:'application/json'}));
      a.href=url;
      a.download=(pkg.name.toLowerCase().replace(/[^a-z0-9-]+/g,'-').slice(0,48)||pkg.kind)+'-v'+pkg.versions.length+'.piece.json';
      a.click();window.setTimeout(()=>URL.revokeObjectURL(url),3000);
    }catch(e){fail(String(e))}
  }

  const version=pkg?.versions[pkg.versions.length-1];
  const canUpdate=!!(local&&pkg&&updateAllowed(pkg,local));
  const known=new Set(game?.entries.map(e=>e.path));
  return <dialog className="piece-confirm piece-transfer" ref={dialog} onCancel={onCancel} aria-label={incoming?'Import piece':'Share piece'}>
    <div className="piece-kicker">{incoming?'Import piece':'Portable package'}</div>
    {pkg&&version?<><h2>{pkg.name||'Untitled '+pieceTypes[pkg.kind].name} · v{pkg.versions.length}</h2>
      <small>{pieceTypes[pkg.kind].name} · {pkg.preview.summary}</small>
      {pkg.kind==='post'&&<GradePreview content={version.content}/>}
      {!!pkg.preview.colors.length&&<div className="piece-swatches">{pkg.preview.colors.map((color,i)=><i key={i} style={{background:color}} title={color}/>)}</div>}
      <p>Includes all {pkg.versions.length} saved versions, settings and briefs. Chat, drafts, task history and asset files stay private.</p>
      <details><summary>Review saved versions</summary>{pkg.versions.map((v,i)=><details key={i}>
        <summary>v{i+1} · {new Date(v.at).toLocaleDateString()}</summary>
        <pre>{v.brief}{'\n'}{v.content}</pre></details>)}</details>
      {pkg.dependencies.length>0?<details open><summary>Project dependencies · {pkg.dependencies.length}</summary>
        <ul>{pkg.dependencies.map(path=><li key={path}>{path}{!known.has(path)&&<strong> · Not indexed</strong>}</li>)}</ul>
      </details>:<p>No project files required.</p>}
      {local&&<p>{titleOf(local)} v{local.versions.length} is already here. {canUpdate?'Update to append the new versions and keep your chat, or fork a separate copy.':'Fork to keep both histories.'}</p>}
    </>:!error&&<p>Reading piece…</p>}
    {error&&<div className="piece-error" role="alert">{error}</div>}
    <footer><button className="deck-btn" onClick={onCancel}>Cancel</button>
      {pkg&&(incoming?<><button className="deck-btn" onClick={()=>accept('fork')}>Import as fork</button>
        {!local&&<button className="launch" onClick={()=>accept('import')}>Import piece</button>}
        {canUpdate&&<button className="launch" onClick={()=>accept('update')}>Update piece</button>}
      </>:<button className="launch" onClick={download}>Download package</button>)}
    </footer>
  </dialog>;
}
