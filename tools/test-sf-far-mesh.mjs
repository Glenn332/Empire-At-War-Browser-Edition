// Far ships' simpler hulls (farmesh.js): fewer triangles, nothing moved by more than a cell, and no holes where a hull is
// made of small loose pieces.
import assert from 'node:assert';
import { farIndex } from '../public/js/game/farmesh.js';

// a ball of `n` by `2n` patches, with its vertices shared or each triangle on its own
function ball(n, loose) {
  const pos = [],
    index = [],
    at = (i, j) => {
      const a = (i / n) * Math.PI,
        b = (j / n) * Math.PI;
      return [Math.sin(a) * Math.cos(b), Math.sin(a) * Math.sin(b), Math.cos(a)];
    };
  for (let i = 0; i <= n; i++) for (let j = 0; j <= 2 * n; j++) pos.push(...at(i, j));
  for (let i = 0; i < n; i++)
    for (let j = 0; j < 2 * n; j++) {
      const a = i * (2 * n + 1) + j,
        b = a + 2 * n + 1;
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  if (!loose) return { pos: Float32Array.from(pos), index: Uint32Array.from(index) };
  return { pos: Float32Array.from(index.flatMap(v => pos.slice(v * 3, v * 3 + 3))), index: Uint32Array.from(index, (_, i) => i) };
}
const areaOf = (pos, index) => {
  let all = 0;
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map(k => [...pos.subarray(index[t + k] * 3, index[t + k] * 3 + 3)]),
      u = b.map((v, i) => v - a[i]),
      v = c.map((w, i) => w - a[i]);
    all += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
  }
  return all;
};

const b = ball(100, false),
  size = 2 / 40,
  far = farIndex(b.pos, b.index, size);
assert(far && far.length < b.index.length * 0.5, 'a fine ball has fewer than half its triangles');
assert(far.every(v => v < b.pos.length / 3), 'of its own vertices');
assert(Math.abs(areaOf(b.pos, far) / areaOf(b.pos, b.index) - 1) < 0.05, 'and the same surface');

// (every triangle alone and smaller than a cell: simplified it would be gone)
const l = ball(100, true);
assert.equal(farIndex(l.pos, l.index, 2 / 20), null, 'a ball of small loose pieces stays whole');
// (a coarse one has nothing to give)
const c = ball(8, false);
assert.equal(farIndex(c.pos, c.index, 2 / 256), null, 'a coarse ball stays as it is');
console.log(`sf far mesh ok: ${b.index.length / 3} -> ${far.length / 3} triangles`);
