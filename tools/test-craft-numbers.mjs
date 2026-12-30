// Craft with numbers of a mode: what a script may set, what joined pages get, and what the numbers do to a craft and its
// shots. And the points computer pilots earn and spend.
import assert from 'node:assert/strict';
import { db } from '../public/js/gamedata.js';
import { ControlRules } from '../public/js/game/controlrules.js';
import { fitCraft, setHit } from '../public/js/game/craftfit.js';
import { craftNumbersFrom } from '../public/js/game/craftnumbers.js';
import { ScoreTally } from '../public/js/game/scoretally.js';

const near = (value, wanted, what) => assert(Math.abs(value - wanted) < 1e-6, `${what}: ${value} for ${wanted}`);

const projectile = (name, homing) => ({ name, num: (key, usual) => (homing && key === 'Projectile_Max_Flight_Distance' ? 1500 : usual), str: key => (key === 'Projectile_Category' ? (homing ? 'MISSILE' : 'LASER') : 'Damage_Test'), bool: () => false, behaviors: () => new Set(), list: () => [] });
const LASER = projectile('Test_Laser', false),
  MISSILE = projectile('Proj_Ship_Concussion_Missile', true);
db.type = name => ({ Test_Laser: LASER, Proj_Ship_Concussion_Missile: MISSILE })[name];

// ---- limits, and what other pages take ----
assert.equal(craftNumbersFrom({}), null);
assert.equal(craftNumbersFrom(null), null);
assert.deepEqual(craftNumbersFrom({ Hull: -5, Gun_Delay: 0, Linked: 2.4, Moon: 3, Shield: 'much' }), { Hull: 1, Gun_Delay: 0.03, Linked: 2 });
const rules = new ControlRules();
rules.setCraft('Dart_Squadron', { Hull: 70, Shield: 35, Wingmen: 0.5 });
rules.setRespawnDelay(1, 7);
const joined = new ControlRules();
joined.takeNet(JSON.parse(JSON.stringify(rules.netRows())));
assert.deepEqual(joined.craft.ofType({ name: 'Dart_Squadron' }), { Hull: 70, Shield: 35, Wingmen: 0.5 });
assert.deepEqual([joined.respawnDelayOf(1), joined.respawnDelayOf(0)], [7, 5]);
rules.setCraft('Dart_Squadron', null);
rules.setRespawnDelay(1, null);
assert.equal(rules.craft.of({ type: { name: 'Dart' }, squad: { type: { name: 'Dart_Squadron' } } }), null);
assert.equal(rules.respawnDelayOf(1), 5);
joined.takeNet({ N: 'all', W: [['x', 2]] });
assert.equal(joined.craft.of({ type: { name: 'Dart_Squadron' } }), null);

// ---- a craft that gets them ----
function craft(more = {}) {
  const gun = { proj: LASER, pulses: 3, pulseDelay: 0.2, recharge: 2, cooldown: 2, damage: 30, range: 500, muzzles: [{ x: 5, y: 1, z: 0 }] };
  return {
    member: 0, maxHealth: 200, health: 100, maxShield: 50, shield: 25, shieldRate: 1, weapon: gun, weapons: [gun], hardpoints: [], hasWeapons: true,
    rescaleHealth(times) {
      this.maxHealth *= times;
      this.health *= times;
    },
    ...more
  };
}
const squadronOf = (name, members) => ({ name, list: () => members });
rules.setCraft('Big_Squadron', { Squadron: 3 });
assert.deepEqual(rules.craft.membersOf(squadronOf('Big_Squadron', ['a', 'b', 'c', 'd', 'e'])), ['a', 'b', 'c'], 'fewer than the game has');
assert.deepEqual(rules.craft.membersOf(squadronOf('Big_Squadron', ['hero', 'wing'])), ['hero', 'wing', 'wing'], 'or more');
assert.deepEqual(rules.craft.membersOf(squadronOf('Other_Squadron', ['a', 'b'])), ['a', 'b']);
assert.deepEqual(rules.craft.membersOf(squadronOf('Big_Squadron', [])), [], 'a ship is no squadron');

const NUMBERS = { Hull: 70, Shield: 35, Shield_Refill: 2, Speed: 180, Turning: 90, Gun_Damage: 4, Gun_Delay: 0.2, Linked: 2, Missiles: 6, Missile_Damage: 90, Missile_Damage_To_Craft: 45, Missile_Delay: 5, Wingmen: 0.5 };
const lead = craft(),
  pace = fitCraft(lead, NUMBERS);
near(lead.maxHealth, 70, 'hull');
near(lead.health, 35, 'as hurt as before');
assert.deepEqual([lead.maxShield, lead.shield, lead.shieldRate, lead.linked], [35, 17.5, 2, 2]);
near(pace.turn, Math.PI / 2, 'turning');
assert.equal(pace.speed, 180);
assert.deepEqual([lead.weapon.damage, lead.weapon.recharge, lead.weapon.pulses], [4, 0.2, 1]);
assert(lead.launcher && lead.weapons.length === 2 && lead.launcher.damage === 90 && lead.launcher.recharge === 5, 'it got a launcher');
const wingman = craft({ member: 1 });
fitCraft(wingman, NUMBERS);
near(wingman.maxHealth, 35, 'wingmen have a share');

// guns on hardpoints share the pace, and a craft can lose its launchers
const mount = proj => ({ isWeapon: true, proj, pulses: 2, pulseDelay: 0.1, rechargeMin: 1, rechargeMax: 3, cooldown: 3, projDamage: 9, range: 400 });
const heavy = craft({ weapon: null, weapons: null, hardpoints: [mount(LASER), mount(LASER), mount(MISSILE)] });
fitCraft(heavy, { Gun_Damage: 5, Gun_Delay: 0.3, Linked: 2, Missiles: 0 });
near(heavy.hardpoints[0].rechargeMax, 0.3, 'two guns, two bolts at once');
assert.deepEqual([heavy.hardpoints[2].isWeapon, heavy.maxHealth, heavy.launcher], [false, 200, undefined]);

// ---- a pilot who took the craft before its numbers came ----
{
  const { SpaceShooter } = await import('../public/js/game/spaceshooter.js'),
    none = new Set(),
    names = { behaviors: () => none, str: () => '', num: (key, usual) => usual, list: () => [] },
    taken = craft({ maxShield: 0, type: { name: 'Dart', ...names } }),
    pilot = Object.assign(Object.create(SpaceShooter.prototype), {
      me: taken,
      world: { controlRules: rules },
      offers: { mine: null },
      applyPower() {}
    });
  pilot.countSystems();
  pilot.buildGuns();
  assert.deepEqual([pilot.gun2.length, pilot.ammo, pilot.pow.length], [0, 0, 2]);
  const { guns } = pilot;
  pilot.refit();
  assert.equal(pilot.guns, guns, 'nothing new, nothing built again');
  fitCraft(taken, NUMBERS);
  pilot.refit();
  assert.deepEqual([pilot.gun2.length, pilot.ammo, pilot.pow.length], [1, 6, 3], 'its missiles and shields are there');
}

// ---- what its shots do to other craft ----
const hit = setHit(lead, 4, { proj: LASER, damageType: 'Damage_Test' });
assert.equal(hit.amount, 4);
assert.notEqual(hit.options.damageType, 'Damage_Test');
near(setHit(lead, 90, { proj: MISSILE }).amount, 45, 'a missile does less to craft');
assert.equal(setHit({ numbers: null }, 4, { proj: LASER }), null);
assert.equal(setHit({ numbers: { Hull: 5 } }, 4, { proj: LASER }), null);

// ---- points of computer pilots ----
{
  const team = { id: 0, players: [{ id: 0 }] },
    foes = { id: 1, players: [{ id: 1 }] },
    player = { id: 0, team },
    control = new ControlRules();
  control.set('Damage_Per_Point', 25);
  control.setPilotNames(0, ['Ann', 'Bob']);
  const shooter = { world: { time: 5, players: [player, { id: 1, team: foes }] }, me: null, controlRules: control, lastBy: new WeakMap(), scoreScreen: { seats: () => [] } },
    tally = new ScoreTally(shooter),
    flown = { isFighter: true, player, name: 'Dart' };
  tally.seat(flown, 1);
  tally.shipHurt(flown, 40);
  tally.shipHurt(flown, 15);
  assert.deepEqual(tally.pilotsOf(team).map(({ name, points, crafts }) => [name, points, crafts]), [['Ann', 0, 0], ['Bob', 2, 1]]);
  assert.equal(tally.spend(team, 1, 3), false);
  assert.equal(tally.spend(team, 1, 2), true);
  assert.equal(tally.pilotsOf(team)[1].points, 0);
  assert.equal(tally.totalOf(team).points, 2, 'the score stays');
  assert.equal(control.pointsFor({ worth: 120, sizeClass: 'BOMBER' }), 120);
  control.setPoints('Hero', 80);
  assert.equal(control.pointsFor({ worth: 0, sizeClass: 'CORVETTE', type: { bool: () => true } }), 80);
}
console.log('craft numbers ok');
