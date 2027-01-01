// Computer pilots who take cover from a direction or a place while a script says so, and who keep out of regions.
//   node tools/test-pilot-refuge.mjs
import assert from 'node:assert/strict';
import { isExposed } from '../public/js/game/battleevents.js';
import { CombatPilots } from '../public/js/game/combatpilots.js';
import { ControlRules, controlObject } from '../public/js/game/controlrules.js';
import { Crews } from '../public/js/game/crews.js';
import { readPilotLevels } from '../public/js/game/pilotlevels.js';
import { placeInCover } from '../public/js/game/pilotrefuge.js';
import { lookStep } from '../public/js/game/shooterbattle.js';

const STEP = 1 / 30,
  levels = readPilotLevels('<Computer_Pilots><Level Name="Plain"></Level></Computer_Pilots>'),
  SIDES = [
    { id: 0, team: 'A' },
    { id: 1, team: 'B' }
  ],
  type = { bool: () => false, behaviors: () => new Set() };
let number = 0;

function battle() {
  const world = { time: 1, units: [], projectiles: [], controlRules: new ControlRules(), flight: () => ({ follow: 90 }) };
  world.lookStep = (...line) => lookStep(world, ...line);
  for (const { id } of SIDES) world.controlRules.setPilots(id, 'Plain');
  const shooter = { world, me: null, lastBy: new WeakMap(), crews: new Crews(), flightLimits: { z: 3000 } },
    scripts = {
      world,
      game: {},
      of: value => value?.__entity || null,
      at: value => value?.__entity || (value?.__pos ? value : null),
      absent: () => undefined
    };
  return { world, pilots: new CombatPilots(shooter, levels), Control: controlObject(scripts) };
}
const craft = ({ world }, side, x, y, heading) => {
  const unit = { id: ++number, isFighter: true, player: SIDES[side], x, y, z: 0, heading, speed: 200, maxSpeed: 200, turnRate: 1.6 };
  Object.assign(unit, { health: 100, maxHealth: 100, shield: 0, maxShield: 0, fstate: { mode: 'form', mind: null, fireDelay: 1 } });
  unit.squad = { id: ++number, isSquad: true, fighters: [unit], mode: 'idle', isBomber: false };
  world.units.push(unit);
  return unit;
};
const hull = ({ world }, x, y, wide = 200) => {
  const box = [-wide, -wide, -wide, wide, wide, wide],
    unit = { id: ++number, x, y, z: 0, heading: 0, scale: 1, hitRadius: wide, lookBox: box, type, player: { id: -1, team: 'C' } };
  world.units.push(unit);
  return unit;
};
const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
function run(scene, seconds, each = () => {}) {
  for (let left = seconds; left > 0; left -= STEP) {
    scene.world.time += STEP;
    for (const unit of scene.world.units.filter(({ isFighter }) => isFighter)) {
      const order = scene.pilots.steer(unit, unit.maxSpeed),
        { x, y, z, v } = order || { x: unit.x + Math.cos(unit.heading), y: unit.y + Math.sin(unit.heading), z: unit.z, v: unit.maxSpeed },
        turn = wrap(Math.atan2(y - unit.y, x - unit.x) - unit.heading);
      unit.heading += Math.max(-unit.turnRate * STEP, Math.min(unit.turnRate * STEP, turn));
      unit.speed = v;
      unit.x += Math.cos(unit.heading) * v * STEP;
      unit.y += Math.sin(unit.heading) * v * STEP;
      unit.z += Math.max(-v * STEP, Math.min(v * STEP, z - unit.z)) * 0.5;
    }
    each();
  }
}
const wrapped = entity => ({ __entity: entity });

// ---- cover ----
const sun = { Facing: 180 };
{
  const scene = battle(),
    rock = hull(scene, 1500, 0),
    pilots = [craft(scene, 0, 0, 300, 0), craft(scene, 0, 300, -500, 1), craft(scene, 1, 2000, 800, 2)];
  const hidden = () => pilots.filter(unit => !isExposed(scene.world, unit, sun)).length;
  run(scene, 1);
  assert.equal(hidden(), 0);
  scene.Control.Take_Cover('All', sun, 30);
  run(scene, 16);
  let steps = 0,
    seen = 0;
  run(scene, 8, () => {
    steps++;
    seen += hidden();
  });
  assert(seen / steps / 3 > 0.9, `they stay behind it: ${seen / steps / 3}`);
  rock.dead = true;
  assert.equal(placeInCover(scene.world, pilots[0], sun), null, 'nothing to hide behind');
  rock.dead = false;
  run(scene, 20);
  assert.equal(scene.world.controlRules.refuge.calls.length, 0, 'it ends by itself');
}
{
  const scene = battle();
  hull(scene, 1500, 0);
  const [one, other] = [craft(scene, 0, 0, 300, 0), craft(scene, 1, 0, -900, 3)];
  scene.Control.Take_Cover({ __player: SIDES[0] }, { __pos: true, x: -3000, y: 0, z: 0 });
  run(scene, 20);
  assert(!isExposed(scene.world, one, { x: -3000, y: 0 }), 'from a place, for one side');
  assert(isExposed(scene.world, other, { x: -3000, y: 0 }));
  scene.Control.Take_Cover(false);
  assert.equal(scene.pilots.steer(one, 200), null);
}

// the first looks of a big battle come a few at a time, and a call that comes again keeps craft where they hide
{
  const scene = battle();
  hull(scene, 1500, 0);
  const crowd = Array.from({ length: 40 }, (_, i) => craft(scene, 0, 0, i * 30, 0)),
    { refuge } = scene.world.controlRules,
    placed = () => crowd.filter(unit => refuge.places.get(unit)?.place).length;
  scene.Control.Take_Cover('All', sun, 30);
  let before = 0,
    most = 0;
  run(scene, 1, () => {
    most = Math.max(most, placed() - before);
    before = placed();
  });
  assert(before > 30 && most <= 6, `${most} of ${before} at once`);
  scene.Control.Take_Cover('All', sun, 30);
  run(scene, STEP / 2);
  assert(placed() >= before, 'none comes out for it');
}

// ---- regions ----
{
  const scene = battle(),
    pilot = craft(scene, 0, -2500, 40, 0),
    inside = craft(scene, 0, 300, 0, Math.PI),
    free = craft(scene, 0, -2500, -100, 0),
    middle = { __pos: true, x: 0, y: 0, z: 0 };
  scene.Control.Avoid('storm', middle, 800, { Pilots: [wrapped(pilot), wrapped(inside.squad)] });
  let nearest = Infinity,
    nearestFree = Infinity;
  run(scene, 6);
  assert(Math.hypot(inside.x, inside.y, inside.z) > 750, 'one in it leaves it');
  run(scene, 24, () => {
    nearest = Math.min(nearest, Math.hypot(pilot.x, pilot.y, pilot.z));
    nearestFree = Math.min(nearestFree, Math.hypot(free.x, free.y));
  });
  assert(nearest > 760, `it flies round it (${nearest | 0})`);
  assert(nearestFree < 200, 'others fly through');
  scene.Control.Avoid('storm');
  assert.equal(scene.world.controlRules.refuge.regions.size, 0);
  scene.Control.Avoid('storm', middle, 800, { Seconds: 1 });
  run(scene, 1.5);
  assert.equal(scene.world.controlRules.refuge.regions.size, 0, 'it ends by itself');
  // round a squadron, as long as one of its craft is left
  const { squad } = free,
    next = craft(scene, 0, 2000, 0, 0);
  squad.fighters.push(next);
  scene.Control.Avoid('wing', wrapped(squad), 800);
  free.dead = true;
  run(scene, STEP);
  assert.equal(scene.world.controlRules.refuge.regions.size, 1, 'the loss of its first craft does not end it');
  next.dead = true;
  run(scene, STEP);
  assert.equal(scene.world.controlRules.refuge.regions.size, 0);
  assert.throws(() => scene.Control.Avoid('storm', middle), /number/);
  assert.throws(() => scene.Control.Take_Cover('All', 'Moon'), /needs a unit/);
}
console.log('pilot refuge ok');
