// A Fleet Battle ship's battle damage (sfdamage.js): how worn ships end up, that it only builds up, and that its fires are
// on the hull, in the same places on every page.
import assert from 'node:assert/strict';
const { hullPlaces, rollWear, share, wearOf } = await import('../public/js/game/sfdamage.js');

let s = 7;
const roll = () => (s = (s * 16807) % 2147483647) / 2147483647,
  ships = Array.from({ length: 4000 }, (_, i) => ({ sfSince: 100, sfWear: rollWear(roll, i % 2 === 0) }));
const end = ships.map(u => wearOf(u, 1e6)),
  burning = end.filter(w => w === 1).length / ships.length;
assert(burning > 0.03 && burning < 0.07, `about one ship in twenty burns all over (${(burning * 100).toFixed(1)}%)`);
const unhurt = end.filter(w => w < 0.09).length / ships.length;
assert(unhurt > 0.2 && unhurt < 0.3, `about a quarter end up only scratched (${(unhurt * 100).toFixed(1)}%)`);
assert(end.every(w => w === 1 || w < 0.09 || (w >= 0.1 && w <= 0.5)), 'the rest end up worn, not burning all over');
for (const u of ships.slice(0, 200)) {
  let was = wearOf(u, 0);
  for (let t = 100; t < 900; t += 20) {
    const now = wearOf(u, t);
    assert(now >= was, 'a ship never mends');
    was = now;
  }
}
assert.equal(wearOf({}, 5), 0, 'a ship with no wear has none');
assert(wearOf({ sfWear: [0, 0.2, 400], sfSince: 0, sfCrippled: { next: 0 } }, 1) >= 0.85, 'a crippled ship burns');
const doomed = { sfWear: [0, 0.2, 400], sfSince: 0, sfDoom: { at: 24, burn: 14 } };
assert(wearOf(doomed, 24) === 1 && wearOf(doomed, 10) >= 0.85, 'and so does one breaking up');

// A box's faces: every place is on one of them, and a larger face has more of them.
const quad = (a, b, c, d) => [...a, ...b, ...c, ...a, ...c, ...d],
  T = Float32Array.from([...quad([0, 0, 0], [100, 0, 0], [100, 10, 0], [0, 10, 0]), ...quad([0, 0, 0], [0, 10, 0], [0, 10, 10], [0, 0, 10])]),
  P = hullPlaces({ T }, 42, 600);
let top = 0;
for (let i = 0; i < 600; i++) {
  const [x, y, z] = P.subarray(i * 3, i * 3 + 3);
  assert(Math.abs(x) < 1e-3 || Math.abs(z) < 1e-3, 'on the hull');
  assert(x >= 0 && x <= 100.01 && y >= -0.01 && y <= 10.01 && z >= 0 && z <= 10.01, 'within it');
  if (Math.abs(z) < 1e-3) top++;
}
assert(top > 500 && top < 590, `spread by area (${top} of 600 on the face with ten of the eleven parts)`);
assert.deepEqual([...hullPlaces({ T }, 42, 9)], [...P.subarray(0, 27)], 'the same places every time');
assert.notDeepEqual([...hullPlaces({ T }, 43, 9)], [...P.subarray(0, 27)], "another ship's are its own");
assert.equal(hullPlaces({ T: new Float32Array(9) }, 1, 3), null, 'a hull with no surface has none');
assert(share(1, 2) === share(1, 2) && share(1, 2) !== share(2, 1));
console.log('sf damage ok');
