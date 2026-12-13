import { spawn } from 'node:child_process';

const bin = process.argv[2];
const args = process.argv.slice(3);
const child = spawn(bin, args, { shell: true, stdio: ['pipe', 'pipe', 'pipe'] });

child.stdout.on('data', (d) => process.stdout.write('[out] ' + d.toString()));
child.stderr.on('data', (d) => process.stderr.write('[err] ' + d.toString()));
child.on('exit', (c) => console.log('[exit]', c));

const send = (o) => {
  const s = JSON.stringify(o);
  console.log('[send]', s);
  child.stdin.write(s + '\n');
};

setTimeout(() => send({
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: {
    protocolVersion: 1,
    clientCapabilities: {
      fs: { readTextFile: true, writeTextFile: true },
      terminal: true,
    },
  },
}), 800);

setTimeout(() => send({
  jsonrpc: '2.0',
  id: 2,
  method: 'session/new',
  params: { cwd: process.cwd(), mcpServers: [] },
}), 3000);

setTimeout(() => { console.log('[done]'); try { child.kill(); } catch {} process.exit(0); }, 9000);
