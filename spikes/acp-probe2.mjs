import { spawn } from 'node:child_process';

const bin = process.argv[2];
const args = process.argv.slice(3);
const startDelay = Number(process.env.PROBE_START_MS || 800);
const endDelay = Number(process.env.PROBE_END_MS || 12000);

const child = spawn(bin, args, { shell: true, stdio: ['pipe', 'pipe', 'pipe'] });
let out = '';
child.stdout.on('data', (d) => { out += d.toString(); });
child.stderr.on('data', (d) => process.stderr.write('[err] ' + d.toString().slice(0, 400) + '\n'));
child.on('exit', (c) => console.log('[exit]', c));

const send = (o) => child.stdin.write(JSON.stringify(o) + '\n');

setTimeout(() => send({
  jsonrpc: '2.0', id: 1, method: 'initialize',
  params: { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: true, writeTextFile: true }, terminal: true } },
}), startDelay);

setTimeout(() => {
  const lines = out.split('\n').filter((l) => l.trim().startsWith('{'));
  let sawInit = false;
  for (const l of lines) {
    try {
      const m = JSON.parse(l);
      if (m.id === 1) {
        sawInit = true;
        console.log('=== initialize ===');
        console.log(JSON.stringify(m.result ?? m.error, null, 2).slice(0, 1800));
      }
    } catch {}
  }
  if (!sawInit) console.log('=== NO initialize response ===');
  console.log('=== raw line count: ' + lines.length + ' ===');
  try { child.kill(); } catch {}
  process.exit(0);
}, endDelay);
