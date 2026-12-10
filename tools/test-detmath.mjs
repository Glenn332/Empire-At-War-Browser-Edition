// The battle math (public/js/detmath.js) must give the same bits in every browser and every release. These checks pin
// its answers: a change that moves any of them makes players on the new build disagree with the old one, and the
// lobby (mathcheck.js) would then refuse to pair builds that share a version number.
import assert from 'node:assert/strict';
import * as D from '../public/js/detmath.js';

// installed on import
for (const k of ['sin', 'cos', 'tan', 'atan', 'atan2', 'asin', 'acos', 'exp', 'log', 'log2'])
  assert.equal(Math[k], D[k], `Math.${k} is ours`);

// the same answers as Chromium 156, Edge 158 and Node 24 gave when this was written
assert.equal(D.mathFingerprint(), 'c3b670e9');
let h = 0;
for (let i = 0; i < 2e6; i++) {
  const x = ((i * 7.123456789) % 1e7) - 5e6 + i * 1e-7;
  h =
    (h * 31 +
      ((D.sin(x) * 1e9) | 0) +
      ((D.atan2(x, i - 1e6) * 1e9) | 0) +
      ((D.cos(x * 1e-3) * 1e9) | 0) +
      ((D.tan(x * 1e-4) * 1e6) | 0) +
      ((D.exp(x * 1e-6) * 1e9) | 0) +
      ((D.log(Math.abs(x) + 1) * 1e9) | 0) +
      ((D.asin((i % 2001) / 1000 - 1) * 1e9) | 0)) |
    0;
}
assert.equal(h, -2133968136);

// edges
assert.ok(Object.is(D.sin(-0), -0));
assert.ok(Object.is(D.atan2(0, -0), Math.PI) || D.atan2(0, -0) === 3.141592653589793);
assert.ok(Object.is(D.atan2(-0, 1), -0));
assert.equal(D.atan2(1, 0), Math.PI / 2);
assert.equal(D.atan2(-1, -Infinity), -Math.PI);
assert.ok(Number.isNaN(D.sin(Infinity)) && Number.isNaN(D.log(-1)) && Number.isNaN(D.asin(2)));
assert.equal(D.log(0), -Infinity);
assert.equal(D.exp(-Infinity), 0);
assert.equal(D.exp(710), Infinity);
for (let k = -1074; k <= 1023; k++) assert.equal(D.log2(2 ** k), k, `log2(2^${k})`);

// close to the browser's own math everywhere (within one unit in the last place)
const F = new Float64Array(1),
  B = new BigInt64Array(F.buffer);
const ord = v => {
  F[0] = v;
  const b = B[0];
  return b < 0n ? -(b & 0x7fffffffffffffffn) : b;
};
let s = 7;
const rnd = () => {
  s ^= s << 13;
  s ^= s >>> 17;
  s ^= s << 5;
  return (s >>> 0) / 4294967296;
};
const ref = await import('node:vm').then(vm => vm.runInNewContext('Math'));
for (const [k, gen] of [
  ['sin', () => (rnd() - 0.5) * 10 ** (rnd() * 8)],
  ['cos', () => (rnd() - 0.5) * 10 ** (rnd() * 8)],
  ['tan', () => (rnd() - 0.5) * 100],
  ['atan', () => (rnd() - 0.5) * 10 ** (rnd() * 10)],
  ['asin', () => rnd() * 2 - 1],
  ['acos', () => rnd() * 2 - 1],
  ['exp', () => (rnd() - 0.5) * 1400],
  ['log', () => 10 ** ((rnd() - 0.5) * 600)],
  ['log2', () => 10 ** ((rnd() - 0.5) * 600)]
]) {
  for (let i = 0; i < 20000; i++) {
    const x = gen(),
      a = D[k](x),
      b = ref[k](x);
    assert.ok(Math.abs(Number(ord(a) - ord(b))) <= 1, `${k}(${x}) = ${a}, the browser says ${b}`);
  }
}
for (let i = 0; i < 20000; i++) {
  const y = (rnd() - 0.5) * 10 ** (rnd() * 6),
    x = (rnd() - 0.5) * 10 ** (rnd() * 6),
    a = D.atan2(y, x),
    b = ref.atan2(y, x);
  assert.ok(Math.abs(Number(ord(a) - ord(b))) <= 1, `atan2(${y}, ${x}) = ${a}, the browser says ${b}`);
}
console.log('detmath ok');
