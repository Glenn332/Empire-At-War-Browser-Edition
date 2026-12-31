// The shape a hull is hit by holds every triangle once, in the order a plain sort gives, and finds the same nearest hit
// as a look at each triangle.
import assert from 'node:assert/strict';
import { collisionOf, meshHit } from '../public/js/game/collmesh.js';

let seed = 5;
const random = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296;

// A model of loose triangles. grid: how coarse their places are, so that many of them are level with each other.
function modelOf(count, grid) {
  const pos = new Float32Array(count * 9),
    indices = Uint32Array.from({ length: count * 3 }, (_, i) => i),
    onGrid = value => Math.round(value / grid) * grid;
  for (let i = 0; i < count; i++) {
    const middle = [random() * 200 - 100, random() * 100 - 50, random() * 40 - 20];
    for (let k = 0; k < 9; k++) pos[i * 9 + k] = onGrid(middle[k % 3] + random() * 12 - 6);
  }
  return modelWith(pos, indices);
}
const modelWith = (pos, indices) => ({
  bones: [{ parent: -1 }],
  meshes: [{ name: 'Hull', collision: true, bone: 0, subs: [{ geometry: { nVerts: pos.length / 3, vertices: { pos }, indices } }] }]
});

const single = new Float32Array(1);
const middleOf = (shape, triangle, axis) => {
  const { T } = shape,
    at = triangle * 9 + axis;
  single[0] = (T[at] + T[at + 3] + T[at + 6]) / 3;
  return single[0];
};

for (const [count, grid] of [
  [1, 0.01],
  [5, 0.01],
  [33, 5],
  [400, 0.01],
  [3000, 10]
]) {
  const shape = collisionOf(modelOf(count, grid)),
    { order, box, left, right, first, count: held } = shape;

  // ---- every triangle once ----
  assert.deepEqual(
    [...order].sort((a, b) => a - b),
    Array.from({ length: count }, (_, i) => i),
    'each triangle is in the shape once'
  );

  // ---- the order a plain sort gives ----
  const plain = Array.from({ length: count }, (_, i) => i);
  let checked = 0;
  const walk = (node, lo, hi) => {
    if (left[node] < 0) {
      assert.deepEqual([first[node], held[node]], [lo, hi - lo], 'a last box holds its part of the order');
      checked += hi - lo;
      return;
    }
    const wide = [0, 1, 2].map(axis => box[node * 6 + 3 + axis] - box[node * 6 + axis]),
      axis = wide[0] >= wide[1] && wide[0] >= wide[2] ? 0 : wide[1] >= wide[2] ? 1 : 2,
      part = plain.slice(lo, hi).sort((a, b) => middleOf(shape, a, axis) - middleOf(shape, b, axis)),
      middle = (lo + hi) >> 1;
    part.forEach((triangle, i) => (plain[lo + i] = triangle));
    walk(left[node], lo, middle);
    walk(right[node], middle, hi);
  };
  walk(0, 0, count);
  assert.equal(checked, count, 'the last boxes hold every triangle');
  assert.deepEqual([...order], plain, 'the order is the one of a plain sort, level ones as they came');

  // ---- the nearest hit ----
  if (count > 400) continue;
  const alone = Array.from({ length: count }, (_, i) => modelWith(shape.T.slice(i * 9, i * 9 + 9), [0, 1, 2])).map(collisionOf);
  for (let shot = 0; shot < 60; shot++) {
    const from = [random() * 300 - 150, random() * 200 - 100, random() * 100 - 50],
      way = [random() * 300 - 150 - from[0], random() * 200 - 100 - from[1], random() * 100 - 50 - from[2]],
      hits = alone.map(one => meshHit(one, ...from, ...way)).filter(along => along >= 0);
    assert.equal(meshHit(shape, ...from, ...way), hits.length ? Math.min(...hits) : -1, 'the shape finds the nearest triangle');
  }
}
console.log('hull shapes ok');
