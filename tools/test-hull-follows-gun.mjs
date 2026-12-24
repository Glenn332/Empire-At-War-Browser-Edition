// <Hull_Follows_Main_Gun> in <Battle_Rules>: on land a standing vehicle turns until its longest-ranged gun reaches. Without
// the rule its hull stays as it is while a shorter gun fires, as in the original game.
import assert from 'node:assert/strict';
import { readModScripts } from '../public/js/game/gamemodes.js';
import { combinedRules } from '../public/js/game/battlerules.js';
import { LandWorld } from '../public/js/game/land.js';
import { ALL_MODES } from '../public/js/game/firemodes.js';

const [script] = readModScripts(
  '<Mod_Scripts><Mod_Script Name="A"><Battles>Land</Battles><Battle_Rules><Hull_Follows_Main_Gun Setting="On" /></Battle_Rules></Mod_Script></Mod_Scripts>'
);
assert.deepEqual(combinedRules([{ rules: script.rules, settings: {} }]), { hullFollowsMainGun: true });
assert.equal(combinedRules([{ rules: script.rules, settings: { On: false } }]), null);
assert.deepEqual(readModScripts('<Mod_Scripts><Mod_Script Name="A" /></Mod_Scripts>')[0].rules, [], 'off until a mod asks for it');

const STEP = 1 / 30;
const gun = (range, reach, facing = 0) => ({
  range,
  modes: ALL_MODES,
  facing,
  cone: 0.2,
  cooldown: 0,
  scanAt: Infinity,
  left: 0,
  turret: { extent: reach * 2, speed: 100, yaw: 0 }
});

// A vehicle facing east for ten seconds, its target a quarter turn to the left.
function fight(rule, guns, more = {}) {
  const target = { x: 0, y: 100, z: 0, aimZ: 0, dead: false },
    unit = { x: 0, y: 0, z: 0, aimZ: 0, heading: 0, turn: 0.5, speed: 30, path: [], side: 0, guns, squad: { abilities: [] }, ...more },
    fired = new Map(guns.map(g => [g, 0]));
  for (const g of guns) g.target = target;
  const world = Object.assign(Object.create(LandWorld.prototype), {
    time: 0,
    shooter: null,
    hullFollowsMainGun: rule,
    targetEnemy: () => true,
    clearShooting: () => false,
    burst: (_, __, g) => fired.set(g, fired.get(g) + 1)
  });
  let turned = 0;
  for (let i = 0; i < 300; i++, world.time += STEP) {
    const before = unit.heading;
    world.fireGuns(unit, STEP);
    turned += Math.abs(unit.heading - before);
  }
  return { heading: unit.heading, turned, shots: guns.map(g => fired.get(g)) };
}

const walker = () => [gun(200, 3.2), gun(600, 0.5)],
  original = fight(false, walker()),
  followed = fight(true, walker());
assert.equal(original.turned, 0, 'without the rule the hull stays while a gun fires');
assert.equal(original.shots[1], 0);
assert(original.shots[0] > 0);
assert(followed.heading > 0.9 && followed.heading < 1.2, 'just far enough for the main gun');
assert(followed.shots[0] > 0 && followed.shots[1] > 0, 'then both fire');

const flanks = () => [gun(600, 0.9, Math.PI / 2), gun(600, 0.9, -Math.PI / 2)];
assert.equal(fight(true, flanks()).turned, 0, 'one of two equal guns reaching is enough');
assert.equal(fight(true, [gun(600, 3.2), gun(200, 0.5)]).turned, 0, 'it never turns for a shorter gun');
assert.equal(fight(true, walker(), { path: [{ x: 9, y: 9 }] }).turned, 0, 'not on the move');
assert.equal(fight(true, walker(), { rooted: true }).turned, 0);
assert.deepEqual(fight(false, [gun(600, 0.5)]), fight(true, [gun(600, 0.5)]), 'a vehicle with one gun turns either way');
console.log('hull follows the main gun ok');
process.exit(0);
