// What a mode can ask of its computer pilots besides how well they fly: crashes, when they fire missiles, and parts of
// the battle for each pair. All of it off unless a mode asks.
import assert from 'node:assert/strict';
import { ControlRules } from '../public/js/game/controlrules.js';
import { ComputerCrashes, crashShare, surfaceAt } from '../public/js/game/crashes.js';
import { Crews } from '../public/js/game/crews.js';
import { PILOT_VALUES } from '../public/js/game/pilotlevels.js';
import { PilotMissiles } from '../public/js/game/pilotmissiles.js';
import { PilotSectors } from '../public/js/game/pilotsectors.js';

const near = (value, wanted, what) => assert(Math.abs(value - wanted) < 1e-6, `${what}: ${value} for ${wanted}`);

// ---- crashes: a wall at x = 100 that faces back along x ----
const wall = { dead: false, isFighter: false, coll: true };
const trace = (_, x0, y0, z0, x1) => (x0 < 100 && x1 >= 100 ? (100 - x0) / (x1 - x0) : -1);
const line = (a, b) => trace(null, a.x, a.y, a.z, b.x);
const straight = surfaceAt(line, { x: 90, y: 0, z: 0 }, { x: 110, y: 0, z: 0 }, 0.5);
near(straight.into, 1, 'straight in');
near(straight.normal.x, -1, 'the wall faces the craft');
near(surfaceAt(line, { x: 90, y: 0, z: 0 }, { x: 110, y: 20, z: 0 }, 0.5).into, Math.SQRT1_2, 'at half a right angle');
assert.equal(crashShare({ Crash_Speed: 2, Crash_Fatal: 0 }, 44, 0.4), 0);
near(crashShare({ Crash_Speed: 2, Crash_Fatal: 0 }, 100, 1), 0.53, 'half of the deadly speed');
assert.equal(crashShare({ Crash_Speed: 2, Crash_Fatal: 1 }, 100, 1), 1.01);

function crashing(rules) {
  const control = new ControlRules(),
    harmed = [],
    world = { time: 0, obstacleGrid: new Map([[0, [wall]]]), damage: (craft, amount) => harmed.push(amount) };
  for (const [name, value] of Object.entries(rules)) control.set(name, value);
  const shooter = { world, me: null, control: control.values, lastBy: new WeakMap() };
  return { crashes: new ComputerCrashes(shooter, trace), world, harmed, shooter };
}
const flying = (more = {}) => ({ isFighter: true, dead: false, l1x: 80, l1y: 50, l1z: 0, x: 105, y: 50, z: 0, heading: 0, pitch: 0, speed: 100, maxSpeed: 100, maxHealth: 80, maxShield: 20, player: {}, ...more });
{
  const { crashes, world, harmed } = crashing({}),
    craft = flying();
  world.time = 10;
  crashes.step(craft);
  world.time = 20;
  crashes.step(craft);
  assert.deepEqual([harmed.length, craft.x], [0, 105], 'never without the rule');
}
{
  const { crashes, world, harmed, shooter } = crashing({ Computer_Crashes: 1, Crash_Speed: 2 }),
    enemy = { dead: false, player: 'enemy' },
    craft = flying({ fstate: { mind: { now: 9, hitAt: 5, hitBy: enemy, behind: null } } });
  crashes.step(craft);
  assert.equal(harmed.length, 0, 'not while it arrives');
  world.time = 10;
  crashes.step(craft);
  near(harmed[0], 53, 'half of what it has');
  assert(craft.x < 100 && craft.speed < 100, 'it stops short of the wall');
  assert(Math.abs(Math.cos(craft.heading)) < 1 || Math.cos(craft.heading) < 0, 'and turns off it');
  assert.equal(shooter.lastBy.get(craft), enemy, 'whoever hit it gets the kill');
  Object.assign(craft, flying({ fstate: craft.fstate }));
  crashes.step(craft);
  assert.equal(harmed.length, 1, 'not again at once');
}

// ---- missiles ----
const level = (more = {}) => ({ ...Object.fromEntries(Object.entries(PILOT_VALUES).map(([name, [value]]) => [name, value])), ...more });
const gun = (name, category = 'MISSILE') => ({ proj: { name, str: () => category } });
const shot = gun('Proj_Concussion_Missile'),
  torpedo = gun('Proj_Proton_Torpedo'),
  laser = gun('Proj_Laser', 'LASER');
const at = (x, more = {}) => ({ x, y: 0, z: 0, isFighter: true, ...more });
const pilot = (more = {}) => at(0, { id: 0, fstate: { missileDelay: 1 }, ...more });
const missilesOf = (values, world = { time: 0 }) => ({ world, missiles: new PilotMissiles({ world, levelOf: () => values }) });
assert.equal(missilesOf(level()).missiles.holds(pilot(), shot, at(50)), false, 'as ever by the standard values');
{
  const { missiles, world } = missilesOf(level({ Missile_Chance: 0, Missile_First: 3, Missile_Least: 200, Torpedo_Least: 400, Missile_Pause: 2 })),
    craft = pilot(),
    ship = at(300, { isFighter: false });
  assert.equal(missiles.holds(craft, laser, at(50)), false, 'blasters are no missiles');
  assert.equal(missiles.holds(craft, shot, ship), true, 'too early');
  world.time = 3;
  assert.equal(missiles.holds(craft, shot, ship), false, 'always at ships');
  assert.equal(craft.fstate.missileDelay, 2);
  assert.equal(missiles.holds(craft, shot, at(100, { isFighter: false })), true, 'too near');
  assert.equal(missiles.holds(craft, shot, at(300)), true, 'never at craft at a chance of 0');
  assert.equal(missiles.holds(craft, shot, ship), true, 'and then it waits');
}
{
  const { missiles } = missilesOf(level({ Torpedo_Least: 400, Wingman_Missile_Chance: 0 }));
  assert.equal(missiles.holds(pilot(), torpedo, at(300)), true, 'a torpedo needs more room');
  assert.equal(missiles.holds(pilot(), torpedo, at(500)), false);
  assert.equal(missiles.holds(pilot({ squad: { wingLead: { pilot: {} } } }), torpedo, at(500)), true, 'the wingmen of a person keep theirs');
}

// ---- parts of the battle ----
{
  const world = { time: 1, units: [], controlRules: new ControlRules() },
    pilots = { world, crews: new Crews(), flies: () => true, isBusy: craft => !!craft.busy },
    sectors = new PilotSectors(pilots),
    sides = [{ id: 0, team: 'A' }, { id: 1, team: 'B' }];
  let number = 0;
  const squadron = (side, x, more = {}) => {
    const squad = { fighters: [], ...more };
    for (let n = 0; n < 4; n++) squad.fighters.push({ id: ++number, isFighter: true, player: sides[side], x: x + n, y: 0, z: 0, squad });
    world.units.push(...squad.fighters);
    return squad.fighters;
  };
  const own = squadron(0, 0),
    foe = squadron(1, 5000);
  sectors.update();
  assert.equal(sectors.of(own[0]), null, 'nobody has a part until a script gives some');
  world.controlRules.setSectors(0, [{ x: 0, y: 0, z: 0 }, { x: 6000, y: 0, z: 0 }], 1000);
  sectors.update();
  assert.equal(sectors.of(own[0]), sectors.of(own[1]), 'two fly together');
  assert.deepEqual([sectors.of(own[0]).place.x, sectors.of(own[2]).place.x], [0, 6000], 'each pair another part');
  assert.equal(sectors.of(foe[0]), null);
  assert.equal(sectors.of(own[0]).foe, null, 'nobody near the first');
  assert(foe.includes(sectors.of(own[2]).foe), 'an enemy near the second');
  world.time = 3;
  own[0].squad.order = { kind: 'attack', target: { dead: false } };
  sectors.update();
  assert.equal(sectors.of(own[0]), null, 'an order of the script goes first');
  own[0].squad.order = null;
  own[0].busy = true;
  for (const craft of own.slice(0, 2)) craft.x = 5900;
  world.time = 5;
  sectors.update();
  assert.equal(sectors.of(own[0]).place.x, 6000, 'a fight takes a pair along');
  world.time = 60;
  sectors.update();
  assert.equal(sectors.of(own[2]).place.x, 0, 'and one with nothing to do takes its part');
}
{
  const { World } = await import('../public/js/game/sim.js'),
    { restricted, engineCut } = World.prototype,
    launcher = { restrict: new Set(['TRANSPORT']), firesMissiles: true, unit: { isFighter: true } },
    gun = { ...launcher, firesMissiles: false },
    transport = { type: { categories: () => new Set(['TRANSPORT']) } },
    asked = { controlRules: { values: { Free_Missiles: 1, Longest_Engine_Cut: 4 } } };
  assert.equal(restricted.call({}, launcher, transport), true, 'the files keep torpedoes from transports');
  assert.equal(restricted.call(asked, launcher, transport), false, 'a mode can free them');
  assert.equal(restricted.call(asked, gun, transport), true, 'but not the guns');
  assert.equal(restricted.call(asked, { ...launcher, unit: {} }, transport), true, 'nor what a ship fires');
  assert.equal(engineCut.call({}, { isFighter: true }, 50), 50);
  assert.equal(engineCut.call(asked, { isFighter: true }, 50), 4);
  assert.equal(engineCut.call(asked, {}, 50), 50, 'ships stay stopped as long as ever');
}
console.log('pilot options ok');
