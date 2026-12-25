// A model whose tangents all come as zeros gets them worked out into its own arrays, so they are kept once. Builds
// its own ALO bytes, so it runs without the game.
import assert from 'node:assert/strict';

const u32 = (...values) => Buffer.from(new Uint32Array(values).buffer);
const chunk = (type, ...parts) => {
  const body = Buffer.concat(parts);
  return Buffer.concat([u32(type, body.length), body]);
};
const text = value => Buffer.from(value + '\0', 'latin1');
const CORNERS = [
  [0, 0],
  [1, 0],
  [0, 1]
];
function ship(tangent) {
  const vertices = Buffer.alloc(3 * 128);
  CORNERS.forEach(([x, y], i) => {
    const at = i * 128;
    [x, y, 0, 0, 0, 1, x, y].forEach((v, k) => vertices.writeFloatLE(v, at + k * 4)); // place, normal, picture place
    vertices.writeFloatLE(tangent, at + 60);
    vertices.writeFloatLE(tangent, at + 68);
  });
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
globalThis.fetch = async url => {
  const name = /(\w+)\.alo/i.exec(String(url))?.[1].toUpperCase();
  return name ? new Response(ship({ PLAIN: 0, TWIN: 0, LIT: 1 }[name])) : new Response(null, { status: 404 });
};
const { preloadModels, getModelData, buildModel } = await import('../public/js/model.js');
await preloadModels(['plain.alo', 'twin.alo', 'lit.alo']);
const verticesOf = name => getModelData(name).meshes[0].subs[0].geometry.vertices;
const geometryOf = name => {
  let geometry;
  buildModel(getModelData(name), { headless: true }).root.traverse(node => (geometry ||= node.geometry));
  return geometry;
};

const plain = geometryOf('plain.alo');
assert.deepEqual([...plain.attributes.tangent.array], [1, 0, 0, 1, 0, 0, 1, 0, 0], 'the tangents are worked out');
assert.deepEqual([...plain.attributes.binormal.array], [0, 1, 0, 0, 1, 0, 0, 1, 0]);
assert.equal(plain.attributes.tangent.array, verticesOf('plain.alo').tan, 'and kept once');
assert.equal(plain.attributes.binormal.array, verticesOf('plain.alo').bin);
assert.equal(geometryOf('twin.alo'), plain, 'a model with the same vertices still shares the geometry');

const lit = geometryOf('lit.alo');
assert.notEqual(lit, plain, 'one with tangents of its own does not');
assert.deepEqual([...lit.attributes.tangent.array], [0, 1, 0, 0, 1, 0, 0, 1, 0], 'and keeps them');

console.log('zero tangents: ok');
