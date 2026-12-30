// The picture decoding workers: one that never starts gets no pictures, and pictures a stopped worker still had are
// decoded on the page, so a load that waits for them always ends.
import assert from 'node:assert/strict';
import * as THREE from '../public/vendor/three/build/three.module.js';

const SIZE = 8,
  workers = [];
let silentFrom = Infinity;
globalThis.location = { href: 'http://localhost/play.html', search: '' };
class FakeWorker {
  constructor() {
    this.number = workers.push(this);
    this.pictures = 0;
  }
  postMessage(message) {
    if (!message.hello) this.pictures++;
    if (this.number >= silentFrom) return;
    // a worker's {id} without a result: the page decodes that one
    setImmediate(() => this.onmessage?.({ data: message.hello ? { hello: true } : { id: message.id } }));
  }
  terminate() {
    this.onmessage = null;
    this.stopped = true;
  }
}
globalThis.Worker = FakeWorker;
Object.defineProperty(globalThis, 'navigator', { value: { hardwareConcurrency: 16 }, configurable: true });

// A DXT1 picture without mip levels, which the workers make.
function flatPicture() {
  const file = new ArrayBuffer(128 + (SIZE * SIZE) / 2),
    head = new Uint32Array(file, 0, 32);
  head[0] = 0x20534444;
  head[3] = head[4] = SIZE;
  head[20] = 4;
  head[21] = 0x31545844;
  return file;
}
globalThis.SWR_OVERLAY = { read: async () => flatPicture(), names: [] };

const realTimeout = globalThis.setTimeout,
  realWarn = console.warn;
globalThis.setTimeout = (callback, ms, ...rest) => realTimeout(callback, ms / 100, ...rest);
const warnings = [];
console.warn = (...text) => warnings.push(text.join(' '));

const { loadTexture } = await import('../public/js/dds.js');
const load = async names => {
  const loading = Promise.all(names.map(name => loadTexture(name).userData.ready));
  const late = new Promise((resolve, reject) => realTimeout(() => reject(new Error('pictures never arrived')), 5000));
  const textures = await Promise.race([loading, late]);
  for (const texture of textures) {
    assert.equal(texture.userData.missing, false);
    assert.equal(texture.format, THREE.RGBA_S3TC_DXT1_Format);
    assert.equal(texture.mipmaps.length, 4);
  }
};
const names = prefix => Array.from({ length: 12 }, (_, i) => `${prefix}${i}.dds`);

// only the first two workers ever answer
silentFrom = 3;
await load(['first.dds']);
await new Promise(resolve => realTimeout(resolve, 20)); // the second worker says hello
await load(names('second'));
assert.equal(workers.length, 4);
assert.ok(workers[0].pictures > 1 && workers[1].pictures > 0);
assert.equal(workers[2].pictures + workers[3].pictures, 0);

// then they stop too, without an error
silentFrom = 0;
await load(names('third'));
assert.ok(workers[0].stopped && workers[1].stopped);
assert.equal(warnings.filter(text => /not decoded/.test(text)).length, 1);
await load(names('fourth'));

globalThis.setTimeout = realTimeout;
console.warn = realWarn;
console.log('Texture workers that never start or stop answering no longer hold up a load');
process.exit(0);
