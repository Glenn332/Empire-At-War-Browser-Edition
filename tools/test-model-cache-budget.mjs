// The models of earlier scenes stay parsed only up to a budget: those asked for longest ago go first, with their
// geometry, and a later scene reads them again. Builds its own ALO bytes, so it runs without the game.
import assert from 'node:assert/strict';

const u32 = (...values) => Buffer.from(new Uint32Array(values).buffer);
const chunk = (type, ...parts) => {
  const body = Buffer.concat(parts);
  return Buffer.concat([u32(type, body.length), body]);
};
const text = value => Buffer.from(value + '\0', 'latin1');
function ship(size) {
  const vertices = Buffer.alloc(3 * 128);
  vertices.writeFloatLE(size, 128);
  vertices.writeFloatLE(size, 2 * 128 + 4);
  const geometry = chunk(
    0x10000,
    chunk(0x10001, u32(3, 1)),
    chunk(0x10002, text('alD3dVertNU2')),
    chunk(0x10004, Buffer.from(new Uint16Array([0, 1, 2]).buffer)),
    chunk(0x10005, vertices)
  );
  const info = chunk(0x402, Buffer.alloc(40));
  return Uint8Array.from(chunk(0x400, chunk(0x401, text('Hull')), info, chunk(0x10100, chunk(0x10101, text('MeshGloss.fx'))), geometry));
}
const reads = [];
globalThis.fetch = async url => {
  const name = /(\w+)\.alo/i.exec(String(url))?.[1].toUpperCase();
  if (!name) return new Response(null, { status: 404 });
  reads.push(name);
  return new Response(ship({ ALPHA: 1, BETA: 2, GAMMA: 3 }[name]));
};
const { preloadModels, getModelData, buildModel, releaseOldModels, modelSettled } = await import('../public/js/model.js');
const geometryOf = name => {
  let geometry;
  buildModel(getModelData(name), { headless: true }).root.traverse(node => (geometry ||= node.geometry));
  return geometry;
};
await preloadModels(['alpha.alo']);
const { indices, vertices } = getModelData('alpha.alo').meshes[0].subs[0].geometry;
const each = [indices, ...Object.values(vertices)].reduce((sum, array) => sum + (array?.byteLength || 0), 0);

const alpha = geometryOf('alpha.alo');
await preloadModels(['beta.alo', 'gamma.alo']);
const beta = geometryOf('beta.alo');
releaseOldModels(3 * each);
assert.deepEqual(['alpha.alo', 'beta.alo', 'gamma.alo'].map(modelSettled), [true, true, true], 'nothing goes while all fit');

await preloadModels(['alpha.alo']);
assert.deepEqual(reads, ['ALPHA', 'BETA', 'GAMMA'], 'a kept model is not read again');
releaseOldModels(2 * each);
assert.equal(getModelData('beta.alo'), null, 'the model asked for longest ago goes');
assert.equal(modelSettled('beta.alo'), false, 'and counts as not loaded');
assert(getModelData('gamma.alo'));
assert.equal(geometryOf('alpha.alo'), alpha, 'a kept model keeps its geometry');

await preloadModels(['beta.alo']);
assert.deepEqual(reads, ['ALPHA', 'BETA', 'GAMMA', 'BETA'], 'a later scene reads it again');
const again = geometryOf('beta.alo');
assert.notEqual(again, beta, 'the geometry went with the model');
assert.deepEqual([...again.attributes.position.array], [...beta.attributes.position.array]);
console.log('model cache budget: ok');
