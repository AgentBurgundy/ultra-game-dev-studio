import {
  Field,
  ICONS,
  Icon,
  POLICIES,
  Segmented,
  short,
  tintFor,
} from './kit';
import { useEffect, useMemo, useRef, useState } from 'react';
import {accountLabel} from './Connections';
import {isServer} from './providerSetup';
import { choiceValues } from './types';
import type { AgentStatus, ConnectInfo, ProbeState, Project } from './types';
import type {Idea} from './gameIdeas';
import './project-library.css';
import {PinnedResume} from './PinnedResume';
import {TrialRetention} from './TrialRetention';

const pinnedKey='studio-pinned-projects';
const pinIcon='M14 3l7 7-4 1-4 4-1 5-8-8 5-1 4-4zM8 16l-5 5';
const searchIcon='M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6';
function readPins():number[]{
  try{
    const ids=JSON.parse(localStorage.getItem(pinnedKey)||'[]');
    return Array.isArray(ids)?Array.from(new Set<number>(ids.filter(id=>Number.isSafeInteger(id)&&id>0))):[];
  }catch{return []}
}

type LibraryEntry=Project|Idea;
const categories=['All','Pinned','Games','Drafts'] as const;
type Category=typeof categories[number];
function ProjectLibrary({games,ideas,pins,active,toggle,select,ask,close,pinError,openTask}:{
  games:Project[];ideas:Idea[];pins:number[];active:number|null;toggle:(id:number)=>void;
  openTask:(project:number,id:number)=>void;
  select:(item:LibraryEntry)=>void;ask:(items:Project[])=>void;close:()=>void;pinError:boolean;
}){
  const dialog=useRef<HTMLDialogElement>(null);
  const search=useRef<HTMLInputElement>(null);
  const list=useRef<HTMLDivElement>(null);
  const [query,setQuery]=useState('');
  const [category,filter]=useState<Category>('All');
  const results=useMemo(()=>{
    const value=query.trim().toLowerCase().replace(/\\/g,'/');
    const terms=value.split(/\s+/);
    const items:LibraryEntry[]=category==='Pinned'?games.filter(p=>pins.includes(p.id)):
      category==='Drafts'?ideas:category==='Games'?games:[...games,...ideas];
    if(!value)return items;
    // A folder shared by all games can contain the full search vocabulary.
    // Keep exact names above prefix, partial name and location matches.
    const groups:LibraryEntry[][]=[[],[],[],[]];
    for(const item of items){
      const label=('name' in item?item.name:item.label).toLowerCase().replace(/\\/g,'/');
      if(label===value)groups[0].push(item);
      else if(label.startsWith(value))groups[1].push(item);
      else if(terms.every(term=>label.includes(term)))groups[2].push(item);
      else if('path' in item){
        const location=item.path.toLowerCase().replace(/\\/g,'/');
        if(terms.every(term=>label.includes(term)||location.includes(term)))groups[3].push(item);
      }
    }
    return groups.flat();
  },[query,category,games,ideas,pins]);
  useEffect(()=>{dialog.current?.showModal();search.current?.focus()},[]);
  useEffect(()=>{if(list.current)list.current.scrollTop=0},[query,category]);
  function dismiss(){
    dialog.current?.close();
    close();
  }
  function open(item:LibraryEntry){
    dismiss();
    select(item);
  }
  return <dialog className="project-library" ref={dialog} aria-labelledby="library-heading" onCancel={dismiss}
    onClick={e=>{if(e.target===dialog.current)dismiss()}}
    onKeyDown={e=>{
      if(e.nativeEvent.isComposing||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
      if(e.target===search.current&&e.key==='Enter'&&results.length){e.preventDefault();open(results[0]);return}
      if(e.key!=='ArrowDown'&&e.key!=='ArrowUp')return;
      const rows=Array.from(list.current?.querySelectorAll<HTMLButtonElement>('.library-open')??[]);
      const row=(e.target as HTMLElement).closest('.library-row')?.querySelector<HTMLButtonElement>('.library-open');
      if(!rows.length||!row&&e.target!==search.current)return;
      e.preventDefault();
      const next=row?rows.indexOf(row)+(e.key==='ArrowDown'?1:-1):e.key==='ArrowDown'?0:rows.length-1;
      (rows[next]??search.current)?.focus();
    }}>
    <header>
      <h2 id="library-heading">Projects and drafts</h2>
      <button className="iconbtn" aria-label="Close projects" onClick={dismiss}><Icon d={ICONS.x}/></button>
    </header>
    <div className="library-search">
      <Icon d={searchIcon} size={17}/>
      <input ref={search} aria-label="Find a game, folder or draft" aria-keyshortcuts="ArrowDown ArrowUp Enter" placeholder="Find a game, folder or draft" value={query}
        onChange={e=>setQuery(e.target.value)}/>
      {query&&<button className="iconbtn" aria-label="Clear search" onClick={()=>{setQuery('');search.current?.focus()}}><Icon d={ICONS.x}/></button>}
    </div>
    <div className="library-filters" role="group" aria-label="Show">
      {categories.map(name=><button key={name} aria-pressed={name===category} onClick={()=>filter(name)}>{name}</button>)}
      <small role="status">{results.length} {results.length===1?'result':'results'}</small>
    </div>
    <div className="library-list" ref={list}>
      {!results.length&&<div className="library-empty">
        <strong>{query?'No matches':category==='Pinned'?'No pinned games':category==='Drafts'?'No other drafts':'No saved games'}</strong>
        <p>{query?'Try another name or part of a folder path.':category==='Pinned'?'Use the pin beside a game to keep it at the top.':
          category==='Drafts'?'Start a new game to keep your previous idea here.':'Choose a folder or import a game to add it here.'}</p>
        {(query||category!=='All')&&<button className="deck-btn" onClick={()=>{setQuery('');filter('All');search.current?.focus()}}>Show all</button>}
      </div>}
      {results.map(item=>{
        const game='name' in item;
        const name=game?item.name:item.label;
        const pinned=pins.includes(item.id);
        return <div className="library-row" key={item.id} data-current={item.id===active}>
          <button className="library-open" aria-current={item.id===active?'true':undefined} title={game?item.path:name} onClick={()=>open(item)}>
            <Icon d={game?ICONS.folder:ICONS.spark} size={18}/>
            <span><strong>{name}</strong>{game&&<small>{item.path}</small>}</span>
            {!game?<em>Draft</em>:item.id===active&&<em>Current</em>}
          </button>
          {game&&<>
            <button className="iconbtn library-pin" aria-pressed={pinned} aria-label={'Pin '+name}
              title={pinned?'Unpin game':'Pin game'} onClick={()=>{
                toggle(item.id);
                if(category==='Pinned')search.current?.focus();
              }}><Icon d={pinIcon} size={16}/></button>
            <button className="iconbtn library-remove" title={'Remove '+name} aria-label={'Remove '+name}
              onClick={()=>ask([item])}><Icon d={ICONS.trash}/></button>
            {pinned&&<PinnedResume projectId={item.id} view={id=>{dismiss();openTask(item.id,id)}}/>}
          </>}
        </div>;
      })}
    </div>
    <footer>
      {pinError?<span role="alert">Pins could only be saved for this session.</span>:
        <span>↑ ↓ Navigate · Enter to open · Esc to close</span>}
      {category==='All'&&!query&&games.length>1&&<button className="clear-projects" aria-label="Clear all projects"
        onClick={()=>ask(games)}>Clear all projects…</button>}
    </footer>
  </dialog>;
}

export function ProjectsPanel({
  projects,
  openTask,
  activeIcon,
  activeProject,
  onSelect,
  onRemove,
  onNew,
  ideas,
  onIdea,
}: {
  projects: Project[];
  openTask:(project:number,id:number)=>void;
  ideas: Idea[];
  onIdea: (id:number)=>void;
  activeIcon?: string;
  activeProject: number | null;
  onSelect: (id: number) => void;
  onNew: () => void;
  onRemove: (ids:number[],cleanup?:boolean)=>Promise<void>;
}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [chosen,setChosen]=useState<Project[]>([]);
  const [cleanup,setCleanup]=useState(false);
  const [removing,setRemoving]=useState(false);
  const [err,setErr]=useState('');
  const [library,showLibrary]=useState(false);
  const [pins,setPins]=useState(readPins);
  const [pinError,setPinError]=useState(false);
  const {games,shortcuts}=useMemo(()=>{
    // Keep the open game in reach even when the user has many pinned games or drafts.
    const byId=new Map(projects.map(p=>[p.id,p]));
    const games=pins.flatMap(id=>byId.get(id)??[]).concat(projects.filter(p=>!pins.includes(p.id)));
    const current=activeProject&&byId.get(activeProject);
    const shortcuts:LibraryEntry[]=current?[current]:[];
    const other=games.find(p=>p.id!==activeProject);
    if(ideas.length&&(!current||!other||!pins.includes(other.id)))shortcuts.push(ideas[0]);
    if(shortcuts.length<2&&other)shortcuts.push(other);
    return {games,shortcuts};
  },[projects,ideas,pins,activeProject]);
  const count=projects.length+ideas.length;
  function updatePins(next:number[]){
    setPins(next);
    try{localStorage.setItem(pinnedKey,JSON.stringify(next));setPinError(false)}
    catch{setPinError(true)}
  }
  function select(item:LibraryEntry){
    if('name' in item)onSelect(item.id);else onIdea(item.id);
  }
  function ask(list:Project[]){
    setErr('');setCleanup(false);setChosen([...list]);dialog.current?.showModal();
  }
  return (
    <section className="block project-section" aria-label="Projects">
      <div className="blockhead">
        {count?<button className="projects-trigger blocktitle" aria-haspopup="dialog" aria-expanded={library}
          title="Browse projects and drafts" aria-label={'Browse projects and drafts ('+count+')'} onClick={()=>showLibrary(true)}>
          <span className="project-word">Projects</span><span className="project-count">{count}</span><Icon d="M6 9l6 6 6-6" size={14}/>
          <span className="library-symbol"><Icon d="M4 4h16v4H4zM4 10h16v4H4zM4 16h16v4H4z" size={17}/></span>
        </button>:<span className="blocktitle"><Icon d={ICONS.folder} size={13} />Projects</span>}
        <button className="btn subtle newprojbtn" onClick={onNew} title="Start a fresh Director chat" aria-label="New game">
          <Icon d={ICONS.plus} size={13} />
          New game
        </button>
      </div>

      <div className="projlist">
        {shortcuts.map(p=>'label' in p?<button key={p.id} className="idea-draft" title={p.label} onClick={()=>onIdea(p.id)}>
          <small>Draft</small><span>{p.label}</span>
        </button>:(
          <div className="project-item" key={p.id}>
          <button
            className={'projcard' + (p.id === activeProject ? ' active' : '')}
            aria-current={p.id===activeProject?'true':undefined} title={p.name+'\n'+p.path}
            onClick={() => onSelect(p.id)}
          >
            {p.id===activeProject&&activeIcon&&<img src={activeIcon} className="project-icon" alt=""/>}
            {pins.includes(p.id)&&<Icon d={pinIcon} size={13}/>}
            <span className="projname">{p.name}</span>
            <span className="projpath" title={p.path}><bdi dir="ltr">{p.path}</bdi></span>
          </button>
          <button className="iconbtn remove-project" title={'Remove '+p.name} aria-label={'Remove '+p.name} onClick={()=>ask([p])}><Icon d={ICONS.trash} size={14}/></button>
          </div>
        ))}
      </div>
      {library&&<ProjectLibrary games={games} ideas={ideas} active={activeProject} pins={pins} pinError={pinError} openTask={openTask}
        toggle={id=>updatePins(pins.includes(id)?pins.filter(p=>p!==id):[id,...pins])}
        ask={ask} close={()=>showLibrary(false)} select={select}/>}
      <dialog className="inspector remove-dialog" ref={dialog} aria-labelledby="remove-project-title" onCancel={e=>{if(removing)e.preventDefault()}}>
        <div className="inspector-body brief-form">
          <h2 id="remove-project-title">{chosen.length===1?'Remove '+chosen[0].name+'?':'Clear all '+chosen.length+' projects?'}</h2>
          <p>This removes the project list entries, conversations, game details, tasks and usage history from Studio. You can import the folders again.</p>
          <strong>Game files and imported assets stay on disk.</strong>
          <div className="removal-list">{chosen.map(p=><code key={p.id}>{p.path}</code>)}</div>
          {chosen.length>0&&<TrialRetention projects={chosen} cleanup={cleanup} setCleanup={setCleanup} busy={removing}/>}
          {err&&<div className="deck-error" role="alert">{err}</div>}
          <div className="deck-actions"><button className="deck-btn" disabled={removing} onClick={()=>dialog.current?.close()}>Cancel</button>
            <button className="stop" disabled={removing} onClick={async()=>{
              setRemoving(true);setErr('');
              try{
                const ids=chosen.map(p=>p.id);
                await onRemove(ids,cleanup);
                if(ids.some(id=>pins.includes(id)))updatePins(pins.filter(id=>!ids.includes(id)));
                dialog.current?.close();
              }
              catch(e){setErr(String(e))}finally{setRemoving(false)}
            }}>{removing?'Removing…':chosen.length===1?'Remove project':'Clear projects'}</button>
          </div>
        </div>
      </dialog>
    </section>
  );
}

export function AgentsPanel({
  agents,
  selected,
  probes,
  scanning,
  connecting,
  canConnect,
  onConnect,
  onSetup,
  onRescan,
}: {
  agents: AgentStatus[];
  selected: string;
  probes: Record<string, ProbeState>;
  scanning: boolean;
  connecting: string[];
  canConnect: boolean;
  onConnect: (id: string) => void;
  onSetup: (id:string) => void;
  onRescan: () => void;
}) {
  const selectedCard=useRef<HTMLElement>(null);
  useEffect(()=>{
    selectedCard.current?.scrollIntoView({block:'nearest'});
  },[selected]);
  return (
    <section className="block provider-options" aria-label="Direct chat agents">
      <div className="blockhead">
        <span className="blocktitle">
          Available agents
          <small>{agents.filter(a=>a.installed).length} of {agents.length} installed</small>
        </span>
        <button
          className="btn subtle"
          onClick={onRescan}
          disabled={scanning}
          title="Rescan and check again"
        >
          <Icon d={ICONS.refresh} size={14} />{scanning?'Checking…':'Rescan'}
        </button>
      </div>

      {agents.map((a) => {
        const probe = probes[a.id];
        const checked = !!probe?.checked;
        const setup=!a.installed||a.auth==='signed out'||(isServer(a.id)&&a.auth!=='configured');
        return (
          <article
            className="agentcard"
            key={a.id}
            ref={selected===a.id?selectedCard:null}
            data-selected={selected===a.id}
            data-setup={setup}
            style={{ '--tint': tintFor(a.id) } as any}
          >
            <div className="agenttop">
              <span className="agent-symbol" aria-hidden="true">{a.name.charAt(0)}</span>
              <span className="agentname" title={a.name}>{a.name}</span>
              <span className={'chip ' + (a.installed ? 'ok' : 'bad')}>
                {a.installed ? 'Installed' : 'Missing'}
              </span>
            </div>

            <dl className="meta">
              <div>
                <dt>version</dt>
                <dd title={a.version ?? undefined}>
                  {a.version || '—'}
                </dd>
              </div>
              <div>
                <dt>Account</dt>
                <dd className={a.installed&&!checked?'probelin':''} title={accountLabel(a)}>{accountLabel(a)}</dd>
              </div>
              <div>
                <dt>ACP</dt>
                <dd title={a.acp}>{a.acp}</dd>
              </div>
            </dl>

            <div className="agentactions">
              {a.installed&&checked&&<span className={'probelin '+(probe.ok?'ok':'bad')} title={probe.detail}>
                {probe.ok?'Verified':'Check failed'}
              </span>}
              <button
                className="btn primary"
                disabled={connecting.includes(a.id) || !setup&&!canConnect}
                aria-label={(connecting.includes(a.id)?'Connecting to ':setup?'Set up ':'Connect to ')+a.name}
                onClick={() => setup?onSetup(a.id):onConnect(a.id)}
                title={setup?'Open AI providers':canConnect ? 'Start a direct chat' : 'Select a project first'}
              >
                <Icon d={ICONS.plug} size={13} />
                {connecting.includes(a.id) ? 'Connecting…' : setup?'Set up':'Connect'}
              </button>
            </div>
          </article>
        );
      })}
    </section>
  );
}

/** The connected agent, as an icon in the top bar. The cards are gone while a
 *  session is live, so this is the way back to its details. */
export function ConnectedAgentButton({
  agentId,
  name,
  version,
  sessionId,
  probe,
  onDisconnect,
}: {
  agentId: string;
  name: string;
  version: string | null;
  sessionId: string;
  probe: ProbeState | null;
  onDisconnect: () => void;
}) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const checked = !!probe?.checked;

  return (
    <div className="connagentwrap" ref={wrap} onKeyDown={e=>{
      if(open&&e.key==='Escape'){
        e.preventDefault();e.stopPropagation();setOpen(false);
        wrap.current?.querySelector('button')?.focus();
      }
    }}>
      <button
        className={'connagent' + (open ? ' open' : '')}
        style={{ '--tint': tintFor(agentId) } as any}
        onClick={() => setOpen((v) => !v)}
        title={name + ' — connected'}
        aria-label={name + ' connection details'}
        aria-expanded={open}
      >
        <Icon d={ICONS.cpu} size={15} />
        <span className="connagentdot" />
      </button>

      {open && (
        <div className="connpop">
          <div className="connpophead">
            <span className="statusdot good" />
            <span className="connpopname">{name}</span>
          </div>

          <dl className="meta">
            <div>
              <dt>version</dt>
              <dd title={version??undefined}>{version ? short(version, 30) : '—'}</dd>
            </div>
            <div>
              <dt>session</dt>
              <dd>{sessionId.slice(0, 8)}</dd>
            </div>
            <div>
              <dt>state</dt>
              <dd>connected</dd>
            </div>
          </dl>

          <button className="btn subtle" onClick={onDisconnect}>
            <Icon d={ICONS.power} size={13} />
            Disconnect
          </button>
        </div>
      )}
    </div>
  );
}

export function SessionBar({
  conn,
  current,
  policy,
  onConfig,
  onPolicy,
}: {
  conn: ConnectInfo;
  current: Record<string, string>;
  policy: string;
  onConfig: (id: string, value: string) => void;
  onPolicy: (p: string) => void;
}) {
  return (
    <div className="sessionbar">
      <Field label="model">
        <select
          aria-label="Model"
          title={current.model}
          value={current.model ?? ''}
          onChange={(e) => e.target.value && onConfig('model', e.target.value)}
        >
          <option value="" disabled>
            default
          </option>
          {conn.models.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </Field>

      {conn.settings?.filter(s=>['thinkingEffort','contextWindow','permissionMode','mode','effort','thought_level','reasoning_effort'].includes(s.id)).map(s=>{
        const options=choiceValues(s.options);
        if(!options.length)return null;
        const mode=s.id==='mode'&&['deepseek','ollama','magnitude'].includes(conn.agent);
        const label=mode?'OpenCode agent':(s.id==='permissionMode'||s.id==='mode')?'Agent permissions':s.id==='contextWindow'?'Context':'Effort';
        return <Field key={s.id} label={label}>
          <select aria-label={label} title={current[s.id]??s.currentValue} value={current[s.id]??s.currentValue} onChange={e=>onConfig(s.id,e.target.value)}>
            {!options.includes(current[s.id]??s.currentValue)&&<option>{current[s.id]??s.currentValue}</option>}
            {options.filter(v=>!mode||['build','plan'].includes(v)).map(v=><option key={v} value={v}>{v}</option>)}
          </select>
        </Field>
      })}
      <Segmented
        label="host policy"
        icon={ICONS.shield}
        value={policy}
        options={POLICIES}
        onPick={onPolicy}
      />
    </div>
  );
}

export function permissionSummary(params:any){
  const title=String(params?.toolCall?.title||'').trim().replace(/^PTC:\s*/i,'');
  if(title.length>115||/[\r\n]/.test(title)){
    return /Set-Content|WriteAllText|Out-File/i.test(title)?'Write project files with PowerShell':'Run a command';
  }
  return title||'Review a tool request';
}
export function PermCard({
  perm,
  onRespond,
}: {
  perm: { requestId: number; params: any };
  onRespond: (requestId: number, optionId: string) => void;
}) {
  const options: any[] = Array.isArray(perm.params?.options)?perm.params.options:[];
  const call=perm.params?.toolCall;
  const raw=String(call?.title||'').trim();
  const detail=call?.rawInput?JSON.stringify(call.rawInput,null,2):'';
  const long=raw.length>115||/[\r\n]/.test(raw);
  const files=Array.from(new Set<string>([
    ...(Array.isArray(call?.locations)?call.locations.map((l:any)=>l.path).filter(Boolean):[]),
    ...Array.from(raw.matchAll(/-(?:Literal)?Path\s+['"]?([a-zA-Z0-9_./\\-]+)/gi),m=>m[1])
  ]));
  const summary=permissionSummary(perm.params);
  const [sending,setSending]=useState(false);
  const answer=async(option:string)=>{
    if(sending)return;
    setSending(true);
    try{await onRespond(perm.requestId,option)}finally{setSending(false)}
  };
  return <div className="permcard">
    <div className="permhead"><Icon d={ICONS.shield} size={14}/><span>Approval needed</span></div>
    <strong>{summary||'Allow this action?'}</strong>
    {files.length>0&&<div className="perm-paths">{files.slice(0,3).map(p=><code key={p}>{p}</code>)}{files.length>3&&<small>+ {files.length-3} more</small>}</div>}
    {(long||detail)&&<details><summary>Review full request</summary><pre>{raw}{detail&&'\n\n'+detail}</pre></details>}
    <div className="permactions">
      {options.map((o:any)=><button key={o.optionId} className="btn" data-kind={o.kind} disabled={sending}
        title={o.name??o.optionId} onClick={()=>void answer(o.optionId)}>
        {o.name==='Yes, proceed'?'Allow once':o.name==='No, and tell Codex what to do differently'?'Decline':o.name??o.optionId}
      </button>)}
    </div>
  </div>;
}
