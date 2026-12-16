import { useEffect, useState } from 'react';
import type { Design } from './autopilotClient';
import { downloadBlob } from './autopilotExport';
import { call } from './game';

/** Optional local modeler. The regular Three.js export stays available everywhere. */
export function ScultaExport({ mesh }: { mesh: Design }) {
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!window.__TAURI__?.preview) {
      void call<boolean>('sculta_available', {}).then(setAvailable, () => setAvailable(false));
    }
  }, []);
  if (!available) return null;

  async function save() {
    setBusy(true);
    setError('');
    try {
      const data = await call<ArrayBuffer>('sculta_export', { mesh });
      downloadBlob(new Blob([data], { type: 'model/gltf-binary' }), 'night-relay-sculta.glb');
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  return <>
    <button type="button" className="ap-button ap-quiet" disabled={busy} onClick={save}
      title="Rebuild this design as separate, editable parts with Sculta and save as GLB">
      {busy ? 'Exporting…' : 'Sculta GLB'}
    </button>
    {error && <small className="ap-error" role="alert">{error}</small>}
  </>;
}
