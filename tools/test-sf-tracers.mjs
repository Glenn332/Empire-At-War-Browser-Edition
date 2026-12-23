// A bullet's tracer (sfshotstyles.js), without the game: the front one is the shot itself, the rest of its burst follows
// behind it, none reaches back past the gun or on past where the shot landed, and all are gone soon after. Runs on CI.
import assert from 'node:assert/strict';
globalThis.location ||= { search: '' };
globalThis.addEventListener ||= () => {};
const { ShotStyles } = await import('../public/js/game/sfshotstyles.js');

const S = new ShotStyles(),
  sprites = { add() {} },
  none = { add: () => assert.fail('a tracer is not drawn in the old streaks') };
let drawn = [];
const threads = { add: (x, y, z, dx, dy, dz, wide, long) => drawn.push({ x, long, wide }) };
const style = { color: [1, 0.5, 0.1], tracer: { wide: 2, long: 60, rounds: 4, apart: 80, stray: 3 }, muzzle: { size: 0, secs: 0.01, color: [1, 1, 1], core: 0 } };
const shot = { def: { _sfStyle: style }, x: 0, y: 0, z: 0, sx: 0, sy: 0, sz: 0, vx: 1800, vy: 0, vz: 0, speed: 1800, age: 0.3 };
const HIT = 900;
let stamp = 0,
  most = 0,
  after = 0;
const world = {};
for (let f = 0; f < 90; f++) {
  drawn = [];
  S.begin(world, 1 / 60, { x: 0, y: -500, z: 0 }, -1, threads);
  shot.x += 30;
  if (shot.x <= HIT) S.draw(shot, sprites, none, ++stamp);
  else stamp++;
  S.end(sprites, none, stamp);
  if (shot.x <= HIT) assert.ok(drawn.some(d => d.x === shot.x) , 'the front one is the shot');
  else if (drawn.length) after = shot.x;
  most = Math.max(most, drawn.length);
  for (const d of drawn) {
    assert.ok(d.x <= HIT + 1e-6, 'none past where it landed');
    assert.ok(d.x - d.long >= -1e-6, 'none back past the gun');
  }
}
assert.equal(most, 4, 'the whole burst is seen');
assert.ok(after > HIT && after < HIT + 360, 'the rest fly on to where it landed, and no further');
assert.equal(S.bursts.length, 0, 'nothing kept');
console.log('sf tracers: ok');
