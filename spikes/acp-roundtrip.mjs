import { spawn } from 'node:child_process';

const bin = process.argv[2];
const args = process.argv.slice(3);

const child = spawn(bin, args, { shell: true, stdio: ['pipe', 'pipe', 'pipe'] });
let buf = '';
let sessionId = null;
let pending = new Map();
let nextId = 1;

child.stdout.on('data', (d) => {
  buf += d.toString();
  let idx;
  while ((idx = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line.startsWith('{')) continue;
    let m;
    try { m = JSON.parse(line); } catch { continue; }
    if (m.id !== undefined && pending.has(m.id)) {
      const { resolve } = pending.get(m.id);
      pending.delete(m.id);
      resolve(m);
    } else if (m.method === 'session/update') {
      const u = m.params?.update;
      const kind = u?.sessionUpdate;
      if (kind === 'available_commands_update') { console.log('[update] available_commands_update (suppressed)'); continue; }
      console.log('[update] ' + JSON.stringify(u).slice(0, 400));
    } else {
      console.log('[other] ' + line.slice(0, 400));
    }
  }
});
child.stderr.on('data', (d) => process.stderr.write('[err] ' + d.toString().slice(0, 300) + '\n'));

const call = (method, params) => new Promise((resolve) => {
  const id = nextId++;
  pending.set(id, { resolve });
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
});

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  await wait(1200);
  const init = await call('initialize', {
    protocolVersion: 1,
    clientCapabilities: { fs: { readTextFile: true, writeTextFile: true }, terminal: true },
  });
  console.log('=== initialize ok, agent=' + JSON.stringify(init.result?.agentInfo ?? init.error));

  const sess = await call('session/new', { cwd: process.cwd(), mcpServers: [] });
  if (sess.error) { console.log('session/new ERROR ' + JSON.stringify(sess.error)); process.exit(1); }
  sessionId = sess.result.sessionId;
  console.log('=== session ' + sessionId);

  for (const [optId, value] of [['thinkingEffort', 'low'], ['permissionMode', 'default']]) {
    const r = await call('session/set_config_option', { sessionId, configOption: { id: optId, value } });
    console.log('set_config_option ' + optId + '=' + value + ' -> ' + JSON.stringify(r.result ?? r.error).slice(0, 300));
  }

  console.log('=== prompt ===');
  const p = await call('session/prompt', {
    sessionId,
    prompt: [{ type: 'text', text: 'Reply with exactly the word OK and nothing else.' }],
  });
  console.log('=== prompt response ===');
  console.log(JSON.stringify(p.result ?? p.error, null, 2).slice(0, 1200));

  try { child.kill(); } catch {}
  process.exit(0);
})();

setTimeout(() => { console.log('[timeout]'); try { child.kill(); } catch {} process.exit(2); }, 90000);
