import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { openGame } from './megfs.mjs';
let gameDir = fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url));
for (let up = new URL('../../../', import.meta.url); !existsSync(gameDir) && up.pathname.split('/').length > 3; up = new URL('../', up))
  gameDir = fileURLToPath(new URL('Star Wars Empire at War', up));
const archive = openGame(gameDir);
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find?q=')) {
    const re = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return new Response(JSON.stringify([...archive.index.keys()].filter(n => re.test(n))));
  }
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0])),
    bytes = key && archive.read(key);
  return new Response(bytes ? new Uint8Array(bytes) : null, { status: bytes ? 200 : 404 });
};
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { CombatMods } = await import('../public/js/game/combatmods.js');
const { LandWorld, LandSquad, landUnit } = await import('../public/js/game/land.js');
const { savedShieldTimes, restoreShieldTimes } = await import('../public/js/game/landshields.js');

const DT = 1 / 30;
const T = n => {
  const t = db.type(n);
  assert(t, n);
  return t;
};
const near = (a, b, why) => assert(Math.abs(a - b) < 1e-6, why + ': ' + a + ' vs ' + b);

function makeWorld() {
  const factions = ['Empire', 'Rebel', 'Empire'];
  const world = Object.assign(Object.create(LandWorld.prototype), {
    team: [0, 1, 0],
    wild: 3,
    time: 1,
    factions,
    units: [],
    squads: [],
    sideMods: null,
    bonusHolders: [],
    bonusSeen: 0
  });
  world.sideMods = factions.map(() => new CombatMods());
  world.trackDamage = () => {};
  world.make = (name, side) => {
    const type = T(name),
      squad = new LandSquad(world, type, side),
      hp = type.num('Tactical_Health', 100) || 100,
      shield = type.num('Shield_Points', 0);
    const u = landUnit({
      type,
      side,
      squad,
      x: 0,
      y: 0,
      z: 0,
      heading: 0,
      health: hp,
      maxHealth: hp,
      shield,
      maxShield: shield,
      dead: false
    });
    world.arm(u, type, side, () => 0);
    world.energyOf(u);
    squad.members.push(u);
    world.units.push(u);
    world.squads.push(squad);
    world.syncCombatBonuses();
    return u;
  };
  return world;
}

const constant = name => db.constants.num(name, NaN);
const INTERVAL = constant('ShieldRechargeIntervalInSecs'),
  DOWN_FOR = constant('Depleted_Shield_Disable_Time'),
  DOWN_CAP = constant('Depleted_Shield_Regen_Cap'),
  ENERGY_PER_POINT = constant('EnergyToShieldExchangeRate');
const { rechargeShield } = await import('../public/js/game/landshields.js');

function wait(world, unit, seconds) {
  for (let n = Math.round(seconds / DT); n > 0; n--) {
    world.time += DT;
    world.serviceEnergy(unit, DT);
    rechargeShield(world, unit, DT);
  }
}

// every land vehicle and soldier of the game with a shield that comes back
const shieldedTypes = [...db.types.values()].filter(
  type => /^Ground(Vehicle|Infantry)$/i.test(type.tag) && type.num('Shield_Points', 0) > 10 && type.num('Shield_Refresh_Rate', 0) > 0 && /\bSHIELDED\b/i.test(type.str('Behavior') + ' ' + type.str('LandBehavior'))
);
assert(shieldedTypes.length > 0, 'the game has shielded land units');
const powered = shieldedTypes.find(type => /\bPOWERED\b/i.test(type.str('Behavior') + ' ' + type.str('LandBehavior')) && type.num('Energy_Capacity', 0) > 200);
assert(powered, 'a shielded vehicle with energy');
console.log(shieldedTypes.length + ' shielded land types, tried on ' + powered.name);
const rate = powered.num('Shield_Refresh_Rate', 0);

{
  const world = makeWorld(),
    unit = world.make(powered.name, 0);
  world.hurt(unit, unit.maxShield * 0.9, null);
  const left = unit.shield,
    energy = unit.energy.value;
  near(unit.health, unit.maxHealth, 'the shield takes the hit');
  wait(world, unit, INTERVAL - 0.2);
  near(unit.shield, left, 'nothing comes back before the interval is over');
  wait(world, unit, 0.3);
  const first = Math.min(rate, unit.maxShield - left);
  near(unit.shield, left + first, 'one interval gives Shield_Refresh_Rate back');
  near(unit.energy.value, energy - first * ENERGY_PER_POINT, 'and the vehicle pays for it with energy');
  wait(world, unit, INTERVAL * (unit.maxShield / rate + 2) + 60);
  near(unit.shield, unit.maxShield, 'the shield fills up and no further');
}

{
  const world = makeWorld(),
    unit = world.make(powered.name, 0);
  world.hurt(unit, unit.maxShield + 1, null);
  near(unit.shield, 0, 'the shield is gone');
  wait(world, unit, DOWN_FOR - 0.1);
  assert(unit.shield <= DOWN_CAP, 'a shield shot down stays down at first');
  const hull = unit.health;
  world.hurt(unit, 1, null);
  near(unit.health, hull - 1, 'and stops nothing');
  wait(world, unit, DOWN_FOR + INTERVAL * 2 + 0.2);
  assert(unit.shield > DOWN_CAP, 'then it comes back');
}

{
  const world = makeWorld(),
    unit = world.make(powered.name, 0);
  world.hurt(unit, unit.maxShield * 0.9, null);
  const left = unit.shield;
  unit.energy.value = 0;
  unit.energy.refill = 0;
  wait(world, unit, INTERVAL * 3);
  near(unit.shield, left, 'without energy nothing comes back');
}

{
  const world = makeWorld(),
    unit = world.make(powered.name, 0);
  world.hurt(unit, unit.maxShield + 1, null);
  wait(world, unit, 1);
  const { st } = JSON.parse(JSON.stringify(savedShieldTimes(world, unit)));
  const loaded = world.make(powered.name, 0);
  loaded.shield = unit.shield;
  restoreShieldTimes(world, loaded, st);
  assert(Math.abs(loaded.shieldDownUntil - unit.shieldDownUntil) < 0.01 && Math.abs(loaded.shieldTick - unit.shieldTick) < 0.01, 'a saved game keeps the running times');
}

console.log('land shields: all fine');
