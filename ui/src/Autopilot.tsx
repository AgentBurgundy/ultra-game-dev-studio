import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { defaults } from '../../autopilot/game/sim.mjs';
import { getTarget, send, type Action, type Build, type PilotStatus } from './autopilotClient';
import { downloadGame, downloadProp } from './autopilotExport';
import { Icon, ICONS } from './kit';
import { ScultaExport } from './ScultaExport';
import { ServerSettings, useDialog } from './AutopilotShared';
import { Creator } from './Creator';
import './autopilot.css';

const PropPreview = lazy(() => import('./AutopilotProp').then(m => ({ default: m.AutopilotProp })));
const historyIcon = 'M3 12a9 9 0 1 0 3-6.7L3 8m0-5v5h5m4-1v5l3 2';
const downloadIcon = 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5';

// Keep the displayed build pinned until the player chooses to switch. A poll
// can return a better build in the middle of a race.
function Game({ build }: { build?: Build }) {
  const surface = useRef<HTMLDivElement>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let disposed = false;
    let unmount: (() => void) | undefined;
    setError('');
    import('../../autopilot/game/game.mjs').then(({ mount }) => {
      if (!disposed) unmount = mount(surface.current!, build?.tuning ?? defaults, 42, build?.prop);
    }).catch(e => { if (!disposed) setError(String(e)); });
    return () => { disposed = true; unmount?.(); };
  }, [build, retry]);
  return <>
    <div className="ap-game" ref={surface} />
    {error && <div role="alert" className="ap-load">
      <strong>Couldn’t open Night Relay</strong>{error}
      <button className="ap-button" onClick={() => setRetry(n => n + 1)}>Retry game</button>
    </div>}
  </>;
}

const phaseText = {
  paused: 'Autopilot paused', waiting: 'Waiting for the next test', thinking: 'Designing a change',
  testing: 'Playtesting a change', retrying: 'Retrying', resting: 'Between tests', queued: 'Test queued',
};
const pendingTest = (s: PilotStatus) => ['queued', 'thinking', 'testing'].includes(s.phase);
const score = (n: number) => Number.isFinite(n) ? Number(n.toFixed(2)).toString() : '—';
const sameProp = (a: Build['prop'], b: Build['prop']) => a === b ||
  (!!a && !!b && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(key => a[key] === b[key]));
const sameBuild = (a: Build, b: Build) => a.revision === b.revision && sameProp(a.prop, b.prop);
const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export function Autopilot({ onClose }: { onClose: () => void }) {
  const [starter, setStarter] = useState(false);
  const [draft, setDraft] = useState('');
  return starter
    ? <Starter onClose={onClose} onBack={() => setStarter(false)} />
    : <Creator onClose={onClose} onStarter={() => setStarter(true)} draft={draft} setDraft={setDraft} />;
}

function Starter({ onClose, onBack }: { onClose: () => void; onBack: () => void }) {
  const dialog = useDialog();
  const [target, setTarget] = useState('');
  const [status, setStatus] = useState<PilotStatus>();
  const [preview, setPreview] = useState<Build>();
  const [started, setStarted] = useState(false);
  const [details, setDetails] = useState(false);
  const [busy, setBusy] = useState<Action | null>('status');
  const [error, setError] = useState('');
  const request = useRef(0);

  // A manual action supersedes a background poll. Never replay a command
  // after a transport error, since the worker may already have applied it.
  const run = useCallback(async (host: string, action: Action, source: 'poll' | 'connect' | 'action' = 'action') => {
    const id = ++request.current;
    if (source !== 'poll') setBusy(action);
    setError('');
    try {
      const next = await send(host, action);
      if (request.current !== id) return;
      setStatus(next);
      if (next.running || next.iterations) setStarted(true);
      if (source === 'connect') setDetails(false);
      setPreview(previous => !previous || action === 'rollback' || action === 'adopt' ? next.best : previous);
    } catch (e) {
      if (request.current === id) setError(String(e));
    } finally {
      if (request.current === id) setBusy(null);
    }
  }, []);

  useEffect(() => {
    const id = ++request.current;
    getTarget().then(host => {
      if (id !== request.current) return;
      setTarget(host);
      if (host) void run(host, 'status');
      else setBusy(null);
    }).catch(e => {
      if (id === request.current) { setBusy(null); setError(String(e)); }
    });
    return () => { request.current++; };
  }, [run]);

  useEffect(() => {
    if (busy || error || !status || (!status.running && !pendingTest(status))) return;
    const timer = window.setTimeout(() => void run(target, 'status', 'poll'), 10_000);
    return () => window.clearTimeout(timer);
  }, [status, target, busy, error, run]);

  const active = status && (status.running || pendingTest(status));
  const fresh = status && !started && !active;
  const nextTest = status?.running && status.nextAt && !pendingTest(status)
    ? (status.phase === 'retrying' ? 'Retry at ' : 'Next test at ') + time(status.nextAt) : '';
  const primary = error && target ? 'Retry' : !status ? 'Connect server' :
    active ? 'Pause Autopilot' : fresh ? 'Start Autopilot' : 'Resume Autopilot';
  const summary = error ? 'Couldn’t update Autopilot' : !status ? busy ? 'Connecting…' : 'Play locally or connect a server' :
    fresh ? 'Ready to improve Night Relay' : nextTest || phaseText[status.phase];
  const explanation = error || (!status ? busy ? '' : 'Your server can keep testing even with Studio closed.' :
    status.phase === 'retrying' || status.history[0]?.outcome === 'error' ? status.message :
    fresh ? status.model + ' tunes the game on your server, even with Studio closed.' :
    status.iterations + (status.iterations === 1 ? ' test' : ' tests') + ' · ' + status.accepted + ' kept · ' + status.model);
  const gain = status && status.best.score - status.original.score;
  const best = status && preview && sameBuild(preview, status.best);
  const original = status && preview && sameBuild(preview, status.original);
  const draft = status?.draft && preview && !best && !original && sameProp(preview.prop, status.draft);

  function connect(host: string) {
    if (host !== target) {
      setStatus(undefined);
      setPreview(undefined);
      setStarted(false);
      setTarget(host);
    }
    void run(host, 'status', 'connect');
  }

  return <dialog ref={dialog} className="autopilot" data-testid="autopilot" aria-label="Autopilot"
    onCancel={e => { e.preventDefault(); onBack(); }}>
    <header className="ap-toolbar">
      <h1>
        <button className="ap-button ap-quiet" data-testid="autopilot-back" onClick={onBack}>
          <Icon d="M20 12H4m7-7-7 7 7 7" /> Back to creator
        </button>
        <span>Night Relay · Starter game</span>
      </h1>
      {status && preview && (!best || !original) && <div role="group" aria-label="Game version" className="ap-switch">
        {draft && <span>Draft preview</span>}
        {!sameBuild(status.original, status.best) && <button aria-pressed={original}
          title="Play the original course" onClick={() => !original && setPreview(status.original)}>Original</button>}
        <button aria-pressed={best} title="Play the latest best version" onClick={() => !best && setPreview(status.best)}>
          {!best && !original && !draft ? 'Load best' : 'Best'}
        </button>
      </div>}
      <button className="ap-button ap-quiet" data-testid="autopilot-details" onClick={() => setDetails(true)}>
        <Icon d={historyIcon} size={17} /> Details
      </button>
      <button className="ap-button ap-quiet" aria-label="Close Autopilot" title="Close Autopilot" onClick={onClose}>
        <Icon d={ICONS.x} size={19} />
      </button>
    </header>
    <div className="ap-stage">
      {busy && !status ? <div className="ap-load">Opening Night Relay…</div> : <Game build={preview} />}
    </div>
    <footer className="ap-controls">
      <div className="ap-summary" role="status">
        <strong><i data-state={error || status?.phase === 'retrying' ? 'error' : active ? 'live' : ''} />{summary}</strong>
        <span title={explanation}>{explanation}</span>
      </div>
      {status && !error && <div className="ap-score" title="Game balance in automated playtests, out of 100">
        <span>Best balance</span>
        <strong>{score(status.best.score)} <small>/ 100</small></strong>
        {!!gain && <b>{gain > 0 ? '+' : ''}{score(gain)}</b>}
      </div>}
      <button className={'ap-button ap-action' + (active && !error ? '' : ' ap-primary')}
        data-testid="autopilot-action" disabled={!!busy} onClick={() => {
          if (error && target) void run(target, 'status');
          else if (!status) setDetails(true);
          else void run(target, active ? 'pause' : 'start');
        }}>
        <Icon d={error ? ICONS.refresh : !status ? ICONS.plug : active ? 'M8 5v14M16 5v14' : ICONS.spark} size={18} />
        {busy ? 'Working…' : primary}
      </button>
    </footer>
    {details && <Details status={status} target={target} busy={!!busy} error={error} connect={connect}
      act={action => void run(target, action)} close={() => setDetails(false)}
      tryDraft={build => { setPreview(build); setDetails(false); }} />}
  </dialog>;
}

function Details({ status: s, target, busy, error, connect, act, close, tryDraft }: {
  status?: PilotStatus; target: string; busy: boolean; error: string;
  connect: (host: string) => void; act: (action: Action) => void;
  close: () => void; tryDraft: (build: Build) => void;
}) {
  const dialog = useDialog();
  const [undo, setUndo] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const blocked = !!error || busy || !!s && pendingTest(s);
  const design = s && (s.draft ?? s.best.prop);
  async function save(task: () => Promise<void>) {
    setSaveError('');
    setSaving(true);
    try { await task(); } catch (e) { setSaveError(String(e)); } finally { setSaving(false); }
  }

  return <dialog ref={dialog} className="ap-details" aria-label="Autopilot details"
    onCancel={e => { e.stopPropagation(); e.preventDefault(); close(); }}>
    <header className="ap-toolbar">
      <h2>{s ? 'Autopilot details' : 'Connect your server'}</h2>
      <button className="ap-button ap-quiet" aria-label="Close details" onClick={close}><Icon d={ICONS.x} size={19} /></button>
    </header>
    <div className="ap-scroll">
      <ServerSettings model={s?.model} target={target} busy={busy} error={error} connect={connect} />
      {s && design && <>
        <section>
          <h3>Game balance <span>{score(s.original.score)} → {score(s.best.score)} / 100</span></h3>
          <p>Studio provides the game. Your model plays it and tunes flight and course settings. Studio keeps gains that repeat on fresh routes.</p>
          <div className="ap-row">
            <button className="ap-button" disabled={saving} title="Save the best version as a standalone HTML game"
              onClick={() => void save(() => downloadGame(s.best))}>
              <Icon d={downloadIcon} /> Download game
            </button>
            <button className="ap-button" disabled={blocked || s.running} onClick={() => act('step')}>Run once</button>
            {s.canRollback && <button className="ap-button ap-quiet" disabled={busy || !!error}
              onClick={() => setUndo(!undo)}>Undo last change</button>}
          </div>
          {s.canRollback && undo && <div className="ap-row">
            Pause Autopilot and restore the previous best?
            <button className="ap-button" disabled={busy || !!error} onClick={() => { setUndo(false); act('rollback'); }}>Restore</button>
            <button className="ap-button ap-quiet" onClick={() => setUndo(false)}>Cancel</button>
          </div>}
        </section>
        <section className="ap-props">
          <Suspense fallback={<span>Loading…</span>}><PropPreview design={design} /></Suspense>
          <div>
            <h3>3D props <span>{s.draft ? 'Draft' : 'In game'}</span></h3>
            <p>{s.draft ? 'Try this roadside beacon before adding it to the game.' : 'Design a roadside beacon for the game.'}
              {s.running && ' Changing props pauses testing.'}</p>
            <div className="ap-row">
              {s.draft && <>
                <button className="ap-button ap-primary" disabled={blocked} onClick={() => act('adopt')}>Use prop</button>
                <button className="ap-button" onClick={() => tryDraft({ ...s.best, prop: design })}>Try in game</button>
              </>}
              <button className="ap-button" disabled={blocked} onClick={() => act('design')}>{s.draft ? 'Redesign' : 'Design prop'}</button>
              <button className="ap-button ap-quiet" disabled={saving} onClick={() => void save(() => downloadProp(design))}>
                <Icon d={downloadIcon} /> Save GLB
              </button>
              <ScultaExport mesh={design} />
            </div>
          </div>
        </section>
        {saveError && <p className="ap-error" role="alert">{saveError}</p>}
        <section>
          <h3>Activity <span>{s.iterations} tested · {s.accepted} kept</span></h3>
          <p role="status">{s.message}</p>
          <ol className="ap-history">
            {s.history.map(item => <li key={item.id}>
              <time title={new Date(item.at).toLocaleString()}>{time(item.at)}</time>
              <div><strong data-outcome={item.outcome}>{item.outcome}</strong> {item.summary}</div>
              {item.score != null && <b>{score(item.score)}</b>}
            </li>)}
          </ol>
        </section>
      </>}
    </div>
  </dialog>;
}
