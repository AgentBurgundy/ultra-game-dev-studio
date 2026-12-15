// Give the exact browser worker entry a message port in a fresh Node thread.
import {parentPort} from 'node:worker_threads';
import '../ui/src/pickupClient.worker.ts';
globalThis.postMessage=packet=>parentPort.postMessage(packet);
parentPort.on('message',data=>globalThis.onmessage({data}));
