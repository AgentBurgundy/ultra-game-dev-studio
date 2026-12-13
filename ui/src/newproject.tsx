import {Portrait} from './pixel';
import { useEffect, useRef, useState } from 'react';
import { ICONS, Icon } from './kit';
import type { Project } from './types';

const invoke = (cmd: string, args?: Record<string, unknown>) =>
  window.__TAURI__.core.invoke(cmd, args);

const isAbsolute = (p: string) => /^[a-zA-Z]:[\\/]/.test(p) || p.startsWith('\\\\');

/** Starting a project is the first thing anyone does, so it gets a real dialog:
 *  a name, a folder you can pick instead of typing, and problems explained
 *  where they happen rather than silently doing nothing. */
export function NewProjectDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (p: Project) => void;
}) {
  const [name, setName] = useState('');
  const [folder, setFolder] = useState('');
  const [createFolder, setCreateFolder] = useState(false);
  const [touched, setTouched] = useState({ name: false, folder: false });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    nameRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const trimmedName = name.trim();
  const trimmedFolder = folder.trim();

  const nameProblem = !trimmedName
    ? 'Give the project a name.'
    : trimmedName.length > 80
    ? 'That name is too long (80 characters at most).'
    : null;

  const folderProblem = !trimmedFolder
    ? 'Choose the folder the agent will work in.'
    : !isAbsolute(trimmedFolder)
    ? 'Use a full path, for example C:\\Projects\\MyGame.'
    : null;

  const valid = !nameProblem && !folderProblem;

  const browse = async () => {
    setPicking(true);
    setError(null);
    try {
      const picked = await invoke('pick_project_folder');
      if (typeof picked === 'string' && picked) {
        setFolder(picked);
        setTouched((t) => ({ ...t, folder: true }));
        // A folder called "MyGame" is almost always a project called MyGame.
        if (!name.trim()) {
          const base = picked.split(/[\\/]/).filter(Boolean).pop();
          if (base) setName(base);
        }
      }
    } catch (e) {
      setError('Could not open the folder picker: ' + String(e));
    } finally {
      setPicking(false);
    }
  };

  const submit = async () => {
    setTouched({ name: true, folder: true });
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      const p: Project = await invoke('create_project', {
        name: trimmedName,
        path: trimmedFolder,
        createFolder,
      });
      onCreated(p);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const onEnter = (e: { key: string; preventDefault: () => void }) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submit();
    }
  };

  return (
    <div
      className="modalbackdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal" role="dialog" aria-modal="true" aria-label="New project">
        <div className="modalhead">
          <span className="modaltitle">
            <Portrait role="ninja" size={32}/>
            New project
          </span>
          <button className="iconbtn" onClick={onClose} title="Close">
            <Icon d={ICONS.x} size={14} />
          </button>
        </div>

        <label className="field">
          <span className="flabel">name</span>
          <input
            ref={nameRef}
            data-field="name"
            className={'input' + (touched.name && nameProblem ? ' bad' : '')}
            value={name}
            placeholder="My game"
            onChange={(e) => setName(e.target.value)}
            onBlur={() => setTouched((t) => ({ ...t, name: true }))}
            onKeyDown={onEnter}
          />
          {touched.name && nameProblem && <span className="fieldhint bad">{nameProblem}</span>}
        </label>

        <div className="field">
          <span className="flabel">folder</span>
          <div className="inputrow">
            <input
              data-field="folder"
              className={'input' + (touched.folder && folderProblem ? ' bad' : '')}
              value={folder}
              placeholder="C:\Projects\MyGame"
              onChange={(e) => setFolder(e.target.value)}
              onBlur={() => setTouched((t) => ({ ...t, folder: true }))}
              onKeyDown={onEnter}
            />
            <button className="btn" onClick={browse} disabled={picking || busy}>
              {picking ? 'Choosing…' : 'Browse…'}
            </button>
          </div>
          {touched.folder && folderProblem ? (
            <span className="fieldhint bad">{folderProblem}</span>
          ) : (
            <span className="fieldhint">The agent works in this folder.</span>
          )}
        </div>

        <label className="checkrow">
          <input
            type="checkbox"
            checked={createFolder}
            onChange={(e) => setCreateFolder(e.target.checked)}
          />
          <span>Create the folder if it doesn't exist</span>
        </label>

        {error && <div className="modalerror">{error}</div>}

        <div className="modalactions">
          <button className="btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="btn primary" onClick={submit} disabled={!valid || busy}>
            {busy ? 'Creating…' : 'Create project'}
          </button>
        </div>
      </div>
    </div>
  );
}
