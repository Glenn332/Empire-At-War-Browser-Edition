import assert from 'node:assert/strict';
import { GPURenderer } from '../public/js/gpu/renderer.js';

const megabyte = 1024 * 1024;
function makeTexture(size) {
  return { mipmaps: [{ data: { byteLength: size * megabyte } }, { data: { byteLength: megabyte } }] };
}

function makeRenderer() {
  const renderer = Object.create(GPURenderer.prototype);
  renderer.submitted = [];
  renderer.waits = [];
  renderer.device = {
    lost: new Promise(() => {}),
    queue: {
      onSubmittedWorkDone() {
        return new Promise(resolve => renderer.waits.push(resolve));
      }
    }
  };
  renderer.sent = texture => {
    renderer.submitted.push(texture);
    // As with file textures, the sizes disappear as soon as the upload returns.
    texture.mipmaps = [];
    return true;
  };
  return renderer;
}

const settled = () => new Promise(resolve => setImmediate(resolve));

const renderer = makeRenderer();
const textures = [makeTexture(7), makeTexture(7), { image: { data: { byteLength: megabyte } } }, makeTexture(19)];
const uploading = renderer.uploadTextureBatches(textures);
assert.equal(renderer.submitted.length, 2);
assert.equal(renderer.textureBatch.completed, 0);
renderer.waits.shift()();
await settled();
assert.equal(renderer.submitted.length, 3);
assert.equal(renderer.textureBatch.completed, 2);
renderer.waits.shift()();
await settled();
assert.equal(renderer.submitted.length, 4);
assert.equal(renderer.textureBatch.completed, 3);
renderer.waits.shift()();
await uploading;
assert.deepEqual(renderer.submitted, textures);
assert.equal(renderer.textureBatch.completed, 4);

for (const interruption of ['disposed', 'lost', 'replaced']) {
  const interrupted = makeRenderer();
  const pending = interrupted.uploadTextureBatches(Array.from({ length: 65 }, () => ({ image: { data: { byteLength: 4 } } })));
  assert.equal(interrupted.submitted.length, 64);
  if (interruption === 'replaced') interrupted.device = {};
  else interrupted[interruption] = true;
  interrupted.waits.shift()();
  await pending;
  assert.equal(interrupted.submitted.length, 64);
}

// A graphics card that never answers holds the uploads up once, not for good.
const realTimeout = globalThis.setTimeout,
  realWarn = console.warn;
const waits = [],
  warnings = [];
globalThis.setTimeout = (callback, ms) => {
  waits.push(ms);
  return realTimeout(callback, 0);
};
console.warn = text => warnings.push(text);
const silent = makeRenderer();
const silentTextures = Array.from({ length: 200 }, () => ({ image: { data: { byteLength: 4 } } }));
await silent.uploadTextureBatches(silentTextures);
globalThis.setTimeout = realTimeout;
console.warn = realWarn;
assert.equal(silent.submitted.length, 200);
assert.equal(silent.textureBatch.completed, 200);
assert.equal(waits.length, 1);
assert.equal(warnings.length, 1);

console.log('Campaign texture batches, final queue wait, interrupted uploads and a silent graphics card passed');
