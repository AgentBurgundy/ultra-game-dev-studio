import {useEffect,useRef,useState} from 'react';
import {CopyText} from './CopyText';
import {call} from './game';
import {Icon,ICONS} from './kit';
import {platform} from './platform';
import type {Project} from './types';
import './github.css';
import {TeamPanel} from './TeamPanel';

type Status={
  disabled:boolean;installed:boolean;git:boolean;login:string|null;
  root:'none'|'local'|'git'|'linked'|'other'|'nested';origin:string|null;
};
type Repo={name:string;private:boolean};
type Props={
  project?:Project|null;refresh?:()=>void;busy:boolean;error:string;clearError:()=>void;
  run:(action:()=>Promise<void>)=>Promise<void>;
  cloned:(folder:string,repo:string)=>Promise<void>;close:()=>void;
  moved:(project:Project)=>void;
};
const loginCommand='gh auth login --hostname github.com --web';
const book='M5 3h14v15H7a2 2 0 0 0 0 4h12M5 3v17M9 7h6M9 11h4';
const lock='M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4';

// Only convert a plain GitHub clone URL to owner/name. The native host still
// validates the name and verifies access before performing either operation.
function repoName(text:string){
  const path=text.trim();
  const url=/^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([a-z0-9-]+\/[\w.-]+)\/?$/i.exec(path);
  return url?url[1].replace(/\.git$/i,''):path;
}
function validRepo(name:string){
  return /^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?\/[\w.-]{1,100}$/i.test(name)
    && !/(?:\.|\.git)$/i.test(name)
    && !/\/(?:aux|nul|prn|con|com\d|lpt\d)(?:\.|$)/i.test(name);
}

export function GitHub({project,refresh,busy,error,run,cloned,close,clearError,moved}:Props){
  const preview=window.__TAURI__?.preview||!window.__TAURI__?.core?.invoke;
  const projectId=project?.id??null;
  const [status,setStatus]=useState<Status>();
  const [repos,setRepos]=useState<Repo[]>([]);
  const [listError,setListError]=useState('');
  const [input,setInput]=useState('');
  const [parent,setParent]=useState('');
  const [link,setLink]=useState(false);
  const [confirmed,setConfirmed]=useState(false);
  const [note,setNote]=useState('');
  const [activity,setActivity]=useState('');
  const [revision,recheck]=useState(0);
  const [team,setTeam]=useState(false);
  const [checking,setChecking]=useState(!preview);
  const [lookupError,setLookupError]=useState('');
  const search=useRef<HTMLInputElement>(null);
  const results=useRef<HTMLDivElement>(null);
  const returning=useRef(false);
  const action=(message:string,fn:()=>Promise<void>)=>run(async()=>{
    setActivity(message);setNote('');
    try{await fn()}finally{setActivity('')}
  });
  useEffect(()=>{
    // Checking the account and fetching recent repositories are read-only.
    // Leave Close and Local folder available on slow or offline connections.
    if(preview||team)return;
    let live=true;
    const load=async()=>{
      if(!live)return;
      setChecking(true);setStatus(undefined);setRepos([]);setLookupError('');setListError('');
      setConfirmed(false);setNote('');
      try{
        const state=await call<Status>('github_status',{projectId});
        if(!live)return;
        setStatus(state);
        if(!state.disabled&&state.installed&&state.git&&state.login){
          try{
            const data=await call<Repo[]>('github_repos',{});
            if(live)setRepos(data.slice(0,50));
          }catch(e){if(live)setListError(String(e))}
        }
      }catch(e){if(live)setLookupError(String(e))}
      finally{if(live)setChecking(false)}
    };
    queueMicrotask(load);
    return ()=>{live=false};
  },[projectId,preview,revision,team]);
  useEffect(()=>{
    function focus(){
      if(!returning.current)return;
      returning.current=false;recheck(n=>n+1);
    }
    window.addEventListener('focus',focus);
    return ()=>window.removeEventListener('focus',focus);
  },[]);
  const disabled=preview||status?.disabled;
  const ready=status?.git&&status.installed&&status.login;
  const canLink=!!project&&(status?.root==='local'||status?.root==='git');
  const linking=canLink&&link;
  const initialize=status?.root==='local';
  const repo=repoName(input);
  const selected=repos.find(r=>r.name.toLowerCase()===repo.toLowerCase());
  const matches=repos.filter(r=>r.name.toLowerCase().includes(repo.toLowerCase()));
  const valid=validRepo(repo);
  const loading=checking&&!disabled;
  const invalid=!!repo&&!valid&&!matches.length&&!loading;
  const progress=activity||(loading?(status?'Loading repositories…':'Checking GitHub…'):'');
  const separator=platform==='windows'?'\\':'/';
  const destination=parent+(parent.endsWith(separator)?'':separator)+(valid?repo.split('/')[1]:'');
  function choose(value:string){setInput(value);setConfirmed(false);setNote('');clearError()}
  function mode(value:boolean){setLink(value);setConfirmed(false);setNote('');clearError()}
  function select(value:string){choose(value);search.current?.focus();search.current?.select()}
  function focusMatch(index:number){
    if(index<0)search.current?.focus();
    else results.current?.querySelectorAll<HTMLButtonElement>('button')[index]?.focus();
  }
  function guide(tool:'git'|'gh'){
    return action('Opening installation guide…',async()=>{
      await call('github_guide',{tool});returning.current=true;
    });
  }
  function pick(){
    return action('Choosing a folder…',async()=>{
      const folder=await call<string|null>('pick_project_folder',{});
      if(folder)setParent(folder);
    });
  }
  function submit(){
    if(disabled||!ready||busy||!valid)return;
    if(linking&&project&&status&&confirmed){
      return action('Verifying and linking repository…',async()=>{
        const origin=await call<string>('github_link',{projectId,repo,initialize});
        setStatus({...status,root:'linked',origin});mode(false);choose('');
        setNote('Linked '+project.name+'. No files were uploaded or committed.');
        refresh?.();
      });
    }
    if(!linking&&parent)return action('Cloning '+repo+'…',async()=>{
      const folder=await call<string>('github_clone',{repo,parent});
      await cloned(folder,repo);
    });
  }

  return <div className="github-panel">
    {project&&!preview&&<div className="github-mode" role="group" aria-label="Project collaboration">
      <button disabled={busy} aria-pressed={!team} onClick={()=>{setTeam(false);clearError()}}>Repositories</button>
      <button disabled={busy} aria-pressed={team} onClick={()=>{setTeam(true);clearError()}}>Team handoff</button>
    </div>}
    {team&&project?<TeamPanel key={project.id} project={project} moved={moved} refresh={refresh} run={run} busy={busy} clear={clearError}/>:disabled?<div className="github-disabled">
      <h3>GitHub is off in this {preview?'preview':'test session'}</h3>
      <p>Open the desktop app to connect your account, clone a repository or link a game.</p>
    </div>:<>
      <div className="github-account" data-connected={!!status?.login}>
        <span className="github-avatar"><Icon d={status?.login?ICONS.check:ICONS.plug} size={20}/></span>
        <div>
          <strong>{status?.login?'@'+status.login:status?'GitHub CLI':'GitHub.com'}</strong>
          <p>{status?.login?'Connected through GitHub CLI':lookupError?'Couldn’t check your account':status&&!status.installed?'Install GitHub CLI to sign in':status?'Sign-in unverified':'Checking your account…'}</p>
        </div>
        <button className="deck-btn github-refresh" disabled={busy||loading} onClick={()=>{returning.current=false;clearError();recheck(n=>n+1)}}><Icon d={ICONS.refresh}/>{lookupError?'Retry':'Refresh'}</button>
      </div>
      {lookupError&&<p role="alert" className="github-warning">{lookupError} Check your connection and retry.</p>}
      <p className="github-privacy">GitHub signs in separately from AI providers. Studio never copies your token or pushes changes.</p>
      {status&&project&&<>
        {status.root==='linked'&&<div className="github-origin"><Icon d={ICONS.check}/><div>
          <p>{project.name} · Current origin</p><strong>{status.origin}</strong>
        </div></div>}
        {status.root==='nested'&&<p className="github-warning">{project.name} is inside another Git repository. Open the repository root to manage its origin.</p>}
        {status.root==='other'&&<p className="github-warning">Studio can’t safely link {project.name}. Review the Git configuration and existing remotes in that folder.</p>}
      </>}
      {note&&<p role="status" className="github-note">{note}</p>}
      {status&&!ready&&<div className="github-setup">
        {(!status.git||!status.installed)&&<>
          <strong>{!status.git&&!status.installed?'Install Git and GitHub CLI':!status.git?'Install Git':'Install GitHub CLI'}</strong>
          <p>Choose Refresh after installation. Restart Studio if the tools still appear missing.</p>
          <div className="github-tools">
            {!status.git&&<button className="deck-btn" disabled={busy} onClick={()=>guide('git')}>Get Git ↗</button>}
            {!status.installed&&<button className="deck-btn" disabled={busy} onClick={()=>guide('gh')}>Get GitHub CLI ↗</button>}
          </div>
        </>}
        {status.installed&&!status.login&&<>
          <strong>Sign in to GitHub.com</strong>
          <p>If you’re already signed in, check your connection and select Refresh. Otherwise follow the terminal prompts to finish in your browser.</p>
          {platform==='windows'&&<button className="deck-btn github-login" disabled={busy} onClick={()=>action('Opening sign-in…',async()=>{
            await call('github_login',{});
            returning.current=true;
            setNote('Follow the prompts in the terminal, then refresh here.');
          })}>Open sign-in terminal</button>}
          <div className="github-command"><code>{loginCommand}</code><CopyText value={loginCommand} label="Copy command"/></div>
        </>}
      </div>}
      {ready&&<>
        {canLink&&<div className="github-mode" role="group" aria-label="GitHub action">
          <button data-mode="clone" aria-pressed={!link} disabled={busy} onClick={()=>mode(false)}>Clone a repository</button>
          <button data-mode="link" aria-pressed={link} disabled={busy} onClick={()=>mode(true)}>Link this game</button>
        </div>}
        <div className="github-search">
          <label>Repository <small>{repos.length?repos.length+' recent':'github.com'}</small>
            <input className="github-repo-input" ref={search} type="search" disabled={busy} autoComplete="off" spellCheck={false} value={input}
              aria-invalid={invalid} aria-describedby={invalid?'github-format':undefined}
              placeholder="Search, enter owner/name or paste a GitHub link" onChange={e=>choose(e.target.value)}
              onKeyDown={e=>{
                if(e.nativeEvent.isComposing)return;
                if(e.key==='ArrowDown'&&matches.length){e.preventDefault();focusMatch(0)}
                if(e.key==='Enter'&&matches.length&&!valid){e.preventDefault();select(matches[0].name)}
                if(e.key==='Escape'&&input){e.preventDefault();choose('')}
              }}/>
          </label>
          {listError&&<p role="alert" className="github-warning">Couldn’t list repositories. Enter owner/name or select Refresh. {listError}</p>}
          {!!matches.length&&<div className="github-repos" ref={results} role="group" aria-label="Recent repositories">
            {matches.map((r,i)=><button key={r.name} className="github-repo" data-repo={r.name} disabled={busy}
              tabIndex={(selected?r===selected:i===0)?0:-1}
              onKeyDown={e=>{
                if(e.key==='ArrowDown'||e.key==='ArrowUp'){
                  e.preventDefault();focusMatch(e.key==='ArrowDown'?Math.min(i+1,matches.length-1):i-1);
                }
              }}
              aria-pressed={r===selected} onClick={()=>select(r.name)} title={r.name}>
              <Icon d={r===selected?ICONS.check:book}/><span>{r.name}</span><small>{r.private&&<Icon d={lock} size={12}/>}{r.private?'Private':'Public'}</small>
            </button>)}
          </div>}
          {invalid&&<p id="github-format" className="github-warning">Enter owner/name or paste the GitHub.com repository link.</p>}
          {!loading&&!matches.length&&valid&&<p>Studio will verify access to <strong>{repo}</strong>.</p>}
          {!listError&&!loading&&!repo&&!repos.length&&<p>No recent repositories. Enter owner/name or paste a GitHub.com link.</p>}
        </div>
        {linking&&project?<div className="github-target">
          <strong>{project.name}</strong><code>{project.path}</code>
          <p>Studio will verify access {initialize?'and initialize Git in this folder before setting':'before setting'} the local origin. No files will be changed, committed or uploaded.</p>
          <label className="inline-option github-confirm"><input type="checkbox" disabled={busy||!valid} checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>
            {initialize?'Initialize Git and set':'Set'} {valid?repo:'the selected repository'} as origin for {project.name}
          </label>
        </div>:<div className="github-target">
          <div className="github-destination"><strong>New local folder</strong>
            <button className="deck-btn github-folder" disabled={busy} onClick={pick}><Icon d={ICONS.folder}/>{parent?'Change parent':'Choose parent folder'}</button>
          </div>
          {parent&&<code className="github-path">{destination}</code>}
          <p>Studio creates a new subfolder named after the repository, then scans it locally. Existing folders stay untouched.</p>
        </div>}
      </>}
    </>}
    {error&&<div className="deck-error" role="alert">{error}</div>}
    <div className="deck-actions">
      <small role="status">{team?busy?'Working…':'Local project controls':progress}</small>
      <button className="deck-btn" disabled={busy} onClick={close}>Close</button>
      {!team&&!disabled&&ready&&<button className={'launch '+(linking?'github-link':'github-clone')}
        disabled={busy||!valid||(linking?!confirmed:!parent)} onClick={submit}>
        {linking?'Link repository':'Clone & scan'}
      </button>}
    </div>
  </div>;
}
