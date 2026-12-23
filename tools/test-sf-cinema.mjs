// The Starfighter modes' cutscene camera (sfcinema.js), without the game: every shot style puts the camera somewhere
// sensible and looking at its subject, cuts never repeat a style back to back, a long shot is broken up, and the
// opening shows each side its own fleet first. Runs on CI (no game install needed).
import assert from 'node:assert/strict';
import { actionNear, directShots, frameShot, openingShots, startNow } from '../public/js/game/sfcinema.js';

// a camera that remembers where it was put and what it looked at
const cam = () => ({
  position: { set(x, y, z) { Object.assign(this, { x, y, z }); } },
  up: { set() {} },
  lookAt(x, y, z) { this.look = { x, y, z }; }
});
const ship = (id, x, y, extra = {}) => ({ id, x, y, z: 0, heading: 0, hitA: 600, speed: 20, dead: false, ...extra });

// every style: finite, clear of the hull it watches, and looking somewhere near it
const big = ship(1, 0, 0);
for (const style of ['orbit', 'flyby', 'belly', 'crane', 'track', 'pair', 'arrive']) {
  const c = cam(),
    shot = { style, unit: big, other: ship(2, 4000, 0), x: 0, y: 0, z: 0, heading: 0, side: 0.6, dur: 4 };
  for (const t of [0, 1.5, 3.9]) {
    frameShot(c, shot, t);
    const p = c.position;
    assert(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z), `${style}: a place`);
    const d = Math.hypot(p.x - big.x, p.y - big.y, p.z - big.z);
    assert(d > big.hitA * 0.45, `${style}: clear of the hull (${d.toFixed(0)})`);
    assert(d < big.hitA * 12 + 400, `${style}: near enough to see it (${d.toFixed(0)})`);
    assert(Number.isFinite(c.look.x), `${style}: looks somewhere`);
  }
}

// a subject that has gone stays where it was last seen
{
  const c = cam(),
    u = ship(3, 100, 200),
    shot = { style: 'orbit', unit: u, side: 0.6, dur: 4 };
  frameShot(c, shot, 0);
  u.dead = true;
  u.x = 99999;
  frameShot(c, shot, 1);
  assert(Math.abs(c.look.x - 100) < 1, 'holds on where it was');
}

// the director: no style twice running, and a long shot split in two
const world = { units: [big, ship(4, 2000, 0, { hitA: 300 })] };
const shots = directShots(world, [{ at: 0, unit: big, side: 0.6 }, { at: 8, unit: world.units[1], side: -0.6 }], 12);
for (let i = 1; i < shots.length; i++) assert.notEqual(shots[i].style, shots[i - 1].style, 'a new angle at each cut');
assert(shots.length >= 3, 'the 8 s shot is broken up');
assert(shots.every((s, i) => i === 0 || s.at >= shots[i - 1].at), 'in order');

// a shot started early runs until it would have ended; one whose subject has gone is not started
{
  const s = { at: 8, dur: 4, unit: ship(5, 0, 0) };
  assert(startNow(s, 6));
  assert.deepEqual([s.at, s.dur], [6, 6]);
  assert(!startNow({ at: 8, dur: 4, unit: ship(6, 0, 0, { dead: true }) }, 6));
  assert(!startNow(undefined, 6));
}

// a fight near a place: a starfighter with an enemy close on it
{
  const A = { team: 'a', id: 1 },
    B = { team: 'b', id: 2 };
  const f = (id, x, player) => ({ id, x, y: 0, z: 0, heading: 0, isFighter: true, player, dead: false });
  const w = { units: [f(10, 0, A), f(11, 300, B), f(12, 5000, A)] };
  const got = actionNear(w, { x: 0, y: 0 });
  assert(got && got[1], 'finds a fight');
  assert.notEqual(got[0].id, 12, 'not the craft alone far off');
}

// the opening: each side sees its own fleet first
{
  const T = [{ id: 0 }, { id: 1 }];
  const arriving = (id, team, x, hold) => ({ ...ship(id, x, 0, { hitA: 500 }), player: { team: T[team] }, hyper: { f: 0, tx: x, ty: 0, h: 0, holdUntil: hold } });
  const units = [arriving(20, 0, -3000, 0.2), arriving(21, 1, 3000, 0.7)];
  const mode = {
    kind: 'flash_action',
    teamState: new Map([
      [0, { team: T[0], index: 0, anchor: { x: -3000, y: 0, heading: 0 } }],
      [1, { team: T[1], index: 1, anchor: { x: 3000, y: 0, heading: Math.PI } }]
    ])
  };
  const w = { units, time: 0 };
  for (const side of [0, 1]) {
    const list = openingShots(w, mode, T[side], 7);
    assert.equal(list[0].x, side ? 3000 : -3000, `side ${side}: its own ship's arrival first`);
    assert.equal(list[list.length - 1].at + list[list.length - 1].dur, 7, 'fills the opening');
  }
}
console.log('sf cinema: ok');
