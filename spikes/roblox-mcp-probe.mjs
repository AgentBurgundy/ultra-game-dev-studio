import { spawn } from 'node:child_process';

const child = spawn('cmd.exe', ['/c', process.env.LOCALAPPDATA + '\\Roblox\\mcp.bat'], {
  stdio: ['pipe', 'pipe', 'pipe'],
});

let out = '';
child.stdout.on('data', (d) => { out += d.toString(); });
child.stderr.on('data', (d) => process.stderr.write('[err] ' + d.toString()));
child.on('exit', (c) => console.log('[exit]', c));

const send = (o) => { const s = JSON.stringify(o); console.log('[send]', s); child.stdin.write(s + '\n'); };

setTimeout(() => send({
  jsonrpc: '2.0', id: 1, method: 'initialize',
  params: {
    protocolVersion: '2025-06-18',
    capabilities: { roots: { listChanged: true } },
    clientInfo: { name: 'ugds-spike', version: '0.1.0' },
  },
}), 700);

setTimeout(() => send({ jsonrpc: '2.0', method: 'notifications/initialized' }), 1800);

setTimeout(() => send({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }), 2600);

setTimeout(() => {
  const lines = out.split('\n').filter((l) => l.trim().startsWith('{'));
  for (const l of lines) {
    try {
      const m = JSON.parse(l);
      if (m.id === 1) {
        console.log('=== initialize result ===');
        console.log(JSON.stringify(m.result ?? m.error, null, 2).slice(0, 2000));
      } else if (m.id === 2) {
        const tools = m.result?.tools ?? [];
        console.log('=== tools/list: ' + tools.length + ' tools ===');
        for (const t of tools) console.log('- ' + t.name + ' :: ' + (t.description || '').slice(0, 110).replace(/\n/g, ' '));
        if (m.error) console.log('ERROR', JSON.stringify(m.error));
      } else {
        console.log('=== other ===', l.slice(0, 400));
      }
    } catch (e) { console.log('[parse-fail]', l.slice(0, 300)); }
  }
  try { child.kill(); } catch {}
  process.exit(0);
}, 9000);
