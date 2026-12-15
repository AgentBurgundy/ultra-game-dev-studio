import { useId, useMemo, useState } from 'react';
import {
  CATEGORIES,
  ENGINES,
  RECIPES,
  RECIPE_BY_ID,
  categoryLabel,
  engineLabel,
  type Category,
  type Engine,
  type Recipe,
} from './promptdata';
import { checkPrompt } from './promptcheck';
import { assemble } from './promptassemble';
import { ICONS, Icon } from './kit';
import {assetAccept,assetDraft,assetMatch,assetRole} from './assetInstall';
import {checkFiles} from './attachments';
import type {GameIndex} from './game';

const invoke = (cmd: string, args?: Record<string, unknown>) =>
  window.__TAURI__!.core.invoke(cmd, args);

export { assemble } from './promptassemble';

export function toMarkdown(recipe: Recipe, text: string, negative: string): string {
  const lines = [
    '# ' + recipe.title,
    '',
    '- For: ' + recipe.target,
    '- Category: ' + categoryLabel(recipe.category),
    '- Engines: ' + recipe.engines.map(engineLabel).join(', '),
    '',
    '## Prompt',
    '',
    text,
    '',
  ];
  if (recipe.negative !== null && negative.trim()) {
    lines.push('## Negative prompt', '', negative.trim(), '');
  }
  if (recipe.notes.length) lines.push('## From the docs', '');
  for (const n of recipe.notes) lines.push('- ' + n);
  lines.push('', '## Studio rules', '');
  for (const t of recipe.tips) lines.push('- ' + t);
  if (recipe.sources.length) lines.push('', '## Sources', '');
  for (const s of recipe.sources) lines.push('- ' + s.label + ': ' + s.url);
  lines.push('');
  return lines.join('\n');
}

const defaultsFor = (recipe: Recipe) => {
  const next: Record<string, string> = {};
  for (const s of recipe.slots) next[s.id] = s.value;
  return next;
};

const legacyCopy = (value: string) => {

  const ta = document.createElement('textarea');
  ta.value = value;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  document.body.removeChild(ta);
  return ok;
};

export function PromptStudio({
  onUse,
  onDirector,
  game,
  projectId,
  projectName,
}: {
  onUse: (text: string) => void;
  onDirector?: (text:string,file?:File,start?:boolean) => void;
  game?:GameIndex|null;
  projectId: number | null;
  projectName: string | null;
}) {
  const promptId=useId();
  const [category, setCategory] = useState<'all' | Category>('all');
  const [engine, setEngine] = useState<'all' | Engine>('all');
  const [picked, setPicked] = useState<string>(RECIPES[0].id);
  const [values, setValues] = useState<Record<string, string>>(() => defaultsFor(RECIPES[0]));
  const [draft, setDraft] = useState<string | null>(null);
  const [negative, setNegative] = useState<string>(RECIPES[0].negative ?? '');
  const [status, setStatus] = useState<string>('');
  const [needsReplace, setNeedsReplace] = useState(false);
  const [saving, setSaving] = useState(false);
  const [source,setSource]=useState('create');
  const [file,setFile]=useState<File>();
  const [placement,setPlacement]=useState('');
  const [assetError,setAssetError]=useState('');

  const visible = useMemo(
    () =>
      RECIPES.filter(
        (r) =>
          (category === 'all' || r.category === category) &&
          (engine === 'all' || r.engines.includes(engine))
      ),
    [category, engine]
  );

  const recipe: Recipe = useMemo(() => {
    if (visible.some((r) => r.id === picked)) return RECIPE_BY_ID[picked];
    return visible[0] ?? RECIPES[0];
  }, [picked, visible]);

  // A different recipe means a different set of slots: start from its defaults.
  // This is done during render rather than in an effect, because an effect runs
  // after paint and would show one frame of the previous recipe's values.
  const [shownId, setShownId] = useState(recipe.id);
  if (shownId !== recipe.id) {
    setSource('create');setPlacement('');setFile(undefined);setAssetError('');
    setShownId(recipe.id);
    setValues(defaultsFor(recipe));
    setDraft(null);
    setNegative(recipe.negative ?? '');
    setStatus('');
    setNeedsReplace(false);
  }

  const assembled = useMemo(() => assemble(recipe, values), [recipe, values]);
  const text = draft ?? assembled;
  const checks = useMemo(() => checkPrompt(recipe, text), [recipe, text]);
  const warnings = checks.filter((c) => c.level !== 'ok').length;
  const over = recipe.limit !== null && text.length > recipe.limit;
  const install=!!onDirector&&!!assetRole(recipe.id);
  const candidates=install?game?.entries.filter(e=>e.bytes&&assetMatch(recipe.id,e.path,true)&&!/^Playtests\//i.test(e.path))??[]:[];
  function addAsset(start:boolean){
    const attached=source==='file';
    if(attached&&!file){setAssetError('Choose a finished asset first.');return}
    if(!text.trim()||checks.some(c=>c.level==='bad')&&source==='create'){setAssetError('Complete the prompt before creating the asset.');return}
    const order=assetDraft({recipe:recipe.id,source:attached?'Attachment':source==='create'?'Create':'Project',
      path:attached?file!.name:source==='create'?'':source,placement},fullText());
    onDirector?.(order,attached?file:undefined,start);
  }

  const setSlot = (id: string, value: string) => {
    setValues((prev) => ({ ...prev, [id]: value }));
    setDraft(null);
  };

  const fullText = () =>
    recipe.negative !== null && negative.trim()
      ? text + '\n\nNegative prompt: ' + negative.trim()
      : text;

  const copy = async () => {
    const value = fullText();
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) ok = legacyCopy(value);
    setStatus(ok ? 'Copied to the clipboard.' : 'Copy was refused by the window. Select the prompt and press Ctrl+C.');
  };

  const save = async (overwrite: boolean) => {
    if (projectId === null) {
      setStatus('Select a project first: prompts are saved into its folder.');
      return;
    }
    setSaving(true);
    try {
      const res: { path: string; bytes: number; replaced: boolean } = await invoke('write_project_file', {
        projectId,
        relPath: '.ugds/prompts/' + recipe.id + '.md',
        contents: toMarkdown(recipe, text, negative),
        overwrite,
      });
      setNeedsReplace(false);
      setStatus(
        (res.replaced ? 'Replaced ' : 'Saved ') + res.path + ' (' + res.bytes.toLocaleString() + ' bytes).'
      );
    } catch (e) {
      const msg = String(e);
      if (/already exists/.test(msg)) {
        setNeedsReplace(true);
        setStatus(msg);
      } else {
        setNeedsReplace(false);
        setStatus(msg);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="plib"
      data-ready="1"
      data-recipe={recipe.id}
      data-visible={visible.length}
      data-chars={text.length}
      data-limit={recipe.limit ?? ''}
      data-warnings={warnings}
    >
      <aside className="plibside">
        <div className="plibfilters">
          <div className="chiprow" role="group" aria-label="Category">
            <button
              type="button"
              className={'fchip' + (category === 'all' ? ' on' : '')}
              onClick={() => setCategory('all')}
            >
              All
            </button>
            {CATEGORIES.map((c) => (
              <button
                key={c.id}
                type="button"
                className={'fchip' + (category === c.id ? ' on' : '')}
                onClick={() => setCategory(c.id)}
              >
                {c.label}
              </button>
            ))}
          </div>
          <div className="chiprow" role="group" aria-label="Engine">
            <button
              type="button"
              className={'fchip' + (engine === 'all' ? ' on' : '')}
              onClick={() => setEngine('all')}
            >
              Any engine
            </button>
            {ENGINES.map((e) => (
              <button
                key={e.id}
                type="button"
                className={'fchip' + (engine === e.id ? ' on' : '')}
                onClick={() => setEngine(e.id)}
              >
                {e.label}
              </button>
            ))}
          </div>
        </div>

        <div className="plist">
          {visible.map((r) => (
            <button
              key={r.id}
              type="button"
              data-id={r.id}
              className={'pitem' + (r.id === recipe.id ? ' on' : '')}
              onClick={() => setPicked(r.id)}
            >
              <span className="ptitle">{r.title}</span>
              <span className="pmeta">
                {categoryLabel(r.category)} · {r.engines.map(engineLabel).join(', ')}
              </span>
            </button>
          ))}
        </div>
      </aside>

      <section className="plibmain">
        <header className="plibhead">
          <h3>{recipe.title}</h3>
          <span className="chip">{categoryLabel(recipe.category)}</span>
          {recipe.engines.map((e) => (
            <span className="chip" key={e}>
              {engineLabel(e)}
            </span>
          ))}
          <span className="ptarget">for {recipe.target}</span>
        </header>

        <div className="pslots">
          {recipe.slots.map((s) => (
            <label className="pslot" key={s.id}>
              <span className="flabel">
                {s.label} <em>{s.hint}</em>
              </span>
              {s.options ? (
                <select value={values[s.id] ?? ''} onChange={(e) => setSlot(s.id, e.target.value)}>
                  {s.options.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={values[s.id] ?? ''}
                  onChange={(e) => setSlot(s.id, e.target.value)}
                />
              )}
            </label>
          ))}
        </div>

        <div className="poutput">
          <div className="pouthead">
            <label className="flabel" htmlFor={promptId}>Prompt</label>
            <span className={'counter' + (over ? ' over' : '')}>
              {text.length.toLocaleString()}
              {recipe.limit !== null ? ' / ' + recipe.limit.toLocaleString() : ' characters'}
            </span>
            {draft !== null && (
              <button type="button" className="btn subtle" onClick={() => setDraft(null)}>
                Reset to template
              </button>
            )}
          </div>
          <textarea
            id={promptId}
            aria-invalid={over}
            aria-describedby={promptId+'-limit'}
            className="ptext"
            value={text}
            spellCheck={false}
            onChange={(e) => setDraft(e.target.value)}
          />
          <div id={promptId+'-limit'} aria-live="polite" aria-atomic="true">
            {over&&<p className="footnote" style={{color:'#ffc19a'}}>Shorten the prompt by {(text.length-recipe.limit!).toLocaleString()} characters.</p>}
            {recipe.limitNote&&<p className="footnote">{recipe.limitNote}</p>}
          </div>
        </div>

        {recipe.negative !== null && (
          <div className="pneg">
            <label className="flabel" htmlFor={promptId+'-negative'}>Negative prompt</label>
            <input
              id={promptId+'-negative'}
              aria-describedby={promptId+'-negative-note'}
              type="text"
              value={negative}
              onChange={(e) => setNegative(e.target.value)}
            />
            <p className="footnote" id={promptId+'-negative-note'}>{recipe.negativeNote}</p>
          </div>
        )}

        <ul className="pchecks">
          {checks.map((c, i) => (
            <li key={i} className={'pcheck ' + c.level}>
              <Icon d={c.level === 'ok' ? ICONS.check : ICONS.warn} size={13} />
              <span>{c.text}</span>
            </li>
          ))}
        </ul>

        {install&&<section className="asset-install" key={recipe.id}>
          <strong>Use in {projectName}</strong>
          <label>Asset source
            <select value={source} onChange={e=>{setSource(e.target.value);setAssetError('');setFile(undefined)}}>
              <option value="create">Create from this prompt</option>
              <option value="file">Attach a finished asset…</option>
              {!!candidates.length&&<optgroup label="Already in this project">{candidates.map(e=><option key={e.path} value={e.path}>{e.path}</option>)}</optgroup>}
            </select>
          </label>
          {source==='file'&&<label>Choose a file up to 8 MB. For larger assets, use a project file.
            <input type="file" accept={assetAccept(recipe.id)} onChange={e=>{
              const asset=e.target.files?.[0];setFile(undefined);setAssetError('');
              if(!asset)return;
              try{checkFiles([asset]);if(!assetMatch(recipe.id,asset.name))throw Error('Choose '+assetAccept(recipe.id));setFile(asset)}
              catch(err){setAssetError(String(err))}
            }}/>
          </label>}
          <label>Where should it appear?
            <input maxLength={250} placeholder="e.g. Equip on the courier at spawn" value={placement} onChange={e=>setPlacement(e.target.value)}/>
          </label>
          <small>{source==='create'?'Create, integrate and playtest':'Use the original, integrate and playtest'} in <strong>{projectName}</strong>. Add to game starts the Director with your selected AI.</small>
          <div className="pactions">
            <button type="button" className="btn primary" onClick={()=>addAsset(true)}>Add to game</button>
            <button type="button" className="btn subtle" onClick={()=>addAsset(false)}>Review in Director</button>
            {projectId!==null&&/3d|mesh|model|modular|avatar|prop|environment|character|glb|rig|animation/i.test(recipe.id)&&
              <button type="button" className="btn subtle" onClick={()=>{
                if(source==='file'&&!file){setAssetError('Choose the GLB to add first.');return}
                window.dispatchEvent(new CustomEvent('ultra-world',{detail:{source,file:source==='file'?file:undefined,prompt:fullText()}}));
              }}>Add to asset kit</button>}
          </div>
          {assetError&&<small role="alert">{assetError}</small>}
        </section>}
        <div className="pactions">
          {onDirector&&recipe.target.startsWith('Studio Director')&&
            <button type="button" className="btn primary" onClick={()=>onDirector(fullText())}>Use in Director</button>}
          <button type="button" className={install||onDirector&&recipe.target.startsWith('Studio Director')?'btn subtle':'btn primary'} onClick={() => onUse(fullText())}>
            Use in chat
          </button>
          <button type="button" className="btn subtle" onClick={copy}>
            Copy
          </button>
          <button
            type="button"
            className="btn subtle"
            onClick={() => save(false)}
            disabled={saving}
            title={projectName ? 'Saves into ' + projectName : 'Select a project first'}
          >
            {saving ? 'Saving…' : 'Save prompt'}
          </button>
          {needsReplace && (
            <button type="button" className="btn subtle" onClick={() => save(true)}>
              Replace existing file
            </button>
          )}
          {status && <span className="pstatus">{status}</span>}
        </div>

        <div className="pnotes">
          {!!(recipe.notes.length || recipe.sources.length) && <div className="pnote">
            <span className="flabel">from the docs</span>
            <ul>
              {recipe.notes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
            <div className="psources">
              {recipe.sources.map((s) => (
                <span className="psrc" key={s.url}>
                  <b>{s.label}</b> {s.url.replace(/^https?:\/\//, '')}
                </span>
              ))}
            </div>
          </div>}
          <div className="pnote">
            <span className="flabel">studio rules</span>
            <ul>
              {recipe.tips.map((t, i) => (
                <li key={i}>{t}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>
    </div>
  );
}
