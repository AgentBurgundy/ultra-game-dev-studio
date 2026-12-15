import {useState} from 'react';
import {call} from './game';
import {CopyText} from './CopyText';
import type {Project} from './types';
import {reviewDiff,type Checkout} from './team';
import {motionPacks,motionPath} from './motionLibraryData';
import {motionCredit} from './teamDispatch';
import type {Job} from './specialists';

type Args={project:Project;checkout:Checkout;busy:boolean;run:(f:()=>Promise<void>)=>Promise<void>};
type Artifact={path:string;bytes:number;digest:string;before:string|null;after:string|null;previous:string|null;message:string|null};
type Review={path:string;sha256:string;bytes:number;previous:string|null;before?:string;after?:string;diff?:string;note?:string};
function SavePacket({value,kind,project,busy,run}:Pick<Args,'project'|'busy'|'run'>&{value:string;kind:string}){
  const [saved,save]=useState('');
  const tooBig=new TextEncoder().encode(value).length>256*1024;
  return <>
    <div className="team-flex"><CopyText value={value} label="Copy JSON"/>
      <button className="deck-btn" disabled={busy||tooBig} onClick={()=>run(async()=>{
        const relPath='TeamReviews/'+kind+'-'+Date.now()+'.json';
        await call('write_project_file',{projectId:project.id,relPath,contents:value,overwrite:false});
        save(relPath);
      })}>Save local copy</button></div>
    {tooBig?<p className="team-warning">Over 256 KB. Copy the JSON or include fewer files.</p>:<small>Save creates a new JSON file in TeamReviews. It stays local until you share or commit it.</small>}
    {saved&&<p className="github-note" role="status">Last saved · {saved}</p>}
  </>;
}
function FilePicker({label,files,busy,pick}:{label:string;files:string[];busy:boolean;pick:(p:string)=>void}){
  const [query,update]=useState('');
  const matches=files.filter(p=>p.toLowerCase().includes(query.trim().toLowerCase()));
  return <div className="team-picker">
    <label>{label}<input type="search" value={query} disabled={busy} placeholder="Filter project paths" onChange={e=>update(e.target.value)}/></label>
    <div className="team-scroll">{matches.slice(0,30).map(path=>
      <button key={path} disabled={busy} className="team-root" onClick={()=>pick(path)}><code>+ {path}</code></button>)}
      {!matches.length&&<p>No matching files.</p>}
      {matches.length>30&&<small>First 30 of {matches.length} · Narrow your search</small>}
    </div>
  </div>;
}
export function TeamPacket({project,checkout,busy,run}:Args){
  const [summary,describe]=useState('');
  const [tests,verify]=useState('');
  const [risks,flag]=useState('');
  const [files,change]=useState<Review[]>([]);
  async function add(path:string){
    const a=await call<Artifact>('team_packet',{projectId:project.id,path});
    const record:Review={path,sha256:a.digest,bytes:a.bytes,previous:a.previous,note:a.message||undefined};
    if(checkout.assets.includes(path)){
      if(a.before||a.after){
        const {thumbnail}=await import('./teamThumbnail');
        record.before=await thumbnail(path,a.before);
        record.after=await thumbnail(path,a.after);
      }
    }else if(a.after!==null&&(a.before!==null||a.message==='Added since HEAD')){
      record.diff=reviewDiff(a.before??'',a.after);
    }else record.note='Digest only. Source previews support UTF-8 text up to 128 KB.';
    change(old=>[...old,record]);
  }
  if(!checkout.branch)return <p>Open a Git checkout with a baseline commit to compare files.</p>;
  const description=[summary.trim(),'## Checks',tests.trim()||'Not recorded','## Risks',risks.trim()||'Not assessed'].join('\n\n');
  const packet=JSON.stringify({version:1,description,files},null,2);
  return <section className="team-card">
    <strong>Prepare a teammate review</strong>
    <p>Choose individual files to compare with HEAD. Review all text before sharing it. No other edits, logs or chats are included. Asset thumbnails support images and embedded GLBs up to 4 MB.</p>
    <FilePicker label="Include in review" files={checkout.files.filter(p=>!files.some(f=>f.path===p))} busy={busy||files.length>=12} pick={path=>run(()=>add(path))}/>
    {files.map(f=><article className="team-record" key={f.path}>
      <div className="team-flex"><code>{f.path}</code><button className="deck-btn" disabled={busy} onClick={()=>change(files.filter(x=>x!==f))}>Remove</button></div>
      <small>{f.bytes.toLocaleString()} bytes · {f.sha256===f.previous?'Unchanged':f.note||'Changed'} · SHA-256 {f.sha256.slice(0,12)}</small>
      {f.diff?<pre>{f.diff}</pre>:<div className="team-photos">{(['before','after'] as const).map(k=>
        <div key={k}><small>{k==='before'?'HEAD':'Working copy'}</small>{f[k]?<img src={f[k]} alt={k+' thumbnail'}/>:<p>No preview</p>}</div>)}</div>}
    </article>)}
    <label>Pull request description<textarea disabled={busy} rows={3} maxLength={3000} value={summary} onChange={e=>describe(e.target.value)}/></label>
    <label>Checks and results<textarea disabled={busy} rows={2} maxLength={2000} value={tests} onChange={e=>verify(e.target.value)}/></label>
    <label>Unresolved risks<textarea disabled={busy} rows={2} maxLength={2000} value={risks} onChange={e=>flag(e.target.value)}/></label>
    <CopyText value={description} label="Copy PR description"/>
    {!!files.length&&<SavePacket {...{project,busy,run}} value={packet} kind="review"/>}
  </section>;
}
type Credit={output:string;sha256:string;source?:string;sourceSha256?:string;author:string;license:string;evidence:string;transformation:string;suggested?:boolean};
const resolved=(c:Credit)=>!c.suggested&&!!(c.author.trim()&&c.license.trim()&&c.evidence.trim()&&c.transformation.trim());
export function TeamCredits({project,checkout,busy,run}:Args){
  const [rows,save]=useState<Credit[]>([]);
  const shipped=checkout.assets.filter(p=>!p.startsWith('Art/MotionSources/')&&!rows.some(c=>c.output===p));
  const installed=motionPacks.filter(p=>checkout.assets.includes(motionPath(p)));
  async function hash(path:string){
    return (await call<Artifact[]>('team_credits',{projectId:project.id,paths:[path]}))[0].digest;
  }
  const update=(r:Credit,patch:Partial<Credit>)=>save(old=>old.map(c=>c===r?{...c,...patch}:c));
  const draft=rows.filter(resolved).map(r=>r.output+' — '+r.author+' · '+r.license+'\n'+r.evidence+'\n'+r.transformation).join('\n\n');
  const unresolved=rows.filter(r=>!resolved(r)).map(r=>r.output);
  return <section className="team-card">
    <strong>Trace shipped assets</strong>
    <p>Select only files included in the player build. Attach a verified source pack or record your own evidence. Unresolved entries stay out of the credits draft.</p>
    <FilePicker label="Add shipped output" files={shipped} busy={busy} pick={output=>run(async()=>{
      const digest=await hash(output);
      const row:Credit={output,sha256:digest,author:'',license:'',evidence:'',transformation:''};
      if(installed.length&&/\.(anim|glb|fbx|uasset)$/i.test(output)){
        const jobs=await call<Job[]>('list_jobs',{projectId:project.id}).catch(()=>[]);
        const match=motionCredit(jobs,project.id,output,digest);
        if(match&&installed.includes(match.pack)){
          const {source,pack,clip}=match;
          const sourceSha256=await hash(source).catch(()=>'');
          if(sourceSha256===pack.sha256)Object.assign(row,{source,sourceSha256,author:pack.author,license:pack.license,
            evidence:pack.source+' · '+pack.licenseUrl,transformation:'Retargeted '+clip+' from '+pack.name,suggested:true});
        }
      }
      save(old=>[...old,row]);
    })}/>
    {rows.map(r=><details className="team-record" key={r.output} open>
      <summary>{resolved(r)?'Recorded':'Needs review'} · {r.output}</summary>
      <code>SHA-256 {r.sha256}</code>
      <label>Original source<select disabled={busy} value={r.source??''} onChange={e=>{
        const source=e.target.value;
        void run(async()=>{
          const pack=installed.find(p=>motionPath(p)===source);
          const digest=source?await hash(source):undefined;
          if(pack&&pack.sha256!==digest)throw Error('The source pack has changed. Check its credits manually.');
          update(r,{source:source||undefined,sourceSha256:digest,author:pack?.author??'',license:pack?.license??'',evidence:pack?pack.source+' · '+pack.licenseUrl:'',
            suggested:undefined,transformation:''});
        });
      }}>
        <option value="">Use output as source</option>
        {checkout.assets.filter(p=>p!==r.output).map(p=><option key={p}>{p}</option>)}
      </select></label>
      {r.sourceSha256&&<code>Source SHA-256 {r.sourceSha256}</code>}
      {r.suggested&&<p>Studio matched the output and source hashes to a saved animation assignment. Check that this clip was actually used before accepting the credit.</p>}
      {(['author','license','evidence','transformation'] as const).map((key,i)=><label key={key}>
        {['Author','License','Evidence or source URL','What changed, including clip name if retargeted'][i]}
        <input maxLength={500} disabled={busy} value={r[key]} onChange={e=>update(r,{[key]:e.target.value})}/>
      </label>)}
      {r.suggested&&<button className="deck-btn" disabled={busy} onClick={()=>update(r,{suggested:undefined})}>Confirm attribution</button>}
      <button className="deck-btn" disabled={busy} onClick={()=>save(rows.filter(c=>c!==r))}>Remove from shipment</button>
    </details>)}
    {!!rows.length&&<>
      <strong>Credits draft · {rows.length-unresolved.length} recorded</strong>
      {!!unresolved.length&&<p className="team-warning">Needs review · {unresolved.join(', ')}</p>}
      {!!draft&&<><pre>{draft}</pre><CopyText value={draft} label="Copy credits"/></>}
      <SavePacket {...{project,busy,run}} value={JSON.stringify({version:1,credits:draft,unresolved,outputs:rows},null,2)} kind="credits"/>
    </>}
  </section>;
}
