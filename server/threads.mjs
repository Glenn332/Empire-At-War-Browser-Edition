// The game starts its helpers (battle thread, path search, job threads) as web workers. Here each one is a Node thread
// with the same messages, started through workerthread.mjs, which gives it the game's files and the worker globals.
import { Worker as NodeThread } from 'node:worker_threads';

const BOOTSTRAP = new URL('./workerthread.mjs', import.meta.url);

export function installThreads(files) {
  globalThis.Worker = class GameThread extends EventTarget {
    constructor(address) {
      super();
      // A timer worker made from a blob: net.js falls back to setInterval, which a server does not throttle.
      if (String(address).startsWith('blob:')) throw new Error('blob workers are not used on the server');
      this.thread = new NodeThread(BOOTSTRAP, { workerData: { script: String(address), files } });
      this.thread.on('message', data => this.dispatch('message', { data }));
      this.thread.on('error', error => this.dispatch('error', { message: error?.stack || String(error), error }));
    }

    dispatch(type, fields) {
      const event = Object.assign(new Event(type), fields);
      this['on' + type]?.(event);
      this.dispatchEvent(event);
    }

    postMessage(message, transfer) {
      this.thread.postMessage(message, Array.isArray(transfer) ? transfer : transfer?.transfer);
    }

    terminate() {
      this.thread.terminate();
    }
  };
}
