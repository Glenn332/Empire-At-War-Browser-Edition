// Model memory: a shadow volume mesh that doesn't collide keeps no vertex or index arrays, and geometry with the same
// content is held once. Builds its own ALO bytes, so it runs without the game.
import assert from 'node:assert/strict';
import { parseALO } from '../public/js/alo.js';
import { buildModel } from '../public/js/model.js';
import { collisionOf, meshHit } from '../public/js/game/collmesh.js';

globalThis.fetch = async () => new Response(null, { status: 404 });

const u32 = (...values) => Buffer.from(new Uint32Array(values).buffer);
const text = value => Buffer.from(value + '\0', 'latin1');
const chunk = (type, ...parts) => {
  const body = Buffer.concat(parts);
  return Buffer.concat([u32(type, body.length), body]);
};

function mesh(name, shader, { collision = false, size = 1 } = {}) {
  const info = Buffer.alloc(40);
  info.writeUInt32LE(collision ? 1 : 0, 36);
  const vertices = Buffer.alloc(3 * 128);
  [
    [0, 0, 0],
    [size, 0, 0],
    [0, size, 0]
  ].forEach((point, i) => point.forEach((value, k) => vertices.writeFloatLE(value, i * 128 + k * 4)));
  return chunk(
    0x400,
    chunk(0x401, text(name)),
    chunk(0x402, info),
    chunk(0x10100, chunk(0x10101, text(shader))),
    chunk(
      0x10000,
      chunk(0x10001, u32(3, 1)),
      chunk(0x10002, text('alD3dVertNU2')),
      chunk(0x10004, Buffer.from(new Uint16Array([0, 1, 2]).buffer)),
      chunk(0x10005, vertices)
    )
  );
}
const parse = (...meshes) => parseALO(Uint8Array.from(Buffer.concat(meshes)).buffer);
const geometryOf = (model, i = 0) => model.meshes[i].subs[0].geometry;

const shadows = parse(mesh('Shadow', 'MeshShadowVolume.fx'), mesh('Hull', 'MeshShadowVolume.fx', { collision: true }));
const dead = geometryOf(shadows, 0),
  hull = geometryOf(shadows, 1);
assert.equal(shadows.meshes[0].subs[0].material.shader, 'meshshadowvolume.fx');
assert.equal(dead.vertices, null);
assert.equal(dead.indices, null);
assert.deepEqual([dead.nVerts, dead.nPrims, dead.indexCount, dead.stride, dead.format], [3, 1, 3, 128, 'alD3dVertNU2']);
assert.deepEqual([...hull.vertices.pos], [0, 0, 0, 1, 0, 0, 0, 1, 0]);
assert.deepEqual([...hull.indices], [0, 1, 2]);
assert(meshHit(collisionOf(shadows), 0.2, 0.2, 1, 0, 0, -2) >= 0, 'a colliding shadow volume is still hit');
assert.equal(buildModel(shadows, { headless: true }).meshByName.get('SHADOW').children.length, 0);

const first = parse(mesh('a', 'MeshGloss.fx')),
  copy = parse(mesh('b', 'MeshGloss.fx')),
  other = parse(mesh('c', 'MeshGloss.fx', { size: 2 }));
const drawn = model => {
  let geometry;
  buildModel(model, { headless: true }).root.traverse(node => (geometry ||= node.geometry));
  return geometry;
};
const [a, b, c] = [first, copy, other].map(drawn);
assert.equal(b, a, 'the same content shares one BufferGeometry');
assert.equal(geometryOf(copy).vertices, geometryOf(first).vertices);
assert.equal(geometryOf(copy).indices, geometryOf(first).indices);
assert.notEqual(c, a);
assert.notEqual(geometryOf(other).vertices, geometryOf(first).vertices);
assert.notEqual(geometryOf(other).indices, geometryOf(first).indices);
console.log('model memory dedup: ok');
