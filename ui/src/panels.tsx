import {
  Field,
  ICONS,
  Icon,
  POLICIES,
  Segmented,
  short,
  tintFor,
} from './kit';
import { useEffect, useRef, useState } from 'react';
import {accountLabel} from './Connections';
import { choiceValues } from './types';
import type { AgentStatus, ConnectInfo, ProbeState, Project } from './types';
import type {Idea} from './gameIdeas';

export function ProjectsPanel({
  projects,
  activeIcon,
  activeProject,
  onSelect,
  onRemove,
  onNew,
  ideas,
  onIdea,
}: {
  projects: Project[];
  ideas: Idea[];
  onIdea: (id:number)=>void;
  activeIcon?: string;
  activeProject: number | null;
  onSelect: (id: number) => void;
  onNew: () => void;
  onRemove: (ids:number[])=>Promise<void>;
}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [chosen,setChosen]=useState<Project[]>([]);
  const [removing,setRemoving]=useState(false);
  const [err,setErr]=useState('');
  function ask(list:Project[]){
    setErr('');setChosen(list);dialog.current?.showModal();
  }
  return (
    <section className="block">
      <div className="blockhead">
        <span className="blocktitle">
          <Icon d={ICONS.folder} size={13} />
          Projects
        </span>
        {projects.length>1&&<button className="clear-projects" title="Clear all projects" aria-label="Clear all projects" onClick={()=>ask(projects)}><Icon d={ICONS.trash} size={14}/></button>}
        <button className="btn subtle newprojbtn" onClick={onNew} title="Start a fresh Director chat" aria-label="New game">
          <Icon d={ICONS.plus} size={13} />
          New game
        </button>
      </div>

      {projects.length === 0 && ideas.length === 0 && (
        <div className="emptyproj">
          <p className="emptynote">
            Explore a new idea with the Director.
          </p>
          <button className="btn primary" onClick={onNew}>
            <Icon d={ICONS.plus} size={13} />
            New game
          </button>
        </div>
      )}

      <div className="projlist">
        {ideas.map(idea=><button key={idea.id} className="idea-draft" title={idea.label} onClick={()=>onIdea(idea.id)}>
          <small>Draft</small><span>{idea.label}</span>
        </button>)}
        {projects.map((p) => (
          <div className="project-item" key={p.id}>
          <button
            className={'projcard' + (p.id === activeProject ? ' active' : '')}
            onClick={() => onSelect(p.id)}
          >
            {p.id===activeProject&&activeIcon&&<img src={activeIcon} className="project-icon" alt=""/>}
            <span className="projname">{p.name}</span>
            <span className="projpath" title={p.path}>
              {short(p.path, 30)}
            </span>
          </button>
          <button className="iconbtn remove-project" title={'Remove '+p.name} aria-label={'Remove '+p.name} onClick={()=>ask([p])}><Icon d={ICONS.trash} size={14}/></button>
          </div>
        ))}
      </div>
      <dialog className="inspector remove-dialog" ref={dialog} onCancel={e=>{if(removing)e.preventDefault()}}>
        <div className="inspector-body brief-form">
          <h2>{chosen.length===1?'Remove '+chosen[0].name+'?':'Clear all '+chosen.length+' projects?'}</h2>
          <p>This removes the project list entries, conversations, game details, tasks and usage history from Studio. You can import the folders again.</p>
          <strong>Game files stay on disk.</strong>
          <div className="removal-list">{chosen.map(p=><code key={p.id}>{p.path}</code>)}</div>
          {err&&<div className="deck-error">{err}</div>}
          <div className="deck-actions"><button className="deck-btn" disabled={removing} onClick={()=>dialog.current?.close()}>Cancel</button>
            <button className="stop" disabled={removing} onClick={async()=>{
              setRemoving(true);setErr('');
              try{await onRemove(chosen.map(p=>p.id));dialog.current?.close()}
              catch(e){setErr(String(e))}finally{setRemoving(false)}
            }}>{chosen.length===1?'Remove project':'Clear projects'}</button>
          </div>
        </div>
      </dialog>
    </section>
  );
}

export function AgentsPanel({
  agents,
  probes,
  scanning,
  connecting,
  canConnect,
  onConnect,
  onSetup,
  onRescan,
}: {
  agents: AgentStatus[];
  probes: Record<string, ProbeState>;
  scanning: boolean;
  connecting: string[];
  canConnect: boolean;
  onConnect: (id: string) => void;
  onSetup: (id:string) => void;
  onRescan: () => void;
}) {
  return (
    <section className="block provider-options">
      <div className="blockhead">
        <span className="blocktitle">
          <Icon d={ICONS.cpu} size={13} />
          Agents
        </span>
        <button
          className="iconbtn"
          onClick={onRescan}
          disabled={scanning}
          title="Rescan and check again"
        >
          <Icon d={ICONS.refresh} size={14} />
        </button>
      </div>

      {agents.map((a) => {
        const probe = probes[a.id];
        const checked = !!probe?.checked;
        const state = !a.installed ? 'bad' : checked ? (probe!.ok ? 'good' : 'warn') : 'idle';
        const setup=!a.installed||a.auth==='signed out'||(a.id==='ollama'&&a.auth!=='configured');
        return (
          <article
            className="agentcard"
            key={a.id}
            style={{ '--tint': tintFor(a.id) } as any}
          >
            <div className="agenttop">
              <span className={'statusdot ' + state} />
              <span className="agentname">{a.name}</span>
              <span className={'chip ' + (a.installed ? 'ok' : 'bad')}>
                {a.installed ? 'installed' : 'missing'}
              </span>
            </div>

            <dl className="meta">
              <div>
                <dt>version</dt>
                <dd title={a.version ?? undefined}>
                  {a.version ? short(a.version, 30) : '—'}
                </dd>
              </div>
              <div>
                <dt>auth</dt>
                <dd>{accountLabel(a)}</dd>
              </div>
              <div>
                <dt>acp</dt>
                <dd title={a.acp}>{short(a.acp, 24)}</dd>
              </div>
            </dl>

            {a.installed && (
              <div
                className={'probelin ' + (checked ? (probe!.ok ? 'ok' : 'bad') : 'idle')}
                title={checked ? probe!.detail : 'Connect to check the live session'}
              >
                {checked ? (probe!.ok ? 'drivable' : 'not drivable') : scanning ? 'checking…' : accountLabel(a)}
              </div>
            )}

            <div className="agentactions">
              <button
                className="btn primary"
                disabled={connecting.includes(a.id) || !setup&&!canConnect}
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
    <div className="connagentwrap" ref={wrap}>
      <button
        className={'connagent' + (open ? ' open' : '')}
        style={{ '--tint': tintFor(agentId) } as any}
        onClick={() => setOpen((v) => !v)}
        title={name + ' — connected'}
        aria-label={name + ' connection details'}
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
              <dd>{version ? short(version, 30) : '—'}</dd>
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
        const mode=s.id==='mode'&&['deepseek','ollama'].includes(conn.agent);
        return <Field key={s.id} label={mode?'OpenCode agent':(s.id==='permissionMode'||s.id==='mode')?'Agent permissions':s.id==='contextWindow'?'Context':'Effort'}>
          <select value={current[s.id]??s.currentValue} onChange={e=>onConfig(s.id,e.target.value)}>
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
