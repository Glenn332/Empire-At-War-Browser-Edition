// The battle beyond a Fleet Battle's own (public/js/game/sfbackdrop.js): the same for everyone in a battle, another in the next one, clear of the map and its
// planets, spread out, and drawn within its batches.
import assert from 'node:assert/strict';
import * as THREE from '../public/vendor/three/build/three.module.js';
import { ICONIC, KNOWN, layBackdrop, seedOf, shipAt, SfBackdrop } from '../public/js/game/sfbackdrop.js';

const min = { x: -19600, y: -19600 },
  max = { x: 19600, y: 19600 },
  floors = [{ x: 0, y: 45000, r: 14000, top: 2000 }, { x: 3000, y: 0, r: 60000, top: -9000 }],
  lay = name => layBackdrop(seedOf(name), min, max, { floors });
const a = lay('one');
assert.deepEqual(a, lay('one'), 'one seed gives one battle');
// How full each of 8 ways round and 3 heights is, in 30 battles: never the same twice, and never empty.
const fills = Array.from({ length: 30 }, (_, n) => {
  const { ships } = lay('battle ' + n),
    v = new Array(24).fill(0);
  assert.ok(ships.length > 1600, `battle ${n}: ${ships.length} ships`);
  for (const s of ships) v[(Math.floor(((Math.atan2(s.y, s.x) + Math.PI) / (2 * Math.PI)) * 8) % 8) + 8 * (s.z < -3000 ? 0 : s.z > 3000 ? 2 : 1)] += 1 / ships.length;
  return v;
});
const apart = [];
for (let i = 0; i < 30; i++) for (let j = 0; j < i; j++) apart.push(fills[i].reduce((n, v, k) => n + Math.abs(v - fills[j][k]), 0) / 2);
apart.sort((x, y) => x - y);
console.log(`between two battles ${(100 * apart[apart.length >> 1]).toFixed(0)}% of the ships are in another part of the sky (at least ${(100 * apart[0]).toFixed(0)}%)`);
assert.ok(apart[0] > 0.05 && apart[apart.length >> 1] > 0.12);
// (and no way round is ever left empty: each of the 8 has at least a third of its even share)
for (const v of fills) for (let k = 0; k < 8; k++) assert.ok(v[k] + v[k + 8] + v[k + 16] > 1 / 24, 'a thin side of the sky');
assert.ok(a.ships.length > 1600, `${a.ships.length} ships`);
for (const [i, f] of a.spots.entries()) assert.ok(a.ships.slice(f.first, f.first + f.count).every(s => s.spot === i));

const p = { x: 0, y: 0, z: 0 };
for (const s of a.ships)
  for (const t of [0, 100, 400, 900, 1500]) {
    shipAt(s, t, p);
    const out = Math.max(Math.abs(p.x), Math.abs(p.y)) - 19600;
    assert.ok(out > 1400 + s.length || Math.abs(p.z) > 8500, 'a ship is past the furthest a pilot can fly');
    for (const f of floors) assert.ok(Math.hypot(p.x - f.x, p.y - f.y, p.z - f.top + f.r) > f.r, 'and in no planet');
  }
// The map's other things (a planet beside the map, one over it, a station far off): no ship, its drift or its craft reaches into
// them, the longest included; and a ball round the whole map would empty the sky, so such a one is never given.
{
  const solids = [{ x: -42000, y: 5000, z: -2000, r: 16000 }, { x: 8000, y: -9000, z: 21000, r: 9000 }, { x: 30000, y: 30000, z: 800, r: 2500 }],
    lengths = [[300, 900, 2400, 16000], [300, 900, 2400, 16000]],
    { ships } = layBackdrop(seedOf('solids'), min, max, { floors, solids, lengths });
  assert.ok(ships.length > 1500, `${ships.length} ships with solids`);
  for (const s of ships) {
    for (const b of solids) assert.ok(Math.hypot(s.x - b.x, s.y - b.y, s.z - b.z) > b.r + s.length / 2 + s.far, 'a ship reaches into a thing on the map');
    const out = Math.max(Math.abs(s.x), Math.abs(s.y)) - 19600 - s.far - s.length / 2;
    assert.ok(out > 1400 || Math.abs(s.z) - s.far - s.length / 2 > 6400, 'a long ship reaches over the map');
  }
}
const share = (f, of = a.ships) => of.filter(f).length / of.length;
for (const [n, f] of Object.entries({ left: s => s.y > 19600, right: s => s.y < -19600, ahead: s => s.x > 19600, behind: s => s.x < -19600 })) assert.ok(share(f) > 0.06, `ships ${n}: ${share(f)}`);
assert.ok(Math.abs(share(s => s.side) - 0.5) < 0.15, 'the sides are about even');
// A melee, not a scatter: ships nearly level, in layers, in close fights that each have both sides in them.
for (const s of a.ships) {
  assert.ok(Math.abs(s.dz) < 0.12 && Math.abs(s.roll) < 0.15, 'a ship is nearly level');
  assert.ok(s.z > -25000 && s.z < 25000, `in a layer: ${s.z}`);
}
const fights = a.spots.map((_, i) => a.ships.filter(s => s.spot === i));
assert.ok(fights.length > 45 && share(g => g.length >= 6, fights) > 0.6, `${fights.length} fights`);
assert.ok(share(g => g.some(s => s.side) && g.some(s => !s.side), fights) > 0.9, 'both sides are in each');
// No rows or stacks: hardly a ship has one of its own kind beside it that points its way.
const beside = (s, o) => o !== s && Math.hypot(o.x - s.x, o.y - s.y, o.z - s.z) < 4500,
  oneWay = (s, o) => s.dx * o.dx + s.dy * o.dy > 0.93;
for (const lengths of [undefined, [12, 17].map(n => Array.from({ length: n }, (_, i) => 200 + 150 * i))]) {
  const fame = lengths?.map(l => l.map((_, i) => (i === l.length - 3 ? ICONIC : i % 4 ? 1 : KNOWN))),
    of = layBackdrop(seedOf('three'), min, max, { floors, lengths, fame }).ships,
    twins = share(s => of.some(o => beside(s, o) && oneWay(s, o) && o.side === s.side && o.kind === s.kind), of),
    same = of.reduce((n, s) => n + of.filter(o => beside(s, o) && oneWay(s, o)).length, 0) / of.reduce((n, s) => n + of.filter(o => beside(s, o)).length, 0);
  console.log(`alike side by side: ${(100 * twins).toFixed(1)}% of ships, pointing one way: ${(100 * same).toFixed(1)}% of pairs (by chance 12%)`);
  if (fame)
    for (const side of [0, 1]) {
      const best = share(s => s.kind === lengths[side].length - 3, of.filter(s => s.side === side));
      console.log(`side ${side}: its best-known ship is ${(100 * best).toFixed(0)}% of its ships`);
      assert.ok(best > 0.12 && best < 0.4);
    }
  assert.ok(twins < (lengths ? 0.02 : 0.06) && same < 0.09);
}
assert.ok(share(s => s.z < -3000) > 0.15 && share(s => s.z > 3000) > 0.15, 'under the battle and over it');
assert.ok(share(s => s.z > 6000 && Math.abs(s.x) < 19600 && Math.abs(s.y) < 19600) > 0.02, 'right over the map too');
assert.ok(share(s => s.foe >= 0) > 0.9, 'nearly all have an enemy in range');
assert.ok(share(s => s.length >= 900) > 0.45, 'many are large');

// Drawn over a quarter of an hour: every number is sound, it stays within its batches, and there is always some firing.
let glows = 0,
  bolts = 0,
  smoke = 0,
  most = [0, 0, 0],
  least = Infinity;
const sound = v => v.forEach(n => assert.ok(Number.isFinite(n)));
const b = new SfBackdrop(a, { begin: () => (glows = 0), add: (...v) => (sound(v), glows++), end() {} }, { begin: () => (bolts = 0), add: (...v) => (sound(v), bolts++), end() {} }, [[1, 0, 0], [0, 1, 0]], { begin: () => (smoke = 0), add: (...v) => (sound(v), smoke++), end() {} });
let ms = 0,
  frames = 0;
for (let t = 0; t < 900; t += 3.7) {
  const from = performance.now();
  b.frame(t);
  ms += performance.now() - from;
  frames++;
  most = [Math.max(most[0], glows), Math.max(most[1], bolts), Math.max(most[2], smoke)];
  if (t > 20) least = Math.min(least, bolts);
}
assert.ok(most[0] < 12000 && most[1] < 5000 && most[2] < 10000, `at most ${most}`);
assert.ok(least > 50, `at least ${least} bolts`);
// Battle lines: each fleet on its own side but for the front, about as large as the other, formed up behind it facing the
// enemy, with some firing across and no shot through the part of the map that is flown in, nor through a planet.
for (const name of ['one', 'two', 'three']) {
  const l = layBackdrop(seedOf(name), min, max, { floors, lines: true }),
    formed = l.ships.filter(s => l.spots[s.spot].formed),
    long = l.ships.filter(s => s.long),
    of = side => l.ships.filter(s => s.side === side).length;
  assert.deepEqual(l, layBackdrop(seedOf(name), min, max, { floors, lines: true }), 'one seed gives one battle');
  assert.ok(l.ships.length > 2600, `${l.ships.length} ships`);
  assert.ok(Math.abs(of(0) - of(1)) < 0.12 * l.ships.length, `sides ${of(0)} and ${of(1)}`);
  for (const s of formed) {
    assert.ok(s.side ? s.x > 5000 : s.x < -5000, 'a formed-up ship is behind its own front');
    assert.ok((s.side ? -s.dx : s.dx) > 0.9, 'and faces the enemy');
  }
  assert.ok(l.ships.filter(s => !l.spots[s.spot].formed).every(s => Math.abs(s.x) < 17000), 'the fights are all at the front');
  assert.ok(long.length > 150, `${long.length} fire across`);
  for (const s of long) {
    const foe = l.ships[s.foe];
    assert.notEqual(foe.side, s.side);
    for (let k = 0; k <= 200; k++) {
      const [x, y, z] = ['x', 'y', 'z'].map(c => s[c] + ((foe[c] - s[c]) * k) / 200);
      assert.ok(Math.abs(x) > max.x + 3000 || Math.abs(y) > max.y + 3000 || Math.abs(z) > 7000, 'no shot goes through where pilots fly');
      assert.ok(floors.every(f => Math.hypot(x - f.x, y - f.y, z - f.top + f.r) > f.r), 'nor through a planet');
    }
  }
  let count = [0, 0, 0],
    top = [0, 0, 0];
  const tally = k => ({ begin: () => (count[k] = 0), add: (...v) => (sound(v), count[k]++), end() {} }),
    d = new SfBackdrop(l, tally(0), tally(1), [[1, 0, 0], [0, 1, 0]], tally(2));
  for (let t = 0; t < 600; t += 7.3) {
    d.frame(t);
    top = top.map((v, k) => Math.max(v, count[k]));
  }
  assert.ok(top[0] < 12000 && top[1] < 7000 && top[2] < 10000, `at most ${top}`);
  console.log(`battle lines: ${l.ships.length} ships (${of(0)} and ${of(1)}), ${formed.length} formed up, ${long.length} firing across, up to ${top} glows, bolts, smoke`);
}

// Leaving out what is outside the view changes nothing in it: from 60 places and ways, all that touches the view is still drawn.
const drawn = [],
  into = kind => ({ begin() {}, end() {}, add: (...v) => drawn.push([kind, ...v]) }),
  c = new SfBackdrop(a, into('glow'), into('bolt'), [[1, 0, 0], [0, 1, 0]], into('smoke')),
  cam = new THREE.PerspectiveCamera(55, 3440 / 1440, 20, 200000),
  view = new THREE.Frustum(),
  look = new THREE.Vector3(),
  ball = new THREE.Sphere(),
  line = new THREE.Vector3();
let all = 0,
  kept = 0,
  msAll = 0,
  msKept = 0;
const touches = ([kind, ...v]) => {
  // (a bolt: any of many points along it, so that none is missed)
  if (kind !== 'bolt') return view.intersectsSphere(ball.set(line.set(v[0], v[1], v[2]), v[3] * Math.SQRT2));
  for (let k = 0; k <= 20; k++) if (view.intersectsSphere(ball.set(line.set(v[0] + ((v[3] - v[0]) * k) / 20, v[1] + ((v[4] - v[1]) * k) / 20, v[2] + ((v[5] - v[2]) * k) / 20), v[6]))) return true;
  return false;
};
for (let i = 0; i < 60; i++) {
  const t = 40 + i * 13.3;
  cam.position.set(15000 * Math.sin(i * 2.1), 15000 * Math.cos(i * 1.3), 5000 * Math.sin(i * 0.7));
  cam.rotation.set(i * 0.9, i * 0.53, i * 1.7);
  cam.updateMatrixWorld();
  view.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
  cam.getWorldDirection(look);
  drawn.length = 0;
  let from = performance.now();
  c.frame(t, cam.position, look);
  msAll += performance.now() - from;
  all += drawn.length;
  const want = drawn.filter(touches).map(String).sort();
  drawn.length = 0;
  from = performance.now();
  c.frame(t, cam.position, look, view.planes);
  msKept += performance.now() - from;
  kept += drawn.length;
  assert.deepEqual(drawn.filter(touches).map(String).sort(), want, `view ${i}: all that touches it is drawn`);
}
console.log(`view test: ${Math.round(all / 60)} things a frame before, ${Math.round(kept / 60)} now; ${(msAll / 60).toFixed(2)} -> ${(msKept / 60).toFixed(2)} ms`);
// A battle left behind ends its battle beyond and that one's thread (which would keep the whole battle in memory), and a
// battle left while it loads does not start another.
{
  const { Renderer } = await import('../public/js/game/render.js');
  globalThis.removeEventListener ??= () => {};
  const gone = [],
    batch = name => ({ mesh: { geometry: { dispose() {} }, material: { dispose: () => gone.push(name) } } });
  const r = Object.assign(Object.create(Renderer.prototype), {
    sfBackdrop: { glows: batch('glows'), bolts: batch('bolts'), smoke: batch('smoke') },
    sfBackdropArt: { dispose: () => gone.push('art') },
    sfBackdropLink: { stop: () => gone.push('thread') },
    backdrops: 1,
    scene: { remove() {} },
    post: { resize() {} },
    dom: { remove() {} },
    overlay: { remove() {} },
    renderer: {}
  });
  r.dispose(true);
  assert.deepEqual(gone, ['glows', 'bolts', 'smoke', 'art', 'thread']);
  assert.ok(!r.sfBackdropLink && !r.sfBackdrop && r.backdrops === 0);
  r.updateSfBackdrop({ starfighterMode: { kind: 'bf2_fleet_battle', teamState: new Map([[0, {}], [1, {}]]) } }, 0, null);
  assert.ok(!r.sfBackdrop, 'none after the battle was left');
}
console.log(`sf backdrop ok: ${a.ships.length} ships, ${a.spots.length} hot spots, up to ${most[0]} glows, ${least}-${most[1]} bolts, ${most[2]} of smoke, ${(ms / frames).toFixed(2)} ms a frame here`);
