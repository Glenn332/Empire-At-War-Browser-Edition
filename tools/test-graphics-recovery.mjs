import assert from 'node:assert/strict';
import { GPURenderer } from '../public/js/gpu/renderer.js';
import { beforeFallbackReload, gpuFallbackReason, lastGpuLoss, wantGPU } from '../public/js/gpu/env.js';
import { classify, showGraphicsFailure } from '../public/js/gpucheck.js';

const settings = new Map();
let reloads = 0;
globalThis.window = {};
globalThis.location = { search: '', reload: () => reloads++ };
Object.defineProperty(globalThis, 'navigator', { value: { gpu: {} }, configurable: true });
globalThis.sessionStorage = {
  getItem: key => settings.get(key) ?? null,
  setItem: (key, value) => settings.set(key, value),
  removeItem: key => settings.delete(key)
};
assert(wantGPU());
assert.equal(lastGpuLoss(), null);
assert(!classify('', null).software);
assert(classify('SwiftShader', null).software);

// A cut can request an entire group of fading materials before the next paint.
let waits = 0;
let compiled = 0;
const batch = Object.assign(Object.create(GPURenderer.prototype), {
  device: { queue: { onSubmittedWorkDone: async () => ++waits }, lost: new Promise(() => {}) },
  pending: new Set(),
  compile() {
    compiled++;
  }
});
const jobs = Array.from({ length: 200 }, () => batch.compileAsync());
assert.equal(compiled, 200);
await Promise.all(jobs);
assert.equal(waits, 1);
await batch.compileAsync();
assert.equal(waits, 2);

// Force growth between the matrix and tint of one draw, then again before
// the end of the run. Both earlier offsets must work with the last buffer.
const storage = Object.assign(Object.create(GPURenderer.prototype), {
  retired: [],
  device: {},
  stay: { used: 0, dirty: [] },
  framedAt: new WeakMap(),
  frameNo: 1,
  makeArena(capacity) {
    return { cap: capacity, used: 0, f32: new Float32Array(capacity / 4) };
  }
});
storage.arenaObj = storage.makeArena(256);
const matrix = Float32Array.from({ length: 16 }, (_, index) => index + 1);
const transformOffset = storage.framed(matrix, matrix, matrix.length).at / 4;
const tintOffset = storage.tintDefaults(1) * 4;
const bonesOffset = storage.arena(384) / 4;
storage.arenaObj.f32.fill(7, bonesOffset, bonesOffset + 384);
assert.equal(storage.retired.length, 2);
assert.deepEqual(storage.arenaObj.f32.slice(transformOffset, transformOffset + 16), matrix);
assert.deepEqual([...storage.arenaObj.f32.slice(tintOffset, tintOffset + 4)], [0, 0, 0, 1]);
assert.equal(storage.arenaObj.used, 2048);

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
// The game is saved before the page is loaded again, and a save that fails does not keep the page from it.
let reloadsAtSave = null;
beforeFallbackReload(async () => {
  await new Promise(resolve => setTimeout(resolve, 5));
  reloadsAtSave = reloads;
  throw new Error('no room for the save');
});
await renderer.restore('device reset');
assert.equal(requests, 2);
assert.equal(reloadsAtSave, 0);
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
assert.match(lastGpuLoss(), /device reset/);
assert(wantGPU());
location.search = '?webgl';
assert(!wantGPU());
console.log('Graphics recovery, disposal, fallback and menu retry passed');
