// A dependency-free ES module copied into the game. Keep it independent of
// Studio, React and package versions. Tests import the exact exported source.
export const webSettingsSource=String.raw`
/**
 * Call once after creating the game renderer. Set host to a sized game wrapper
 * containing the canvas, or omit it for a full-window game. Use onOpenChange
 * to pause gameplay input and onResize to update any post-processing targets.
 * Supply a master GainNode or onVolume, and onQuality for game-specific levels.
 * Text and motion are exposed through callbacks and CSS custom properties.
 * Example
 *   import { createGameSettings } from './game-settings.js';
 *   const settings = createGameSettings({ renderer, camera, masterGain,
 *     onQuality: applyGraphicsPreset, onOpenChange: setGamePaused });
 *   // Call settings.destroy() before replacing the game or renderer.
 */
export function createGameSettings(options = {}) {
  const {
    renderer, camera, masterGain, host = document.body, defaults = {},
    onVolume, onQuality, onReducedMotion, onTextScale, onResize, onOpenChange,
    hideButton = false, autoResize = true
  } = options;
  const doc = host.ownerDocument;
  const win = doc.defaultView;
  const fullWindow = host === doc.body || host === doc.documentElement;
  const target = fullWindow ? doc.documentElement : host;
  const key = options.storageKey || 'game-settings-v1:' + win.location.pathname;
  const presets = ['low', 'medium', 'high'];
  const scales = [0.5, 0.67, 0.75, 1, 1.25, 1.5];
  const valid = (value, allowed, fallback) => allowed.includes(value) ? value : fallback;
  const limit = (n, min, max, fallback) => Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
  let data = {}, temporary = false;
  try {
    const value = JSON.parse(win.localStorage.getItem(key) || '{}');
    if (value && typeof value === 'object') data = value;
  } catch { temporary = true; }
  const stored = {
    renderScale: valid(data.renderScale, scales, valid(defaults.renderScale, scales, 1)),
    fullscreen: (data.fullscreen ?? defaults.fullscreen) === true,
    quality: valid(data.quality, presets, valid(defaults.quality, presets, 'medium')),
    volume: limit(data.volume, 0, 1, limit(defaults.volume ?? masterGain?.gain.value, 0, 1, 0.8)),
    textScale: limit(data.textScale, 0.9, 1.6, limit(defaults.textScale, 0.9, 1.6, 1)),
    reducedMotion: typeof data.reducedMotion === 'boolean' ? data.reducedMotion :
      Boolean(defaults.reducedMotion ?? win.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  };
  const mount = doc.createElement('div');
  const root = mount.attachShadow({ mode: 'open' });
  root.innerHTML = '<style>' +
    ':host{position:fixed;top:0;left:0;z-index:2147483646;color-scheme:dark;font:normal 16px/1.45 system-ui,sans-serif;color:#f4f1ff}' +
    '*{box-sizing:border-box}[hidden]{display:none!important}' +
    'dialog{--scale:1;margin:auto;width:min(29em,94vw);max-height:92vh;max-height:92dvh;overflow:auto;' +
    'overscroll-behavior:contain;padding:1.15em;border:1px solid #58506d;border-radius:1em;background:#171624;' +
    'color:#f4f1ff;font-size:calc(16px * var(--scale));box-shadow:0 18px 70px #0009}' +
    'dialog::backdrop{background:#070611a8}h2,h3,p{margin:0}h2{font-size:1.2em}h3{font-size:1em}' +
    'header,footer,label,.row{display:flex;align-items:center;justify-content:space-between;gap:.65em;flex-wrap:wrap}' +
    'section{display:grid;gap:.8em;padding-block:.95em;border-top:1px solid #39354e;margin-top:.8em}' +
    'button,select,input{font:inherit;color:inherit;accent-color:#c3a5ff;max-width:100%;cursor:pointer}' +
    'button,select{padding:.5em .8em;border:1px solid #514966;border-radius:.55em;background:#2a263f}' +
    'button:hover:enabled,select:hover:enabled{background:#44385d}button:disabled,select:disabled{opacity:.6;cursor:default}' +
    'button.primary{font-weight:650;color:#151022;background:#c8aeff}button.primary:hover:enabled{background:#e2d1ff}' +
    ':focus-visible{outline:3px solid #78ebd1;outline-offset:3px}input[type=checkbox]{width:1.25em;height:1.25em}' +
    'input[type=range]{width:100%;margin:0;height:1.2em}output{color:#94efdc;font-variant-numeric:tabular-nums}' +
    'p,small{font-size:.84em;color:#c9c2dd}#error{color:#ffbeaa}#confirm{display:grid;gap:1em;margin-top:1em}' +
    '#open{position:fixed;z-index:2147483646;top:max(12px,env(safe-area-inset-top));right:max(12px,env(safe-area-inset-right));' +
    'background:#1a182ee6;color:#f4efff;font-size:14px;min-height:40px}#open:hover{background:#42355a}' +
    '@media(max-width:450px),(max-height:490px){dialog{padding:.8em}section{gap:.55em;padding-block:.65em}}</style>' +
    '<button type="button" id="open" aria-haspopup="dialog">Settings</button>' +
    '<dialog aria-labelledby="title"><header><h2 id="title">Game settings</h2><button id="close">Done</button></header>' +
    '<div id="preferences"><section aria-label="Display">' +
    '<label id="resolution">Render resolution<select id="scale"></select></label>' +
    '<label id="graphics">Quality<select id="quality"><option value="low">Low</option>' +
    '<option value="medium">Medium</option><option value="high">High</option></select></label>' +
    '<label id="screen">Fullscreen<input type="checkbox" id="full"></label>' +
    '<p id="dimensions"></p><p id="warning">Test display changes for 15 seconds. Keep them or the previous display returns.</p>' +
    '<button class="primary" id="test" aria-describedby="warning">Test display</button></section>' +
    '<section aria-label="Sound and accessibility"><label id="sound" for="volume">Master volume<output id="volumeValue" aria-hidden="true"></output>' +
    '<input id="volume" type="range" min="0" max="100" step="1"></label>' +
    '<label for="text">Text size<output id="textValue" aria-hidden="true"></output><input id="text" type="range" min="90" max="160" step="5"></label>' +
    '<label>Reduce motion<input type="checkbox" id="motion"></label><small id="storage" role="status"></small></section></div>' +
    '<div id="confirm" hidden><h3 id="question">Keep this display?</h3><p id="count"></p>' +
    '<footer><button id="revert" aria-describedby="question count">Revert</button><button class="primary" id="keep">Keep display</button></footer></div>' +
    '<p id="error" role="alert"></p></dialog>';
  const ui = id => root.getElementById(id);
  const dialog = root.querySelector('dialog');
  const fullscreen = () => doc.fullscreenElement === target;
  const supportsFull = !!(target.requestFullscreen && doc.exitFullscreen && doc.fullscreenEnabled !== false);
  const display = !!(renderer || onResize);
  ui('open').hidden = hideButton;
  ui('resolution').hidden = !display;
  ui('screen').hidden = !supportsFull;
  ui('graphics').hidden = !onQuality;
  ui('sound').hidden = !masterGain && !onVolume;
  ui('preferences').firstElementChild.hidden = !display && !supportsFull && !onQuality;
  for (const ratio of scales) {
    const option = doc.createElement('option');
    option.value = String(ratio);
    option.textContent = Math.round(ratio * 100) + '%';
    ui('scale').append(option);
  }
  const oldText = host.style.getPropertyValue('--game-text-scale');
  const oldMotion = host.style.getPropertyValue('--game-motion');
  let preview = null, timer = null, destroyed = false, lastFocus;
  let size, previousRatio;
  const current = () => preview || stored;
  function resize(width, height) {
    if (destroyed) return;
    if (Number.isFinite(width) && Number.isFinite(height)) size = [width, height];
    else if (!size || autoResize) size = fullWindow ?
      [win.innerWidth, win.innerHeight] : [host.clientWidth, host.clientHeight];
    const w = Math.max(1, Math.floor(size[0])), h = Math.max(1, Math.floor(size[1]));
    const pixelRatio = Math.min(win.devicePixelRatio || 1, 2) * current().renderScale;
    if (renderer) {
      if (previousRatio !== pixelRatio) renderer.setPixelRatio(pixelRatio);
      renderer.setSize(w, h);
      previousRatio = pixelRatio;
    }
    if (camera && 'aspect' in camera) {
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    const bufferWidth = Math.floor(w * pixelRatio), bufferHeight = Math.floor(h * pixelRatio);
    ui('dimensions').textContent = display ? 'Drawing buffer · ' + bufferWidth + ' × ' + bufferHeight : '';
    onResize?.({width:w, height:h, pixelRatio, bufferWidth, bufferHeight});
  }
  function storageNotice() {
    ui('storage').textContent = temporary ? 'Storage unavailable. Changes last for this session.' :
      'Sound and accessibility changes save automatically.';
  }
  function save() {
    try { win.localStorage.setItem(key, JSON.stringify(stored)); temporary = false; }
    catch { temporary = true; }
    storageNotice();
  }
  function live(field) {
    if (!field || field === 'volume') {
      ui('volume').value = Math.round(stored.volume * 100);
      ui('volumeValue').textContent = ui('volume').value + '%';
      if (masterGain) masterGain.gain.value = stored.volume;
      onVolume?.(stored.volume);
    }
    if (!field || field === 'textScale') {
      ui('text').value = Math.round(stored.textScale * 100);
      ui('textValue').textContent = ui('text').value + '%';
      dialog.style.setProperty('--scale', String(stored.textScale));
      host.style.setProperty('--game-text-scale', String(stored.textScale));
      onTextScale?.(stored.textScale);
    }
    if (!field || field === 'reducedMotion') {
      ui('motion').checked = stored.reducedMotion;
      host.style.setProperty('--game-motion', stored.reducedMotion ? '0' : '1');
      onReducedMotion?.(stored.reducedMotion);
    }
  }
  function syncDisplay() {
    ui('quality').value = stored.quality;
    ui('scale').value = String(stored.renderScale);
    // A saved preference can never start fullscreen without a new gesture.
    ui('full').checked = fullscreen() || (supportsFull && stored.fullscreen);
    ui('full').disabled = !supportsFull || (!!doc.fullscreenElement && !fullscreen());
    updateTest();
  }
  function updateTest() {
    ui('test').disabled = Number(ui('scale').value) === stored.renderScale &&
      ui('quality').value === stored.quality && (ui('full').disabled ||
        (ui('full').checked === fullscreen() && ui('full').checked === stored.fullscreen));
  }
  function confirmMode(visible) {
    ui('confirm').hidden = !visible;
    ui('preferences').hidden = visible;
    ui('close').hidden = visible;
    if (dialog.open) (visible ? ui('revert') : ui('close')).focus();
  }
  async function changeFull(value) {
    if (value === fullscreen()) return;
    if (value) return target.requestFullscreen();
    return doc.exitFullscreen();
  }
  function finish(keep) {
    const trial = preview;
    if (!trial) return;
    preview = null;
    win.clearInterval(timer);
    if (keep) {
      stored.quality = trial.quality;
      stored.renderScale = trial.renderScale;
      stored.fullscreen = fullscreen();
      save();
    } else {
      if (trial.original !== fullscreen() && (!doc.fullscreenElement || fullscreen())) {
        // Escape and automatic timeouts may lack permission to re-enter.
        // Offer a new, explicit click if the browser declines restoration.
        changeFull(trial.original).catch(() => {
          ui('error').textContent = 'The browser needs a click to restore the previous mode. Choose Test display.';
          syncDisplay();
          ui('full').checked = trial.original;
          updateTest();
        });
      }
      onQuality?.(stored.quality);
      resize();
    }
    syncDisplay();
    confirmMode(false);
  }
  function tick() {
    if (!preview) return;
    const remaining = Math.ceil((preview.deadline - win.Date.now()) / 1000);
    if (remaining <= 0) { finish(false); return; }
    ui('count').textContent = 'Reverting in ' + remaining + ' seconds.';
  }
  async function testDisplay() {
    if (preview || destroyed) return;
    const trial = {
      ...stored, quality: ui('quality').value, renderScale: Number(ui('scale').value),
      original: fullscreen(), fullscreen: ui('full').disabled ? fullscreen() : ui('full').checked,
      deadline: win.Date.now() + 15000
    };
    preview = trial;
    ui('error').textContent = '';
    ui('keep').disabled = true;
    timer = win.setInterval(tick, 200);
    tick();
    confirmMode(true);
    try {
      await changeFull(trial.fullscreen);
      if (preview !== trial) {
        if (!preview && trial.fullscreen !== trial.original && fullscreen() === trial.fullscreen)
          await changeFull(trial.original);
        return;
      }
      if (fullscreen() !== trial.fullscreen) throw Error('Fullscreen unavailable');
      // Fullscreen also uses the browser's top layer. Put the confirmation
      // dialog back above the game after the browser changes modes.
      if (dialog.open && trial.fullscreen !== trial.original) {
        dialog.close();
        dialog.showModal();
        ui('revert').focus();
      }
      onQuality?.(trial.quality);
      resize();
      ui('keep').disabled = false;
    } catch {
      if (preview !== trial) return;
      finish(false);
      ui('error').textContent = 'Display change failed. Check browser permissions or try a lower resolution.';
    }
  }
  function changed() {
    if (preview && !ui('keep').disabled && fullscreen() !== preview.fullscreen) {
      finish(false);
    } else {
      if (!preview) syncDisplay();
      resize();
    }
  }
  function open() {
    if (destroyed || dialog.open) return;
    lastFocus = doc.activeElement;
    if (doc.pointerLockElement) doc.exitPointerLock();
    ui('error').textContent = '';
    syncDisplay();
    dialog.showModal();
    ui('close').focus();
    onOpenChange?.(true);
  }
  function close() {
    if (!dialog.open) return;
    finish(false);
    dialog.close();
    if (!hideButton) ui('open').focus();
    else lastFocus?.focus?.();
    onOpenChange?.(false);
  }
  const dispose = [];
  function listen(el, name, handler) {
    el.addEventListener(name, handler);
    dispose.push(() => el.removeEventListener(name, handler));
  }
  listen(ui('open'), 'click', open);
  listen(ui('close'), 'click', close);
  listen(ui('test'), 'click', testDisplay);
  listen(ui('keep'), 'click', () => finish(win.Date.now() < preview?.deadline));
  listen(ui('revert'), 'click', () => finish(false));
  for (const id of ['scale', 'quality', 'full']) listen(ui(id), 'change', updateTest);
  for (const [id, field] of [['volume','volume'],['text','textScale'],['motion','reducedMotion']]) {
    listen(ui(id), 'input', () => {
      stored[field] = id === 'motion' ? ui(id).checked : Number(ui(id).value) / 100;
      live(field);
      save();
    });
  }
  listen(dialog, 'cancel', event => {
    event.preventDefault();
    if (preview) finish(false); else close();
  });
  for (const name of ['keydown', 'keyup', 'pointerdown', 'pointerup', 'click'])
    listen(mount, name, event => event.stopPropagation());
  listen(doc, 'fullscreenchange', changed);
  listen(doc, 'visibilitychange', () => { if (doc.hidden) finish(false); });
  if (autoResize) {
    listen(win, 'resize', () => resize());
    if (!fullWindow && win.ResizeObserver) {
      const observer = new win.ResizeObserver(() => resize());
      observer.observe(host);
      dispose.push(() => observer.disconnect());
    }
  }
  function destroy() {
    if (destroyed) return;
    close();
    destroyed = true;
    for (const remove of dispose) remove();
    host.style.setProperty('--game-text-scale', oldText);
    host.style.setProperty('--game-motion', oldMotion);
    mount.remove();
  }
  host.append(mount);
  try {
    syncDisplay();
    storageNotice();
    live();
    onQuality?.(stored.quality);
    resize();
  } catch (error) { destroy(); throw error; }
  return { open, close, resize, destroy, getSettings: () => ({
    ...stored, quality: current().quality, renderScale: current().renderScale, fullscreen: fullscreen()
  }) };
}
`;
