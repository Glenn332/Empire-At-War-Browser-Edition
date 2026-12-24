// New ground has no glow or ambient shadow switched on, so its shader has nothing to work out per pixel.
import assert from 'node:assert/strict';

const element = () => ({
  style: {},
  dataset: {},
  addEventListener() {},
  removeEventListener() {},
  setAttribute() {},
  getContext: () => null
});
globalThis.window ||= globalThis;
globalThis.document ||= {
  createElement: element,
  createElementNS: element,
  getElementById: () => null,
  addEventListener() {},
  body: element()
};
globalThis.fetch = async () => ({ ok: false, status: 404 });
const { buildTerrain } = await import('../public/js/game/terrain.js');

const size = 5,
  cells = size * size;
const ground = await buildTerrain({
  size,
  heights: new Float32Array(cells),
  shade: new Uint8Array(cells).fill(254),
  layerIndex: new Uint8Array(cells),
  layers: [{}]
});
let checked = 0;
ground.traverse(o => {
  const U = o.material?.uniforms;
  if (!U?.glowAt) return;
  checked++;
  assert.equal(U.glowAt.value.length, 8);
  assert.ok(
    U.glowAt.value.every(g => g.w === 0),
    'a glow has a radius before anything glows'
  );
  assert.ok(
    U.occAt.value.every(o => o.z === 0),
    'a ground shadow has a radius before anything stands there'
  );
});
assert.ok(checked >= 1, 'the ground material was found');
console.log(`idle ground lights: ok (${checked} meshes)`);
process.exit(0);
