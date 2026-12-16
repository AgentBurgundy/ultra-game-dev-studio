import { useEffect, useRef, useState } from 'react';

export function useDialog() {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return ref;
}

export function ServerSettings({ model, target, busy, error, connect }: {
  model?: string; target: string; busy: boolean; error: string; connect: (host: string) => void;
}) {
  const [host, setHost] = useState(target);
  useEffect(() => setHost(target), [target]);
  return <>
    <details className="ap-server" open={!model || !!error}>
      <summary>{model ? model + ' · ' + target : 'Enter your server’s SSH address'}</summary>
      <form onSubmit={e => { e.preventDefault(); if (host.trim() && !busy) connect(host.trim()); }}>
        <input value={host} onChange={e => setHost(e.target.value)} placeholder="user@host"
          aria-label="Server SSH address" autoCapitalize="none" spellCheck={false} disabled={busy} />
        <button className="ap-button ap-primary" disabled={busy || !host.trim()}>{busy ? 'Connecting…' : 'Connect'}</button>
      </form>
      <p>Use an SSH key to connect to a server running the Autopilot worker.</p>
      {!model && <details className="ap-setup">
        <summary>First-time setup</summary>
        <p>On a Linux host with Docker Compose, enable SSH key access. From the Studio source folder, run this in PowerShell.</p>
        <code>.\scripts\install-autopilot.ps1 -Target user@host</code>
        <p>Replace <code>user@host</code> with your SSH address. See <code>docs/autopilot.md</code> for details.</p>
      </details>}
    </details>
    {error && <p className="ap-error" role="alert">{error}</p>}
  </>;
}
