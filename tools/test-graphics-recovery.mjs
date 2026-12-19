import assert from 'node:assert/strict';
import { GPURenderer } from '../public/js/gpu/renderer.js';
import { gpuFallbackReason, wantGPU } from '../public/js/gpu/env.js';
import { classify, showGraphicsFailure } from '../public/js/gpucheck.js';

const settings = new Map();
let reloads = 0;
globalThis.window = {};
globalThis.location = { search: '', reload: () => reloads++ };
Object.defineProperty(globalThis, 'navigator', { value: { gpu: {} }, configurable: true });
globalThis.sessionStorage = {
  getItem: key => settings.get(key),
  setItem: (key, value) => settings.set(key, value),
  removeItem: key => settings.delete(key)
};
assert(wantGPU());
assert(!classify('', null).software);
assert(classify('SwiftShader', null).software);

const renderer = Object.assign(Object.create(GPURenderer.prototype), {
  losses: 0,
  lost: true,
  init(device) {
    this.device = device;
  }
});
let requests = 0;
const replacement = {};
GPURenderer.open = async () => (++requests === 1 ? null : replacement);
await renderer.restore('temporary interruption');
assert.equal(requests, 2);
assert.equal(renderer.device, replacement);
assert.equal(renderer.lost, false);
assert.equal(reloads, 0);

let released = false;
GPURenderer.open = async () => {
  renderer.disposed = true;
  return { destroy: () => (released = true) };
};
await renderer.restore('leaving battle');
assert(released);
assert.equal(renderer.device, replacement);
assert.equal(reloads, 0);

renderer.disposed = false;
requests = 0;
GPURenderer.open = async () => {
  requests++;
  throw new Error('unavailable');
};
await renderer.restore('device reset');
assert.equal(requests, 2);
assert.equal(reloads, 1);
assert(!wantGPU());
assert.match(gpuFallbackReason(), /device reset/);

const buttons = [];
globalThis.document = {
  getElementById: () => null,
  body: { appendChild() {} },
  createElement(tag) {
    const element = { style: {}, appendChild() {}, remove() {}, setAttribute() {} };
    if (tag === 'button') buttons.push(element);
    return element;
  }
};
showGraphicsFailure();
assert.equal(reloads, 1);
buttons.find(button => button.textContent === 'Retry graphics').onclick();
assert.equal(reloads, 2);
assert.equal(gpuFallbackReason(), null);
assert(wantGPU());
location.search = '?webgl';
assert(!wantGPU());
console.log('Graphics recovery, disposal, fallback and menu retry passed');
