#!/usr/bin/env node
// End-to-end test of the real desktop app.
//
// Launches the built executable with an isolated data directory and the fake
// ACP agent, then drives the actual WebView2 window over the Chrome DevTools
// Protocol: real mouse and keyboard events, DOM assertions, screenshots and
// console-error capture.
//
// No installs and no test code inside the app: WebView2 exposes CDP when the
// process starts with WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS.

import { spawn, execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rigExample } from './rig-fixture.mjs';
import { blenderUi } from './blender-ui.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const repo = resolve(here, '..');
// UGDS_EXE lets the release script smoke-test the release executable with the
// same scenario.
const exe = process.env.UGDS_EXE || join(repo, 'src-tauri', 'target', 'debug', 'ultra-game-dev-studio.exe');
const fakeAgent = join(here, 'fake-agent.mjs');

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const artifacts = join(here, 'artifacts', stamp);
const dataDir = join(artifacts, 'data');
const projectDir = join(artifacts, 'project');
mkdirSync(dataDir, { recursive: true });
// The second project points at a folder that does not exist yet: the app has to
// create it, and only after the dialog explains that it is missing.
const projectDir2 = projectDir + '-two';
const demoDir = join(artifacts, 'Untitled demo');
// The app reads UGDS_WEBVIEW_DATA_DIR and points its WebView2 profile there.
// Without it a run shares the profile of an instance the user already has
// open, and WebView2 refuses to create a second environment on one profile
// when the browser arguments differ.
const webviewDir = join(artifacts, 'webview');
mkdirSync(projectDir, { recursive: true });
mkdirSync(webviewDir, { recursive: true });

const agentLog = join(artifacts, 'agent.log');
const agentConfig = join(artifacts, 'agent-config.json');
writeFileSync(agentConfig, JSON.stringify({ log: agentLog, permission: true }, null, 2));

const port = 9300 + Math.floor(Math.random() * 400);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const steps = [];
const record = (name, ok, detail) => {
  steps.push({ name, ok: !!ok, detail: detail === undefined ? null : detail });
  process.stdout.write((ok ? '  ok    ' : '  FAIL  ') + name + (detail ? '  -- ' + detail : '') + '\n');
};
const check = (name, condition, detail) => {
  record(name, condition, detail);
  if (!condition) throw new Error('assertion failed: ' + name);
};

// ---- minimal CDP client -----------------------------------------------------

class Cdp {
  constructor(url) {
    this.url = url;
    this.nextId = 0;
    this.pending = new Map();
    this.handlers = new Map();
  }
  async connect() {
    this.ws = new WebSocket(this.url);
    await new Promise((resolveOpen, rejectOpen) => {
      this.ws.addEventListener('open', resolveOpen, { once: true });
      this.ws.addEventListener('error', () => rejectOpen(new Error('cannot open ' + this.url)), { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const entry = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) entry.reject(new Error(msg.error.message));
        else entry.resolve(msg.result);
      } else if (msg.method) {
        for (const fn of this.handlers.get(msg.method) || []) fn(msg.params);
      }
    });
  }
  send(method, params) {
    const id = ++this.nextId;
    return new Promise((res, rej) => {
      this.pending.set(id, { resolve: res, reject: rej });
      this.ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
  }
  on(method, fn) {
    if (!this.handlers.has(method)) this.handlers.set(method, []);
    this.handlers.get(method).push(fn);
  }
  close() {
    try {
      this.ws.close();
    } catch {
      /* already gone */
    }
  }
}

// ---- page helpers -----------------------------------------------------------

let cdp = null;
const consoleErrors = [];
const exceptions = [];

const evalJs = async (expression) => {
  const r = await cdp.send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (r.exceptionDetails) {
    const d = r.exceptionDetails;
    throw new Error('page eval failed: ' + ((d.exception && d.exception.description) || d.text));
  }
  return r.result.value;
};

const q = (selector) => JSON.stringify(selector);

const textOf = (selector) =>
  evalJs('(() => { const el = document.querySelector(' + q(selector) + '); return el ? el.textContent.trim() : null; })()');

const centreOf = (selector, index) =>
  evalJs(
    '(() => { const el = document.querySelectorAll(' + q(selector) + ')[' + (index || 0) + '];' +
      ' if (!el) return null; el.scrollIntoView({block:"nearest",inline:"nearest",behavior:"instant"}); const r = el.getBoundingClientRect();' +
      ' return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()'
  );

const click = async (selector, index) => {
  // Open a secondary page the same way a user would, via its visible summary.
  if (selector.startsWith('[data-page')) {
    const summary = `.studio-pages details:not([open]):has(${selector}) > summary`;
    if (await evalJs(`!!document.querySelector(${q(summary)})`)) await click(summary);
  }
  const pt = await centreOf(selector, index || 0);
  if (!pt) throw new Error('nothing to click at ' + selector + '[' + (index || 0) + ']');
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pt.x, y: pt.y });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
};

const clickText = async (selector, text) => {
  const index = await evalJs(
    '(() => { const els = Array.from(document.querySelectorAll(' + q(selector) + '));' +
      ' return els.findIndex((e) => e.textContent.trim() === ' + q(text) + '); })()'
  );
  if (index < 0) throw new Error('no ' + selector + ' with text "' + text + '"');
  await click(selector, index);
};

const typeInto = async (selector, text, index) => {
  await click(selector, index || 0);
  await cdp.send('Input.insertText', { text });
};

const pressEscape = async () => {
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27,
  });
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27,
  });
};

// Empties a field with real input: select everything, then delete it.
const clearField = async (selector, index) => {
  const i = index || 0;
  await click(selector, i);
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'keyDown', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, nativeVirtualKeyCode: 65, modifiers: 2,
  });
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'keyUp', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, nativeVirtualKeyCode: 65, modifiers: 2,
  });
  const selected = await evalJs(
    '(() => { const el = document.querySelectorAll(' + q(selector) + ')[' + i + '];' +
      ' return !!el && el.value.length > 0 && el.selectionStart === 0 && el.selectionEnd === el.value.length; })()'
  );
  if (!selected) {
    const pt = await centreOf(selector, i);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt.x, y: pt.y, button: 'left', clickCount: 3 });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt.x, y: pt.y, button: 'left', clickCount: 3 });
  }
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8, nativeVirtualKeyCode: 8,
  });
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8, nativeVirtualKeyCode: 8,
  });
};

const clearAndType = async (selector, text, index) => {
  await clearField(selector, index);
  await cdp.send('Input.insertText', { text });
};

// A popover has to be on screen and on top of what it covers: existing is not
// the same as visible, and only geometry catches a panel painted over it.
const popoverBox = (selector) =>
  evalJs(
    '(() => { const p = document.querySelector(' + q(selector) + '); if (!p) return null;' +
      ' const r = p.getBoundingClientRect();' +
      ' const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);' +
      ' return { inside: r.left >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight,' +
      '          onTop: !!hit && p.contains(hit) }; })()'
  );

const pressEnter = async () => {
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, text: '\r',
  });
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13,
  });
};

const waitFor = async (expression, opts) => {
  const options = opts || {};
  const timeout = options.timeout || 20000;
  const start = Date.now();
  for (;;) {
    if (await evalJs(expression)) return true;
    if (Date.now() - start > timeout) {
      throw new Error('timed out waiting for ' + (options.label || expression));
    }
    await sleep(150);
  }
};

const shot = async (name) => {
  const r = await cdp.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(artifacts, name + '.png'), Buffer.from(r.data, 'base64'));
};

// A canvas of the right size can still be blank. Sample both the palette
// and the pixel values so an effect toggle can be tested on the live image.
const pixels = selector => evalJs(`(() => {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const g = canvas.getContext('2d');
  g.drawImage(document.querySelector(${q(selector)}), 0, 0, 64, 64);
  const data = g.getImageData(0, 0, 64, 64).data;
  const seen = new Set();
  let warmth = 0;
  for (let i = 0; i < data.length; i += 4) {
    seen.add((data[i] >> 3) + ',' + (data[i+1] >> 3) + ',' + (data[i+2] >> 3));
    warmth += data[i] - data[i+2];
  }
  return {colours: seen.size, warmth: warmth / 4096};
})()`);

const readAgentLog = () => {
  if (!existsSync(agentLog)) return [];
  return readFileSync(agentLog, 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l));
};

const waitForLog = async (predicate, label, timeout) => {
  const start = Date.now();
  for (;;) {
    const entries = readAgentLog();
    if (predicate(entries)) return entries;
    if (Date.now() - start > (timeout || 15000)) {
      throw new Error('timed out waiting for the agent log: ' + label);
    }
    await sleep(150);
  }
};

const waitForTarget = async () => {
  const start = Date.now();
  for (;;) {
    try {
      const res = await fetch('http://127.0.0.1:' + port + '/json/list');
      if (res.ok) {
        const list = await res.json();
        const page = list.find(
          (t) => t.type === 'page' && typeof t.url === 'string' && t.url.length > 0 && !t.url.startsWith('devtools://')
        );
        if (page) return page;
      }
    } catch {
      /* not up yet */
    }
    // A window that cannot be created is a startup failure, not a slow start:
    // say what the app printed instead of waiting out the timeout.
    if (childExit) {
      const tail = appOutput.join('').trim().slice(-900);
      throw new Error(
        'the app exited before opening a window (code ' + childExit.code + '): ' + (tail || 'no output')
      );
    }
    if (Date.now() - start > 60000) {
      throw new Error('the app never exposed a page target on port ' + port);
    }
    await sleep(300);
  }
};

const killTree = (pid) => {
  try {
    execSync('taskkill /PID ' + pid + ' /T /F', { stdio: 'ignore' });
  } catch {
    /* already gone */
  }
};

// ---- the scenario -----------------------------------------------------------

const gameTitle = '.game-details input[aria-label="Game title"]';
const directorInput = '.director-box textarea';

async function studioKey(key,code,virtual,modifiers=0){
  for(const type of ['keyDown','keyUp']) await cdp.send('Input.dispatchKeyEvent',{
    type,key,code,windowsVirtualKeyCode:virtual,nativeVirtualKeyCode:virtual,modifiers
  });
}

// UGDS_DISABLE_PROBE keeps the worker disconnected. Drafting a game and
// trying the optional starter should work without a project or server.
async function autopilotPreview(){
  const prompt = '.ap-create[open] textarea[aria-label="Describe your game"]';
  const create = '[data-testid="create-action"]';
  const starter = '[data-testid="autopilot-starter"]';
  const idea = 'Guide a firefly through a garden and light every lantern.';
  async function inspectConnection(action, source){
    await click(action);
    await waitFor(`!!document.querySelector('.ap-details[open] input[aria-label="Server SSH address"]')`);
    check(source+' opens an empty connection form with submission disabled',
      await evalJs('document.querySelector(".ap-server input").value==="" && document.querySelector(".ap-server form button").disabled'));
    await click('.ap-details [aria-label="Close details"]');
    await waitFor('!document.querySelector(".ap-details[open]")');
  }
  await click('.autopilot-open');
  await waitFor(`!!document.querySelector(${q(prompt)}) && document.querySelector(${q(create)})?.textContent.trim()==="Connect server"`,
    {label:'offline game creator'});
  const field = await popoverBox(prompt);
  check('Autopilot opens with an empty, accessible game prompt and no starter running', field?.inside && field.onTop &&
    await evalJs(`document.querySelector(${q(prompt)}).value==="" && !document.querySelector(".ap-game")`));
  const connect = await popoverBox(create);
  const link = await popoverBox(starter);
  check('The server action and optional starter fit the minimum window', connect?.inside && connect.onTop &&
    link?.inside && link.onTop && await textOf(starter)==='Try starter game');
  await shot('00-autopilot');
  await typeInto(prompt, idea);
  await inspectConnection(create, 'The creator');
  await click(starter);
  await waitFor('!!document.querySelector(".autopilot[open] .ap-game .nr-stage[data-phase=ready] canvas")', {label:'local Autopilot game',timeout:30000});
  const game = await evalJs(`(() => {
    const canvas = document.querySelector('.ap-game canvas');
    const r = canvas.getBoundingClientRect();
    return {width:r.width, height:r.height, inside:r.left>=0 && r.top>=0 && r.right<=innerWidth && r.bottom<=innerHeight};
  })()`);
  check('The local game fits the minimum window', game.width>=320 && game.height>=160 && game.inside, JSON.stringify(game));
  const action = '[data-testid="autopilot-action"]';
  const primary = await popoverBox(action);
  check('Autopilot offers to connect without starting a worker', primary?.inside && primary.onTop &&
    await textOf(action)==='Connect server' && (await textOf('.ap-summary')).includes('Play locally'));
  await shot('00-autopilot-starter');
  await inspectConnection(action, 'The starter');
  await click('.ap-game .nr-play');
  // The first gate is straight ahead. A score proves the simulation advanced.
  await waitFor('Number(document.querySelector(".ap-game .nr-stage[data-phase=running] .nr-score")?.textContent)>0',
    {label:'local game passes the first gate'});
  await studioKey(' ', 'Space', 32);
  check('Space pauses local play after scoring', await textOf('.ap-game .nr-stage[data-phase=paused] .nr-play')==='Resume');
  await click('[data-testid="autopilot-back"]');
  await waitFor(`!!document.querySelector(${q(prompt)})`, {label:'back to game creator'});
  check('Trying the starter preserves the unsent game idea and closes the game',
    await evalJs(`document.querySelector(${q(prompt)}).value===${q(idea)} && !document.querySelector(".ap-game")`));
  await click('.ap-create [aria-label="Close Autopilot"]');
  await waitFor('!document.querySelector(".ap-create[open], .autopilot[open]") && !!document.querySelector(".director-intro")');
}

async function workspaceControls(){
  const before=readAgentLog().filter(e=>e.method==='session/prompt').length;
  const width=await evalJs('document.querySelector(".director-pane").clientWidth');
  await click('.sidebar-toggle');
  await waitFor('document.querySelector(".director-pane").clientWidth > '+width);
  check('collapsed navigation keeps the current page within reach',
    await evalJs('document.querySelector(".nav-selected").getAttribute("aria-label")==="Director" && document.querySelector(".panel.side").clientWidth < 80'));
  await click('.sidebar-toggle');
  await waitFor('document.querySelector(".director-pane").clientWidth === '+width);
  const inspector=await evalJs('document.querySelector(".game-details").clientWidth');
  await click('.details-divider');
  await studioKey('ArrowLeft','ArrowLeft',37);
  await waitFor('document.querySelector(".game-details").clientWidth > '+inspector,{label:'keyboard resize'});
  await pressEnter();
  await waitFor('document.querySelector(".game-details").clientWidth === '+inspector,{label:'restore default inspector'});
  await click('.quick-open');
  await clickText('.quick-steps button','Check setup');
  check('the setup shortcut stages a draft and waits for Send',
    await evalJs('document.querySelector(".director-box textarea").value.includes("prerequisites")') &&
    readAgentLog().filter(e=>e.method==='session/prompt').length===before);
  const composing='JSON.stringify(Array.from(document.querySelectorAll(".director-box textarea,.director-tools select,.details-scroll input,.details-scroll textarea,.details-scroll select"),el=>el.value))';
  const draft=await evalJs(composing);
  await studioKey('F','KeyF',70,10);
  await waitFor('document.querySelector(".director-focus").getAttribute("aria-pressed")==="true"',{label:'focus on Director'});
  check('focus view gives the conversation both side panels',await evalJs('document.querySelector(".director-pane").clientWidth===innerWidth && !document.querySelector(".game-details").clientWidth'));
  check('the exit label stays inside the focus button',await evalJs('document.querySelector(".director-focus span").getBoundingClientRect().bottom<=document.querySelector(".director-focus").getBoundingClientRect().bottom'));
  await shot('00-focus');
  await pressEscape();
  await waitFor('document.querySelector(".director-pane").clientWidth === '+width);
  check('leaving focus view restores the draft, model selection and brief',draft===await evalJs(composing));
  await click('.studio-options > summary');
  await click('.key-help');
  await waitFor('!!document.querySelector(".key-guide[open]")');
  await shot('00-keyboard');
  await pressEscape();
  await clearField(directorInput);
  await click('.idea-buttons button[aria-label="Guide me"]');
  check('Guide me fills a draft without sending',await evalJs('document.querySelector(".director-box textarea").value.includes("one question")') &&
    readAgentLog().filter(e=>e.method==='session/prompt').length===before);
  await clearField(directorInput);
  await studioKey('k','KeyK',75,2);
  await waitFor('document.activeElement.matches(".find-dialog [role=combobox]")',{label:'Ctrl+K search'});
  await clickText('.find-scope button','Pages');
  await typeInto('.find-dialog input','game map');
  await waitFor('document.querySelector("#find-results [aria-selected=true]")?.textContent.includes("Game map")');
  await shot('00-quick-find');
  await pressEnter();
  await waitFor('!!document.querySelector(".game-empty")',{label:'keyboard navigation to Game map'});
  check('Quick Find opens the group containing the selected page',
    await evalJs('!!document.querySelector(".studio-pages details[open] [data-page=map][aria-current=page]")'));
  await click('.quick-find');
  await pressEscape();
  check('Escape leaves the selected workspace open',await evalJs('!document.querySelector(".find-dialog[open]") && !!document.querySelector(".game-empty")'));
  await click('[data-page=director]');
  await waitFor('!!document.querySelector(".director-intro")');
  try{
    await cdp.send('Emulation.setDeviceMetricsOverride',{width:960,height:600,deviceScaleFactor:1,mobile:false});
    await waitFor('window.innerWidth===960 && document.querySelector(".studio").dataset.sidebar==="rail"');
    const aligned=await evalJs('[".topbar",".director-tools",".director-bar",".director-foot",".game-details"].every(selector=>{const el=document.querySelector(selector);return el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().bottom<=innerHeight+1})');
    check('the minimum window keeps navigation, details and the composer on screen',aligned);
    await waitFor('document.querySelector(".director-intro").getAnimations().every(a=>a.playState==="finished")');
    await shot('00-compact');
    await autopilotPreview();
  }finally{
    await cdp.send('Emulation.clearDeviceMetricsOverride');
    await waitFor('document.querySelector(".studio").dataset.sidebar==="full"');
  }
}
async function newGame() {
  const turns = readAgentLog().filter(e => e.method === 'session/prompt').length;
  await click('.newprojbtn');
  await waitFor(`!!document.querySelector(".new-game-welcome") &&
    document.activeElement === document.querySelector(${q(directorInput)}) &&
    document.querySelector(${q(directorInput)})?.value === ""`, { label: 'new game design conversation' });
  check('New game starts with a focused, blank Director chat and no project form', await evalJs(`
    document.querySelector(".nav-selected")?.dataset.page === "director" &&
    document.querySelector(${q(gameTitle)})?.value === "" &&
    !document.querySelector(".modal, .brief-interview, .projcard.active, .dir-you, .build-card")`));
  check('opening a design chat does not send a provider request',
    readAgentLog().filter(e => e.method === 'session/prompt').length === turns);
}

async function directorDictation() {
  const mic = '.director-box [aria-label="Dictate message"]';
  const cancel = '.director-box [aria-label="Cancel dictation"]';
  const finish = '.director-box [aria-label="Stop dictation"]';
  const input = `document.querySelector(${q(directorInput)})`;
  const send = 'document.querySelector(".send-director")';
  const promptCount = () => readAgentLog().filter(e => e.method === 'session/prompt').length;
  const before = promptCount();
  // Tauri freezes the core module. Replace it only for this test, forwarding
  // unrelated calls. Keep each result pending so even a cancelled turn can
  // deliver a late transcript. Never click the mic without checking the stub.
  const installed = 'window.__dictationTest && window.__TAURI__.core.invoke === window.__dictationTest.invoke';
  await evalJs(`(() => {
    const core = window.__TAURI__.core;
    const requests = [], cancellations = [], finishes = [];
    function invoke(cmd, args, options) {
      if (cmd === 'start_dictation') return new Promise((resolve, reject) => {
        requests.push({ id: args?.requestId, resolve, reject });
      });
      if (cmd === 'cancel_dictation') {
        cancellations.push(args?.requestId);
        return Promise.resolve();
      }
      if (cmd === 'finish_dictation') {
        finishes.push(args?.requestId);
        return Promise.resolve();
      }
      return core.invoke(cmd, args, options);
    }
    window.__dictationTest = { core, invoke, requests, cancellations, finishes };
    window.__TAURI__.core = { ...core, invoke };
  })()`);
  const micClick = async selector => {
    if (!await evalJs(installed)) throw new Error('Refusing to use the microphone without a verified dictation stub');
    await click(selector);
  };
  const start = async index => {
    await micClick(mic);
    await waitFor(`!!document.querySelector(${q(cancel)}) && window.__dictationTest.requests.length === ${index + 1}`,
      { label: 'pending simulated dictation ' + (index + 1) });
  };
  const cancelled = async index => {
    await waitFor(`!!document.querySelector(${q(mic)}) && window.__dictationTest.cancellations.length === ${index + 1}`,
      { label: 'cancelled simulated dictation ' + (index + 1) });
    return evalJs(`window.__dictationTest.cancellations[${index}] === window.__dictationTest.requests[${index}].id`);
  };
  // Let React apply any draft edits and restore the caret before typing again.
  const transcript = (index, text) => evalJs(`new Promise(done => {
    window.__dictationTest.requests[${index}].resolve(${q(text)});
    requestAnimationFrame(() => requestAnimationFrame(() => done(true)));
  })`);
  try {
    check('dictation uses the simulated bridge', await evalJs(installed));
    await typeInto(directorInput, 'Explore');
    await waitFor(`${send}?.disabled === false`, { label: 'manual Send available before recording' });
    await start(0);
    await evalJs(`${input}.focus()`);
    await pressEnter();
    check('recording blocks Send and Enter without losing the draft', await evalJs(
      `${send}?.disabled && ${input}.value === "Explore" && !document.querySelector(".dir-you")`));
    await micClick(cancel);
    check('the mic button cancels the pending request', await cancelled(0));
    await start(1);
    await transcript(0, 'obsolete words');
    check('a late transcript cannot overwrite a newer recording', await evalJs(
      `${input}.value === "Explore" && !!document.querySelector(${q(cancel)})`));
    await pressEscape();
    check('Escape cancels the current request', await cancelled(1));
    await transcript(1, 'obsolete words');
    check('a late transcript after Escape leaves the draft intact', await evalJs(`${input}.value === "Explore"`));

    await start(2);
    await evalJs('window.__dictationTest.requests[2].reject("Microphone access denied.")');
    await waitFor(`!!document.querySelector(${q(mic)}) && document.querySelector(".voice-status")?.textContent.includes("Microphone access denied")`,
      { label: 'visible dictation error and retry button' });
    check('recognition errors leave the draft editable', await evalJs(`${input}.value === "Explore" && !${input}.disabled`));

    await start(3);
    await evalJs("window.__TAURI__.event.emit('dictation-ready', window.__dictationTest.requests[0].id)");
    check('a stale microphone event cannot mark a new recording ready',
      await evalJs("!!document.querySelector('.voice-status[data-ready=false]')"));
    await evalJs("window.__TAURI__.event.emit('dictation-ready', window.__dictationTest.requests[3].id)");
    await waitFor("!!document.querySelector('.voice-status[data-ready=true]')", { label: 'ready microphone indicator' });
    await evalJs("window.__TAURI__.event.emit('dictation-preview', [window.__dictationTest.requests[3].id, 'Misty'])");
    await waitFor("document.querySelector('.voice-preview')?.textContent === 'Misty'", { label: 'live microphone preview' });
    await evalJs("window.__TAURI__.event.emit('dictation-preview', [window.__dictationTest.requests[0].id, 'obsolete words'])");
    check('preview is separate from the draft and rejects stale text',await evalJs(
      `document.querySelector('.voice-preview')?.textContent === 'Misty' && ${input}.value === 'Explore'`));
    const focusEnd = `((el) => { el.focus(); el.setSelectionRange(el.value.length, el.value.length); })(${input})`;
    await evalJs(focusEnd);
    await cdp.send('Input.insertText', { text: '[old]islands' });
    await waitFor(`${input}.value === "Explore[old]islands"`, { label: 'typing during dictation' });
    await evalJs(`${input}.setSelectionRange("Explore".length, "Explore[old]".length)`);
    await shot('01b-director-dictation');
    await micClick(finish);
    check('Stop requests final text once and keeps Send disabled',await evalJs(
      `window.__dictationTest.finishes.length === 1 && window.__dictationTest.finishes[0] === window.__dictationTest.requests[3].id && ${send}?.disabled`));
    await transcript(3, 'Misty');
    await waitFor(`!!document.querySelector(${q(mic)}) && ${send}?.disabled === false`, { label: 'manual Send available after dictation' });
    check('dictation replaces the live selection with spaced words and preserves new typing',
      await evalJs(`${input}.value === "Explore Misty islands"`));
    await evalJs(focusEnd);
    await cdp.send('Input.insertText', { text: '!' });
    check('the transcript stays editable and requires manual Send', await evalJs(
      `${input}.value === "Explore Misty islands!" && !document.querySelector(".dir-you, .dir-director, .build-card")`) && promptCount() === before);
    check('every recording has a distinct request ID', await evalJs(`(() => {
      const ids = window.__dictationTest.requests.map(r => r.id);
      return ids.every(Boolean) && new Set(ids).size === 4;
    })()`));
    await clearField(directorInput);
    await waitFor(`${input}.value === "" && ${send}.disabled`, { label: 'clean new game draft' });
  } finally {
    await evalJs('window.__TAURI__.core = window.__dictationTest.core; delete window.__dictationTest');
  }
}

async function openProjectFolder() {
  await click('.save-game-project');
  await waitFor('document.activeElement?.getAttribute("data-field") === "folder" && !!document.querySelector(".modal")',
    { label: 'project folder dialog' });
}

async function discussIdea(idea, answer, details, decision) {
  const original = readFileSync(agentConfig, 'utf8');
  try {
    const reply = details ? answer + '\n<<<DETAILS>>>' + JSON.stringify(details) : answer;
    writeFileSync(agentConfig, JSON.stringify({ ...JSON.parse(original), reply,turnReplies:decision?[decision]:[] }));
    await typeInto(directorInput, idea);
    await pressEnter();
    await waitFor(`!!document.querySelector(".brief-interview, .build-card") ||
      (Array.from(document.querySelectorAll(".dir-director")).at(-1)?.textContent.includes(${q(answer)}) &&
      document.querySelector(${q(directorInput)})?.disabled === false)`, { label: 'Director reply to ' + idea });
    check('the Director discusses the idea without starting an interview or build',
      await evalJs('!document.querySelector(".brief-interview, .build-card")'), idea);
  } finally {
    writeFileSync(agentConfig, original);
  }
}

async function designSecondGame() {
  await newGame();
  const idea = 'I want to make a cozy game about a lighthouse';
  const answer = 'What should the light reveal each night?';
  const next = 'The beam reveals a hidden path through the mist.';
  const from = readAgentLog().length;
  await discussIdea(idea, answer);
  const messages = readAgentLog().slice(from).filter(e => e.method === 'session/prompt');
  const brief = messages[0]?.params.prompt[0].text || '';
  check('an unnamed idea reaches the Director without previous project context or build work',
    messages.length === 1 && brief.includes(idea) && !/Harbor Rush|Harness Project|What about multiplayer/.test(brief) &&
    await evalJs('!document.querySelector(".modal, .brief-interview, .build-card") && document.querySelectorAll(".projcard").length === 1'));
  await typeInto(gameTitle, 'Second Project');
  await typeInto(directorInput, next);
  await shot('05d-design-chat');

  const restored = `document.querySelector(${q(gameTitle)})?.value === "Second Project" &&
    document.querySelector(${q(directorInput)})?.value === ${q(next)} &&
    document.querySelector(".director-log")?.textContent.includes(${q(idea)}) &&
    document.querySelector(".director-log")?.textContent.includes(${q(answer)})`;
  await newGame();
  await waitFor('!!document.querySelector(".idea-draft")', { label: 'earlier design chat in sidebar' });
  check('a second idea keeps the first design and the original project accessible',
    (await textOf('.idea-draft')).includes('Second Project') && await textOf('.projcard .projname') === 'Harness Project');
  await click('.idea-draft');
  await waitFor(restored, { label: 'design chat, working title and unsent draft restored' });
  await openProjectFolder();
  await pressEscape();
  await waitFor('!document.querySelector(".modal")', { label: 'dialog closed by Escape' });
  check('Escape closes the dialog and keeps the design conversation', await evalJs(restored));
  await openProjectFolder();
  check('an existing working title is offered when choosing a folder',
    await evalJs('document.querySelector(\'.modal [data-field="name"]\').value') === 'Second Project');
  return restored;
}

async function gamePieces(designRestored) {
  // Work in Second Project, which already has a Director conversation, an
  // unsent Director draft and an unrelated unsent Direct chat message.
  const original = readFileSync(agentConfig, 'utf8');
  const from = readAgentLog().length;
  const events = method => readAgentLog().slice(from).filter(e => e.method === method);
  const prompts = () => events('session/prompt').map(e => e.params.prompt[0].text);
  const files = () => JSON.stringify(readdirSync(projectDir2, {recursive: true}).sort());
  const before = files();
  const shader = 'Ion veil';
  const post = 'Dusk glow';
  const shadeQuestion = 'Can the outer rim pulse twice?';
  const shadeReply = 'Offset the second pulse by a quarter second.';
  const postQuestion = 'How do I keep detail in the clouds?';
  const postReply = 'Use softer highlights for the cloud layer.';
  const followUp = 'Suggest a lower exposure for that scene.';
  const proposal = 'Try a quarter stop below neutral.';
  const directorOnly = /game about a lighthouse|hidden path through the mist|lighthouse keeper/;
  const value = selector => 'document.querySelector(' + q(selector) + ')?.value';
  const selected = (kind, name) => waitFor('!!document.querySelector(' + q('.piece-workspace[data-kind="' + kind + '"]') +
    ') && ' + value('.piece-title') + ' === ' + q(name), {label: name + ' selected in Game pieces'});
  const scriptChat = (...turnReplies) => {
    writeFileSync(agentConfig, JSON.stringify({
      ...JSON.parse(original), turnReplies, teamReplies: {'Post-processing': 'Checked highlights in the arrival scene.'},
    }));
  };
  const discuss = async (question, reply) => {
    await typeInto('.piece-chat-input', question);
    await click('.piece-chat-send');
    await waitFor('document.querySelector(".piece-log")?.textContent.includes(' + q(reply) +
      ') && !document.querySelector(".piece-chat-input").disabled', {label: 'answer to ' + question});
  };

  try {
    await click('[data-page="shader"]');
    await waitFor('!!document.querySelector(".shpvstage[data-ready]")', {label: 'Shader lab reopened'});
    await click('.tplbtn[data-id="dissolve"]');
    await waitFor('!!document.querySelector(\'.shpv[data-template="dissolve"][data-compiled="0"]\')',
      {label: 'unfinished shader draft restored after leaving the lab'});
    check('the broken draft survives navigation and cannot be saved as a piece or exported',
      (await textOf('.shpvedit .cm-content')).includes('oops') &&
      await evalJs('!!document.querySelector(".save-shader-piece:disabled") && !!document.querySelector(".shpvfoot .btn:disabled")'));
    const compiled = id => '!!document.querySelector(' + q('.shpv[data-compiled="1"][data-template="' + id + '"]') + ')';
    for (const id of ['liquid', 'pulse', 'shield', 'plasma']) {
      await click('.tplbtn[data-id="' + id + '"]');
      await waitFor(compiled(id), {label: id + ' template compiles'});
    }
    await clearAndType('input[aria-label="Shader name"]', shader);
    await shot('14a-shader-plasma');
    await click('.save-shader-piece');
    await selected('shader', shader);
    check('saving a shader as a piece does not start a task or save new game files', !prompts().length && files() === before);
    scriptChat(shadeReply);
    await discuss(shadeQuestion, shadeReply);
    const chats = prompts();
    check('the shader has a dedicated discussion with its source and no Director history',
      chats.length === 1 && chats[0].startsWith('Studio piece discussion') && chats[0].includes(shader) &&
      chats[0].includes(shadeQuestion) && chats[0].includes('gl_FragColor') && !directorOnly.test(chats[0]));
    await click('.piece-edit');
    await waitFor(compiled('plasma') + ' && ' + value('input[aria-label="Shader name"]') + ' === ' + q(shader),
      {label: 'reopened named plasma shader'});

    await click('[data-page="post"]');
    const preview = '.post-preview canvas[data-ready="1"]';
    const rendered = look => '!!document.querySelector(' + q(preview + '[data-look="' + look + '"]') + ')';
    await waitFor(rendered('neon'), {label: 'Post-processing preview', timeout: 30000});
    const neon = await pixels(preview);
    await click('.post-look[data-look="amber"]');
    await waitFor(rendered('amber'), {label: 'Amber hour preset rendered'});
    const amber = await pixels(preview);
    check('the post-processing preset changes the preview pixels',
      neon.colours > 12 && amber.colours > 12 && amber.warmth > neon.warmth + 1, JSON.stringify({neon, amber}));
    const exposure = '.post-controls input[aria-label="Exposure"]';
    await evalJs('document.querySelector(' + q(exposure) + ').focus()');
    for (const type of ['keyDown','keyUp']) await cdp.send('Input.dispatchKeyEvent', {
      type, key:'ArrowRight', code:'ArrowRight', windowsVirtualKeyCode:39, nativeVirtualKeyCode:39,
    });
    await waitFor('Number(' + value(exposure) + ') === 0.4 && !!document.querySelector(' + q(preview + '[data-exposure="0.4"]') + ')',
      {label: 'custom exposure reaches the live preview'});
    await clearAndType('.post-name', post);
    await shot('14b-post-studio');
    await click('.post-compare');
    await waitFor('!!document.querySelector(".post-divider")', {label: 'before and after comparison'});
    await shot('14c-post-compare');
    // Load a local screenshot from this run. Save the look, leaving the
    // screenshot and filename out of the piece and its agent requests.
    const screenshot = '14a-shader-plasma.png';
    const {root} = await cdp.send('DOM.getDocument');
    const {nodeId} = await cdp.send('DOM.querySelector', {nodeId:root.nodeId,selector:'.post-tools input[type=file]'});
    await cdp.send('DOM.setFileInputFiles', {nodeId,files:[join(artifacts, screenshot)]});
    await waitFor('document.querySelector(".post-tools").textContent.includes(' + q(screenshot) + ') && ' +
      rendered('amber') + ' && !!document.querySelector(".post-divider")', {label: 'grade on a local screenshot'});
    check('the adjusted exposure also works on local images', (await pixels(preview)).colours > 12 &&
      await evalJs('document.querySelector(' + q(preview) + ').dataset.exposure === "0.4"'));
    await click('.post-save');
    await selected('post', post);
    check('the second piece opens with its own empty history', !(await textOf('.piece-log') || '').includes(shadeReply));
    scriptChat(postReply, proposal + '\n<<<CHANGES>>>{"exposure":-0.25}');
    await discuss(postQuestion, postReply);
    const second = prompts();
    const folders = events('session/new').map(e => e.params.cwd);
    check('a separate session discusses only the post-processing piece',
      second.length === 2 && new Set(folders).size === 2 && folders.every(dir => dir.startsWith(join(dataDir, 'pieces'))) &&
      second[1].startsWith('Studio piece discussion') &&
      second[1].includes(post) && second[1].includes(postQuestion) && !directorOnly.test(second[1]) &&
      [shader, shadeQuestion, shadeReply].every(s => !second[1].includes(s)));
    await discuss(followUp, proposal);
    const denied = readAgentLog().slice(from).filter(e => e.kind === 'host-response' && e.body?.result?.outcome?.optionId === 'reject_once');
    check('a follow-up reuses the piece session, rejects file access and leaves the saved version unchanged',
      events('session/new').length === 2 && denied.length === 3 && prompts().at(-1).includes(followUp) &&
      await evalJs('!!document.querySelector(\'.piece-workspace[data-version="1"] .piece-try\')'));
    await shot('14d-game-pieces');
    await click('.piece-edit');
    await waitFor(rendered('amber') + ' && Number(' + value(exposure) + ') === 0.4 && ' + value('.post-name') + ' === ' + q(post),
      {label: 'saved grade, exposure and name restored'});
    await click('[data-page="pieces"]');
    await waitFor('!!document.querySelector(\'.piece-row[data-kind="shader"]\')', {label: 'saved shader in library'});
    await click('.piece-row[data-kind="shader"]');
    await selected('shader', shader);
    const log = await textOf('.piece-log');
    check('reopening a saved shader restores only its own chat', log?.includes(shadeReply) && !log.includes(postReply));
    await click('.piece-row[data-kind="post"]');
    await selected('post', post);
    await click('.piece-try');
    await waitFor(rendered('amber') + ' && Number(' + value(exposure) + ') === -0.25', {label: 'preview proposed exposure'});
    await click('.post-save');
    await waitFor('!!document.querySelector(\'.piece-workspace[data-kind="post"][data-version="2"]\')', {label: 'new saved look version'});

    const placement = 'Apply only to the camera in the arrival scene.';
    await click('.piece-implement');
    await waitFor('!!document.querySelector(".piece-confirm[open] .piece-placement")', {label: 'review piece placement'});
    check('the implementation needs a placement', await evalJs('document.querySelector(".piece-submit").disabled'));
    await clearAndType('.piece-placement', placement);
    await typeInto('.piece-confirm[open] input', 'src/effects');
    check('editing, discussing and reviewing pieces does not dispatch work or add project files',
      prompts().length === 3 && files() === before && await evalJs('!document.querySelector(".piece-task")'));
    await click('.piece-submit');
    await waitFor('!!document.querySelector(\'.piece-task[data-status="review"]\')', {label: 'standalone post-processing task'});
    const requests = prompts();
    const task = requests.at(-1);
    // Native engines can append host guidance after the serialized piece.
    const settings = task.split('Piece data\n').at(-1);
    const data = JSON.parse(settings.slice(0, settings.lastIndexOf('}') + 1));
    check('the local image stays out of piece discussions and the implementation task',
      requests.every(text => !text.includes(screenshot) && !text.includes('data:image/')) &&
      events('session/prompt').every(e => e.params.prompt.length === 1 && e.params.prompt[0].type === 'text'));
    check('implementation sends exactly one scoped Post-processing task with the saved settings and placement',
      requests.length === 4 && task.startsWith('Role - Post-processing ') && task.includes('Implement one Studio piece') &&
      task.includes(placement) && task.includes('src/effects') && !task.includes(postQuestion) && !task.includes(followUp) &&
      data.format === 'ultra-post-processing' && data.name === post && data.preset === 'amber' && data.effects.grade.exposure === -0.25 &&
      !task.includes(shader) && !directorOnly.test(task));
    await shot('14e-piece-task');
    await clickText('.piece-use .deck-btn', 'Export JSON to project');
    await waitFor('document.querySelector(".piece-notice")?.textContent.includes("Exported")', {label: 'version exported'});
    const relative = (await textOf('.piece-notice')).slice('Exported '.length);
    check('the exported version matches the exact settings sent to the specialist',
      /^Art\/StudioPieces\/[\w-]+-v2\.json$/.test(relative) &&
      JSON.stringify(JSON.parse(readFileSync(join(projectDir2, relative), 'utf8'))) === JSON.stringify(data) &&
      prompts().length === requests.length);
    await clickText('.piece-library .launch','New piece');
    await waitFor('!!document.querySelector(".piece-types")',{label:'choose a standalone feature'});
    await shot('14f-new-piece');
    await click('.piece-types [data-kind="effect"]');
    await selected('effect','');
    await typeInto('.piece-title','Landing sparks');
    const brief='.piece-inspector textarea';
    await typeInto(brief,'Spawn a brief blue burst on landing.');
    await clickText('.piece-inspector .deck-btn','Save version');
    await clearAndType(brief,'Try a ring of embers.');
    await clickText('.piece-inspector .deck-btn','Save version');
    await click('.piece-history summary');
    await clickText('.piece-history .piece-link','Restore');
    await waitFor(value(brief)+' === "Spawn a brief blue burst on landing."',{label:'restored first brief'});
    check('an independent effect keeps both experiments when restoring the original brief',
      await evalJs('!!document.querySelector(\'.piece-workspace[data-kind="effect"][data-version="3"]\')') &&
      !await evalJs('!!document.querySelector(".piece-task")') && prompts().length === requests.length);
    await click('[data-page="director"]');
    await waitFor(designRestored, {label: 'unchanged Director transcript and draft'});
    check('implementing a piece leaves the Director conversation untouched',
      !(await textOf('.director-log')).includes(post) && !await evalJs('!!document.querySelector(".brief-interview, .build-card")'));
  } finally {
    writeFileSync(agentConfig, original);
  }
}

async function pivotGameIdea() {
  await newGame();
  await openProjectFolder();
  mkdirSync(demoDir, { recursive: true });
  await typeInto('.modal [data-field="folder"]', demoDir);
  check('the project name can be left blank', await evalJs('document.querySelector(\'.modal [data-field="name"]\').value === ""'));
  await clickText('.modalactions .btn', 'Create project');
  await waitFor(`!document.querySelector(".modal") && document.querySelector(".projcard.active .projname")?.textContent === "Untitled demo" &&
    document.querySelector(${q(directorInput)})?.disabled === false`, { label: 'empty project named after its folder' });

  const opening = 'I want to make a new, visually impressive game in unreal engine 5.9 with beautiful animations and action, help me come up with ideas';
  const pivot = 'Actually I know what I want, I want a wave survival game with glowing swords. Real simple demo but I want beautiful characters. Build destructible environments and add force powers. Also let me control the glow.';
  const question = 'I’d make the first wave react to the glow. When you switch it off, do enemies hesitate or rush you?';
  const from = readAgentLog().length;
  await discussIdea(opening, 'One idea is GRAVEN, where a stone guardian wakes to defend a ruined city.', undefined,
    {tool:'engine',engine:'Unreal',text:'One idea is GRAVEN, where a stone guardian wakes to defend a ruined city.'});
  check('a suggested concept does not become the game title', await evalJs(`document.querySelector(${q(gameTitle)})?.value === ""`));

  // The fake provider reads one reply per process. Reconnect in the same chat
  // to give the new idea a different answer and check what context is restored.
  const disconnect = '[aria-label="Disconnect Director"]';
  await click(disconnect);
  await waitFor(`!document.querySelector(${q(disconnect)}) && document.querySelector(${q(directorInput)})?.disabled === false`,
    { label: 'Director disconnected between ideas' });
  await discussIdea(pivot, question,{loop:'Survive waves of enemies in a destructible arena.'});
  const prompts = readAgentLog().slice(from).filter(e => e.method === 'session/prompt').map(e => e.params.prompt[0].text);
  check('changing direction sends exactly two discussion prompts, including the embedded build sentence',
    prompts.length === 2 && [opening, pivot].every((idea, i) =>
      prompts[i].includes('design conversation') && prompts[i].includes('Developer message\n' + idea)));
  check('the discarded concept is absent from the next Director prompt', !prompts[1].includes('GRAVEN'));
  check('the chosen engine survives the change of direction',prompts[1].includes('Engine — Unreal'));
  check('the original suggestion stays in chat and the Director follows up on the new idea without adopting a title',
    await evalJs(`document.querySelectorAll(".dir-director").length === 2 &&
      document.querySelector(".dir-director")?.textContent.includes("GRAVEN") &&
      document.querySelectorAll(".dir-director")[1].innerText.includes(${q(question)}) &&
      document.querySelector(${q(gameTitle)})?.value === ""`));
  await shot('15-design-pivot');
  await typeInto(directorInput,'Build it');
  check('free-form input uses the Director without a keyword-based mode selector',
    (await textOf('.send-director')).trim()==='Send' && !await evalJs('!!document.querySelector(".director-foot [title*=\\\"conversation\\\"]")'));
}

async function browseMotionLibrary() {
  const from = readAgentLog().length;
  const noPrompts = () => !readAgentLog().slice(from).some(e => e.method === 'session/prompt');
  const search = '.motion-library[open] input[type="search"]';
  const sprint = '.motion-clip[data-pack="quaternius-ual1"][data-clip="Sprint_Loop"]';
  const dialogReady = `document.activeElement === document.querySelector(${q(search)}) &&
    document.querySelector(".motion-library[open]")?.getAnimations().every(a => a.playState === "finished")`;
  // Watch for both direct pack requests and WebView2 calls to the native downloader.
  let requests = 0;
  cdp.on('Network.requestWillBeSent', ({ request }) => {
    if (/\/(preview_motion|install_motion)\b|^https?:.*\.glb(?:$|\?)/i.test(request.url)) requests++;
  });
  await cdp.send('Network.enable');
  await clearAndType(directorInput, 'Find free running animations');
  await pressEnter();
  await waitFor('!!document.querySelector(".motion-results-button")', { label: 'Director animation results' });
  await click('.motion-results-button');
  await waitFor(dialogReady, { label: 'animation library opened by Director' });
  check('the Director opens the library with matching running clips',
    await evalJs(`!!document.querySelector(${q(search)}).value && !!document.querySelector(${q(sprint)})`));
  await pressEscape();
  await waitFor('!document.querySelector(".motion-library[open]")', { label: 'animation library dismissed' });

  await click('[data-page="rig"]');
  await waitFor('!!document.querySelector(".open-motion-library")', { label: 'animation library on the Rig tab' });
  await click('.open-motion-library');
  await waitFor(dialogReady, { label: 'animation browser ready' });
  const total = await evalJs('document.querySelectorAll(".motion-clip").length');
  await typeInto(search, 'run');
  await waitFor(`document.querySelectorAll(".motion-clip").length < ${total} && !!document.querySelector(${q(sprint)})`,
    { label: 'run matches Sprint_Loop' });
  await click(sprint);
  check('the Rig browser lists three packs and shows the sprint clip with its CC0 license',
    (await textOf('.motion-heading')).includes('3 packs') && (await textOf('.motion-selection code')).includes('Sprint_Loop') &&
    await textOf('.motion-pack span') === 'CC0 1.0' && (await textOf('.motion-pack')).includes('Quaternius'));
  await shot('16-motion-library');
  await cdp.send('Network.disable');
  check('searching animations leaves the project untouched with no pack request or agent turn',
    requests === 0 && noPrompts() && !existsSync(join(demoDir, 'Art/MotionSources')) &&
    await evalJs('!!document.querySelector(".motion-preview-btn:enabled") && !document.querySelector(".motion-stage canvas")'));
  if (process.env.UGDS_LIVE_MOTION !== '1') {
    await pressEscape();
    return;
  }

  // Opt in to loading the pinned GLB and exercising the real animation mixer.
  const ready = clip => '!!document.querySelector(' + q('.motion-stage .model-view[data-ready="1"][data-clip="' + clip + '"] canvas') + ')';
  await click('.motion-preview-btn');
  await waitFor(`${ready('Sprint_Loop')} || !!document.querySelector(".motion-error")`,
    { label: 'live sprint preview', timeout: 75000 });
  check('the selected sprint renders on its source rig', await evalJs(ready('Sprint_Loop')), await textOf('.motion-error'));
  const clock = 'parseFloat(document.querySelector(".motion-stage output").value)';
  const time = await evalJs(clock);
  await waitFor(`Number.isFinite(${clock}) && ${clock} !== ${time}`, { label: 'animation clock advancing' });
  await clickText('.motion-stage .deck-btn', 'Pause');
  await waitFor('Array.from(document.querySelectorAll(".motion-stage button")).some(b => b.textContent === "Play")',
    { label: 'preview paused' });
  check('preview plays before adding any project files', Number.isFinite(time) && !existsSync(join(demoDir, 'Art/MotionSources')));
  // Wait for a render after pausing or resizing the stage for the saved path.
  const pausedShot = async name => {
    await evalJs('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))');
    await shot(name);
  };
  await pausedShot('16a-motion-preview');
  await clearAndType(search, 'walk');
  await click('.motion-clip[data-pack="quaternius-ual1"][data-clip="Walk_Loop"]');
  await waitFor(ready('Walk_Loop'), { label: 'walk clip on the same preview rig' });
  await click('.motion-add');
  await waitFor('!!document.querySelector(".motion-saved, .motion-error")', { label: 'motion pack saved' });
  const catalog = JSON.parse(readFileSync(join(repo, 'ui/src/motion-packs.json'), 'utf8'));
  const pack = catalog.find(p => p.id === 'quaternius-ual1');
  const stem = 'Art/MotionSources/' + pack.id + '-' + pack.sha256.slice(0, 12);
  const path = stem + '.glb';
  check('the added motion pack has the verified project path', await textOf('.motion-saved code') === path, await textOf('.motion-error'));
  const glb = readFileSync(join(demoDir, path));
  const credits = JSON.parse(readFileSync(join(demoDir, stem + '.json'), 'utf8'));
  check('the animation file and saved credits agree with the catalog',
    glb.length === pack.bytes && createHash('sha256').update(glb).digest('hex') === pack.sha256 &&
    ['id', 'author', 'license', 'licenseUrl', 'source', 'sha256'].every(k => credits[k] === pack[k]) &&
    credits.clips.some(c => c.name === 'Walk_Loop'));
  await pausedShot('16b-motion-saved');
  await click('.motion-draft');
  await waitFor('!!document.querySelector(".director-asset-draft") && !document.querySelector(".motion-library[open]")',
    { label: 'retarget request in Director' });
  await clickText('.director-asset-draft .deck-btn', 'Edit draft');
  const draft = await evalJs(`document.querySelector(${q(directorInput)}).value`);
  check('the Director offers an unsent retarget request for the selected walk clip',
    draft.startsWith('Add this asset to the current game.\nRecipe · motion-clip\nProject · ' + path) && draft.includes('Walk_Loop') && noPrompts() &&
    await evalJs('!document.querySelector(".build-card, .brief-interview")'));
  await clearAndType(directorInput, 'Download free sprint animations');
  await pressEnter();
  await waitFor('document.querySelector(".director-log")?.textContent.includes("Verified the existing pack")',
    { label: 'Director reuses an existing pack' });
  check('a direct animation download verifies the saved pack without starting a build or agent turn',
    (await textOf('.director-log')).includes(path) && noPrompts() &&
    await evalJs('!document.querySelector(".build-card, .brief-interview")'));
  const kay = catalog.find(p => p.id === 'kaykit-adventurers');
  const dodge = 'Art/MotionSources/' + kay.id + '-' + kay.sha256.slice(0,12) + '.glb';
  await clearAndType(directorInput, 'Download free dodge animations');
  await pressEnter();
  await waitFor('document.querySelector(".director-log")?.textContent.includes(' + q(dodge) + ')',
    { label: 'Director downloads a new matching pack', timeout: 75000 });
  check('the Director downloads KayKit for dodge clips and leaves the first pack intact',
    createHash('sha256').update(readFileSync(join(demoDir, dodge))).digest('hex') === kay.sha256 &&
    glb.equals(readFileSync(join(demoDir, path))) && noPrompts());
  await click('.motion-results-button', 2);
  await waitFor(dialogReady, { label: 'library reopens with saved pack' });
  await waitFor('document.querySelector(".motion-add")?.textContent.includes("Use saved pack")',
    { label: 'saved clip source in the project index' });
  await click('.motion-add');
  await waitFor('!!document.querySelector(".motion-saved")', { label: 'saved motion ready for retargeting' });
  check('the library reuses the Director download', await textOf('.motion-saved code') === dodge && noPrompts());
  await pressEscape();
}

async function recoverDirectorAction() {
  // The first response ends one character short of valid JSON. Only a
  // corrected action on a fresh turn should be allowed to change the page.
  const from = readAgentLog().length;
  const before = await evalJs('document.querySelectorAll(".dir-you, .dir-director").length');
  const request = 'Open Post-processing.';
  await typeInto(directorInput, request);
  await pressEnter();
  await waitFor('!!document.querySelector(".post-studio, .director-compose [role=alert]")',
    { label: 'automatic recovery from an incomplete Studio action' });
  const traffic = readAgentLog().slice(from);
  const prompts = traffic.filter(e => e.method === 'session/prompt').map(e => e.params.prompt[0].text);
  const [initial, repair] = prompts.map(p => JSON.parse(p.match(/Tool context (\{"turn":"[^"]+","plan":\d+\})/)?.[1] || 'null'));
  check('the Director repairs a malformed action once in the same session with fresh context',
    prompts.length === 2 && prompts[0].includes(request) && prompts[1].includes('Repair the previous Studio response') &&
    initial && repair && initial.turn !== repair.turn && initial.plan === repair.plan &&
    !traffic.some(e => e.method === 'session/new'));
  check('the repaired action opens Post-processing without a manual retry',
    await evalJs('!!document.querySelector(".post-studio") && document.querySelector(".nav-selected")?.dataset.page === "post"'));
  await click('[data-page="director"]');
  await waitFor(`document.querySelector(${q(directorInput)})?.disabled === false`, { label: 'Director available after repair' });
  check('one clean exchange remains in chat with no action error or build', await evalJs(`(() => {
    const lines = Array.from(document.querySelectorAll(".dir-you, .dir-director")).slice(${before});
    return lines.length === 2 && lines[0].matches(".dir-you") && lines[0].textContent.includes(${q(request)}) &&
      lines[1].matches(".dir-director") && lines[1].textContent.includes("Opened Post-processing") &&
      !lines[1].textContent.includes("<<<STUDIO>>>") && !document.querySelector(".director-error, .build-card, .director-choice") &&
      document.querySelector(${q(directorInput)}).value === "";
  })()`));
}

async function reviseLiveBuild() {
  // An Animator returns while an independent Sound designer stays at a
  // permission prompt. Gameplay can start as soon as motion.ts is available.
  // Use the fake provider only. Every retry must go through the native host.
  const plan = { slice:{
    moment:'Hear a soft landing after a long jump.',
    beats:[
      {trigger:'At heel strike',response:'Plant the foot and play one chime.',check:'One cue at contact.'},
      {trigger:'On a miss',response:'Keep the foot free.',check:'No chime in the air.'}
    ],
    playtest:'Jump across the gap, miss, then retry.'
  }, tasks: [
    { role: 'animation', scope: 'motion.ts', goal: 'Tune the runtime walk cycle.' },
    { role: 'audio', scope: 'audio.ts', goal: 'Add the arrival cue.' },
    { role: 'code', scope: 'steps.ts', goal: 'Drive footsteps from the walk cycle.', dependsOn: [1] },
  ] };
  const original = readFileSync(agentConfig, 'utf8');
  const script = 'export const stepDuration = 0.45;';
  writeFileSync(join(projectDir, 'motion.ts'), 'export const stepDuration = 0.35;');
  writeFileSync(agentConfig, JSON.stringify({
    ...JSON.parse(original), permissionRoles: ['Director', 'Animator'], teamReplies: { Director: JSON.stringify(plan), Animator: 'The walk cycle uses motion.ts.' },
  }));
  const from = readAgentLog().length;
  const turns = () => readAgentLog().slice(from).filter(e => e.method === 'session/prompt').map(e => e.params.prompt[0].text);
  const prompts = () => turns().filter(text=>text.startsWith('Role - '));
  const direct = async text => {
    await waitFor('!document.querySelector(".director-box textarea").disabled');
    await typeInto('.director-box textarea', text);
    await pressEnter();
  };
  const step = slot => '.build-step[data-slot="' + slot + '"]';
  const state = (slot, label) => '!!document.querySelector(' + q(step(slot) + ' em[data-state="' + label + '"]') + ')';
  const task = slot => 'document.querySelector(' + q(step(slot) + ' .step-info') + ')?.textContent.match(/Task #(\\d+)/)?.[1]';
  const pending = slot => state(slot, 'Approval needed');
  const edit = async (slot, feedback) => {
    const button = step(slot) + ' .edit-step';
    await waitFor('document.querySelector(' + q(button) + ')?.disabled === false');
    await click(button);
    await waitFor('!!document.querySelector(".step-feedback textarea")');
    await clearAndType('.step-feedback textarea', feedback);
    await waitFor('document.querySelector(".step-feedback textarea").value === ' + q(feedback));
    if (slot === 0) {
      await evalJs('document.querySelector(".step-feedback").scrollIntoView({block:"center",behavior:"instant"})');
      await shot('05c-edit-assignment');
    }
    await click('.step-feedback .apply-revision');
    await waitFor('!document.querySelector(".step-feedback")', { label: 'assignment edit accepted' });
  };
  await direct('Implement the movement controller and audio cues. Code only.');
  await waitFor('!!document.querySelector(".build-card .permcard")',{ label: 'new plan pending approval' });
  await direct('That arrival cue should be a soft chime instead.');
  await waitFor('document.querySelector(".director-messages").textContent.includes("Added to the plan in progress")');
  await direct('Also fix the animations');
  await waitFor('Array.from(document.querySelectorAll(".build-card")).some(card=>card.querySelector(".permcard")&&card.textContent.includes("Verify at quarter speed"))');
  await shot('05c-live-amendments');
  check('the Director saved two amendments before the plan returned',prompts().length===1);
  await clickText('.build-card .permcard .btn','Allow once');
  await waitFor(pending(0) + ' && ' + pending(1), { label: 'animation and audio started' });
  // Simulate the Animator writing the updated clip during this assignment.
  writeFileSync(join(projectDir, 'motion.ts'), script);
  await evalJs('Array.from(document.querySelectorAll(".build-permissions")).find(f=>f.textContent.includes("Animator needs permission")).querySelector(".permcard .btn").click()');
  await waitFor([state(0, 'Complete'), pending(1), pending(2)].join(' && '), { label: 'finished Animator, independent audio and dependent gameplay' });
  check('feedback during planning reaches the matching specialist before their first attempt',
    prompts().some(p=>p.startsWith('Role - Sound designer ') && p.includes('Use a soft chime.')) &&
    prompts().some(p=>p.startsWith('Role - Animator ') && p.includes('Verify at quarter speed')));
  check('animation, sound and gameplay share the same cue and contrasting miss',
    prompts().slice(1).every(p=>p.includes('No chime in the air.') && p.includes('One cue at contact.')));
  await click('.build-card .play-direction summary');
  check('the user can inspect the planned interaction and replay route',
    await evalJs('document.querySelector(".play-direction[open]")?.innerText.includes("Jump across the gap, miss, then retry.")'));
  await shot('05c-play-direction');
  await click('.build-card .play-direction summary');
  // New agents will now wait for permission, including the next Animator.
  writeFileSync(agentConfig, original);
  const audioId = await evalJs(task(1));
  check('the running plan has a completed animation and two active jobs', !!audioId && prompts().length === 4);

  await direct('The walk cycle looks weightless. Keep the feet planted.');
  await waitFor('!document.querySelector(".director-box textarea").disabled && document.querySelector(".director-box textarea").value === ""',
    { label: 'Director finished discussing the feedback' });
  check('discussion alone leaves the original assignments intact',prompts().length === 4 && await evalJs(state(0,'Complete')+' && '+pending(2)));
  check('the Director used a read-only inspection and got evidence in the same session',turns().some(s=>s.startsWith('Studio inspection result')&&s.includes('motion.ts')));
  await direct('I want a revision');
  await waitFor('document.querySelector(".director-choice button")?.textContent.includes("Animator")',{label:'revision proposal names the Animator'});
  await click('.director-choice .launch');
  await waitFor([pending(0), pending(1), state(2, 'Waiting')].join(' && '), { label: 'Animator restarted and dependent gameplay waiting' });
  const retry = await evalJs(task(0));
  const afterChat = prompts();
  check('Director sends the feedback to the Animator without restarting audio',
    !!retry && await evalJs(task(1)) === audioId && afterChat.length === 5 &&
    afterChat.at(-1).startsWith('Role - Animator ') && afterChat.at(-1).includes('Keep the feet planted.'));

  await edit(2, 'Use the heel strike for each step.');
  check('editing queued Gameplay saves feedback without launching it',
    (await textOf(step(2) + ' .step-revision'))?.includes('heel strike') && await evalJs(state(2, 'Waiting')) &&
    await evalJs(task(0)) === retry && prompts().length === 5);
  await edit(0, 'Add a longer toe lift.');
  await waitFor(pending(0) + ' && ' + task(0) + ' !== ' + q(retry), { label: 'a replacement for the running Animator' });
  const afterEdit = prompts();
  check('editing a running assignment sends one new brief and keeps dependent work queued',
    afterEdit.length === 6 && afterEdit.at(-1).startsWith('Role - Animator ') && afterEdit.at(-1).includes('Add a longer toe lift.') &&
    await evalJs(task(1)) === audioId && await evalJs(state(2, 'Waiting')) &&
    (await textOf(step(2) + ' .step-revision'))?.includes('heel strike'));

  await direct('Shut down this entire run and leave the files alone.');
  await waitFor('document.querySelector(".director-choice .launch")?.textContent==="Stop build"', { label: 'Director offers to stop the team' });
  check('cancellation waits for confirmation', await evalJs(pending(0)+' && '+pending(1)));
  await click('.director-choice .launch');
  await waitFor('!document.querySelector(".stop-team, .build-card .permcard") && !document.querySelector(".director-box textarea").disabled',
    { label: 'build cancellation through Director chat' });
  await click('[data-page="deck"]');
  await waitFor('!!document.querySelector(".run-row") && !document.querySelector(".class-card.deployed")');
  const stopped = await evalJs('Array.from(document.querySelectorAll(".run-row:has(.run-state.cancelled) .run-copy small"), s => s.textContent.split(" · ")[0])');
  check('the stale Gameplay job and both Animator retries stopped, along with the independent job on cancellation',
    stopped.filter(name => name === 'Animator').length === 2 && stopped.includes('Gameplay') && stopped.includes('Sound designer'), stopped.join(', '));
  check('cancelling preserves project files and the queued Playtester never starts',
    readFileSync(join(projectDir, 'motion.ts'), 'utf8') === script && prompts().length === 6);
  await click('[data-page="director"]');
  await waitFor('!!document.querySelector(".make-brand")');
}

async function customAgentLaunch(choose) {
  const dialog = '.custom-agents:modal';
  const field = name => dialog + ' [aria-label="' + name + '"]';
  const open = async () => {
    await clickText('.deck button', 'Custom agents');
    await waitFor(`!!document.querySelector(${q(dialog)})`, {label:'custom agent manager'});
  };
  const name = 'Slope scout';
  const prompt = 'Measure each slope in degrees. Mark the steepest bend with a red flag.';
  const goal = 'Check both paths up the snowy hill.';
  const scope = 'src/paths.ts';
  await open();
  await clickText(dialog + ' button', 'New agent');
  await typeInto(field('Name'), name);
  await choose(field('Base specialist'), 'world');
  await typeInto(field('When to use'), 'For snowy paths and shortcuts.');
  await typeInto(field('Custom prompt'), prompt);
  check('new custom agents require an explicit opt-in for Director assignments',
    await evalJs(`document.querySelector(${q(field('Let Director assign'))}).checked === false`));
  await clickText(dialog + ' button', 'Save agent');
  await waitFor(`!!document.querySelector(${q(field('Edit ' + name))})`);
  await shot('05f-custom-roster');
  await click(field('Close custom agents'));
  const card = '.class-card[data-role^="custom-"]';
  await waitFor(`document.querySelector(${q(card)})?.textContent.includes(${q(name)})`, {label:'custom agent in the roster'});
  await click(card);
  await waitFor('!!document.querySelector(".inspector[open] .brief-form textarea")');
  await typeInto('.brief-form textarea', goal);
  await typeInto('.brief-form input', scope);
  const preview = await evalJs('document.querySelector(".brief-form .raw-prompt").value');
  check('manual preview retains the base role, custom instructions, assignment and file scope',
    [name, prompt, 'Role - World builder', goal, scope].every(s => preview.includes(s)));
  const from = readAgentLog().length;
  await click('.brief-form .launch');
  await waitFor('!!document.querySelector(".result .permcard")', {label:'custom agent waiting for approval'});
  const sent = readAgentLog().slice(from).filter(e => e.method === 'session/prompt');
  check('the fake provider gets exactly one custom brief and still needs permission',
    sent.length === 1 && sent[0].params.prompt[0].text.includes(preview));
  await click('.result .stop');
  await waitFor('document.querySelector(".job-meta")?.textContent.includes("Stopped")');
  await click('.deck-x');
  await open();
  const permission = field('Let Director assign ' + name);
  await click(permission);
  await waitFor(`document.querySelector(${q(permission)})?.checked`, {label:'Director opt-in'});
  await click(field('Edit ' + name));
  check('editing the saved agent preserves its instructions and Director opt-in',
    await evalJs(`document.querySelector(${q(field('Let Director assign'))}).checked &&
      document.querySelector(${q(field('Custom prompt'))}).value === ${q(prompt)}`));
  await clickText(dialog + ' button', 'Cancel');
  await click(field('Delete ' + name));
  await clickText(dialog + ' button', 'Confirm delete');
  await click(field('Close custom agents'));
  check('removing the custom agent leaves its task history intact',
    await evalJs(`!document.querySelector(${q(card)}) && Array.from(document.querySelectorAll(".run-row")).some(row =>
      row.textContent.includes(${q(goal)}) && row.textContent.includes(${q(name)}))`));
}

async function workerApprovals(){
  const from=readAgentLog().length;
  const approvals=entries=>entries.slice(from).filter(e=>e.kind==='host-response'&&e.body?.result?.outcome?.optionId);
  async function anotherWorker(){
    await waitFor('!!document.querySelector(".result .deck-actions .deck-btn")',{label:'worker retry available'});
    await clickText('.result .deck-actions .deck-btn','Run again…');
    await waitFor('document.querySelector(".brief-form .launch")?.disabled === false');
    await click('.brief-form .launch');
  }
  await anotherWorker();
  await waitFor('!!document.querySelector(".result .permcard") && !!document.querySelector(".result .worker-approval-toggle")',{label:'worker awaiting approval'});
  await click('.result .worker-approval-toggle');
  await waitFor('!!document.querySelector("dialog.worker-approval-confirm[open] .worker-approval-cancel")',{label:'enable confirmation'});
  await shot('05d-approve-confirm');
  await click('.worker-approval-confirm .worker-approval-cancel');
  check('cancelling auto-approve leaves the current decision in the queue',
    await evalJs('!!document.querySelector(".result .permcard")') && !approvals(readAgentLog()).length);
  await click('.result .worker-approval-toggle');
  await click('.worker-approval-confirm .worker-approval-enable');
  await waitForLog(l=>approvals(l).length===1,'pending worker permission cleared');
  await waitFor('!document.querySelector(".result .permcard") && !!document.querySelector(".result .deck-actions")');
  await anotherWorker();
  await waitForLog(l=>approvals(l).length===2,'subsequent worker permission cleared');
  await waitFor('!!document.querySelector(".result .deck-actions")');
  check('pending and future workers each get a one-time approval',approvals(readAgentLog()).every(e=>e.body.result.outcome.optionId==='allow_once'));
  await click('.deck-x');
  await waitFor('!!document.querySelector(".approval-strip .worker-approval-toggle[aria-pressed=true]")');
  await shot('05e-approve-active');
  await click('.approval-strip .worker-approval-toggle');
  await waitFor('!document.querySelector(".approval-strip .worker-approval-toggle[aria-pressed=true]")');
  await click('.run-row');
  await anotherWorker();
  await waitFor('!!document.querySelector(".result .permcard")',{label:'manual decision after disabling'});
  check('turning auto-approve off restores manual review',approvals(readAgentLog()).length===2);
  await click('.result .stop');
  await waitFor('document.querySelector(".job-meta")?.textContent.includes("Stopped")');
}

// A faceted crystal with distinct geometry and color for each candidate.
// The second round rigs the chosen amber geometry with two different turns.
function trialFixture(side, rig) {
  const {glb} = rigExample();
  const amber = rig || side === 'B', sides = amber ? 8 : 5, height = amber ? 1.3 : 1.8;
  const ring = (i, y) => [Math.cos(i*2*Math.PI/sides), y, Math.sin(i*2*Math.PI/sides)];
  const points = [];
  for (let i=0; i<sides; i++) {
    const a=ring(i,-.5), b=ring(i+1,-.5), c=ring(i,.5), d=ring(i+1,.5);
    points.push([0,height,0],d,c, [0,-height,0],a,b, a,c,d, a,d,b);
  }
  const bufferViews=[], accessors=[], chunks=[];
  let byteLength=0;
  const add = (values,type,count,range={}) => {
    const bytes=Buffer.from(values.buffer), index=chunks.length;
    chunks.push(bytes);
    bufferViews.push({buffer:0,byteOffset:byteLength,byteLength:bytes.length});
    accessors.push({bufferView:index,componentType:values instanceof Uint8Array?5121:5126,type,count,...range});
    byteLength+=bytes.length;
    return index;
  };
  const count=points.length;
  const extrema=fn=>[0,1,2].map(axis=>fn(...points.map(point=>Math.fround(point[axis]))));
  const attributes={POSITION:add(new Float32Array(points.flat()),'VEC3',count,{min:extrema(Math.min),max:extrema(Math.max)})};
  const color=amber?[1,.35,.04,1]:[.04,.85,.9,1];
  const doc={asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],bufferViews,accessors,
    meshes:[{primitives:[{attributes,material:0}]}],
    materials:[{doubleSided:true,pbrMetallicRoughness:{baseColorFactor:color,metallicFactor:.25,roughnessFactor:.35}}]};
  if (rig) {
    doc.nodes[0].skin=0;
    doc.nodes.push({name:'pivot',children:[2]},{name:'tip',translation:[0,height,0]});
    doc.scenes[0].nodes.push(1);
    const inverseBindMatrices=add(new Float32Array([0,-height].flatMap(y=>[
      1,0,0,0, 0,1,0,0, 0,0,1,0, 0,y,0,1,
    ])),'MAT4',2);
    doc.skins=[{joints:[1,2],inverseBindMatrices}];
    attributes.JOINTS_0=add(new Uint8Array(points.flatMap(p=>[p[1]===height?1:0,0,0,0])),'VEC4',count);
    attributes.WEIGHTS_0=add(new Float32Array(points.flatMap(()=>[1,0,0,0])),'VEC4',count);
    const input=add(new Float32Array([0,1,2]),'SCALAR',3,{min:[0],max:[2]});
    const angle=(side==='A' ? 1 : -1)*(rig==='animation' ? 0.52 : 0.3);
    const output=add(new Float32Array([0,0,0,1, 0,0,Math.sin(angle),Math.cos(angle), 0,0,0,1]),'VEC4',3);
    doc.animations=[{name:(rig==='animation'?'Lean':'Rock')+side,samplers:[{input,output}],channels:[{sampler:0,target:{node:1,path:'rotation'}}]}];
  }
  doc.buffers=[{byteLength}];
  return Buffer.from(glb(doc,Buffer.concat(chunks)));
}

async function compareAssets(choose) {
  const original = readFileSync(agentConfig,'utf8');
  const root = join(dataDir,'Trials');
  const kind = '.test-lab select[aria-label="Test type"]';
  const brief = '.test-lab textarea[aria-label="Shared brief"]';
  const source = '.test-lab select[aria-label="Source asset"]';
  const run = '.test-lab .run-trial';
  const winner = '.trial-lane[data-side="B"] ';
  const rating = '.lab-rate button[aria-label="B Silhouette 5"]';
  const notes = '.test-lab textarea[aria-label="Comparison notes"]';
  const note = 'The shorter amber shape reads better at a distance.';
  const has = selector => '!!document.querySelector(' + q(selector) + ')';
  const ready = ['left','right'].map(side => has('.trial-pane[data-side="'+side+'"][data-ready="1"] canvas')).join(' && ');
  const files = () => JSON.stringify(readdirSync(demoDir,{recursive:true}).sort());
  const handsOff = files();
  const opened = new Set();
  const from = readAgentLog().length;
  const turns = () => readAgentLog().slice(from).filter(e => e.method === 'session/prompt');
  async function compare(text, rig=false) {
    const trial = {root,A:trialFixture('A',rig).toString('base64'),B:trialFixture('B',rig).toString('base64')};
    // Real jobs with their own adapters, no permission stubs or editor launches.
    writeFileSync(agentConfig, JSON.stringify({log:agentLog,trial,reply:'Saved the embedded mesh in result.glb.'}));
    const start = readAgentLog().length;
    await clearAndType(brief,text);
    await waitFor(has(run+':enabled'), {label:'comparison ready'});
    if(!rig) await shot('17-test-lab');
    await click(run);
    await waitFor(ready, {label:'both ' + (rig?'rig':'model') + ' candidates rendered',timeout:30000});
    const trace = readAgentLog().slice(start);
    const prompts = trace.filter(e => e.method==='session/prompt').map(e=>e.params.prompt[0].text);
    const folders = trace.filter(e => e.method==='session/new').map(e=>e.params.cwd);
    check('both agents receive the same isolated '+ (rig?'rig':'model') +' brief',
      prompts.length===2 && prompts[0]===prompts[1] && prompts[0].startsWith('Studio comparison') && prompts[0].includes(text) &&
      !/GRAVEN|glowing swords|design conversation/.test(prompts[0]) && !prompts[0].includes(note));
    const lanes = folders.map(dir=>relative(root,dir).replaceAll('\\','/'));
    check('each fresh session writes its own result outside the game',
      folders.length===2 && lanes.every(lane=>/^\d+\/[\da-f-]{36}\/[AB]$/.test(lane) && !opened.has(lane)) &&
      new Set(lanes.map(l=>l.slice(0,-1))).size===1 && new Set(lanes).size===2 &&
      folders.every((dir,i)=>readFileSync(join(dir,'result.glb')).equals(Buffer.from(trial[lanes[i].at(-1)],'base64'))));
    lanes.forEach(lane=>opened.add(lane));
    return folders;
  }

  try {
    await click('[data-page="lab"]');
    await waitFor('document.querySelector('+q(kind)+')?.value==="model"', {label:'new model comparison'});
    await compare('Create a faceted floating crystal pickup for the platforming course.');
    const teal = await pixels('.trial-pane[data-side="left"] canvas');
    const amber = await pixels('.trial-pane[data-side="right"] canvas');
    check('both distinct model previews display without importing anything', files()===handsOff &&
      amber.colours>4 && teal.colours>4 && amber.warmth>teal.warmth+1 &&
      await evalJs('document.querySelectorAll(".trial-stats").length >= 2 && !document.querySelector(".trial-error")'),
      JSON.stringify({teal,amber}));
    await shot('17a-model-comparison');
    await click(rating);
    await typeInto(notes, note);
    await click(winner+'.pick-trial');
    await waitFor(has(winner+'.import-trial:enabled'), {label:'import available after choosing B'});
    await click('.test-lab .new-trial');
    await waitFor(has(brief),{label:'return to comparison setup'});
    await click('[data-page="director"]');
    await waitFor(has(directorInput),{label:'Director outside the lab'});
    await click('[data-page="lab"]');
    await waitFor(has('.test-lab .trial-history button'),{label:'saved comparison'});
    await click('.test-lab .trial-history button');
    await waitFor(ready + ' && ' + has(winner+'.import-trial:enabled'), {label:'comparison and winner restored'});
    check('history restores the winner, score and notes without importing files or rerunning agents',
      files()===handsOff && turns().length===2 &&
      await evalJs(has(rating+'[aria-pressed="true"]')+' && document.querySelector('+q(notes)+').value==='+q(note)));
    await click(winner+'.import-trial');
    await waitFor(has(winner+'.trial-path'), {label:'selected model imported'});
    const path = await textOf(winner+'.trial-path');
    const expected=trialFixture('B',false);
    check('only the selected model was imported into the project', /^Art\/Trials\/[a-f0-9-]+-B\.glb$/.test(path) &&
      readdirSync(join(demoDir,'Art/Trials')).length===1 && readFileSync(join(demoDir,path)).equals(expected),path);
    const imported = files();
    await clickText(winner+'.deck-btn','Test rigging');
    await waitFor('document.querySelector('+q(kind)+')?.value==="rig" && document.querySelector('+q(source)+')?.value==='+q(path),
      {label:'imported winner preselected as rigging source'});
    const rigFolders = await compare('Rig the chosen crystal around its pivot and include a rocking motion.',true);
    check('both riggers get an identical copy of the winner and leave it unchanged',
      rigFolders.every(dir=>readFileSync(join(dir,'source.glb')).equals(expected)) &&
      files()===imported && readFileSync(join(demoDir,path)).equals(expected) && turns().length===4);
    const timeline = '.trial-controls input[aria-label="Animation progress"]';
    await waitFor(has(timeline),{label:'animated rigs ready'});
    await clickText('.trial-controls button','Pause');
    await waitFor('Array.from(document.querySelectorAll(".trial-controls button")).some(b=>b.textContent.trim()==="Play")');
    await click(timeline);
    await clickText('.trial-controls button','Skeleton');
    await waitFor('document.querySelectorAll(\'.trial-pane[data-skeleton="1"]\').length===2',{label:'show both skeletons'});
    const panes = await evalJs('Array.from(document.querySelectorAll(".trial-pane"),p=>({clip:p.dataset.clip,phase:Number(p.dataset.phase)}))');
    check('shared controls pause and scrub both different clips to the midpoint',
      panes.length===2 && panes[0].clip==='RockA' && panes[1].clip==='RockB' &&
      Math.abs(panes[0].phase-.5)<.05 && panes[0].phase===panes[1].phase, JSON.stringify(panes));
    await shot('17b-rig-comparison');
    await click(winner+'.pick-trial');
    await waitFor(has(winner+'.import-trial:enabled'));
    await click(winner+'.import-trial');
    await waitFor(has(winner+'.trial-path'));
    const rigPath=await textOf(winner+'.trial-path');
    await clickText(winner+'.deck-btn','Test animation');
    await waitFor('document.querySelector('+q(kind)+')?.value==="animation" && document.querySelector('+q(source)+')?.value==='+q(rigPath));
    await choose(source,path);
    await click(run);
    await waitFor('document.querySelector(".test-lab .lab-problem")?.textContent.includes("skinned GLB")',{label:'reject unrigged source'});
    check('an unrigged animation source is refused before starting either agent',turns().length===4);
    await choose(source,rigPath);
    const rigFiles=files();
    const animFolders=await compare('Animate the rigged crystal with a larger lean, then return it to rest.','animation');
    await waitFor(has(timeline));
    await choose('.trial-controls select[aria-label="Playback speed"]','0.25');
    check('animation comparison keeps the approved rig intact, validates motion and offers quarter speed',
      animFolders.every(dir=>readFileSync(join(dir,'source.glb')).equals(trialFixture('B',true))) &&
      turns().length===6 && files()===rigFiles &&
      await evalJs('Array.from(document.querySelectorAll(".trial-lane .lab-state")).filter(el=>el.textContent.includes("Weighted motion verified")).length===2'));
    await shot('17c-animation-comparison');
    await click('.test-lab .new-trial');
    await clickText('.lab-switch button','Compare files');
    for(const side of ['A','B']){
      const field='input[aria-label="Local model '+side+'"]';
      await waitFor(has(field));
      const file=trialFixture(side,true).toString('base64');
      await evalJs('(()=>{const input=document.querySelector('+q(field)+');const transfer=new DataTransfer();'+
        'transfer.items.add(new File([Uint8Array.from(atob('+q(file)+'),c=>c.charCodeAt(0))],"preview.glb"));'+
        'input.files=transfer.files;input.dispatchEvent(new Event("change",{bubbles:true}));})()');
    }
    await waitFor(ready,{label:'side-by-side local GLB comparison'});
    await clickText('.trial-controls button','Wireframe');
    await waitFor('document.querySelectorAll(\'.trial-pane[data-wire="1"]\').length===2');
    check('local comparison renders both GLBs and toggles wireframe without writes or provider turns',turns().length===6 && files()===rigFiles);
  } finally {
    writeFileSync(agentConfig,original);
  }
}

async function nativeDirectorTools() {
  // A project switch disconnects the text-only provider. Only this new
  // conversation advertises MCP and launches the desktop's stdio helper.
  const root = join(artifacts, 'Studio tools');
  const script = 'export const mistOpacity = 0.34;\n';
  mkdirSync(root);
  writeFileSync(join(root, 'LighthouseMist.ts'), script);
  await newGame();
  await openProjectFolder();
  await typeInto('.modal [data-field="folder"]', root);
  await clickText('.modalactions .btn', 'Create project');
  await waitFor(`document.querySelector(".projcard.active .projname")?.textContent === "Studio tools" &&
    !!document.querySelector('.director-intro[data-existing="false"][data-source-only="true"]')`, {label:'isolated source indexed without misclassifying a helper as a game'});
  check('the standalone mist script is visible for inspection without claiming a playable game',
    (await textOf('.director-intro')).includes('I found source files here.'));

  const original = readFileSync(agentConfig, 'utf8');
  const from = readAgentLog().length;
  const request = 'Check the project files for a mist script and open Post-processing.';
  const reply = 'I found LighthouseMist.ts in this project.';
  try {
    writeFileSync(agentConfig, JSON.stringify({log:agentLog, httpMcp:true, studioMcp:true, permission:false, reply}));
    await typeInto(directorInput, request);
    await pressEnter();
    await waitFor('!!document.querySelector(".post-studio, .director-compose [role=alert]")',
      {label:'native Director inspection and navigation', timeout:30000});
    const traffic = readAgentLog().slice(from);
    const sessions = traffic.filter(e => e.method === 'session/new');
    const prompts = traffic.filter(e => e.method === 'session/prompt').map(e => e.params.prompt[0].text);
    check('only the isolated Director session starts with a redacted Studio server descriptor',
      sessions.length === 1 && JSON.stringify(sessions[0].params.mcpServers) === '[{"name":"ultra_studio"}]' &&
      /^ideas[\\/]\d+$/.test(relative(dataDir, sessions[0].params.cwd)) &&
      !readAgentLog().slice(0, from).some(e => e.params?.mcpServers?.some(s => s.name === 'ultra_studio')));
    check('one native turn uses registered tools without a textual action or repair prompt',
      prompts.length === 1 && prompts[0].includes(request) && prompts[0].includes('studio_inspect') &&
      prompts[0].includes('studio_open') && !/<<<STUDIO>>>|Tool context /.test(prompts[0]));
    check('stdio tools inspect the fixture and open Post-processing exactly once',
      traffic.filter(e => e.kind === 'studio-mcp').map(e => e.tool).join(',') === 'studio_inspect,studio_open' &&
      await evalJs('!!document.querySelector(".post-studio") && document.querySelector(".nav-selected")?.dataset.page === "post"'));
    await click('[data-page="director"]');
    await waitFor(`document.querySelector(${q(directorInput)})?.disabled === false`, {label:'Director available after MCP turn'});
    const answer = await textOf('.dir-director');
    check('the Director keeps one natural reply with a single action receipt and no job or file edits',
      answer?.includes(reply) && answer.split('Opened Post-processing.').length === 2 &&
      !answer.includes('<<<STUDIO>>>') && await evalJs(`document.querySelectorAll(".dir-you").length === 1 &&
        document.querySelectorAll(".dir-director").length === 1 && !document.querySelector(".director-error, .build-card, .director-choice") &&
        document.querySelector(${q(directorInput)}).value === ""`) &&
      readFileSync(join(root, 'LighthouseMist.ts'), 'utf8') === script);
    await shot('17d-director-tools');
    const teamGoal='Coordinate the checkpoint HUD with teammates.';
    const teamStart=readAgentLog().length;
    await typeInto(directorInput,teamGoal);
    await pressEnter();
    await waitFor(`document.querySelector(".ct-plan label > textarea")?.value===${q(teamGoal)}`,
      {label:'native Director team inspection and editable goal',timeout:30000});
    const teamTraffic=readAgentLog().slice(teamStart);
    check('the Director inspects the board and drafts a goal without starting a team',
      teamTraffic.filter(e=>e.kind==='studio-mcp').map(e=>e.tool).join(',')==='studio_inspect,studio_open'&&
      teamTraffic.filter(e=>e.method==='session/prompt').length===1&&
      await evalJs('!!document.querySelector(".ct-empty") && !document.querySelector(".ct-ticket")'));
    await click('.ct-close');
    await click('[data-page="director"]');
    await waitFor(`document.querySelector(${q(directorInput)})?.disabled === false`);
  } finally {
    writeFileSync(agentConfig, original);
  }
}

async function recoverUnrealHud(choose,engine,mode,openEngineControls) {
  // Only a mock module in this run's isolated folder. No .uproject or editor.
  const root=join(artifacts,'HUD recovery');
  const modulePath='Source/Sky/Sky.Build.cs';
  const originalRules='// Fixture module rules\n';
  const scope='Source/Sky/UI,Source/Sky/Tests/HUD';
  mkdirSync(join(root,'Source/Sky/UI'),{recursive:true});
  writeFileSync(join(root,modulePath),originalRules);
  writeFileSync(join(root,'Source/Sky/UI/SkyHUD.h'),'// Existing HUD\n');
  await newGame();
  await openProjectFolder();
  await typeInto('.modal [data-field="folder"]',root);
  await clickText('.modalactions .btn','Create project');
  await waitFor('!document.querySelector(".modal") && document.querySelector(".projcard.active .projname")?.textContent==="HUD recovery"');
  await choose(engine,'Unreal');
  await openEngineControls();
  await choose(mode,'headless');

  const original=readFileSync(agentConfig,'utf8');
  const from=readAgentLog().length;
  const assignments=()=>readAgentLog().slice(from).filter(e=>e.method==='session/prompt')
    .map(e=>e.params.prompt[0].text).filter(text=>text.startsWith('Role - '));
  const step='.build-step[data-slot="0"]';
  const grant='.step-feedback .module-edit input';
  const edit=async previous=>{
    await waitFor('document.querySelector(".build-head [role=status]")?.textContent==="Paused" && '+
      '!!document.querySelector('+q(step+' em[data-state="Blocked"]')+') && '+
      '!!document.querySelector('+q(step+' .edit-step:enabled')+') && '+
      'document.querySelector('+q(step+' .step-info')+')?.textContent.match(/Task #([0-9]+)/)?.[1] !== '+q(previous),
      {label:'blocked Unreal interface task'});
    if(!previous){
      // The paused state can arrive one frame before the final activity
      // message shifts the card. Measure after layout before clicking it.
      await evalJs('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))');
      await click('.build-jump[data-kind="attention"]');
      await waitFor('document.activeElement.matches(".step-toggle[aria-expanded=true]")',{label:'jump to blocked assignment'});
      check('the blocked task shortcut focuses the task needing attention',
        await evalJs('document.activeElement.closest(".build-step").dataset.slot==="0"'));
    }
    await click(step+' .edit-step');
    await waitFor('!!document.querySelector('+q(grant)+')',{label:'optional module edit for existing Sky module'});
    const id=(await textOf('.step-feedback .retry-context b')).match(/#(\d+)/)[1];
    check('task #'+id+' asks before expanding the UI scope',await textOf('.step-feedback .module-edit code')===modulePath &&
      await evalJs('!document.querySelector('+q(grant)+').checked'));
    check('the permission control is visible and reachable above the focused editor',
      await evalJs('(()=>{const el=document.querySelector('+q(grant)+'),r=el.getBoundingClientRect();'+
        'return document.activeElement.matches(".step-feedback textarea") && document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)===el})()'));
    return id;
  };
  try {
    // The fake UI designer stays blocked after every retry so QA never runs.
    writeFileSync(agentConfig,JSON.stringify({...JSON.parse(original),turnReplies:[{tool:'build',engine:'Unreal'}],
      teamReplies:{Director:JSON.stringify({tasks:[{role:'interface',scope,goal:'Update the native HUD and tests. Files only, no editor.'}]}),
        'UI designer':'BLOCKED: The UI module dependency is outside the assigned folders.'}}));
    await typeInto(directorInput,'Implement the Unreal HUD update. Code only, no editor.');
    await pressEnter();
    const first=await edit('');
    await click(grant);
    await waitFor('document.querySelector('+q(grant)+').checked');
    await click('.step-feedback .use-native-hud');
    await waitFor('document.querySelector(".step-feedback textarea").value.startsWith("Keep the native HUD")');
    check('choosing the native HUD clears module access without dispatching a retry',
      await evalJs('!document.querySelector('+q(grant)+').checked') && assignments().length===2);
    await evalJs('document.querySelector(".step-feedback").scrollIntoView({block:"center",behavior:"instant"})');
    await shot('18-native-hud-recovery');
    await click('.step-feedback .apply-revision');
    const second=await edit(first);
    const native=assignments().at(-1);
    const allowed=paths=>'Only edit these project-relative files or subtrees - '+paths+'.';
    check('the native HUD retry keeps the original UI and test folders',
      native.includes('Retry of task #'+first+'.') && native.includes('Keep the native HUD') && native.includes(allowed(scope)));
    await click(grant);
    await clearAndType('.step-feedback textarea','Check the required built-in widget dependencies.');
    await click('.step-feedback .apply-revision');
    await edit(second);
    const prompts=assignments(),widget=prompts.at(-1);
    check('only the explicitly approved retry receives the matching module file and QA stays queued',
      prompts.length===4 && prompts.slice(1).every(p=>p.startsWith('Role - UI designer ')) &&
      widget.includes('Retry of task #'+second+'.') && widget.includes(allowed(scope+','+modulePath)) &&
      widget.includes('Check the required built-in widget dependencies.') &&
      readFileSync(join(root,modulePath),'utf8')===originalRules);
    await click('.step-feedback .discard-revision');
  } finally {
    writeFileSync(agentConfig,original);
  }
}

const appOutput = [];
let child = null;
let childExit = null;
const startedAt = Date.now();

const run = async () => {
  if (!existsSync(exe)) throw new Error('missing ' + exe + ' -- build the app first');

  child = spawn(exe, [], {
    env: Object.assign({}, process.env, {
      UGDS_DATA_DIR: dataDir,
      UGDS_AGENT_CMD: 'node "' + fakeAgent + '" --config "' + agentConfig + '"',
      // A probe is a real headless turn against a real agent: never from a test run.
      UGDS_DISABLE_PROBE: '1',
      UGDS_TEST_STUDIO_EXE: realpathSync.native(exe),
      UGDS_WEBVIEW_DATA_DIR: webviewDir,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:
        '--remote-debugging-port=' + port + ' --remote-allow-origins=*',
    }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (d) => appOutput.push(String(d)));
  child.stderr.on('data', (d) => appOutput.push(String(d)));
  child.on('exit', (code, signal) => {
    childExit = { code, signal };
  });

  const target = await waitForTarget();
  cdp = new Cdp(target.webSocketDebuggerUrl);
  await cdp.connect();

  cdp.on('Runtime.consoleAPICalled', (p) => {
    if (p.type === 'error') {
      consoleErrors.push((p.args || []).map((a) => a.value || a.description || '').join(' '));
    }
  });
  cdp.on('Runtime.exceptionThrown', (p) => {
    const d = p.exceptionDetails || {};
    exceptions.push((d.exception && d.exception.description) || d.text || 'unknown exception');
  });
  cdp.on('Log.entryAdded', (p) => {
    if (p.entry && p.entry.level === 'error') consoleErrors.push(p.entry.text);
  });

  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  await cdp.send('Log.enable');

  await waitFor('!!document.querySelector(".director-box textarea")',{label:'Director chat on startup'});
  await waitFor('!!document.querySelector(".studio-tour[open]")',{label:'first launch studio tour'});
  const beforeTour=readAgentLog().filter(e=>e.method==='session/prompt').length;
  const tourFits='(()=>{const d=document.querySelector(".studio-tour");return d.scrollHeight<=d.clientHeight+1&&d.scrollWidth<=d.clientWidth+1})()';
  check('Studio shows its tour before asking for provider setup',!await evalJs('!!document.querySelector(".provider-dialog[open]")'));
  await shot('00-welcome');
  await click('.tour-options button',1);
  check('the sample pitch reflects the selected mechanic',(await textOf('.tour-response')).includes('walls'));
  await click('.tour-next');
  await waitFor('!!document.querySelector(".tour-robot[data-role=animator] canvas")',{label:'interactive sample rig'});
  await click('.tour-robot-play');
  await shot('00-tour-team');
  await click('.tour-options [data-specialist=tester]');
  await waitFor('!!document.querySelector(".tour-robot[data-role=tester] canvas")');
  await click('.tour-next');
  await waitFor('document.querySelector(".tour-look-preview canvas")?.dataset.ready==="1"',{label:'real post-processing preview'});
  await click('.tour-look input');
  const split=await evalJs('Number(document.querySelector(".tour-look input").value)');
  await studioKey('ArrowRight','ArrowRight',39);
  await click('.tour-options button',2);
  await waitFor('document.querySelector(".tour-look-preview canvas")?.dataset.look==="silver"');
  check('the comparison slider keeps its position between looks',await evalJs('Number(document.querySelector(".tour-look input").value)')===split+1);
  await shot('00-tour-art');
  await click('.tour-next');
  await click('.tour-engines [data-engine=Unreal]');
  check('the sample plan combines the pitch, look and engine',
    await evalJs('["walls","Noir","package the Unreal project"].every(t=>document.querySelector(".tour-plan ol").textContent.includes(t))'));
  await shot('00-tour-plan');
  await click('.tour-next');
  await waitFor('!!document.querySelector(".tour-draft textarea")');
  check('the editable sample combines the movement choice and color grade',await evalJs('/walls/.test(document.querySelector(".tour-draft textarea").value)&&/noir/i.test(document.querySelector(".tour-draft textarea").value)'));
  await shot('00-tour-start');
  try {
    await cdp.send('Emulation.setDeviceMetricsOverride',{width:960,height:600,deviceScaleFactor:1,mobile:false});
    await waitFor('window.innerWidth===960');
    check('getting started fits the minimum window',await evalJs(tourFits));
    await shot('00-tour-compact');
    for(const i of [0,1,2,3]){
      await click('.studio-tour nav [data-step="'+i+'"]');
      await waitFor('!!document.querySelector(\'.tour-spread[data-step="'+i+'"]\')');
      if(i===1)await waitFor('!!document.querySelector(".tour-robot canvas")');
      if(i===2)await waitFor('!!document.querySelector(".tour-look input")');
      check('tour page '+(i+1)+' fits at 960 × 600',await evalJs(tourFits));
    }
    await shot('00-tour-plan-compact');
    await click('.tour-next');
    check('returning to the sample preserves its engine and choices',
      await evalJs('document.querySelector(".tour-draft label").textContent.includes("Unreal")&&document.querySelector(".tour-draft textarea").value.includes("walls")'));
  }finally{await cdp.send('Emulation.clearDeviceMetricsOverride')}
  await click('.tour-provider');
  await waitFor('!!document.querySelector(".provider-dialog[open]")',{label:'first-run provider setup'});
  const setupText=await textOf('.provider-dialog');
  check('all provider options on first run',['Codex','Claude Code','MiniMax','Grok','Gemini','DeepSeek','Ollama'].every(name=>setupText.includes(name)));
  await shot('00-providers');
  // The harness explicitly disables probes. A native rejection proves that the
  // catalog is registered and the browser preview did not replace the bridge.
  const catalogResult=await evalJs("window.__TAURI__.core.invoke('provider_catalog',{id:'codex',automatic:false}).then(()=>false,e=>String(e))");
  check('Codex uses the desktop provider catalog',catalogResult==='Automatic provider checks are disabled.',String(catalogResult));
  await click('.provider-dialog header button');
  await click('.tour-finish');
  await waitFor('!document.querySelector(".studio-tour[open]")');
  await click('.tour-open');
  await waitFor('!!document.querySelector(".studio-tour[open]")');
  await click('.tour-skip');
  check('tour completion and replay leave the draft and agent sessions alone',
    await evalJs('!document.querySelector(".studio-tour[open]")&&!document.querySelector(".director-box textarea").value')&&
    readAgentLog().filter(e=>e.method==='session/prompt').length===beforeTour);
  check('The first chat starts without a sidebar form',await evalJs('!document.querySelector(".game-details")'));
  const primary = await evalJs(`Array.from(document.querySelectorAll('nav [data-page]'))
    .filter(el => !el.closest('details:not([open])') && el.clientWidth > 0).map(el => el.dataset.page)`);
  check('The sidebar starts with just Director, Command deck and Game pieces',primary.join('|')==='director|deck|pieces',primary.join(', '));
  await shot('00-director');
  await click('.director-actions .show-details');
  check('Game details opens with editable fields',await evalJs('!!document.querySelector(".game-details textarea") && document.querySelector(".nav-selected").dataset.page==="director"'));
  await workspaceControls();
  await click('.open-github');
  await waitFor('!!document.querySelector(".github-panel .github-disabled")', {label:'disabled GitHub integration'});
  check('GitHub import stays offline in the isolated harness', !!await textOf('.github-panel .github-disabled'));
  await click('[aria-label="Close import"]');
  await waitFor('!document.querySelector(".github-panel")', {label:'GitHub import closed'});
  // Exercise demo viewers before a project is selected.
  const tabs = await evalJs('Array.from(document.querySelectorAll("nav [data-page]")).map((e) => e.textContent.trim())');
  check('the stage offers all workspace and preview pages', tabs.join('|') === 'Director|Command deck|Game pieces|Playtests|Game map|Test lab|Direct chat|Prompt library|3D models|Rig & animation|Sprite sheets|Shader lab|Post-processing|Code', tabs.join(', '));

  await click('[data-page="3d"]');
  await waitFor('!!document.querySelector(".view3dstage[data-ready=\'1\']")', { label: '3D viewport', timeout: 30000 });
  const model = await evalJs(
    '(() => { const s = document.querySelector(".view3dstage"); const c = s.querySelector("canvas"); const r = c.getBoundingClientRect();' +
      ' return { tris: Number(s.dataset.tris), verts: Number(s.dataset.verts), w: Math.round(r.width), h: Math.round(r.height),' +
      '          failed: !!document.querySelector(".view3dfail") }; })()'
  );
  check(
    'the 3D preview draws a sample model',
    model.tris > 0 && model.w > 200 && model.h > 200 && !model.failed,
    JSON.stringify(model)
  );
  const badge = await textOf('.previewhead .chip.warn');
  check('the preview is labelled as a sample', /sample/i.test(badge || ''), badge);
  await waitFor('document.querySelector(".blender-check")?.textContent.includes("Blender checks off")', {label:'disabled Blender probe'});
  check('Blender stays offline in the isolated harness', (await textOf('.blender-check')).includes('Blender checks off'));
  await shot('07-preview-model');
  await click('.view3d [data-view="front"]');
  check('front camera stops the turntable',await evalJs('!document.querySelector(".view3d .turntable input").checked && !!document.querySelector(".view3d [data-view=front][aria-pressed=true]")'));
  await click('.view3d [data-view="reset"]');
  await blenderUi({click,clickText,evalJs,waitFor,check,pressEscape,popoverBox,shot});

  await click('[data-page="rig"]');
  await waitFor('!!document.querySelector(".view3dstage[data-mode=\'rig\'][data-ready=\'1\']")', {
    label: 'rig viewport',
    timeout: 30000,
  });
  const prototypePrompts=readAgentLog().filter(e=>e.method==='session/prompt').length;
  await click('.previewhead .open-starters');
  await waitFor('document.querySelector(".starter-dialog[open] .starter-stage .model-view")?.dataset.ready==="1"',
    {label:'bundled prototype preview',timeout:30000});
  check('a new prototype can start with the sample robot, its rig and two clips',
    await evalJs('document.querySelector(".starter-preview strong").textContent.toLowerCase().includes("robot") && document.querySelector(".starter-preview select").options.length===3'));
  await shot('07b-starter-robot');
  await click('.starter-dialog [aria-label="Close prototype picker"]');
  await waitFor('!document.querySelector(".starter-dialog")');
  check('previewing the prototype does not launch a provider',prototypePrompts===readAgentLog().filter(e=>e.method==='session/prompt').length);
  const phaseA = await evalJs('document.querySelector(".view3dstage").dataset.phase');
  await sleep(700);
  const phaseB = await evalJs('document.querySelector(".view3dstage").dataset.phase');
  check('the rig preview animates the walk cycle', phaseA !== phaseB, phaseA + ' -> ' + phaseB);
  const boneButtons = await evalJs('document.querySelectorAll(".bonelist .bonebtn").length');
  check('the rig preview lists the bones', boneButtons === 12, 'bones: ' + boneButtons);
  await clickText('.bonelist .bonebtn', 'head');
  const headOn = await evalJs('!!document.querySelector(".bonebtn.on")');
  check('a bone can be selected', headOn === true, String(headOn));
  await clickText('.view3d .seg button','0.25x');
  check('the sample rig supports quarter-speed inspection',await textOf('.view3d .seg .on')==='0.25x');
  await evalJs('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))');
  await shot('08-preview-rig');

  await click('[data-page="sprite"]');
  await waitFor('!!document.querySelector(".spritepv[data-ready=\'1\']")', { label: 'sprite preview' });
  const spriteA = await evalJs('Number(document.querySelector(".spritepv").dataset.frame)');
  await sleep(700);
  const spriteB = await evalJs('Number(document.querySelector(".spritepv").dataset.frame)');
  check('the sprite preview plays the sheet', spriteA !== spriteB, spriteA + ' -> ' + spriteB);
  const sheet = await evalJs(
    '(() => { const c = document.querySelector(".spritesheet"); return c ? { w: c.width, h: c.height } : null; })()'
  );
  check('the sprite sheet shows every frame', !!sheet && sheet.w >= 256 && sheet.h >= 32, JSON.stringify(sheet));
  await shot('09-preview-sprite');

  await click('[data-page="code"]');
  await waitFor('!!document.querySelector(".codepv[data-ready=\'1\']")', { label: 'code preview' });
  const code = await evalJs(
    '(() => { const root = document.querySelector(".codepv"); const first = root.querySelector(".cm-line");' +
      ' return { lines: Number(root.dataset.lines), rendered: root.querySelectorAll(".cm-line").length,' +
      '          tokens: root.querySelectorAll(".cm-line span").length, first: first ? first.textContent.trim() : "" }; })()'
  );
  // CodeMirror draws only the lines in view, so the rendered count is a
  // fraction of the file; what has to hold is the file size, real tokens and
  // the first line of the sample.
  check(
    'the code preview renders the sample file',
    code.lines === 70 && code.rendered > 10 && code.tokens > 20 && /strict/.test(code.first),
    JSON.stringify(code)
  );
  await shot('10-preview-code');

  await click('[data-page="deck"]');
  await waitFor('!!document.querySelector(".class-card")', { label:'specialist deck' });
  check('the full specialist roster is available', await evalJs(
    'document.querySelectorAll(".class-card").length === Number(document.querySelector(".deck .section-head .small-count").textContent)'
  ));
  await shot('00-command-deck');
  await typeInto('.roster-search input','skin weights');
  check('a skill query finds the Rigger',await evalJs('document.querySelectorAll(".class-card").length===1 && !!document.querySelector(".class-card[data-role=rigging]")'));
  await pressEscape();
  await clickText('.roster-groups button','Animation');
  check('the Animation filter includes the Rigger and Animator',await evalJs('!!document.querySelector(".class-card[data-role=rigging]") && !!document.querySelector(".class-card[data-role=animation]") && !document.querySelector(".class-card[data-role=orchestrator]")'));
  await clickText('.roster-groups button','All roles');
  await click('[data-page="chat"]');
  // 1. the window loads and the agent list is populated from the Rust side
  await waitFor('document.querySelectorAll(".agentcard").length >= 3', { label: 'agent cards', timeout: 45000 });
  const agentNames = await evalJs('Array.from(document.querySelectorAll(".agentname")).map((e) => e.textContent.trim())');
  check('the app lists the detected agents', agentNames.length >= 3, agentNames.join(', '));
  const versionLabel = await textOf('.ver');
  const expectedLocal = process.env.UGDS_EXE && process.env.UGDS_EXPECT_LOCAL_REVISION;
  check(
    expectedLocal ? 'the window identifies this local build' : 'the window shows the build version',
    expectedLocal ? versionLabel === 'Local' && await evalJs('document.querySelector(".ver").title') === expectedLocal :
      /^\d+\.\d+\.\d+$/.test(String(versionLabel || '').replace(/^v/, '')),
    versionLabel
  );

  // The version probe and the card layout have to hold up on this machine: a
  // .cmd shim on a path with spaces must report a real version, and no detail
  // row may push its value out of the card.
  const cards = await evalJs(
    '(() => Array.from(document.querySelectorAll(".agentcard")).map((card) => {' +
      ' const r = card.getBoundingClientRect();' +
      ' const rows = Array.from(card.querySelectorAll(".meta div")).map((row) => {' +
      '   const dd = row.querySelector("dd"); const dr = dd.getBoundingClientRect();' +
      '   return { label: row.querySelector("dt").textContent.trim(), text: dd.textContent.trim(),' +
      '            width: dr.width, inside: dr.width > 0 && dr.right <= r.right + 1 && dr.left >= r.left - 1 };' +
      ' });' +
      ' return { name: card.querySelector(".agentname").textContent.trim(),' +
      '          installed: !!card.querySelector(".chip.ok"), rows };' +
      '}))()'
  );
  const shellErrors = cards.flatMap((c) =>
    c.rows
      .filter((row) => /not recognized|cannot find|内部或外部命令/i.test(row.text))
      .map((row) => c.name + ' ' + row.label + '=' + row.text)
  );
  check('no agent detail is a shell error', shellErrors.length === 0, shellErrors.join(' | '));
  const noVersion = cards
    .filter((c) => c.installed)
    .flatMap((c) => c.rows.filter((row) => row.label === 'version' && (!row.text || row.text === '—')).map(() => c.name));
  check('every installed agent reports a version', noVersion.length === 0, noVersion.join(', '));
  const blank = cards.flatMap((c) =>
    c.rows.filter((row) => row.label !== 'version' && !row.text).map((row) => c.name + ' ' + row.label)
  );
  check('auth and acp rows are not blank', blank.length === 0, blank.join(', '));
  const overflow = cards.flatMap((c) =>
    c.rows.filter((row) => !row.inside).map((row) => c.name + ' ' + row.label + ' (w=' + Math.round(row.width) + ')')
  );
  check('every agent detail fits inside its card', overflow.length === 0, overflow.join(', '));
  const probeLines = await evalJs('Array.from(document.querySelectorAll(".probelin")).map((e) => e.textContent.trim())');
  check(
    'no probe runs when probing is disabled',
    probeLines.length > 0 && probeLines.every((t) => t === 'Sign-in unknown'||t==='No server'),
    probeLines.join(', ')
  );
  // With nothing set up yet the app has to say what is missing, not just that
  // it is disconnected: there is no project, so there is nothing to connect to.
  const pillBefore = await textOf('.account-toggle');
  check('provider setup is accessible with no active sessions', pillBefore.includes('AI providers'), pillBefore);
  const hintBefore = await textOf('.stagehint');
  check('the stage says there is no project yet', /no project/i.test(hintBefore || ''), hintBefore);
  const placeholderBefore = await evalJs(
    '(() => { const t = document.querySelector(".composer textarea"); return t ? t.placeholder : null; })()'
  );
  check('the composer asks for a project first', /add a project/i.test(placeholderBefore || ''), placeholderBefore);
  await shot('01-agents');

  // 2. Start a design chat first. A folder is only needed when saving the project.
  await newGame();
  await waitFor('document.querySelector(".new-game-welcome").getAnimations().every(a => a.playState === "finished")',
    { label: 'new game welcome animation settled' });
  await shot('01a-new-game');
  await directorDictation();
  await openProjectFolder();
  check('the folder field is focused when creating the project',
    await evalJs('document.activeElement.getAttribute("data-field") === "folder"'));
  const hasPicker = await evalJs('!!document.querySelector(".modal .inputrow .btn")');
  check('the dialog offers a folder picker', hasPicker === true, String(hasPicker));
  const createDisabled = await evalJs(
    '(() => { const b = document.querySelector(".modalactions .btn.primary"); return b ? b.disabled : null; })()'
  );
  check('Create stays disabled until the form is valid', createDisabled === true, String(createDisabled));
  await typeInto('.modal [data-field="folder"]', 'not-an-absolute-path');
  // Blur the field so the problem is shown next to it rather than at submit.
  await click('.modaltitle');
  await waitFor('!!document.querySelector(".modal .fieldhint.bad")', { label: 'folder hint' });
  const folderHint = await textOf('.modal .fieldhint.bad');
  check('a relative folder is explained where it happens', /full path/i.test(folderHint || ''), folderHint);
  await clearAndType('.modal [data-field="folder"]', projectDir);
  check('a valid folder enables Create without requiring a name',
    await evalJs('!document.querySelector(\'.modal [data-field="name"]\').value && !document.querySelector(".modalactions .btn.primary").disabled'));
  await typeInto('.modal [data-field="name"]', 'Harness Project');
  await clickText('.modalactions .btn', 'Create project');
  await waitFor('!document.querySelector(".modal")', { label: 'dialog closed' });
  await waitFor('document.querySelectorAll(".projcard").length >= 1', { label: 'project card' });
  const projectName = await textOf('.projcard .projname');
  check('a project can be created from the UI', projectName === 'Harness Project', projectName);

  // Test the project preference without opening an editor or running a check.
  const engine = '.game-details select[aria-label="Engine"]';
  const mode = '.engine-controls select[aria-label="Engine control"]';
  const choose = async (selector, value) => {
    await waitFor(`document.querySelector(${q(selector)})?.disabled === false`);
    await evalJs(`(() => {
      const select = document.querySelector(${q(selector)});
      select.value = ${q(value)};
      select.dispatchEvent(new Event('change', {bubbles:true}));
    })()`);
    await waitFor(`document.querySelector(${q(selector)})?.value === ${q(value)} && !document.querySelector(${q(selector)}).disabled`);
  };
  const openEngineControls = async () => {
    await waitFor('!!document.querySelector(".engine-controls > summary")', { label: 'engine controls' });
    await click('.engine-controls > summary');
    await waitFor(`document.querySelector(${q(mode)})?.clientWidth > 0`, { label: 'visible engine selector' });
    return evalJs(`document.querySelector(${q(mode)}).value`);
  };
  await waitFor('document.querySelector(".projcard.active .projname")?.textContent === "Harness Project"');
  await choose(engine, 'Unity');
  check('engine control defaults to Automatic', await openEngineControls() === 'auto');
  await choose(mode, 'headless');
  await clickText('.director-tabs button', 'Models');
  await waitFor('!document.querySelector(".engine-controls")');
  await clickText('.director-tabs button', 'Details');
  check('Headless only survives reopening game details', await openEngineControls() === 'headless');
  await choose(mode, 'manual');
  check('Manual mode is visible in the summary', (await textOf('.engine-controls > summary')).includes('Manual'));
  await shot('01b-engine-control');
  await choose(mode, 'auto');
  await choose(engine, 'Unreal');
  check('Unreal uses the saved project mode', await openEngineControls() === 'auto');
  await waitFor('!!document.querySelector(".player-packages button")');
  check('Unreal provides a separate action for exporting a local player',
    (await textOf('.player-packages button')).includes('Package game'));
  await click('.player-settings > summary');
  await choose('.player-settings select','wide');
  await waitFor('document.querySelector(".display-sizes")?.textContent.includes("2560×1080")');
  check('the display profile includes three test sizes and an automatic display rollback',
    await evalJs('document.querySelectorAll(".display-sizes span").length===3 && document.querySelector(".player-settings").textContent.includes("15 seconds")'));
  await evalJs('document.querySelector(".player-settings").scrollIntoView({block:"center",behavior:"instant"})');
  await shot('01c-player-settings');
  await choose('.player-settings select','desktop');
  await click('.player-settings > summary');
  await choose(mode, 'headless');
  check('headless Unreal hides render requests and live connections', await evalJs(
    '!document.querySelector(".engine-qa, .engine-controls .ue-tools")'
  ));
  await choose(mode, 'auto');
  await waitFor('!!document.querySelector(".engine-qa button")');
  await evalJs('document.querySelector(".engine-qa button").scrollIntoView({block:"center"})');
  await clickText('.engine-qa button', 'Draft visual QA');
  await waitFor('!!document.querySelector(".inspector[open] .brief-form textarea")', {label:'visual QA draft'});
  check('visual QA prepares an Unreal Playtester assignment', await evalJs(
    'document.querySelector(".brief-form select").value === "review" && document.querySelector(".brief-form textarea").value.includes("screenshot") && document.querySelector(".brief-form .advanced").textContent.includes("Unreal")'
  ));
  await pressEscape();
  await waitFor('!document.querySelector(".inspector[open]")');
  await click('[data-page="director"]');
  await choose(engine, 'Auto');

  await click('[data-page="verify"]');
  await waitFor('!!document.querySelector(".pt-lab")',{label:'local Playtest lab'});
  await clickText('.pt-lab button','Reconnect exercise');
  await waitFor('document.querySelector(".pt-lab").textContent.includes("Run two isolated clients")');
  await clickText('.pt-lab button','Run two isolated clients');
  await waitFor('document.querySelector(".pt-lab").textContent.includes("two worker clients finished")',
    {label:'two local reconnect clients in the bundled WebView'});
  check('a pair of real browser workers finishes the reconnect exercise without a provider',true);

  // 3. connect an agent
  await click('[data-page="chat"]');
  const connect = '.agentcard .btn[title="Start a direct chat"]:enabled';
  await waitFor(`!!document.querySelector(${q(connect)})`, { label: 'project chat agents' });
  const connectBox = await popoverBox(connect);
  check('Connect is visible and clickable inside the agent list', connectBox?.inside && connectBox.onTop, JSON.stringify(connectBox));
  await click(connect);
  await waitFor('!!document.querySelector(".sessionbar")', { label: 'session bar', timeout: 30000 });
  const models = await evalJs(
    'Array.from(document.querySelectorAll(".sessionbar .field:first-child select option")).map((o) => o.value).filter(Boolean)'
  );
  check('connecting starts a session and offers models', models.length >= 2, models.join(', '));
  const pill = await textOf('.account-toggle');
  check('a live chat makes its provider available', pill.includes('ready'), pill);
  const sendDisabled = await evalJs('(() => { const b = document.querySelector(".btn.send"); return b ? b.disabled : null; })()');
  check('send stays disabled while the composer is empty', sendDisabled === true, String(sendDisabled));

  // While a session is live the cards are gone and the agent is an icon in the
  // top bar instead.
  const cardsWhileLive = await evalJs('document.querySelectorAll(".agentcard").length');
  check('the agent cards disappear while connected', cardsWhileLive === 0, 'cards: ' + cardsWhileLive);
  await click('.connagent');
  await waitFor('!!document.querySelector(".connpop")', { label: 'connection popover' });
  const popName = await textOf('.connpopname');
  const activeName = await evalJs('document.querySelector(".chat-tabs .chosen")?.title.split(" · ")[0]');
  check('the top bar button opens the active provider details', !!popName && popName === activeName, popName);
  // Existing is not the same as visible: a popover that paints under the panels
  // below the top bar is cut off, and only geometry catches that.
  const popBox = await evalJs(
    '(() => { const p = document.querySelector(".connpop"); if (!p) return null;' +
      ' const r = p.getBoundingClientRect();' +
      ' const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);' +
      ' return { inside: r.left >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight,' +
      '          onTop: !!hit && p.contains(hit) }; })()'
  );
  check(
    'the connection popover is on screen and on top',
    !!popBox && popBox.inside && popBox.onTop,
    JSON.stringify(popBox)
  );
  await shot('02b-connected-agent');
  await click('.connagent');
  await waitFor('!document.querySelector(".connpop")', { label: 'popover closed' });
  await shot('02-connected');
  const remember = await popoverBox('.remember-connect');
  check('Direct chat keeps the reconnect preference in view', remember?.inside && remember.onTop, JSON.stringify(remember));
  await click('.studio-options > summary');
  for (const selector of ['.motion-control', '.key-help', '.mobile-open', '.studio-updates']) {
    const button = await popoverBox('.studio-options ' + selector);
    check('Studio options keeps ' + selector + ' in reach', button?.inside && button.onTop, JSON.stringify(button));
  }
  await pressEscape();
  await waitFor('!document.querySelector(".studio-options[open]")', { label: 'close Studio options' });
  const sentBeforeStarter=readAgentLog().filter(e=>e.method==='session/prompt').length;
  await click('.direct-starters button');
  check('Direct chat starts with a reviewable draft',await evalJs('document.querySelector(".composer textarea").value.includes("main scene")') &&
    readAgentLog().filter(e=>e.method==='session/prompt').length===sentBeforeStarter);
  await clearField('.composer textarea');

  const methods = readAgentLog()
    .filter((e) => e.kind === 'request')
    .map((e) => e.method);
  check(
    'the real app spoke ACP to the agent',
    methods.indexOf('initialize') !== -1 && methods.indexOf('session/new') !== -1,
    methods.join(' > ')
  );

  // 4. switch the host policy mid-session: this must affect the live session.
  // The button only turns on once the Rust side has applied the policy, so this
  // also removes the race between the policy change and the prompt below.
  await clickText('.sessionbar .seg button', 'ask me');
  await waitFor(
    '(() => { const b = document.querySelector(".sessionbar .seg button.on"); return !!b && b.textContent.trim() === "ask me"; })()',
    { label: 'ask policy applied' }
  );

  // 5. send a prompt with real keyboard input
  await click('.composer textarea');
  await cdp.send('Input.insertText', { text: 'Add a spawn controller with coyote time.' });
  await pressEnter();
  await waitFor('!!document.querySelector(".msg.you .bubble")', { label: 'user bubble' });
  const userText = await textOf('.msg.you .bubble');
  check('the prompt appears as a message', /spawn controller/.test(userText || ''), userText);

  // 6. the ask policy must surface the permission request
  await waitFor('!!document.querySelector(".permcard")', { label: 'permission card', timeout: 30000 });
  const permTitle = await textOf('.permcard > strong');
  check('an ask-policy permission request reaches the UI', /SpawnController/.test(permTitle || ''), permTitle);
  await shot('03-permission');
  await clickText('.permcard .btn', 'Allow once');
  await waitFor('!document.querySelector(".permcard")', { label: 'permission card dismissed' });

  // 7. the reply streams in and is rendered, and the turn lands in the ledger
  await waitFor(
    'document.querySelector(".transcript")?.textContent.includes("no changes needed") && document.querySelector(".chat-tabs .chosen")?.textContent.includes("Replied")',
    { label: 'agent reply', timeout: 45000 }
  );
  const bubbleCount = await evalJs('document.querySelectorAll(".bubble.agent").length');
  check('the streamed reply stays one message bubble', bubbleCount === 1, 'bubbles: ' + bubbleCount);
  const hasCode = await evalJs('!!document.querySelector(".bubble.agent .md-code")');
  check('the reply renders markdown', hasCode);
  // A long transcript has to scroll inside its own box. If it does not, it
  // pushes the composer off the bottom of the window and the window cannot be
  // typed into any more.
  const composerBox = await evalJs(
    '(() => { const c = document.querySelector(".composer"); if (!c) return null; const r = c.getBoundingClientRect();' +
      ' return { top: Math.round(r.top), bottom: Math.round(r.bottom), vh: window.innerHeight,' +
      '          inside: r.top >= 0 && r.bottom <= window.innerHeight + 1 }; })()'
  );
  check('the composer stays on screen with a long transcript', !!composerBox && composerBox.inside, JSON.stringify(composerBox));
  const atBottom = await evalJs(
    '(() => { const t = document.querySelector(".transcript"); return t ? t.scrollTop + t.clientHeight >= t.scrollHeight - 2 : false; })()'
  );
  check('the transcript is scrolled to the newest message', atBottom === true, String(atBottom));
  const inspectors = await evalJs('document.querySelectorAll(".inspector[open]").length');
  check('usage no longer takes a panel of its own', inspectors === 0, 'inspectors: ' + inspectors);
  const pillCost = await textOf('.costpill b');
  check('the top bar shows the cost of the active project', !!pillCost && pillCost !== '$0.0000', pillCost);
  await click('.costpill');
  await waitFor('!!document.querySelector(".usagepop")', { label: 'usage popover' });
  const cost = await textOf('.usagepop .costvalue');
  check('the turn is recorded in the ledger', !!cost && cost !== '$0.0000', cost);
  const modelChips = await evalJs(
    'Array.from(document.querySelectorAll(".usagepop .connmodels .chip")).map((e) => e.textContent.trim())'
  );
  check('the popover names the connected models', modelChips.length >= 1, modelChips.join(', '));
  const prows = await evalJs('Array.from(document.querySelectorAll(".usagepop .prow")).map((e) => e.textContent.trim())');
  check('the popover breaks cost down by project', prows.length === 1 && /Harness Project/.test(prows[0]), prows.join(' | '));
  const usageBox = await popoverBox('.usagepop');
  check('the usage popover is on screen and on top', !!usageBox && usageBox.inside && usageBox.onTop, JSON.stringify(usageBox));
  await shot('04-reply');
  await pressEscape();
  await waitFor('!document.querySelector(".usagepop")', { label: 'usage popover closed' });

  // 8. changing effort mid-session must reach the agent
  await evalJs(`(() => {
    const select = Array.from(document.querySelectorAll('.sessionbar select')).find(s => Array.from(s.options).some(o => o.value === 'low'));
    select.value = 'low';
    select.dispatchEvent(new Event('change', {bubbles:true}));
  })()`);
  const entries = await waitForLog(
    (log) =>
      log.some(
        (e) =>
          e.kind === 'request' &&
          e.method === 'session/set_config_option' &&
          e.params.configId === 'thinkingEffort' &&
          e.params.value === 'low'
      ),
    'thinkingEffort=low'
  );
  const configs = entries
    .filter((e) => e.kind === 'request' && e.method === 'session/set_config_option')
    .map((e) => e.params.configId + '=' + e.params.value);
  check('changing effort mid-session reaches the agent', configs.indexOf('thinkingEffort=low') !== -1, configs.join(', '));

  // 9. disconnect
  await clickText('.stageactions .btn', 'Disconnect');
  await waitFor('!document.querySelector(".sessionbar")', { label: 'session bar gone' });
  const pillAfter = await textOf('.account-toggle');
  check('disconnect does not imply signed out', pillAfter===pillBefore, pillAfter);
  await waitFor('document.querySelectorAll(".agentcard").length >= 3', { label: 'agent cards back' });
  const cardsBack = await evalJs('document.querySelectorAll(".agentcard").length');
  check('the agent cards come back after disconnecting', cardsBack >= 3, 'cards: ' + cardsBack);
  await shot('05-disconnected');

  // 11. the transcript can be cleared
  await click('.stageactions .iconbtn');
  await waitFor('!!document.querySelector(".hero")', { label: 'empty transcript' });
  const leftovers = await evalJs('document.querySelectorAll(".transcript .msg, .transcript .event").length');
  check('the transcript can be cleared', leftovers === 0, 'entries: ' + leftovers);

  // 12. connecting again after a disconnect starts a fresh session
  await click(connect);
  await waitFor('!!document.querySelector(".sessionbar")', { label: 'session bar again', timeout: 30000 });
  // The fake agent answers with a fixed session id, so the proof that a new
  // session was opened is a second session/new on the wire.
  const sessionNews = readAgentLog().filter((e) => e.kind === 'request' && e.method === 'session/new').length;
  check('reconnecting opens a second session', sessionNews >= 2, 'session/new calls: ' + sessionNews);

  await click('.connect-all');
  await waitFor('document.querySelectorAll(".chat-tabs>button .lamp").length>=2&&!document.querySelector(".suppliers .connect-all").textContent.includes("Connecting")',{label:'installed providers online',timeout:30000});
  const reviewers=await evalJs('Array.from(document.querySelectorAll(".chat-tabs>button")).flatMap((b,i)=>b.querySelector(".lamp")?[i]:[])');
  check('Connect all preserves the existing session',readAgentLog().filter(e=>e.kind==='request'&&e.method==='session/new').length===sessionNews+reviewers.length-1);
  await click('.team-trigger');
  await typeInto('.chat-tabs textarea','Reach the yard in 90 seconds.');
  await click('.chat-tabs .launch');
  await waitFor('Array.from(document.querySelectorAll(".chat-tabs>button small")).filter(el=>el.textContent.includes("Approval")).length==='+reviewers.length,{label:'concurrent approval requests'});
  for (const [i,index] of reviewers.entries()) {
    const tab = `document.querySelectorAll(".chat-tabs>button")[${index}]`;
    await click('.chat-tabs>button',index);
    await waitFor(`${tab}.classList.contains("chosen") && !!document.querySelector(".permcard .btn:enabled")`,{label:'provider approval'});
    await clickText('.permcard .btn',i===1?'Reject':'Allow once');
    // Status labels resize the tab row. Let the active turn settle before clicking its neighbour.
    await waitFor(`${tab}.textContent.includes("Replied") && !document.querySelector(".permcard")`,{label:'provider reply '+index});
  }
  check('the fake agent received the rejection',readAgentLog().some(e=>e.kind==='host-response'&&e.body?.result?.outcome?.optionId==='reject_once'));
  await waitFor('Array.from(document.querySelectorAll(".chat-tabs>button small")).filter(el=>el.textContent.includes("Replied")).length==='+reviewers.length,{label:'completed fake turns'});
  await shot('05b-team-replies');
  await click('[data-page="director"]');
  await typeInto('.game-details input[aria-label="Game title"]','Harbor Rush');
  const directorSettings=readFileSync(agentConfig,'utf8');
  writeFileSync(agentConfig,JSON.stringify({...JSON.parse(directorSettings),turnReplies:[
    null,null,{tool:'open',page:'post',truncate:true},{tool:'open',page:'post'},
    {tool:'build'},{tool:'build'},
    {tool:'edit',roles:['audio'],brief:'Use a soft chime.'},
    {tool:'edit',roles:['animation'],brief:'Improve the walk cycle. Verify at quarter speed.'},
    {tool:'inspect',source:'jobs',query:'animation'},'I checked the walk cycle handoff.',
    {tool:'edit',roles:['animation'],brief:'Keep the feet planted.'},
    {tool:'cancel'}
  ]}));
  await typeInto('.director-box textarea','Expand this arcade delivery idea.');
  await pressEnter();
  await waitFor('document.querySelector(".dir-director")?.textContent.includes("no changes needed")',{label:'Director answer',timeout:30000});
  await waitFor('!document.querySelector(".director-box textarea").disabled',{label:'Director ready'});
  writeFileSync(agentConfig,directorSettings);
  check('Director has its own session',await evalJs('!!document.querySelector("[aria-label=\\"Disconnect Director\\"]")'));
  const beforeFollowup=readAgentLog().filter(e=>e.method==='session/new').length;
  await typeInto('.director-box textarea','What about multiplayer?');
  await pressEnter();
  await waitFor('document.querySelectorAll(".dir-director").length===2&&!document.querySelector(".director-box textarea").disabled',{label:'same Director conversation'});
  check('Director reuses the session',readAgentLog().filter(e=>e.method==='session/new').length===beforeFollowup);
  await studioKey('f','KeyF',70,2);
  await waitFor('document.activeElement.matches(".conversation-find input")',{label:'search inside the active chat'});
  await typeInto('.conversation-find input','no changes needed');
  await waitFor('document.querySelector(".conversation-find [role=status]")?.textContent==="1 of 2"');
  await pressEnter();
  await waitFor('document.querySelector(".conversation-find [role=status]")?.textContent==="2 of 2"');
  await shot('05b-find-in-chat');
  await pressEscape();
  check('conversation search steps through replies and returns focus to the draft',
    await evalJs('document.activeElement.matches(".director-box textarea")&&!document.querySelector(".conversation-find")'));
  check('Director has saved details and receives the question',readAgentLog().some(e=>e.method==='session/prompt'&&e.params.prompt[0].text.includes('Harbor Rush')&&e.params.prompt[0].text.includes('multiplayer?')));
  await recoverDirectorAction();
  await typeInto('.director-box textarea','Build a POC. Skip the questions.');
  await pressEnter();
  await waitFor('!!document.querySelector(".build-card .permcard")',{label:'inline planning approval',timeout:30000});
  check('planning stays in the Director',await evalJs('!document.querySelector(".inspector[open]")&&!document.querySelector(".plan-prototype")'));
  check('planning includes the conversation',readAgentLog().some(e=>e.method==='session/prompt'&&e.params.prompt[0].text.includes('multiplayer?')&&e.params.prompt[0].text.includes('Build a POC')));
  await click('.stop-team');
  await waitFor('document.querySelector(".build-head [role=status]")?.textContent === "Stopped" && !document.querySelector(".stop-team, .build-card .permcard")',
    {label:'planning stopped and its approval cleared'});
  await reviseLiveBuild();
  await click('.make-brand');
  await waitFor('!!document.querySelector(".brief-form textarea")',{label:'Brand artist'});
  check('Brand artist uses the game title and scoped output',await evalJs('document.querySelector(".brief-form textarea").value.includes("Harbor Rush")&&document.querySelector(".brief-form input").value==="Branding"'));
  await pressEscape();
  await click('[data-page="deck"]');
  await click('.hero-buttons .deck-btn');
  await typeInto('.brief-form textarea','Discard me');
  await pressEscape();
  await click('.hero-buttons .deck-btn');
  check('cancel discards brief edits',await evalJs('document.querySelector(".brief-form textarea").value===""'));
  await pressEscape();
  await click('.class-card',1);
  await click('.example');
  await click('.advanced');
  await waitFor('document.querySelectorAll(".model-option option").length>=3',{label:'provider models in launcher'});
  await click('.brief-form .launch');
  await waitFor('!!document.querySelector(".result .permcard")',{label:'specialist approval'});
  await click('.result .stop');
  await waitFor('document.querySelector(".job-meta")?.textContent.includes("Stopped")',{label:'cancelled specialist'});
  await workerApprovals();
  await click('.deck-x');
  await customAgentLaunch(choose);
  await click('[data-page="chat"]');

  // 13. Switch projects via an unnamed idea. Its conversation follows the new project.
  const designRestored = await designSecondGame();
  await typeInto('.modal [data-field="folder"]', projectDir2);
  await clickText('.modalactions .btn', 'Create project');
  await waitFor('!!document.querySelector(".modalerror")', { label: 'missing folder error' });
  const folderError = await textOf('.modalerror');
  check('a folder that does not exist is refused', /does not exist/i.test(folderError || ''), folderError);
  await click('.checkrow input');
  await clickText('.modalactions .btn', 'Create project');
  await waitFor('!document.querySelector(".modal")', { label: 'second project created' });
  await waitFor('document.querySelectorAll(".projcard").length >= 2', { label: 'second project card' });
  check('the folder was created on disk', existsSync(projectDir2), projectDir2);
  await waitFor('document.querySelector(".crumb").textContent.includes("Second Project") && !document.querySelector(".sessionbar")',{label:'project isolation'});
  const crumb = await textOf('.crumb');
  check('creating a project selects it', /Second Project/.test(crumb || ''), crumb);
  check('project creation carries over the design chat, game details and pending draft', await evalJs(designRestored));
  await click('.projects-trigger');
  await waitFor('!!document.querySelector(".project-library[open]")');
  await typeInto('.project-library input','Harness Project');
  await waitFor('document.querySelector(".library-open strong")?.textContent==="Harness Project"',{label:'an exact game name outranks overlapping folder paths'});
  await click('.library-pin');
  check('a game can be pinned without switching the active project or dropping its draft',
    await evalJs('document.querySelector(".library-pin")?.getAttribute("aria-pressed")==="true"')&&await evalJs(designRestored));
  await waitFor('document.querySelector(".project-library").getAnimations().every(a=>a.playState==="finished")');
  await shot('06-project-library');
  await pressEscape();
  await click('.costpill');
  await waitFor('!!document.querySelector(".usagepop")', { label: 'usage popover again' });
  const secondUsage = await textOf('.usagepop');
  check('the ledger follows the active project', /No turns recorded/.test(secondUsage || ''), (secondUsage || '').slice(0, 80));
  const prows2 = await evalJs('Array.from(document.querySelectorAll(".usagepop .prow")).map((e) => e.textContent.trim())');
  check('every project appears in the cost list', prows2.length === 2, prows2.join(' | '));
  await shot('06-second-project');

  // 14. Project views display actual project files only.
  await pressEscape();
  await waitFor('!document.querySelector(".usagepop")', { label: 'usage popover closed' });

  await click('[data-page="files"]');
  await waitFor('!!document.querySelector(".project-files .file-blank")',{label:'empty project files'});
  check('an empty project has no sample art',await evalJs('!document.querySelector(".stage canvas, .stage .file-row, .stage .asset-picker")'));
  await click('[data-page="code"]');
  await waitFor('document.querySelector(".codepv")?.textContent.includes("No supported source files")',{label:'empty project source'});
  check('an empty project has no sample code',await evalJs('!document.querySelector(".codepv .cm-line")'));
  writeFileSync(join(projectDir2,'Jump.ts'),'export const jumpHeight = 4;');
  await click('.codepvhead .deck-btn');
  await waitFor('document.querySelector(".codehost")?.textContent.includes("jumpHeight")',{label:'real project source'});
  check('code preview loaded a project file',await evalJs('document.querySelector("select.codepath").value==="Jump.ts"'));

  // 14b. the shader workbench: compile, switch template and mesh, a broken
  // shader, and a save into the project folder
  await click('[data-page="shader"]');
  await waitFor('!!document.querySelector(".shpvstage[data-ready=\'1\']") && document.querySelector(".shpv").dataset.compiled === "1"', {
    label: 'shader workbench',
    timeout: 30000,
  });
  const shader0 = await evalJs(
    '(() => { const s = document.querySelector(".shpv"); const c = document.querySelector(".shpvstage canvas"); const r = c.getBoundingClientRect();' +
      ' return { tpl: s.dataset.template, issues: Number(s.dataset.issues), lint: Number(s.dataset.lint), w: Math.round(r.width), h: Math.round(r.height),' +
      '          state: document.querySelector(".shpvstate").textContent.trim(), failed: !!document.querySelector(".view3dfail") }; })()'
  );
  check(
    'the shader workbench compiles its first template',
    shader0.tpl === 'toon' && shader0.issues === 0 && shader0.w > 200 && shader0.h > 200 && !shader0.failed,
    JSON.stringify(shader0)
  );
  check('the workbench says the shader compiles', shader0.state === 'compiles', shader0.state);
  const shLayout = await evalJs(
    '(() => { const box = (sel) => { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect();' +
      ' return { l: Math.round(r.left), r: Math.round(r.right), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) }; };' +
      ' return { edit: box(".shpvedit"), stage: box(".shpvstage"), side: box(".shpvside"), vw: window.innerWidth, vh: window.innerHeight }; })()'
  );
  check(
    'the workbench fits the stage in three columns',
    !!shLayout.edit && !!shLayout.stage && !!shLayout.side &&
      shLayout.edit.w > 200 && shLayout.stage.w > 200 && shLayout.side.w >= 200 &&
      shLayout.edit.r <= shLayout.stage.l + 1 && shLayout.stage.r <= shLayout.side.l + 1 &&
      shLayout.side.r <= shLayout.vw + 1 && shLayout.side.b <= shLayout.vh + 1,
    JSON.stringify(shLayout)
  );
  const countColours = async () => (await pixels('.shpvstage canvas')).colours;
  const colours = await countColours();
  check('the shader draws on the canvas', colours > 12, 'distinct colours in a 64x64 sample: ' + colours);

  const timeA = await evalJs('document.querySelector(".shpvstage").dataset.time');
  await sleep(700);
  const timeB = await evalJs('document.querySelector(".shpvstage").dataset.time');
  check('the shader clock runs', timeA !== timeB, timeA + ' -> ' + timeB);
  await shot('11-shader-toon');

  await clickText('.tplbtn', 'Dissolve');
  await waitFor('document.querySelector(".shpv").dataset.template === "dissolve" && document.querySelector(".shpv").dataset.compiled === "1"', {
    label: 'dissolve template',
  });
  await clickText('.shpvside .seg button', 'Character');
  await waitFor('document.querySelector(".shpv").dataset.mesh === "character" && document.querySelector(".shpv").dataset.compiled === "1"', {
    label: 'character mesh',
  });
  const dissolve = await evalJs(
    '(() => { const s = document.querySelector(".shpv"); return { tpl: s.dataset.template, mesh: s.dataset.mesh, issues: Number(s.dataset.issues),' +
      '          text: document.querySelector(".shpvedit .cm-content").textContent }; })()'
  );
  check(
    'the dissolve template compiles on the sample character',
    dissolve.tpl === 'dissolve' && dissolve.mesh === 'character' && dissolve.issues === 0 && /uniform float uParam/.test(dissolve.text),
    JSON.stringify(dissolve)
  );
  await shot('12-shader-dissolve-character');

  await clickText('.shpvtabs .seg button', 'Vertex');
  await waitFor('document.querySelector(".shpv").dataset.stage === "vertex"', { label: 'vertex stage' });
  const vertexFirst = await evalJs('document.querySelector(".shpvedit .cm-line").textContent.trim()');
  check('the vertex stage shows the vertex shader', /declarations in front/.test(vertexFirst), vertexFirst);
  await clickText('.shpvtabs .seg button', 'Fragment');
  await waitFor('document.querySelector(".shpv").dataset.stage === "fragment"', { label: 'fragment stage' });

  // Break the shader on purpose: select everything in the editor, delete it,
  // and type code that cannot compile. The canvas has to keep the last good
  // shader and the panel has to report the error against the editor's lines.
  await click('.shpvedit .cm-content');
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, nativeVirtualKeyCode: 65, modifiers: 2 });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, nativeVirtualKeyCode: 65, modifiers: 2 });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8, nativeVirtualKeyCode: 8 });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8, nativeVirtualKeyCode: 8 });
  await cdp.send('Input.insertText', { text: 'void main() { gl_FragColor = vec4( oops, 1.0 ); }' });
  await waitFor('document.querySelector(".shpv").dataset.compiled === "0"', { label: 'broken shader reported' });
  const broken = await evalJs(
    '(() => { const s = document.querySelector(".shpv"); const issues = Array.from(document.querySelectorAll(".shpvissue")).map((e) => e.textContent.trim());' +
      ' return { issues: Number(s.dataset.issues), text: issues.join(" | "), state: document.querySelector(".shpvstate").textContent.trim(),' +
      '          canvas: !!document.querySelector(".shpvstage canvas"), ready: document.querySelector(".shpvstage").dataset.ready }; })()'
  );
  check(
    'a broken shader is reported against the editor line',
    broken.issues > 0 && /fragment line 1/.test(broken.text) && /oops/.test(broken.text) && broken.state === 'does not compile',
    JSON.stringify(broken)
  );
  const coloursBroken = await countColours();
  check(
    'the canvas keeps the last shader that compiled',
    broken.canvas && broken.ready === '1' && coloursBroken > 12,
    'distinct colours while broken: ' + coloursBroken
  );

  await shot('13-shader-error');

  await clickText('.tplbtn', 'Toon ramp');
  await waitFor('document.querySelector(".shpv").dataset.compiled === "1" && document.querySelector(".shpv").dataset.issues === "0"', {
    label: 'template restored',
  });

  await clickText('.shpvside .btn', 'Save to project');
  await waitFor('/Saved /.test(document.querySelector(".shpvside .pstatus")?.textContent || "")', { label: 'shader saved' });
  const savedVert = join(projectDir2, 'shaders', 'toon.vert.glsl');
  const savedFrag = join(projectDir2, 'shaders', 'toon.frag.glsl');
  check(
    'the shader files are written into the project folder',
    existsSync(savedVert) && existsSync(savedFrag) && /colorspace_fragment/.test(readFileSync(savedFrag, 'utf8')),
    savedFrag
  );

  // 14c. the prompt studio: recipes, slots, checks, save, and use in chat
  const pack = readFileSync(join(repo, 'docs', 'prompts.md'), 'utf8');
  const recipeCount = pack.match(/^### /gm).length;
  const categoryCount = pack.match(/^## /gm).length;
  await click('[data-page="prompts"]');
  await waitFor('!!document.querySelector(".plib[data-ready=\'1\']")', { label: 'prompt studio' });
  const lib0 = await evalJs(
    '(() => { const s = document.querySelector(".plib"); return { recipe: s.dataset.recipe, items: document.querySelectorAll(".plist .pitem").length,' +
      '          chars: Number(s.dataset.chars), limit: s.dataset.limit, ok: document.querySelectorAll(".pcheck.ok").length,' +
      '          warn: document.querySelectorAll(".pcheck.warn").length, title: document.querySelector(".plibhead h3").textContent.trim() }; })()'
  );
  check(
    'the prompt studio lists every recipe',
    lib0.items === recipeCount && lib0.recipe === 'prop-game-ready' && lib0.chars > 80 && lib0.limit === '1024' && lib0.ok >= 1,
    JSON.stringify(lib0)
  );
  const plibLayout = await evalJs(
    '(() => { const box = (sel) => { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect();' +
      ' return { l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width), h: Math.round(r.height) }; };' +
      ' return { side: box(".plibside"), main: box(".plibmain"), text: box(".ptext"), vw: window.innerWidth }; })()'
  );
  check(
    'the prompt studio fits the stage in two columns',
    !!plibLayout.side && !!plibLayout.main && !!plibLayout.text &&
      plibLayout.side.w >= 200 && plibLayout.main.w > 300 && plibLayout.side.r <= plibLayout.main.l + 1 &&
      plibLayout.main.r <= plibLayout.vw + 1 && plibLayout.text.h >= 100,
    JSON.stringify(plibLayout)
  );
  const categories = await evalJs('document.querySelectorAll(".plibfilters .chiprow")[0].querySelectorAll(".fchip").length');

  check('the studio filters by category and engine', categories === categoryCount + 1, 'category chips: ' + categories);

  await clearAndType('.pslot input', 'a brass pocket compass', 0);
  const typed = await evalJs('document.querySelector(".ptext").value');
  check('a slot fills the prompt', /^a brass pocket compass,/.test(typed), typed.slice(0, 60));

  await clearField('.pslot input', 1);
  const empty = await evalJs(
    '(() => ({ text: document.querySelector(".ptext").value, bad: Array.from(document.querySelectorAll(".pcheck.bad")).map((e) => e.textContent.trim()) }))()'
  );
  check(
    'an empty slot is flagged, not silently dropped',
    /\u2039key parts\u203a/.test(empty.text) && empty.bad.some((t) => /still empty/.test(t)),
    JSON.stringify(empty).slice(0, 200)
  );

  await clickText('.plibfilters .chiprow:nth-of-type(1) .fchip', 'Shader');
  await waitFor('document.querySelector(".plib").dataset.visible === "4"', { label: 'shader filter' });
  await clickText('.plibfilters .chiprow:nth-of-type(2) .fchip', 'Unity');
  await waitFor('document.querySelector(".plib").dataset.visible === "2"', { label: 'unity filter' });
  const filtered = await evalJs(
    '(() => { const s = document.querySelector(".plib"); return { visible: Number(s.dataset.visible), recipe: s.dataset.recipe,' +
      '          titles: Array.from(document.querySelectorAll(".plist .ptitle")).map((e) => e.textContent.trim()) }; })()'
  );
  check(
    'the filters narrow the list and keep a visible recipe selected',
    filtered.visible === 2 && filtered.recipe === 'unity-urp-shader' && filtered.titles.includes('Unity URP shader'),
    JSON.stringify(filtered)
  );
  await clickText('.plibfilters .chiprow:nth-of-type(1) .fchip', 'All');
  await clickText('.plibfilters .chiprow:nth-of-type(2) .fchip', 'Any engine');
  await waitFor('Number(document.querySelector(".plib").dataset.visible) === ' + recipeCount, { label: 'filters cleared' });

  await click('.pitem[data-id="roblox-avatar"]');
  await waitFor('document.querySelector(".plib").dataset.recipe === "roblox-avatar"', { label: 'avatar recipe' });
  const avatar = await evalJs(
    '(() => ({ text: document.querySelector(".ptext").value, target: document.querySelector(".ptarget").textContent.trim(),' +
      '          notes: document.querySelectorAll(".pnote")[0].querySelectorAll("li").length, sources: document.querySelectorAll(".psrc").length }))()'
  );
  check(
    'a recipe assembles its prompt and shows its sources',
    /full body/.test(avatar.text) && /Prompt-to-Avatar/.test(avatar.target) && avatar.notes >= 3 && avatar.sources >= 1,
    JSON.stringify(avatar).slice(0, 200)
  );
  await shot('14-prompt-studio');

  await clickText('.pactions .btn', 'Save prompt');
  await waitFor('/Saved /.test(document.querySelector(".pactions .pstatus")?.textContent || "")', { label: 'prompt saved' });
  const savedPrompt = join(projectDir2, '.ugds', 'prompts', 'roblox-avatar.md');
  const savedText = existsSync(savedPrompt) ? readFileSync(savedPrompt, 'utf8') : '';
  check(
    'the prompt is written into the project as markdown',
    /## Prompt/.test(savedText) && /full body/.test(savedText) && /## Sources/.test(savedText),
    savedPrompt
  );
  await clickText('.pactions .btn', 'Save prompt');
  await waitFor('/already exists/.test(document.querySelector(".pactions .pstatus")?.textContent || "")', { label: 'overwrite refused' });
  const replaceShown = await evalJs(
    'Array.from(document.querySelectorAll(".pactions .btn")).some((e) => e.textContent.trim() === "Replace existing file")'
  );
  check('saving twice offers to replace instead of overwriting silently', replaceShown === true, String(replaceShown));
  await clickText('.pactions .btn', 'Replace existing file');
  await waitFor('/Replaced /.test(document.querySelector(".pactions .pstatus")?.textContent || "")', { label: 'prompt replaced' });

  await clickText('.pactions .btn', 'Use in chat');
  await waitFor('!document.querySelector(".previewpane")', { label: 'prompt studio closed' });
  const composerText = await evalJs('document.querySelector(".composer textarea").value');
  check(
    'the prompt lands in the composer',
    /full body/.test(composerText) && /lighthouse keeper/.test(composerText),
    composerText.slice(0, 80)
  );

  await click('[data-page="chat"]');
  await waitFor('!document.querySelector(".previewpane")', { label: 'preview closed' });
  const transcriptBack = await evalJs(
    '(() => { const t = document.querySelector(".transcript"); return !!t && t.getBoundingClientRect().height > 0; })()'
  );
  check('the conversation comes back with its messages', transcriptBack === true, String(transcriptBack));

  // 14d. Save, discuss, reopen and implement individual pieces outside the Director.
  await gamePieces(designRestored);

  // 15. A folder name alone does not turn a design discussion into a build.
  await pivotGameIdea();

  // 16. Browse locally by default. UGDS_LIVE_MOTION=1 also previews and adds a real CC0 pack.
  await browseMotionLibrary();

  // 17. Compare generated meshes in isolation, then import one and rig it.
  await compareAssets(choose);

  // 17d. Run a real local MCP exchange with the isolated fake provider.
  await nativeDirectorTools();

  // 18. Recover a blocked native HUD in a disposable, files-only project.
  await recoverUnrealHud(choose,engine,mode,openEngineControls);

  // Work in this run's isolated Unreal fixture. Export is a separate step from spawning the team.
  const worldTurns=readAgentLog().filter(e=>e.method==='session/prompt').length;
  await click('.worlds-button');
  await waitFor('document.querySelector(".uw-viewport canvas") && !document.querySelector(".uw-note")',
    {label:'interactive world preview',timeout:30000});
  await shot('18b-world-workshop');
  await click('.uw-help');
  await waitFor('!!document.querySelector(".uw-guide[open]")',{label:'Workshop quick guide'});
  await click('.uw-guide [aria-label="Close guide"]');
  await click('.uw-themes button:nth-child(2)');
  await waitFor('document.querySelector(".uw-map-info b")?.textContent==="Fantasy"');
  await click('.uw-panel [data-tool="Export"]');
  await waitFor('!!document.querySelector(".uw-actions button:enabled")');
  check('the Workshop uses the project engine for handoff',await textOf('.uw-actions button')==='Export for Unreal');
  await click('.uw-actions button');
  await waitFor('!!document.querySelector(".uw-export-note code")',{label:'World export saved',timeout:30000});
  const destination=await textOf('.uw-export-note code');
  if(!/^UltraWorlds[/]W[0-9]+_[0-9]+$/.test(destination))throw Error('Unexpected workshop export location');
  const exportRoot=join(artifacts,'HUD recovery',destination);
  check('export saves the selected layout, diagnostics and Unreal adapter before AI work',
    JSON.parse(readFileSync(join(exportRoot,'world.json'),'utf8')).settings.theme==='Fantasy'&&
    existsSync(join(exportRoot,'qa.json'))&&existsSync(join(exportRoot,'import_world.py'))&&
    readAgentLog().filter(e=>e.method==='session/prompt').length===worldTurns);
  await shot('18c-world-export');
  await click('.uw-close');
  await waitFor('!document.querySelector(".uw-panel")');
  // Plan a milestone entirely offline. Reserving work and inspecting a batch
  // must never send a prompt or publish a team.
  await click('[data-page="teams"]');
  await waitFor('!!document.querySelector(".ct-empty")',{label:'new local team board'});
  await clickText('.ct-tabs button','Cloud sync');
  await waitFor('!!document.querySelector(".ct-pc")',{label:'hosted workspace options'});
  check('joining is explicit and hosted sync starts off',
    await textOf('.ct-head .ct-quick-join')==='Join team'&&
    await evalJs('!document.querySelector(".ct-pc-pair,.ct-pc-roster,.ct-owner-key code")'));
  await clickText('.ct-pc button','Start a team');
  await waitFor('document.querySelector(".ct-pc-pair button[type=submit]")?.disabled===true',
    {label:'no team can be created without a workspace link'});
  await clickText('.ct-pc button','Cancel');
  await waitFor('!document.querySelector(".ct-pc-pair")');
  await clickText('.ct-pc summary','Advanced setup');
  await clickText('.ct-pc summary','Owner fingerprint');
  await waitFor('/^[0-9a-f]{64}$/.test(document.querySelector(".ct-owner-key code")?.textContent)',
    {label:'desktop public fingerprint'});
  const firstPublicId=await textOf('.ct-owner-key code');
  await clickText('.ct-pc summary','Owner fingerprint');
  await waitFor('!document.querySelector(".ct-owner-key code")');
  await clickText('.ct-pc summary','Owner fingerprint');
  await waitFor('document.querySelector(".ct-owner-key code")?.textContent==='+q(firstPublicId),
    {label:'the same identity survives reopening without publishing'});
  await clickText('.ct-tabs button','Assignments');
  await waitFor('!!document.querySelector(".ct-empty")');
  await clickText('.ct-shell button','Plan with Director');
  await waitFor('!!document.querySelector(".ct-plan")');
  await clickText('.ct-plan button','Try checkpoint example');
  await waitFor('document.querySelectorAll(".ct-plan-item").length===4');
  await clickText('.ct-plan button','Add 4 assignments');
  await waitFor('document.querySelectorAll(".ct-ticket").length===4');
  await clickText('.ct-actionbar button','Claim ready');
  await waitFor('document.querySelectorAll(".ct-lane[data-stage=claimed] .ct-ticket").length===2');
  await shot('18d-teams');
  await clickText('.ct-actionbar button','Run ready');
  await waitFor('document.querySelectorAll(".ct-batch-card").length===2');
  check('team review reserves only independent assignments and starts no workers',
    await evalJs('document.querySelectorAll(".ct-lane[data-stage=open] .ct-ticket").length===2')&&
    readAgentLog().filter(e=>e.method==='session/prompt').length===worldTurns);
  await click('.ct-close');
  await click('[data-page="director"]');
  await waitFor('!!document.querySelector(".worlds-button")');
  const beforeReplay=readAgentLog().filter(e=>e.method==='session/prompt').length;
  await studioKey('F1','F1',112);
  await waitFor('!!document.querySelector(".studio-tour[open]")');
  await click('.studio-tour nav [data-step="3"]');
  await click('.tour-engines [data-engine=Unity]');
  await click('.tour-next');
  await clearAndType('.tour-draft textarea','My own twist on Night Shift');
  await click('.tour-use');
  await waitFor('document.querySelector(".director-box textarea")?.value==="My own twist on Night Shift" && !!document.querySelector(".new-game-welcome")',{label:'a separate tour draft'});
  check('replaying the tour opens the edited brief and engine in a fresh chat without starting work',
    await evalJs('document.querySelector(".game-details [aria-label=Engine]").value==="Unity"') &&
    readAgentLog().filter(e=>e.method==='session/prompt').length===beforeReplay);

  // 19. the window must be clean
  const problems = consoleErrors.concat(exceptions);
  check('no console errors or uncaught exceptions', problems.length === 0, problems.join(' | ').slice(0, 400));
};

const writeReport = (ok, error, transcript) => {
  const report = {
    ok,
    error: error || null,
    transcript: transcript || null,
    durationMs: Date.now() - startedAt,
    port,
    artifacts,
    steps,
    consoleErrors,
    exceptions,
  };
  writeFileSync(join(artifacts, 'report.json'), JSON.stringify(report, null, 2));
  process.stdout.write('\nreport: ' + join(artifacts, 'report.json') + '\n');
};

run()
  .then(() => {
    record('harness completed', true);
    writeReport(true, null);
    if (cdp) cdp.close();
    if (child) killTree(child.pid);
    process.exit(0);
  })
  .catch(async (err) => {
    const message = String((err && err.message) || err);
    record('harness completed', false, message);
    // Capture what the window actually showed when the run failed.
    let transcript = null;
    try {
      if (cdp) {
        await shot('99-failure');
        transcript = await evalJs(
          '(() => { const el = document.querySelector(".transcript"); return el ? el.innerText.slice(0, 2000) : null; })()'
        );
      }
    } catch {
      /* diagnostics are best effort */
    }
    writeReport(false, message, transcript);
    writeFileSync(join(artifacts, 'app-output.log'), appOutput.join(''));
    if (cdp) cdp.close();
    if (child) killTree(child.pid);
    process.exit(1);
  });
