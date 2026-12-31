// Ships a script flies round the hulls about them, past enemies and out by a clear way (shipsteering.js, shipcourse.js),
// into each other and out of the battle (shipram.js), and the fires and bursts that are only drawn.
import assert from 'node:assert/strict';
import { readBattleEffects } from '../public/js/game/battleeffects.js';
import { pairOf } from '../public/js/game/battleflak.js';
import { fireCount, wearAt, wornTo } from '../public/js/game/hullfires.js';
import { wayLeft } from '../public/js/game/jumpinghull.js';
import { flyCourse, jumpOut, setCourse } from '../public/js/game/shipcourse.js';
import { cutPower, ramState, startFall, startRam } from '../public/js/game/shipram.js';
import { hullsOf, isJumpClear } from '../public/js/game/shipsteering.js';
import { parseXML } from '../public/js/xml.js';

const STEP = 1 / 30;
let number = 0;
const ship = (x, y, more) => ({
  id: ++number, x, y, z: 0, heading: 0, pitch: 0, roll: 0, speed: 0, maxSpeed: 40, accel: 10, deceleration: 15, isMobile: true, turnRate: 0.25, hitA: 60, hitB: 20, hitC: 15, hitZ: 0, health: 100,
  player: { id: 0, team: 0 }, type: { bool: () => false }, syncObj() {}, ...more
});
const battle = units => ({
  time: 0, units, min: { x: -6000, y: -6000 }, max: { x: 6000, y: 6000 }, recountPop() {},
  removeUnit(unit) { unit.dead = unit.gone = true; },
  kill(unit) { unit.dead = unit.broken = true; },
  meshStep: () => -1
});
function fly(world, seconds, watch = () => false) {
  for (let i = 0; i < seconds * 30; i++) {
    world.time += STEP;
    for (const unit of world.units) if (unit.scriptCourse && !unit.dead) flyCourse(world, unit, STEP);
    if (watch()) return true;
  }
  return false;
}
const isInside = (one, other) => Math.abs(one.x - other.x) < other.hitA && Math.abs(one.y - other.y) < other.hitB && Math.abs(one.z - other.z) < other.hitC;

// ---- round a hull in the way ----
const wall = ship(1200, 0, { hitA: 300, hitB: 300, hitC: 120 });
for (const steers of [false, true]) {
  const runner = ship(0, 0, { speed: 40 }),
    world = battle([runner, wall]);
  setCourse(runner, { x: 2600, y: 0, z: 0, speed: 40, steers, bank: 0.46 });
  let hit = false,
    lean = 0;
  const there = fly(world, 120, () => {
    hit ||= isInside(runner, wall);
    lean = Math.max(lean, Math.abs(runner.roll));
    return runner.x > 2300;
  });
  assert.equal(hit, !steers, steers ? 'it goes round' : 'without Steer it flies through as always');
  assert(there);
  if (steers) assert(lean > 0.02 && lean < 0.6, `it leans into its turns (${lean})`);
  else assert.equal(runner.pitch, 0);
}
// it flies on past its place
const past = ship(0, 0, { speed: 40 });
setCourse(past, { x: 300, y: 0, z: 0, speed: 40, steers: true });
fly(battle([past]), 12);
assert(past.speed > 15 && Math.hypot(past.x - 300, past.y) > 30);

// ---- beside an enemy ----
const duels = { reach: 800, pace: 0.3, lean: 0.07, least: 16, most: 20, rest: 26 };
const one = ship(0, 0, { speed: 20 }),
  foe = ship(200, 400, { player: { id: 1, team: 1 }, speed: 20, heading: Math.PI });
setCourse(one, { x: 5000, y: 0, z: 0, speed: 20, duels });
setCourse(foe, { x: -5000, y: 400, z: 0, speed: 20, duels });
fly(battle([one, foe]), 12);
assert(Math.abs(one.speed - 6) < 0.5 && one.roll > 0.04, 'slower, and toward the enemy on its left');
const alone = ship(0, 0, { speed: 20 });
setCourse(alone, { x: 5000, y: 0, z: 0, speed: 20, duels });
fly(battle([alone]), 12);
assert(alone.speed > 19 && alone.roll === 0);

// ---- out by a clear way ----
const leaver = ship(0, 0),
  ahead = ship(900, 0, { hitA: 200, hitB: 250 }),
  clear = battle([leaver, ahead]);
clear.time = 1;
assert.equal(isJumpClear(clear, leaver, 0), false);
assert.equal(hullsOf(clear).length, 2);
jumpOut(leaver, { findsWay: true });
let jumpedTo = null;
assert(fly(clear, 40, () => {
  if (leaver.scriptCourse.gone) jumpedTo ??= leaver.heading;
  return leaver.gone;
}));
assert(Math.abs(jumpedTo) > 0.3, 'it turned first');
const straight = ship(0, 0);
jumpOut(straight);
assert(fly(battle([straight]), 5.8, () => straight.gone) && straight.heading === 0);

// ---- into another ship ----
const rammer = ship(-600, 0, { hitA: 40, hitB: 15 }),
  target = ship(0, 0, { hitA: 200, hitB: 80 }),
  second = ship(0, 0, { x: 330, hitA: 200, hitB: 80 }),
  crash = battle([rammer, target, second]);
cutPower(target);
assert.equal(target.holdFire, true);
startRam(crash, rammer, target, { into: second, speed: 80, push: 20 });
const states = new Set();
assert(fly(crash, 90, () => states.add(ramState(rammer)) && ramState(rammer) === 'Met'), [...states].join());
assert.deepEqual([...states], ['Coming', 'Pushing', 'Met']);
assert(target.x > 50 && second.x === 330);
startFall(target, { from: second, depth: 500, floor: -Infinity });
assert(fly(crash, 90, () => target.dead));
assert(target.gone && target.z < -500 && target.pitch < -0.2);
// one that comes from above brings its nose down little by little
const diver = ship(-600, 0, { z: 120, hitA: 40, hitB: 15 }),
  prey = ship(0, 0, { hitA: 200, hitB: 80 }),
  dive = battle([diver, prey]);
startRam(dive, diver, prey, { speed: 80, push: 20 });
let nose = 0,
  tip = 0;
fly(dive, 3, () => {
  tip = Math.max(tip, Math.abs(diver.pitch - nose));
  nose = diver.pitch;
});
assert(nose < -0.15 && tip < 0.004, `its nose is at ${nose} and moved ${tip} at most in a step`);
// over a ship it breaks up, and a ram whose target is gone fails
const above = ship(0, 0, { z: 900 }),
  below = ship(0, 0, { hitA: 300, hitB: 300 });
startFall(above, { depth: 3500, floor: -Infinity });
assert(fly(battle([above, below]), 60, () => above.dead) && above.broken);
const late = ship(-600, 0),
  lost = ship(0, 0);
startRam(battle([late, lost]), late, lost, { speed: 80, push: 20 });
lost.dead = true;
fly(battle([late, lost]), 1);
assert.equal(ramState(late), 'Failed');
setCourse(target, { x: 0, y: 0, z: 0, speed: 10 });

// ---- what is only drawn ----
const effects = readBattleEffects(parseXML('<Battle_Effects><Shots Ship_Size="0.85" /><Flak Every="1 2" Reach="9 3" /><Hull_Fires Worn="0.2 0.6" Fire="P_A" /><Hyperspace_Streaks Stretch="Yes" /></Battle_Effects>').child('Battle_Effects'));
assert.equal(effects.Shots.shipSize, 0.85);
assert.deepEqual([effects.Flak.every, effects.Flak.reach], [[1, 2], [400, 3200]]);
assert.equal(effects.Hyperspace_Streaks.stretch, true);
assert.deepEqual([effects.Hull_Fires.least, effects.Hull_Fires.most, effects.Hull_Fires.fire], [0.2, 0.6, 'P_A']);
const fires = { least: 0.1, most: 0.5, wrecks: 0.05, fresh: 0.25, after: [500, 1500] };
const ends = Array.from({ length: 2000 }, (_, id) => wornTo(id, fires));
assert(ends.every(end => end >= 0 && end <= 1));
assert(Math.abs(ends.filter(end => end === 1).length / 2000 - 0.05) < 0.03);
assert(wearAt(7, 10, false, fires) < wearAt(7, 400, false, fires) && wearAt(7, 1e5, false, fires) === wornTo(7, fires));
assert.deepEqual([fireCount(20), fireCount(500), fireCount(9000)], [8, 20, 60]);
assert(wayLeft(1000, 0) > wayLeft(1000, 5) && wayLeft(1000, 200) === 0);
const enemies = [ship(0, 0), ship(1000, 0, { player: { id: 1, team: 1 } })];
assert.equal(pairOf(enemies, [400, 3200]).length, 2);
assert.equal(pairOf(enemies, [2000, 3200]), null);
console.log('ship steering ok');
