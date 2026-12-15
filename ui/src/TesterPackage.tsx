import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {call} from './game';
import {Icon,ICONS} from './kit';
import {feedbackForm} from './playerFeedback';
import './tester-package.css';

type Props={projectId:number;archive:string};
type Preview={build_id:string;token:string;kind:string;launch:string;files:{path:string;bytes:number}[];bytes:number;excluded:number};
type Saved={path:string;sha256:string};
const box='M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5M12 12v10M8 4.5l9 5';

function size(bytes:number){
  const magnitude=bytes>0?Math.min(3,Math.floor(Math.log2(bytes)/10)):0;
  return (bytes/1024**magnitude).toLocaleString(undefined,{maximumFractionDigits:1})+' '+['B','KiB','MiB','GiB'][magnitude];
}

export function TesterPackage({projectId,archive}:Props){
  const [opened,open]=useState(false);
  return <>
    <button type="button" className="deck-btn tester-package" title="Create a local ZIP for a playtester" onClick={()=>open(true)}>
      <Icon d={box}/><span>Tester ZIP</span>
    </button>
    {opened&&createPortal(<PackageDialog key={projectId+'-'+archive} projectId={projectId} archive={archive}
      close={()=>open(false)}/>,document.body)}
  </>;
}

function PackageDialog({projectId,archive,close}:Props&{close:()=>void}){
  const modal=useRef<HTMLDialogElement>(null);
  const [preview,show]=useState<Preview>();
  const [controls,edit]=useState('');
  const [gaps,note]=useState('');
  const [saving,setSaving]=useState(false);
  const [saved,finish]=useState<Saved>();
  const [error,fail]=useState('');
  const [attempt,recheck]=useState(0);
  const [filter,search]=useState('');
  const [limit,more]=useState(50);

  useEffect(()=>{
    const dialog=modal.current!;
    dialog.showModal();
    return ()=>dialog.close();
  },[]);
  useEffect(()=>{
    let live=true;
    show(undefined);fail('');
    call<Preview>('preview_tester_package',{projectId,archive})
      .then(p=>{if(live)show(p)})
      .catch(e=>{if(live)fail(String(e))});
    return ()=>{live=false};
  },[projectId,archive,attempt]);

  async function save(){
    if(!preview||saving||saved||!controls.trim()||!gaps.trim())return;
    setSaving(true);fail('');
    try{
      const form=feedbackForm(preview.build_id);
      finish(await call<Saved>('export_tester_package',{projectId,archive,token:preview.token,controls,gaps,form}));
    }catch(e){fail(String(e))}
    finally{setSaving(false)}
  }

  const matches=preview?.files.filter(f=>f.path.toLowerCase().includes(filter.trim().toLowerCase()))??[];
  return <dialog ref={modal} className="tester-dialog" aria-labelledby="tester-title"
    onCancel={e=>{e.preventDefault();if(!saving)close()}}>
    <header>
      <Icon d={saved?ICONS.check:box} size={23}/>
      <h2 id="tester-title">{saved?'Tester ZIP saved':'Prepare a playtest'}</h2>
      <button type="button" className="iconbtn" aria-label="Close package preview" disabled={saving} onClick={close}><Icon d={ICONS.x}/></button>
    </header>
    <section>
      {preview?<div className="tester-build">
        <strong>{preview.kind} · {size(preview.bytes)} of game files</strong>
        <code>{archive}/{preview.launch}</code>
        <small>Build ID</small><code>{preview.build_id}</code>
      </div>:!error&&<p role="status">Verifying the game and checking its files…</p>}
      {saved?<div role="status" className="tester-saved">
        <strong>Saved in the game folder</strong>
        <code>{saved.path}</code>
        <small>ZIP checksum · SHA-256</small><code>{saved.sha256}</code>
        <p>Try extracting the ZIP and running the game on another computer. Ask testers to open Feedback.html after playing and send back the file it saves.</p>
      </div>:preview&&<>
        <details>
          <summary>Review {preview.files.length.toLocaleString()} game files and 3 extras</summary>
          <p>The ZIP adds README.txt with your instructions, Feedback.html for offline feedback and SHA256SUMS.txt for file verification.</p>
          <input type="search" aria-label="Filter runtime files" placeholder="Find a file" value={filter}
            onChange={e=>{search(e.target.value);more(50)}}/>
          <ul>{matches.slice(0,limit).map(f=><li key={f.path}><code>Game/{f.path}</code><span>{size(f.bytes)}</span></li>)}</ul>
          {!matches.length&&<p>No matching files</p>}
          {matches.length>limit&&<button type="button" className="deck-btn" onClick={()=>more(limit+100)}>Show more</button>}
          {!!preview.excluded&&<p>Excluded {preview.excluded} files or folders outside the runtime list. Check any custom dependencies separately.</p>}
        </details>
        <label>Controls and retry
          <textarea rows={3} maxLength={900} disabled={saving} value={controls} onChange={e=>edit(e.target.value)}
            placeholder="Explain how to start, play and try again."/>
        </label>
        <label>Known gaps
          <textarea rows={2} maxLength={900} disabled={saving} value={gaps} onChange={e=>note(e.target.value)}
            placeholder="What still needs checking on another computer?"/>
        </label>
        <p>Studio saves the ZIP locally under Playtests/Packages. Review the contents of cooked game files before sharing. Studio can’t inspect what the engine packed inside them.</p>
      </>}
      {error&&<p role="alert">{error}</p>}
      {saving&&<p role="status">Rechecking the build, writing the ZIP and computing its checksum…</p>}
    </section>
    <footer>
      <button type="button" className="deck-btn" disabled={saving} onClick={close}>{saved?'Done':'Cancel'}</button>
      {saved?<button type="button" className="deck-btn" onClick={()=>call('open_game_folder',{projectId}).catch(e=>fail(String(e)))}>Open game folder</button>:<>
        {error&&<button type="button" className="deck-btn" onClick={()=>recheck(n=>n+1)}>Refresh preview</button>}
        <button type="button" className="launch" disabled={saving||!preview||!controls.trim()||!gaps.trim()}
          onClick={()=>void save()}>{saving?'Creating ZIP…':'Create local ZIP'}</button>
      </>}
    </footer>
  </dialog>;
}
