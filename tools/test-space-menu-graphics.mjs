import assert from 'node:assert/strict';
import { Renderer } from '../public/js/game/render.js';
import { GPURenderer } from '../public/js/gpu/renderer.js';

let requests = 0;
const adapter = {
  info: { vendor: 'amd', architecture: 'gcn-5' },
  features: new Set(['texture-compression-bc']),
  async requestDevice() {
    requests++;
    return { adapterInfo: adapter.info };
  }
};
globalThis.window = { __TAURI_INTERNALS__: {} };
globalThis.location = { search: '' };
Object.defineProperty(globalThis, 'navigator', {
  value: { userAgent: 'Windows NT 10.0', gpu: { requestAdapter: async () => adapter } },
  configurable: true
});

// Keep the real adapter and device selection. Stop before configuring a canvas.
GPURenderer.create = async (canvas, acceptAdapter) => {
  const device = await GPURenderer.open(100, acceptAdapter);
  return device && { device };
};
const menu = await Renderer.selectBackend(null, true);
assert.equal(requests, 0);
assert.equal(menu.menuOnly, true);
assert.equal(menu.gpu, null);

// A space battle normally keeps the menu renderer. The workaround must end at the menu.
let released = false;
globalThis.removeEventListener = () => {};
const backdrop = Object.assign(Object.create(Renderer.prototype), menu, {
  renderer: { dispose() {}, forceContextLoss() { released = true; } },
  post: { resize() {} },
  dom: { remove() {} },
  overlay: { remove() {} }
});
const spare = backdrop.dispose(true);
assert.equal(spare, null);
assert(released);
const battle = await Renderer.selectBackend(spare, false);
assert(battle.gpu);
assert.equal(requests, 1);
let disposed = false;
battle.gpu.dispose = () => { disposed = true; };
assert.equal((await Renderer.selectBackend(battle.gpu, true)).menuOnly, true);
assert(disposed);
assert.equal(requests, 1);

adapter.info = { vendor: 'amd', architecture: 'rdna-2' };
const other = await Renderer.selectBackend(null, true);
assert(other.gpu);
assert.equal((await Renderer.selectBackend(other.gpu, true)).gpu, other.gpu);
adapter.info = { vendor: 'amd', architecture: 'gcn-5' };
navigator.userAgent = 'Linux';
assert((await Renderer.selectBackend(null, true)).gpu);
navigator.userAgent = 'Windows NT 10.0';
delete window.__TAURI_INTERNALS__;
assert((await Renderer.selectBackend(null, true)).gpu);
location.search = '?webgl';
assert.equal((await Renderer.selectBackend(null, true)).gpu, null);
assert.equal(requests, 4);
console.log('Space menu graphics selection and battle renderer reuse passed');
