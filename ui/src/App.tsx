import { useEffect, useRef, useState } from 'react';

declare global {
  interface Window {
    __TAURI__?: any;
  }
}

type AgentStatus = {
  id: string;
  name: string;
  installed: boolean;
  path: string | null;
  version: string | null;
  acp: string;
  auth: string;
  drivable: boolean;
  notes: string[];
};

type ProbeResult = { id: string; ok: boolean; detail: string };

type ConnectInfo = {
  agent: string;
  session_id: string;
  agent_info: any;
  models: string[];
  default_permission_mode: string | null;
  default_effort: string | null;
};

const invoke = (cmd: string, args?: Record<string, unknown>) =>
  window.__TAURI__.core.invoke(cmd, args);

export default function App() {
  const [agents, setAgents] = useState<AgentStatus[]>([]);
  const [probes, setProbes] = useState<Record<string, ProbeResult>>({});
  const [probing, setProbing] = useState<string | null>(null);
  const [conn, setConn] = useState<ConnectInfo | null>(null);
  const [connecting, setConnecting] = useState<string | null>(null);
  const [prompt, setPrompt] = useState('');
  const [log, setLog] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);

  const push = (line: string) => setLog((prev) => [...prev, line]);

  const refresh = async () => {
    try {
      setAgents(await invoke('detect_agents'));
    } catch (e) {
      push('detect failed: ' + String(e));
    }
  };

  useEffect(() => {
    refresh();
  }, []);

  useEffect(() => {
    const unlisten = window.__TAURI__.event.listen('acp://update', (e: any) => {
      const kind = e.payload?.kind;
      const u = e.payload?.update;
      if (kind === 'agent_message_chunk') {
        const text = u?.content?.text ?? '';
        setLog((prev) => {
          if (prev.length && prev[prev.length - 1].startsWith('agent> ')) {
            const copy = prev.slice(0, -1);
            copy.push('agent> ' + prev[prev.length - 1].slice(7) + text);
            return copy;
          }
          return [...prev, 'agent> ' + text];
        });
      } else if (kind === 'usage_update') {
        push('usage> used=' + u?.used + ' / ' + u?.size);
      } else {
        push(kind + '> ' + JSON.stringify(u).slice(0, 200));
      }
    });
    return () => { unlisten.then((f: any) => f()); };
  }, []);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [log]);

  const runProbe = async (id: string) => {
    setProbing(id);
    push('probing ' + id + ' ...');
    try {
      const r: ProbeResult = await invoke('probe_agent', { id });
      setProbes((p) => ({ ...p, [id]: r }));
      push('probe ' + id + ' -> ' + (r.ok ? 'OK' : 'FAILED') + ' ' + r.detail.slice(0, 200));
    } catch (e) {
      push('probe error: ' + String(e));
    } finally {
      setProbing(null);
    }
  };

  const connect = async (id: string) => {
    setConnecting(id);
    try {
      const info: ConnectInfo = await invoke('acp_connect', { agentId: id, cwd: '.' });
      setConn(info);
      push('connected ' + id + ' session=' + info.session_id);
      push('models: ' + info.models.join(', '));
      push('default permissionMode=' + info.default_permission_mode + ' effort=' + info.default_effort);
    } catch (e) {
      push('connect failed: ' + String(e));
    } finally {
      setConnecting(null);
    }
  };

  const send = async () => {
    if (!prompt.trim() || !conn) return;
    const text = prompt;
    setPrompt('');
    setBusy(true);
    push('you> ' + text);
    try {
      const res: any = await invoke('acp_prompt', { text });
      push('stop> ' + res?.stopReason + ' usage=' + JSON.stringify(res?.usage ?? {}));
    } catch (e) {
      push('prompt failed: ' + String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="app">
      <aside className="rail">
        <h1>Ultra Game Dev Studio</h1>
        <p className="sub">Phase 0 spike</p>
        <button onClick={refresh}>Rescan</button>
        {agents.map((a) => (
          <div className="card" key={a.id}>
            <div className="row">
              <strong>{a.name}</strong>
              <span className={a.installed ? 'ok' : 'bad'}>{a.installed ? 'installed' : 'missing'}</span>
            </div>
            <div className="meta">{a.version ?? 'unknown version'}</div>
            <div className="meta">auth: {a.auth}</div>
            <div className="meta">acp: {a.acp}</div>
            {probes[a.id] && (
              <div className={probes[a.id].ok ? 'ok' : 'bad'}>
                probe: {probes[a.id].ok ? 'drivable' : 'not drivable'}
              </div>
            )}
            <ul className="notes">
              {a.notes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
            <div className="actions">
              <button disabled={!a.installed || probing === a.id} onClick={() => runProbe(a.id)}>
                {probing === a.id ? 'Probing...' : 'Live probe'}
              </button>
              <button disabled={!a.installed || connecting === a.id} onClick={() => connect(a.id)}>
                {connecting === a.id ? 'Connecting...' : 'Connect ACP'}
              </button>
            </div>
          </div>
        ))}
      </aside>

      <main className="main">
        <header className="bar">
          {conn ? (
            <span>
              connected: <b>{conn.agent}</b> · session {conn.session_id.slice(0, 12)}…
            </span>
          ) : (
            <span>not connected</span>
          )}
        </header>
        <div className="log" ref={logRef}>
          {log.map((l, i) => (
            <div key={i} className="line">{l}</div>
          ))}
        </div>
        <div className="composer">
          <input
            value={prompt}
            placeholder={conn ? 'Send a prompt to the agent...' : 'Connect an agent first'}
            disabled={!conn || busy}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && send()}
          />
          <button onClick={send} disabled={!conn || busy}>
            {busy ? '...' : 'Send'}
          </button>
        </div>
      </main>
    </div>
  );
}
