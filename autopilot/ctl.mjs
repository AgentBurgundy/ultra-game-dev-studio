import { createConnection } from 'node:net'

// Only the fixed docker exec command can reach this socket from Studio.
// Commands are JSON data, never interpolated into a shell command.
const socket = createConnection('/tmp/ultra.sock')
socket.setTimeout(5000, () => socket.destroy(new Error('timeout')))
socket.on('error', () => { process.exitCode = 1; process.stdin.destroy() })
process.stdin.pipe(socket)
socket.pipe(process.stdout)
