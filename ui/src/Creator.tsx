import { useCallback, useEffect, useRef, useState } from 'react';
import { createRequest, getTarget, type Creation, type GameBuild } from './autopilotClient';
import { downloadCreation } from './autopilotExport';
import { ServerSettings, useDialog } from './AutopilotShared';
import { CreationSource } from './CreationSource';
import { Icon, ICONS } from './kit';
import { Glyph } from './PixelBrand';
import { Skyline } from './pixel';

type Command = Parameters<typeof createRequest>[1];
const inProgress = (s?: Creation) => !!s && !s.continuous && ['writing', 'testing', 'repairing'].includes(s.phase);
const downloadIcon = 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5';
const sourceIcon = 'm7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16';

// A player owns its DOM until its asynchronous teardown completes. Give each
// revision a separate element so a late mount cannot replace the new game.
function Player({ build }: { build: GameBuild }) {
  const stage = useRef<HTMLDivElement>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const host = document.createElement('div');
    host.className = 'ap-game';
    stage.current!.appendChild(host);
    let disposed = false;
    let cleanup: (() => void) | undefined;
    setError('');
    import('../../autopilot/game/player.mjs').then(async ({ mount }) => {
      if (disposed) return;
      cleanup = await mount(host, build);
      if (disposed) cleanup();
    }).catch(e => { if (!disposed) setError(String(e)); });
    return () => { disposed = true; cleanup?.(); host.remove(); };
  }, [build, retry]);
  return <div className="ap-stage" ref={stage} data-testid="creation-player">
    {error && <div role="alert" className="ap-load">
      <strong>Couldn’t open the game</strong>{error}
      <button className="ap-button" onClick={() => setRetry(n => n + 1)}>Retry game</button>
    </div>}
  </div>;
}

function Sheet({ title, close, children }: { title: string; close: () => void; children: React.ReactNode }) {
  const dialog = useDialog();
  return <dialog ref={dialog} className="ap-details" aria-label={title}
    onCancel={e => { e.stopPropagation(); e.preventDefault(); close(); }}>
    <header className="ap-toolbar">
      <h2>{title}</h2>
      <button className="ap-button ap-quiet" aria-label="Close details" onClick={close}>
        <Icon d={ICONS.x} size={19} />
      </button>
    </header>
    <div className="ap-scroll">{children}</div>
  </dialog>;
}

export function Creator({ onClose, onStarter, draft, setDraft }: {
  onClose: () => void; onStarter: () => void; draft: string; setDraft: (value: string) => void;
}) {
  const dialog = useDialog();
  const input = useRef<HTMLTextAreaElement>(null);
  const [panel, setPanel] = useState<'server' | 'source' | 'library' | null>(null);
  const [target, setTarget] = useState('');
  const [status, setStatus] = useState<Creation>();
  const [game, setGame] = useState<GameBuild | null>(null);
  const [change, setChange] = useState('');
  const [busy, setBusy] = useState<Command | null>('create_status');
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  const [offline, setOffline] = useState('');
  const sequence = useRef(0);
  const generating = useRef<'create' | 'revise' | 'resume' | null>(null);

  // Status requests are read-only. Let Stop supersede a poll and never replay
  // a write on a lost connection. Keep the working player through failed edits.
  const run = useCallback(async (host: string, action: Command, text?: string,
    mode: 'normal' | 'poll' | 'connect' = 'normal', expectedId?: string) => {
    const id = ++sequence.current;
    if (mode !== 'poll') { setBusy(action); setProblem(''); }
    setOffline('');
    try {
      const next = await createRequest(host, action, text, expectedId);
      if (id !== sequence.current) return;
      const follow = action === 'create' || action === 'revise' ? action : generating.current;
      generating.current = inProgress(next) ? follow || 'resume' : null;
      setStatus(next);
      if (mode === 'connect') {
        setTarget(host);
        setPanel(null);
      }
      if (next.phase === 'failed' && follow) setProblem(next.message);
      const finished = follow && action !== 'cancel_creation' && next.phase === 'ready';
      if (finished || action === 'load_creation' || action === 'undo_creation') {
        setGame(next.build);
        setChange('');
        if (finished && follow === 'create' && next.build) setDraft('');
        setPanel(null);
      }
    } catch (e) {
      if (id === sequence.current) setOffline(String(e));
    } finally {
      if (id === sequence.current) setBusy(null);
    }
  }, [setDraft]);

  useEffect(() => {
    input.current?.focus();
    const id = ++sequence.current;
    getTarget().then(host => {
      if (id !== sequence.current) return;
      setTarget(host);
      if (host) void run(host, 'create_status');
      else setBusy(null);
    }).catch(e => {
      if (id === sequence.current) { setBusy(null); setOffline(String(e)); }
    });
    return () => { sequence.current++; };
  }, [run]);

  const working = inProgress(status);
  const last = status?.build;
  const automatic = !!game && status?.continuous && game.id === last?.id;
  // Autopilot may publish several revisions during a run. Never replace what
  // the user is playing, downloading or inspecting without an explicit click.
  const newer = game && last && (last.id !== game.id || last.revision !== game.revision || last.code !== game.code);
  useEffect(() => {
    if ((!working && !automatic) || busy || offline) return;
    const timer = window.setTimeout(() => void run(target, 'create_status', undefined, 'poll'), automatic ? 10_000 : 3000);
    return () => window.clearTimeout(timer);
  }, [working, automatic, status, busy, offline, target, run]);

  const value = game ? change : draft;
  const setValue = game ? setChange : setDraft;
  const library = status?.library.filter(item => item.id !== last?.id) ?? [];
  const canSubmit = !busy && (!status || !!value.trim()) && !working && !offline;
  const closeSheet = () => setPanel(null);
  function play(build: GameBuild | null) {
    setProblem('');
    setGame(build);
    setChange('');
    closeSheet();
  }
  function edit(action: Command, text?: string) {
    void run(target, action, text, 'normal', game?.id);
  }
  function submit() {
    if (busy || working) return;
    if (!status) setPanel('server');
    else if (canSubmit) edit(game ? 'revise' : 'create', value.trim());
  }
  async function save(build: GameBuild) {
    setSaving(true);
    setProblem('');
    try { await downloadCreation(build); }
    catch (e) { setProblem(String(e)); }
    finally { setSaving(false); }
  }

  const editor = <>
    {(working || automatic || newer) && status ? <div className="ap-progress" data-active={!!(working || automatic)}>
      <div role="status">
        <strong>{newer ? last.id === game.id ? 'A new version is ready' : 'Another game is active on the server' :
          automatic ? 'Auto-improve is on' : status.phase === 'testing' ? 'Testing the game' :
          status.phase === 'repairing' ? 'Fixing the game' : 'Writing the game'}
          {working && status.attempt > 1 && ' · Attempt ' + status.attempt}</strong>
        <span>{status.message}</span>
      </div>
      {newer && <button className="ap-button ap-primary" disabled={!!busy}
        onClick={() => setGame(last)}>Load latest</button>}
      {(working || automatic) && <button className="ap-button" disabled={!!busy} onClick={() => edit('cancel_creation')}>
        {busy === 'cancel_creation' ? 'Stopping…' : 'Stop'}
      </button>}
    </div> : <form className="ap-editor" onSubmit={e => { e.preventDefault(); submit(); }}>
      <textarea ref={input} rows={game ? 1 : 3} aria-label={game ? 'Describe a change' : 'Describe your game'}
        placeholder={game ? 'What should change?' : 'A bee collects flowers in a garden while dodging ghosts…'}
        value={value} maxLength={800} readOnly={busy === 'create' || busy === 'revise'}
        onChange={e => { setValue(e.target.value); setProblem(''); }}
        onKeyDown={e => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); }
        }} />
      <div className="ap-editor-actions">
        {!game && <button type="button" className="ap-button ap-quiet ap-model" title="Server settings"
          aria-label="Server settings" disabled={!!busy} onClick={() => setPanel('server')}>
          <Icon d={ICONS.cpu} /><span>{status?.model || (busy ? 'Connecting…' : 'Server settings')}</span>
        </button>}
        {value.length >= 700 && <small>{value.length}/800</small>}
        {game && status?.canUndo && <button className="ap-button ap-quiet" type="button"
          title="Restore the previous version" disabled={!!busy || !!offline} onClick={() => edit('undo_creation')}>
          <Icon d="M4 10h10a6 6 0 0 1 0 12M9 5l-5 5 5 5" /> Undo
        </button>}
        <button type="submit" className="ap-button ap-primary" data-testid="create-action"
          disabled={!!busy || (!!status && !canSubmit)}>
          <Icon d={status ? ICONS.spark : ICONS.plug} />
          {busy ? 'Working…' : !status ? 'Connect server' : game ? 'Apply change' : 'Create game'}
        </button>
      </div>
    </form>}
    {(offline || problem) && <div className="ap-problem" role="alert">
      <span>{offline || problem}</span>
      {offline && target && <button className="ap-button" disabled={!!busy}
        onClick={() => void run(target, 'create_status')}>Retry</button>}
    </div>}
  </>;

  return <dialog ref={dialog} className="autopilot ap-create" data-testid="autopilot" aria-label="Autopilot"
    onCancel={e => { e.preventDefault(); onClose(); }}>
    <header className="ap-toolbar">
      {game ? <>
        <button className="ap-button ap-quiet ap-new" disabled={working || !!busy} onClick={() => play(null)}>
          <Icon d="M20 12H4m7-7-7 7 7 7" /> New game
        </button>
        {!automatic && !newer && <button className="ap-button ap-quiet" disabled={working || !!busy || !!offline}
          aria-label="Auto-improve" title="Keep testing changes on your server until you stop"
          onClick={() => edit('iterate_creation')}>
          <Glyph name="loop" size={16} /><span>Auto-improve</span>
        </button>}
        <button className="ap-button ap-quiet" onClick={() => setPanel('source')} aria-label="View source" title="View source">
          <Icon d={sourceIcon} /><span>View source</span>
        </button>
        <button className="ap-button ap-quiet" disabled={saving} onClick={() => void save(game)}
          title="Download a standalone HTML game" aria-label="Download game">
          <Icon d={downloadIcon} /><span>{saving ? 'Saving…' : 'Download game'}</span>
        </button>
      </> : <>
        <h1><Glyph name="loop" />Autopilot</h1>
        {library.length > 0 && <button className="ap-button ap-quiet" disabled={working || !!busy}
          onClick={() => setPanel('library')}><Icon d={ICONS.folder} /> My games</button>}
      </>}
      <button className="ap-button ap-quiet" aria-label="Close Autopilot" title="Close Autopilot (Esc)" onClick={onClose}>
        <Icon d={ICONS.x} size={19} />
      </button>
    </header>
    {game ? <>
      <Player build={game} />
      <footer className="ap-revise">{editor}</footer>
    </> : <div className="ap-intro">
      <div className="ap-city" aria-hidden="true"><Skyline /></div>
      <div className="ap-brief">
        <h2>Make a game</h2>
        <p>Describe a single-screen platformer or top-down game.</p>
        {editor}
        {!working && <>
          <p className="ap-credit">Your model creates the rules and levels. Studio runs them in 3D.</p>
          <div className="ap-other">
            {last && <button className="ap-button ap-quiet" onClick={() => play(last)}>
              <Icon d="M6 4l13 8-13 8z" /> Continue latest game
            </button>}
            <button className="ap-button ap-quiet" data-testid="autopilot-starter" onClick={onStarter}>Try starter game</button>
          </div>
        </>}
      </div>
    </div>}
    {panel === 'server' && <Sheet title="Connect your server" close={closeSheet}>
      <ServerSettings target={target} busy={!!busy} error={offline}
        connect={host => void run(host, 'create_status', undefined, 'connect')} />
    </Sheet>}
    {panel === 'source' && game && <CreationSource build={game} close={closeSheet} />}
    {panel === 'library' && <Sheet title="My games" close={closeSheet}>
      <div className="ap-library">
        {last && <button className="ap-button" onClick={() => play(last)} disabled={!!busy}>
          {last.title}<small>Latest</small>
        </button>}
        {library.map(item => <button className="ap-button" key={item.id} disabled={!!busy}
          onClick={() => void run(target, 'load_creation', item.id)}>{item.title}
          <Icon d="M10 6l6 6-6 6" />
        </button>)}
        {offline && <p className="ap-error" role="alert">{offline}</p>}
      </div>
    </Sheet>}
  </dialog>;
}
