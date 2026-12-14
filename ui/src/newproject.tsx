import {Portrait} from './pixel';
import { useEffect, useState } from 'react';
import { ICONS, Icon } from './kit';
import {absoluteFolder,folderExample,platform} from './platform';
import type { Project } from './types';

const invoke = (cmd: string, args?: Record<string, unknown>) =>
  window.__TAURI__.core.invoke(cmd, args);

// Match the native host's Unicode character limit without splitting an emoji.
const suggestedTitle = (text: string) => Array.from(text.trim()).slice(0,80).join('').trimEnd();

function folderTitle(path: string) {
  const parts = path.split(platform === 'windows' ? /[\\/]/ : '/').filter(Boolean);
  const last = parts.pop();
  if (!last || last === '.' || last === '..' || (platform === 'windows' && /^[a-z]:$/i.test(last)))
    return 'Untitled game';
  return suggestedTitle(last) || 'Untitled game';
}

export function NewProjectDialog({
  suggestedName = '',
  onClose,
  onCreated,
}: {
  suggestedName?: string;
  onClose: () => void;
  onCreated: (p: Project) => void;
}) {
  const [name, setName] = useState(() => suggestedTitle(suggestedName));
  const [folder, setFolder] = useState('');
  const [createFolder, setCreateFolder] = useState(false);
  const [touched, setTouched] = useState({ name: false, folder: false });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const locked = busy || picking;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !locked && !e.isComposing) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, locked]);

  const trimmedName = name.trim();
  const trimmedFolder = folder.trim();

  const nameProblem = Array.from(trimmedName).length > 80
    ? 'That name is too long (80 characters at most).'
    : null;

  const folderProblem = !trimmedFolder
    ? 'Choose the folder the agent will work in.'
    : !absoluteFolder(trimmedFolder)
    ? `Use a full path like ${folderExample}.`
    : null;

  const valid = !nameProblem && !folderProblem;
  const fallbackName = folderProblem ? 'Untitled game' : folderTitle(trimmedFolder);

  const browse = async () => {
    setPicking(true);
    setError(null);
    try {
      const picked = await invoke('pick_project_folder');
      if (typeof picked === 'string' && picked) {
        setFolder(picked);
        setTouched((t) => ({ ...t, folder: true }));
      }
    } catch (e) {
      setError('Could not open the folder picker: ' + String(e));
    } finally {
      setPicking(false);
    }
  };

  const submit = async () => {
    setTouched({ name: true, folder: true });
    if (!valid || locked) return;
    setBusy(true);
    setError(null);
    try {
      const p: Project = await invoke('create_project', {
        name: trimmedName || fallbackName,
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

  const onEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  return (
    <div
      className="modalbackdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !locked) onClose();
      }}
    >
      <div className="modal" role="dialog" aria-modal="true" aria-label="Choose a project folder">
        <div className="modalhead">
          <span className="modaltitle">
            <Portrait role="ninja" size={32}/>
            Choose a project folder
          </span>
          <button className="iconbtn" onClick={onClose} disabled={locked} title="Close">
            <Icon d={ICONS.x} size={14} />
          </button>
        </div>

        <div className="field">
          <label className="flabel" htmlFor="project-folder">Folder</label>
          <div className="inputrow">
            <input
              autoFocus
              id="project-folder"
              disabled={locked}
              data-field="folder"
              className={'input' + (touched.folder && folderProblem ? ' bad' : '')}
              value={folder}
              placeholder={folderExample}
              onChange={(e) => setFolder(e.target.value)}
              onBlur={() => setTouched((t) => ({ ...t, folder: true }))}
              onKeyDown={onEnter}
            />
            <button className="btn" onClick={browse} disabled={locked}>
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
            disabled={locked}
            checked={createFolder}
            onChange={(e) => setCreateFolder(e.target.checked)}
          />
          <span>Create the folder if it doesn't exist</span>
        </label>

        <label className="field">
          <span className="flabel">Project name (optional)</span>
          <input
            data-field="name"
            disabled={locked}
            className={'input' + (touched.name && nameProblem ? ' bad' : '')}
            value={name}
            placeholder={fallbackName}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => setTouched((t) => ({ ...t, name: true }))}
            onKeyDown={onEnter}
          />
          {touched.name && nameProblem
            ? <span className="fieldhint bad">{nameProblem}</span>
            : <span className="fieldhint">Leave blank to use the folder name.</span>}
        </label>

        {error && <div className="modalerror">{error}</div>}

        <div className="modalactions">
          <button className="btn" onClick={onClose} disabled={locked}>
            Cancel
          </button>
          <button className="btn primary" onClick={submit} disabled={!valid || locked}>
            {busy ? 'Creating…' : 'Create project'}
          </button>
        </div>
      </div>
    </div>
  );
}
