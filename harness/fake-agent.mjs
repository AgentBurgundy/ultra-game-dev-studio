#!/usr/bin/env node
// Fake ACP agent for the UGDS test harness.
//
// Speaks newline-delimited JSON-RPC 2.0 on stdio, exactly like mcode acp and
// the Claude/Codex adapters, and is fully scriptable so tests can provoke the
// cases a real agent rarely produces: permission requests, unsupported host
// methods, stdout noise, crashes, hangs, rejected config values, and the three
// different usage field spellings seen in the wild.
//
// Configuration comes from --config <file.json>, with environment variables of
// the same meaning (FAKE_*) as a fallback. A config file keeps parallel Rust
// tests independent of each other's process environment.
//
// Messages are logged as JSON lines. Studio MCP launch details are private.

import { spawn } from 'node:child_process';
import { appendFileSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, sep, toNamespacedPath } from 'node:path';
import { createInterface } from 'node:readline';

const BT = String.fromCharCode(96);
const FENCE = BT + BT + BT;

const DEFAULT_REPLY =
  'Here is what I would build first.\n\n' +
  '## Plan\n' +
  '1. Add a spawn controller with coyote time\n' +
  '2. Wire the checkpoint ring to the level loader\n' +
  '3. Verify with a headless smoke test\n\n' +
  'The spawn controller looks like this:\n\n' +
  FENCE + 'ts\n' +
  'export function jump(state: State, dt: number) {\n' +
  '  if (state.grounded || state.coyote > 0) state.vy = JUMP_V;\n' +
  '}\n' +
  FENCE + '\n\nI also checked the player controller — **no changes needed** there.\n';

const argv = process.argv.slice(2);
const cfgFlag = argv.indexOf('--config');
let fileCfg = {};
if (cfgFlag !== -1 && argv[cfgFlag + 1]) {
  try {
    fileCfg = JSON.parse(readFileSync(argv[cfgFlag + 1], 'utf8'));
  } catch (e) {
    process.stderr.write('fake-agent: cannot read config: ' + e.message + '\n');
    process.exit(2);
  }
}

const env = process.env;
const pick = (fileKey, envKey, dflt) => {
  if (fileCfg[fileKey] !== undefined) return fileCfg[fileKey];
  if (env[envKey] !== undefined && env[envKey] !== '') return env[envKey];
  return dflt;
};
const flag = (fileKey, envKey) => {
  const v = pick(fileKey, envKey, false);
  return v === true || v === '1' || v === 'true';
};

const logPath = pick('log', 'FAKE_LOG', '');
const name = pick('name', 'FAKE_NAME', 'fake-acp-agent');
const version = pick('version', 'FAKE_VERSION', '0.0.1-harness');
const sessionId = pick('sessionId', 'FAKE_SESSION_ID', 'fake-session-1');
const models = pick('models', 'FAKE_MODELS', ['claude-opus-5-5', 'claude-sonnet-5-5']);
const baseReply = pick('reply', 'FAKE_REPLY', DEFAULT_REPLY);
// Script follow-ups in the same ACP process. Reconnecting replays turn one.
const turnReplies = Array.isArray(fileCfg.turnReplies) ? fileCfg.turnReplies : [];
let promptIndex = 0;
const replyChunk = Number(pick('replyChunk', 'FAKE_REPLY_CHUNK', 24));
const replyDelayMs = Number(pick('replyDelayMs', 'FAKE_REPLY_DELAY_MS', 5));
const usageVariant = pick('usageVariant', 'FAKE_USAGE_VARIANT', 'acp');
const usageOverride = pick('usage', 'FAKE_USAGE', null);
const turnModel = pick('turnModel', 'FAKE_TURN_MODEL', null);
const stopReason = pick('stopReason', 'FAKE_STOP_REASON', 'end_turn');
const permissionTitle = pick('permissionTitle', 'FAKE_PERMISSION_TITLE', 'Write src/game/SpawnController.luau');
const rejectConfigValues = pick('rejectConfigValues', 'FAKE_REJECT_CONFIG_VALUES', []);
const wantPermission = flag('permission', 'FAKE_PERMISSION');
const wantUnknownRequest = flag('unknownRequest', 'FAKE_UNKNOWN_REQUEST');
const wantNoise = flag('noise', 'FAKE_NOISE');
const crashOnPrompt = flag('crashOnPrompt', 'FAKE_CRASH_ON_PROMPT');
const crashAfterPermission = flag('crashAfterPermission', 'FAKE_CRASH_AFTER_PERMISSION');
const hangOnPrompt = flag('hangOnPrompt', 'FAKE_HANG_ON_PROMPT');
const initError = flag('initError', 'FAKE_INIT_ERROR');

const permissionOptions = pick('permissionOptions', 'FAKE_PERMISSION_OPTIONS', [
  { optionId: 'allow_once', name: 'Allow once', kind: 'allow_once' },
  { optionId: 'allow_always', name: 'Always allow', kind: 'allow_always' },
  { optionId: 'reject_once', name: 'Reject', kind: 'reject_once' },
]);

const log = (entry) => {
  if (!logPath) return;
  try {
    appendFileSync(logPath, JSON.stringify({ t: Date.now(), ...entry }) + '\n');
  } catch {
    /* logging must never break the protocol */
  }
};

const send = (msg) => process.stdout.write(JSON.stringify(msg) + '\n');
const notify = (method, params) => {
  log({ dir: 'out', kind: 'notification', method, params });
  send({ jsonrpc: '2.0', method, params });
};
const respond = (id, result) => send({ jsonrpc: '2.0', id, result });
const fail = (id, code, message) => send({ jsonrpc: '2.0', id, error: { code, message } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const grouped = flag('grouped','FAKE_GROUPED');
const shortKeys = flag('shortKeys', 'FAKE_SHORT_KEYS');
const state = {
  model: models[0],
  thinkingEffort: 'high',
  contextWindow: '200000',
  permissionMode: 'default',
};

const effortId = ({gemini:'thought_level',grok:'reasoning_effort',opencode:'effort'})[fileCfg.dialect];
const configOptions = () => effortId ? [
  {id:'model',currentValue:state.model,options:models.map(value=>({value,name:value}))},
  {id:effortId,currentValue:state.thinkingEffort,options:['medium','high'].map(value=>({value}))},
  ...(fileCfg.dialect==='grok'?[]:[{id:'mode',currentValue:state.permissionMode,
    options:(fileCfg.dialect==='opencode'?['plan','build']:['plan','default','auto']).map(value=>({value}))}]),
] : [
  { id: 'model', name: 'Model', currentValue: state.model, options: models.map((m) => ({ id: m, name: m })) },
  {
    id: 'thinkingEffort',
    name: 'Thinking effort',
    currentValue: state.thinkingEffort,
    options: ['low', 'medium', 'high', 'xhigh', 'max'].map((v) => ({ id: v, name: v })),
  },
  {
    id: 'contextWindow',
    name: 'Context window',
    currentValue: state.contextWindow,
    options: ['400000', '512000', '1000000'].map((v) => ({ id: v, name: v })),
  },
  {
    id: 'permissionMode',
    name: 'Permission mode',
    currentValue: state.permissionMode,
    options: ['default', ...(fileCfg.manualOnly ? [] : ['auto']), 'bypassPermissions'].map((v) => ({ id: v, name: v })),
  },
].map(o=>grouped && o.id==='permissionMode' ? {
  id:'mode',currentValue:state.permissionMode,
  options:[{name:'Sandbox Modes',options:[{value:'agent-full-access'},{value:'read-only'},...(fileCfg.workspaceMode?[{value:fileCfg.workspaceMode}]:[])]}]
} : shortKeys ? {...o,id:({thinkingEffort:'effort',permissionMode:'mode'})[o.id]??o.id} : o);

const usageFor = () => {
  if (usageOverride) return usageOverride;
  if (usageVariant === 'codex') {
    return {
      input_tokens: 20516,
      output_tokens: 4100,
      cached_input_tokens: 13056,
      cache_write_input_tokens: 2000,
    };
  }
  if (usageVariant === 'claude') {
    return {
      input_tokens: 1840,
      output_tokens: 512,
      cache_read_input_tokens: 17421,
      cache_creation: { ephemeral_5m_input_tokens: 1000, ephemeral_1h_input_tokens: 48942 },
    };
  }
  return { inputTokens: 1840, outputTokens: 512, cachedReadTokens: 42100, cacheCreationInputTokens: 1200 };
};

// ---- agent -> host requests we are waiting on -------------------------------

const pendingHost = new Map();
let nextHostId = 10000;

const askHost = (method, params) =>
  new Promise((resolve) => {
    const id = fileCfg.stringHostIds ? 'request-' + nextHostId++ : nextHostId++;
    pendingHost.set(id, resolve);
    log({ dir: 'out', kind: 'host-request', id, method, params });
    send({ jsonrpc: '2.0', id, method, params });
  });

// ---- request handlers -------------------------------------------------------

// Test lab outputs are prebuilt by the harness. A prompt never supplies the
// destination. Only a new lane in this run's isolated data folder is writable.
let sessionDir;
function writeTrialFixture() {
  const dir = realpathSync(process.cwd());
  if (relative(dir, realpathSync(sessionDir))) throw Error('Process and ACP trial folders disagree');
  const root = realpathSync(fileCfg.trial.root);
  const [project, id, side, ...rest] = relative(root, dir).split(sep);
  if (rest.length || !/^\d+$/.test(project) || !/^[a-f0-9-]{36}$/.test(id) || !/^[AB]$/.test(side))
    throw Error('Invalid fixture lane');
  writeFileSync(join(dir, 'result.glb'), Buffer.from(fileCfg.trial[side], 'base64'), {flag:'wx'});
}

// Only the isolated GUI run opts in. Neither the prompt nor the session/new
// descriptor gets to choose the program, its arguments or arbitrary env keys.
let studioServer;
async function exerciseStudioMcp(teams) {
  const exe = env.UGDS_TEST_STUDIO_EXE;
  const args = ['--studio-director-mcp'];
  if (!fileCfg.httpMcp || env.UGDS_DISABLE_PROBE !== '1' || !exe || !isAbsolute(exe) ||
      !studioServer?.command || !isAbsolute(studioServer.command) ||
      relative(toNamespacedPath(exe), toNamespacedPath(studioServer.command)) ||
      JSON.stringify(studioServer.args) !== JSON.stringify(args)) throw Error('Unexpected Studio descriptor');
  const childEnv = {...env};
  for (const key of ['UGDS_DIRECTOR_MCP_PORT', 'UGDS_DIRECTOR_MCP_ACCESS', 'UGDS_DIRECTOR_MCP_PROJECT']) {
    const entry = studioServer.env?.find(e => e.name === key);
    if (typeof entry?.value !== 'string' || !entry.value) throw Error('Missing Studio environment');
    childEnv[key] = entry.value;
  }

  const child = spawn(exe, args, {cwd:sessionDir, env:childEnv, windowsHide:true, stdio:['pipe','pipe','ignore']});
  const output = createInterface({input:child.stdout, crlfDelay:Infinity});
  const lines = output[Symbol.asyncIterator]();
  const closed = new Promise(resolve => child.once('close', resolve));
  const timer = setTimeout(() => child.kill(), 15000);
  // Early exits also close the reader. Keep any OS diagnostics out of ACP.
  child.on('error', () => output.close());
  child.stdin.on('error', () => output.close());
  let next = 0;
  const write = message => child.stdin.write(JSON.stringify({jsonrpc:'2.0', ...message}) + '\n');
  const rpc = async (method, params) => {
    const id = ++next;
    write({id, method, params});
    const line = await lines.next();
    if (line.done) throw Error('Studio MCP closed early');
    const msg = JSON.parse(line.value);
    if (msg.id !== id || msg.error || !msg.result || msg.result.isError) throw Error('Studio MCP request failed');
    return msg.result;
  };
  try {
    await rpc('initialize', {protocolVersion:'2025-11-25', capabilities:{}, clientInfo:{name, version}});
    write({method:'notifications/initialized'});
    const {tools} = await rpc('tools/list', {});
    const call = async (tool, input) => {
      if (!tools.some(t => t.name === tool)) throw Error('Missing Studio tool');
      const result = await rpc('tools/call', {name:tool, arguments:input});
      return result.content.filter(c => c.type === 'text').map(c => c.text).join('\n');
    };
    const files = await call('studio_inspect', teams ? {source:'teams'} : {source:'files', query:'mist'});
    if (!files.includes(teams ? 'assignments' : 'LighthouseMist.ts') || !/untrusted data/i.test(files)) throw Error('Missing project evidence');
    log({dir:'note', kind:'studio-mcp', tool:'studio_inspect'});
    const opened = await call('studio_open', teams ? {page:'teams',teamGoal:'Coordinate the checkpoint HUD with teammates.'} : {page:'post'});
    if (!/queued/i.test(opened) || !/confirmation/i.test(opened)) throw Error('Missing action receipt');
    log({dir:'note', kind:'studio-mcp', tool:'studio_open'});
  } finally {
    child.stdin.end();
    output.close();
    await closed;
    clearTimeout(timer);
  }
}

async function handlePrompt(id, params) {
  if (fileCfg.studioMcp) {
    try { await exerciseStudioMcp(params.prompt?.[0]?.text?.includes('Coordinate the checkpoint HUD with teammates.')); }
    catch { return fail(id, -32603, 'The isolated Studio MCP exchange failed.'); }
  }
  const prompt=params.prompt?.[0]?.text||'';
  const role=prompt.split('\n')[0].match(/^Role [-—] (.+?) on a game development team/)?.[1];
  const scripted=turnReplies[promptIndex++];
  const context=prompt.match(/(?:Tool context |fresh tool context if needed\. )(\{"turn":"[^"]+","plan":\d+\})/);
  let response=scripted;
  if (scripted?.tool && context) {
    const {text='',truncate=false,...action}=scripted;
    const json=JSON.stringify({...JSON.parse(context[1]),...action});
    response=text+'\n<<<STUDIO>>>'+(truncate?json.slice(0,-1):json);
  }
  const reply=(role&&fileCfg.teamReplies?.[role])||response||baseReply;
  if (wantNoise) {
    // Plain text on stdout must be ignored by the client, and a response with
    // an id we never sent must not be mistaken for one of ours.
    process.stdout.write('fake-agent: diagnostics on stdout, not JSON\n');
    process.stdout.write('  {"jsonrpc":"2.0","id":999,"result":{"stray":true}}\n');
  }
  if (hangOnPrompt) {
    log({ dir: 'note', what: 'hanging on prompt' });
    return;
  }
  if (crashOnPrompt) {
    log({ dir: 'note', what: 'crashing on prompt' });
    process.exit(3);
  }

  if (wantUnknownRequest) {
    const r = await askHost('fs/read_text_file', { path: 'C:/definitely-missing.txt' });
    log({ dir: 'in', kind: 'host-response', id: r.id, body: r.body });
  }

  if(fileCfg.activity){
    notify('session/update',{sessionId,update:{sessionUpdate:'tool_call',toolCallId:'fixture-call',kind:'read',
      title:'private tool input',locations:[{path:'art/poses.glb'}]}});
    notify('session/update',{sessionId,update:{sessionUpdate:'tool_call_update',toolCallId:'fixture-call',
      status:'completed',rawOutput:'private tool output'}});
  }
  if (wantPermission && (!(role&&fileCfg.teamReplies?.[role])||fileCfg.permissionRoles?.includes(role))) {
    const r = await askHost('session/request_permission', {
      sessionId,
      toolCall: { toolCallId: 'tc-1', title: permissionTitle, ...fileCfg.permissionTool },
      options: permissionOptions,
    });
    log({ dir: 'in', kind: 'host-response', id: r.id, body: r.body });
  }

  if (crashAfterPermission) {
    log({ dir: 'note', what: 'crashing after the permission answer' });
    process.exit(3);
  }

  if (fileCfg.trial && !wantPermission && prompt.startsWith('Studio comparison')) {
    try { writeTrialFixture(); }
    catch (err) { return fail(id, -32603, err.message); }
  }

  for (let i = 0; i < reply.length; i += replyChunk) {
    notify('session/update', {
      sessionId,
      update: {
        sessionUpdate: 'agent_message_chunk',
        messageId: 'm1',
        content: { type: 'text', text: reply.slice(i, i + replyChunk) },
      },
    });
    if (replyDelayMs) await sleep(replyDelayMs);
  }

  notify('session/update', {
    sessionId,
    update: {
      sessionUpdate: 'usage_update',
      used: 48213,
      size: 200000,
      cost: { amount: 0.12, currency: 'USD' },
    },
  });

  // The client is expected to drop these: they are large and recurring.
  notify('session/update', {
    sessionId,
    update: {
      sessionUpdate: 'available_commands_update',
      availableCommands: [{ name: 'noop', description: 'the client should ignore this' }],
    },
  });

  respond(id, {
    stopReason,
    usage: usageFor(),
    _meta: {
      'minimax-code/turn': {
        runId: 'run-1',
        turnId: 'turn-1',
        model: { modelId: turnModel || state.model },
        durationMs: 12,
        usageIncomplete: false,
      },
    },
  });
}

function dispatch(msg) {
  const { id, method, params } = msg;

  if (method === undefined) {
    const resolve = pendingHost.get(id);
    if (resolve) {
      pendingHost.delete(id);
      resolve({ id, body: msg });
    }
    return;
  }

  const logged = method === 'session/new' && Array.isArray(params?.mcpServers)
    ? {...params, mcpServers:params.mcpServers.map(s => s?.name === 'ultra_studio' ? {name:s.name} : s)}
    : params;
  log({ dir: 'in', kind: id === undefined ? 'notification' : 'request', id, method, params:logged });

  switch (method) {
    case 'initialize': {
      if (initError) return fail(id, -32000, 'fake agent refuses to initialize');
      return respond(id, {
        protocolVersion: 1,
        agentCapabilities: {
          loadSession: false,
          promptCapabilities: { embeddedContext: true, image: true, audio: true },
          ...(fileCfg.httpMcp ? {mcpCapabilities: {http:true}} : {}),
        },
        agentInfo: { name, version },
        authMethods: [],
      });
    }

    case 'session/new': {
      sessionDir = params.cwd;
      if (fileCfg.studioMcp) studioServer = params.mcpServers?.find(s => s.name === 'ultra_studio');
      if(fileCfg.dialect==='grok'&&(params._meta?.yoloMode!==false||params._meta?.autoMode!==false))
        return fail(id,-32602,'missing Grok approval settings');
      if(fileCfg.dialect==='opencode'){
        const config=JSON.parse(process.env.OPENCODE_CONFIG_CONTENT||'{}');
        if(config.enabled_providers?.length!==1||config.enabled_providers[0]!==fileCfg.expectedProvider)
          return fail(id,-32602,'provider mismatch');
        if(fileCfg.expectedProvider==='studio-ollama'&&config.provider['studio-ollama'].options.baseURL!==fileCfg.expectedServer)
          return fail(id,-32602,'server mismatch');
      }
      return respond(id, {
        sessionId,
        modes: effortId?undefined:{
          currentModeId: 'default',
          availableModes: [
            { id: 'default', name: 'Default' },
            { id: 'auto', name: 'Auto' },
            { id: 'bypassPermissions', name: 'Bypass permissions' },
          ],
        },
        models: effortId?undefined:{
          currentModelId: state.model,
          availableModels: (fileCfg.nativeModels??models).map((m) => ({
            modelId: m,
            name: m,
            _meta: {
              contextLimit: 200000,
              contextWindowOptions: ['400000', '512000', '1000000'],
              defaultEffort: 'high',
            },
          })),
        },
        configOptions: configOptions().map(option=>option.id==='model'&&fileCfg.modelKey?
          {...option,id:fileCfg.modelKey,type:'select',category:'model'}:option),
      });
    }

    case 'session/set_model':
      if(!fileCfg.nativeModels?.includes(params.modelId))return fail(id,-32602,'Invalid params');
      state.model=params.modelId;
      return respond(id,{currentModelId:state.model});

    case 'session/set_config_option': {
      const wireId = params && params.configId;
      if(fileCfg.typedSelector&&params.type!=='select')return fail(id,-32602,'Invalid params');
      if(fileCfg.modelKey&&wireId==='model')return fail(id,-32602,'Invalid params');
      const configId = fileCfg.modelKey&&wireId===fileCfg.modelKey?'model':effortId ? (wireId===effortId?'thinkingEffort':wireId==='mode'?'permissionMode':wireId)
        : grouped && wireId==='mode' ? 'permissionMode' : shortKeys ? ({effort:'thinkingEffort',mode:'permissionMode'})[wireId]??wireId : wireId;
      const value = params && params.value;
      const known = ['model', 'thinkingEffort', 'contextWindow', 'permissionMode'];
      // Mirrors the real agents: only the flat shape is accepted.
      if (!configId || !known.includes(configId) || value === undefined || params.configOption) {
        return fail(id, -32602, 'invalid params: expected flat {sessionId, configId, value}');
      }
      if (Array.isArray(rejectConfigValues) && rejectConfigValues.includes(value)) {
        return fail(id, -32602, 'fake agent rejects value: ' + value);
      }
      if(effortId&&!configOptions().find(o=>o.id===wireId)?.options.some(o=>o.value===value))return fail(id,-32602,'unsupported config');
      if(!(configId==='model'&&fileCfg.ignoreModel))state[configId] = value;
      return respond(id, { configOptions: configOptions() });
    }

    case 'session/prompt':
      handlePrompt(id, params);
      return;

    case 'session/cancel':
      return;

    default:
      if (id !== undefined) fail(id, -32601, 'method not found: ' + method);
  }
}

let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => {
  buf += d;
  let nl;
  while ((nl = buf.indexOf('\n')) !== -1) {
    const line = buf.slice(0, nl).trim();
    buf = buf.slice(nl + 1);
    if (!line) continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      continue;
    }
    dispatch(msg);
  }
});
process.stdin.on('end', () => {
  log({ dir: 'note', what: 'stdin closed' });
  process.exit(0);
});

process.stderr.write('fake-acp-agent ' + version + ' ready\n');
