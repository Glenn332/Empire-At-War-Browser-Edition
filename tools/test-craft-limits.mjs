// How far craft can fly: the edge of the battle, or past it with the rule Past_Edge, the same for people and computer pilots.
//   node tools/test-craft-limits.mjs
import assert from 'node:assert/strict';
import { ControlRules } from '../public/js/game/controlrules.js';
import { craftLimits, isNearLimits } from '../public/js/game/craftlimits.js';
import { putCraft } from '../public/js/game/craftplace.js';
import { FighterMoves } from '../public/js/game/fightermoves.js';

const STEP = 1 / 30,
  world = {
    obstacles: [],
    obstacleGrid: null,
    ahead: null,
    min: { x: -3000, y: -2000 },
    max: { x: 3000, y: 2000 },
    flight: () => ({ follow: 90, lift: 1.4, roll: 3, thrust: 260, bank: 1 })
  },
  craft = () => ({
    id: 1,
    isFighter: true,
    x: 2000,
    y: 0,
    z: 0,
    heading: 0,
    pitch: 0,
    roll: 0,
    speed: 300,
    maxSpeed: 300,
    turnRate: 1.6,
    accel: 100,
    mods: { speed: 1, turn: 1 },
    fstate: {},
    syncObj() {}
  });

// flies out as far as it can
function farthest() {
  const unit = craft(),
    moves = new FighterMoves(world);
  for (let time = 0; time < 30; time += STEP) {
    moves.request(unit, 50000, 0, 0, 0, 300, NaN, 1, false, true, NaN);
    moves.run(STEP);
  }
  return unit.x;
}

assert.deepEqual(craftLimits(world), { minX: -3000, minY: -2000, maxX: 3000, maxY: 2000 }, 'the edge of the battle');
assert.equal(farthest(), 3000);
world.controlRules = new ControlRules();
assert.equal(farthest(), 3000, 'the same until a script asks');

world.controlRules.set('Past_Edge', 1500);
const limits = craftLimits(world);
assert.deepEqual(limits, { minX: -4500, minY: -3500, maxX: 4500, maxY: 3500 });
assert.equal(farthest(), 4500, 'computer pilots follow as far');
assert.equal(isNearLimits({ x: 3700, y: 0 }, limits, 700), false);
assert.equal(isNearLimits({ x: 3900, y: 0 }, limits, 700), true, 'told to turn back');
assert.equal(isNearLimits({ x: 0, y: -3000 }, limits, 700), true);

const moved = craft();
putCraft(world, moved, { x: 9000, y: -2500 });
assert.deepEqual([moved.x, moved.y], [4500, -2500], 'a script can put one there');
world.controlRules.set('Past_Edge', 1e9);
assert.equal(craftLimits(world).maxX, 23000, 'within reason');
console.log('craft limits ok');
