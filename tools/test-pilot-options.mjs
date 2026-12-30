// What a mode can ask of its computer pilots besides how well they fly: crashes, when they fire missiles, and parts of
// the battle for each pair. All of it off unless a mode asks.
import assert from 'node:assert/strict';
import { CombatPilots } from '../public/js/game/combatpilots.js';
import { ControlRules } from '../public/js/game/controlrules.js';
import { ComputerCrashes, crashShare, surfaceAt } from '../public/js/game/crashes.js';
import { Crews } from '../public/js/game/crews.js';
import { PILOT_VALUES } from '../public/js/game/pilotlevels.js';
import { PilotHeat } from '../public/js/game/pilotheat.js';
import { PilotMissiles } from '../public/js/game/pilotmissiles.js';
import { ShipRun } from '../public/js/game/pilotruns.js';
import { PilotSectors } from '../public/js/game/pilotsectors.js';
import { seedSim } from '../public/js/game/simrandom.js';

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

// the craft it was chasing gets the kill where the mode says so, if nobody else has a better claim
for (const [rule, far, isIts] of [
  [0, 300, false],
  [1, 300, true],
  [1, 3000, false]
]) {
  const { crashes, world, shooter } = crashing({ Computer_Crashes: 1, Crash_Speed: 2, Crash_Credits_Chased: rule }),
    chased = { isFighter: true, dead: false, x: 105 + far, y: 50, z: 0, player: { id: 1, team: 'B' } },
    craft = flying({ player: { id: 0, team: 'A' }, fstate: { mind: { now: 10, hitAt: -99, hitBy: null, behind: null, target: chased } } });
  crashes.step(craft);
  world.time = 10;
  crashes.step(craft);
  assert.equal(shooter.lastBy.get(craft) === chased, isIts);
}

// ---- missiles ----
const level = (more = {}) => ({ ...Object.fromEntries(Object.entries(PILOT_VALUES).map(([name, [value]]) => [name, value])), ...more });
const gun = (name, category = 'MISSILE') => ({ proj: { name, str: () => category, num: (key, usual) => usual } });
const shot = gun('Proj_Concussion_Missile'),
  torpedo = gun('Proj_Proton_Torpedo'),
  laser = gun('Proj_Laser', 'LASER');
const at = (x, more = {}) => ({ x, y: 0, z: 0, isFighter: true, ...more });
const pilot = (more = {}) => at(0, { id: 0, fstate: { missileDelay: 1 }, ...more });
const missilesOf = (values, world = { time: 0 }) => ({ world, missiles: new PilotMissiles({ world, levelOf: () => values, isPerson: craft => !!craft.pilot }) });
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
{
  // not everybody fires at the same craft at once
  const mark = at(500),
    person = at(500, { pilot: {} }),
    { missiles, world } = missilesOf(level({ Missiles_On_Craft: 1, Missile_Gap_On_Craft: 2, Missiles_On_Person: 2 }), { time: 0, projectiles: [] }),
    red = { player: { team: 'red' } },
    missileAt = target => ({ dead: false, missile: true, target, team: 'red' });
  assert.equal(missiles.holds(pilot(red), shot, mark), false);
  missiles.fired(pilot(red), mark);
  world.projectiles.push(missileAt(mark), missileAt(person));
  world.time = 1;
  assert.equal(missiles.holds(pilot(red), shot, mark), true, 'the last one left just now');
  world.time = 3;
  assert.equal(missiles.holds(pilot(red), shot, mark), true, 'one is still after it');
  assert.equal(missiles.holds(pilot({ player: { team: 'blue' } }), shot, mark), false, 'the others do not count that one');
  assert.equal(missiles.holds(pilot(red), shot, person), false, 'people have a number of their own');
  world.projectiles[0] = { ...missileAt(null), sight: { firedAt: mark } };
  world.time = 3.5;
  assert.equal(missiles.holds(pilot(red), shot, mark), true, 'also one that has lost it');
  world.projectiles[0].dead = true;
  world.time = 4;
  assert.equal(missiles.holds(pilot(red), shot, mark), false);
}
{
  const { missiles, world } = missilesOf(level({ Missile_Pause_Random: 3 })),
    craft = pilot();
  assert.equal(missiles.holds(craft, shot, at(500)), false);
  missiles.fired(craft);
  seedSim(114); // the next draw is about a half
  world.time = 10;
  assert.equal(missiles.holds(craft, shot, at(500)), true, 'a little longer than its launcher takes');
  world.time = 11.6;
  assert.equal(missiles.holds(craft, shot, at(500)), false);
}

// ---- how far ahead of a person they aim ----
{
  const pilots = { levelOf: () => level({ Person_Lead: 0.6 }), isPerson: craft => !!craft.pilot },
    share = (craft, target) => CombatPilots.prototype.leadShare.call(pilots, craft, target);
  assert.equal(share({}, { pilot: {} }), 0.6);
  assert.equal(share({}, {}), 1, 'all of it at other computer pilots');
  assert.equal(share({ pilot: {} }, { pilot: {} }), 1, 'and a person aims alone');
  assert.equal(level({}).Person_Lead, 1);
}

// ---- guns that run hot ----
{
  const control = new ControlRules(),
    world = { time: 0, controlRules: control },
    values = level({ Gun_Rest: 0.8 }),
    heat = new PilotHeat({ world, levelOf: () => values }),
    craft = { weapon: { ...laser, recharge: 0.2, pulses: 1, pulseDelay: 0 }, hardpoints: [], type: { bool: () => false } };
  const shoot = seconds => {
    let fired = 0;
    for (const end = world.time + seconds; world.time < end; world.time += 0.2) if (!heat.holds(craft)) heat.fired(craft, fired++);
    return fired;
  };
  assert(shoot(20) >= 100, 'never without the rule');
  for (const [name, value] of Object.entries({ Gun_Heat: 4, Gun_Cooling: 1.5, Gun_Cooling_Delay: 0.35, Gun_Overheat: 2 })) control.set(name, value);
  const often = shoot(20);
  assert(often > 50 && often < 95, `it lets them cool: ${often}`);
  assert.equal(heat.stateOf(craft).heat.lockedUntil, 0, 'before they overheat');
  values.Gun_Rest = 0;
  assert(shoot(20) >= 100, 'nor at a level that says nothing');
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
// ---- runs at a ship, aim and reach: off unless a level asks ----
for (const name of ['Run_Break', 'Run_Swing', 'Craft_Aim_Error', 'Missile_Reach']) assert.equal(PILOT_VALUES[name][0], 0, name);
{
  const run = new ShipRun(),
    goal = { x: 0, y: 0, z: 0, hitRadius: 100 },
    craft = { id: 1, x: -2500, y: 0, z: 0, heading: 0, speed: 150, fstate: {}, squad: null },
    ways = { seconds: 0.1, time: 0, top: 150, place: 0, follower: null, strafe: 0, turnRoom: 190, breakTime: 2.9, swing: 0 },
    order = () => ({ x: 0, y: 0, z: 0, v: 0, fire: null });
  let given = run.fly(craft, goal, ways, order());
  assert.equal(given.fire, goal, 'it fires all the way in');
  assert(given.v > 150, 'and hurries while it is far off');
  craft.x = -200;
  given = run.fly(craft, goal, ways, order());
  assert(run.isPast && given.fire === null, 'near the hull it breaks away');
  craft.x = 900;
  given = run.fly(craft, goal, { ...ways, seconds: 4 }, order());
  assert(!run.isPast && given.fire === goal, 'far enough past the ship it comes back');
}
{
  const pilots = Object.create(CombatPilots.prototype),
    laser = { proj: null, name: 'Laser', str: () => 'LASER' };
  pilots.isPerson = craft => !!craft.pilot;
  pilots.levelOf = () => ({ Craft_Aim_Error: 0 });
  assert.equal(pilots.aimError({}, {}, laser), 0);
  pilots.levelOf = () => ({ Craft_Aim_Error: 0.6 });
  for (let each = 0; each < 50; each++) assert(Math.abs(pilots.aimError({}, {}, laser)) <= 1.2);
  assert.equal(pilots.aimError({}, { pilot: {} }, laser), 0, 'shots at people have their own rules');
}

console.log('pilot options ok');
