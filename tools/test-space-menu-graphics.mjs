import assert from 'node:assert/strict';
import { Renderer } from '../public/js/game/render.js';
import { GPURenderer } from '../public/js/gpu/renderer.js';
import { wantGPU, wantWorkerGPU } from '../public/js/gpu/env.js';

let deviceRequests = 0;
const adapter = {
  info: { vendor: 'amd', architecture: 'gcn-5' },
  features: new Set(['texture-compression-bc']),
  async requestDevice() {
    deviceRequests++;
    return { adapterInfo: adapter.info };
  }
};
globalThis.window = { __TAURI_INTERNALS__: {} };
globalThis.location = { search: '' };
Object.defineProperty(globalThis, 'navigator', {
  value: { userAgent: 'Windows NT 10.0', gpu: { requestAdapter: async () => adapter } },
  configurable: true
});

// A fresh campaign or land battle can start without ever visiting the menu.
assert(wantGPU(), 'WebGPU is exposed by the browser');
assert.equal(await GPURenderer.create(), null);
assert.equal(await GPURenderer.open(100), null);
assert.equal(await wantWorkerGPU(), false);
assert.equal((await Renderer.selectBackend(null)).gpu, null);
assert.equal(deviceRequests, 0);

// The menu can keep its WebGL context for the next space battle.
const webgl = { isWebGLRenderer: true };
const backdrop = Object.assign(Object.create(Renderer.prototype), {
  renderer: webgl,
  post: { resize() {} },
  dom: { remove() {} },
  overlay: { remove() {} }
});
globalThis.removeEventListener = () => {};
const spare = backdrop.dispose(true);
assert.equal(spare, webgl);
assert.equal((await Renderer.selectBackend(spare)).gl, webgl);
let disposed = false;
const previous = { device: { adapterInfo: adapter.info }, dispose() { disposed = true; } };
assert.equal((await Renderer.selectBackend(previous)).gpu, null);
assert(disposed);
assert.equal(deviceRequests, 0);

adapter.info = { vendor: 'amd', architecture: 'rdna-2' };
assert(await wantWorkerGPU());
const other = { device: await GPURenderer.open(100) };
assert(other.device);
assert.equal((await Renderer.selectBackend(other)).gpu, other);
adapter.info = { vendor: 'amd', architecture: 'gcn-5' };
navigator.userAgent = 'Linux';
assert(await GPURenderer.open(100));
assert(await wantWorkerGPU());
navigator.userAgent = 'Windows NT 10.0';
delete window.__TAURI_INTERNALS__;
assert(await GPURenderer.open(100));
assert(await wantWorkerGPU());
location.search = '?webgl';
assert.equal((await Renderer.selectBackend(null)).gpu, null);
assert.equal(await wantWorkerGPU(), false);
assert.equal(deviceRequests, 3);
console.log('Windows app graphics selection, worker orientation and WebGL reuse passed');
