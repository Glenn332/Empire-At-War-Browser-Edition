// Missiles that follow only what is ahead of them, for modes that ask for it (Missile_Cone, Torpedo_Cone).
import assert from 'node:assert/strict';
import { ControlRules } from '../public/js/game/controlrules.js';
import { keepInSight, sightOf } from '../public/js/game/missilesights.js';

const proj = name => ({ name, str: () => 'MISSILE' });
const missile = proj('Proj_Concussion_Missile'),
  torpedo = proj('Proj_Proton_Torpedo');
const craft = { isFighter: true, x: 0, y: 0, z: 0 },
  ship = { isFighter: false };
const standard = new ControlRules();
assert.equal(sightOf(standard.values, craft, missile, craft), null, 'missiles home as ever without the rule');
assert.equal(sightOf(undefined, craft, missile, craft), null);

const asked = new ControlRules();
for (const [name, value] of Object.entries({ Missile_Cone: 10, Missile_Turning: 20, Missile_Speed: 400, Torpedo_Cone: 60 })) asked.set(name, value);
const sight = sightOf(asked.values, craft, missile, ship);
assert.equal(sight.speed, 400);
assert(Math.abs(sight.turn - Math.PI / 9) < 1e-9);
assert.equal(sightOf(asked.values, ship, missile, craft), null, 'missiles of ships home');
assert.equal(sightOf(asked.values, craft, torpedo, ship), null, 'a torpedo at a ship homes');
assert(sightOf(asked.values, craft, torpedo, craft).least < 0.51, 'a torpedo sees farther to the side');

const world = { time: 0, found: null, looked: 0, seekTarget: () => (world.looked++, world.found) };
const shot = target => ({ x: 0, y: 0, z: 0, vx: 400, vy: 0, vz: 0, speed: 400, scan: 1000, target, targetHp: null, sight: { ...sight, looksAt: 0 } });
const ahead = { x: 500, y: 50, z: 0 },
  aside = { x: 500, y: 200, z: 0 };
let fired = shot(ahead);
keepInSight(world, fired);
assert.equal(fired.target, ahead);
fired = shot(aside);
keepInSight(world, fired);
assert.equal(fired.target, null, 'out of sight is lost');
world.found = ahead;
keepInSight(world, fired);
assert.equal(world.looked, 1, 'it does not look every step');
world.time = 1;
keepInSight(world, fired);
assert.equal(fired.target, ahead, 'the next enemy ahead');
world.time = 2;
world.found = null;
fired = shot({ ...ahead, free: true });
keepInSight(world, fired);
assert.equal(fired.target, null, 'a place is no target');
console.log('missile sights ok');
