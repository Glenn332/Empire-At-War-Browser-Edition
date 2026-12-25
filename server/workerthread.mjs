// Runs one of the game's web workers in a Node thread: messages that arrive while its script loads wait for it.
import { parentPort, workerData } from 'node:worker_threads';
import { installGameFiles } from './gamefiles.mjs';
import { installThreads } from './threads.mjs';
import { installLibraries } from './libraries.mjs';

installLibraries();
installGameFiles(workerData.files);
installThreads(workerData.files);
const events = new EventTarget();
globalThis.self = globalThis;
globalThis.onmessage = null;
globalThis.WorkerGlobalScope = class {};
globalThis.location = new URL('http://localhost/play.html');
globalThis.postMessage = (message, transfer) => parentPort.postMessage(message, Array.isArray(transfer) ? transfer : transfer?.transfer);
globalThis.close = () => process.exit(0);
globalThis.addEventListener = events.addEventListener.bind(events);
globalThis.removeEventListener = events.removeEventListener.bind(events);

const early = [];
let loaded = false;
const deliver = data => {
  const event = Object.assign(new Event('message'), { data });
  events.dispatchEvent(event);
  globalThis.onmessage?.(event);
};
parentPort.on('message', data => {
  // file answers are awaited while the script itself loads
  if (loaded || data?.k === 'vfsr') deliver(data);
  else early.push(data);
});
await import(workerData.script);
loaded = true;
for (const data of early.splice(0)) deliver(data);
