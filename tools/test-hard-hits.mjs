// Rules of a mode that make hits and crashes of craft deadlier: a least share of a bare hull for each blaster hit, and
// crashes that hurt by their speed. Off unless a mode asks.
import assert from 'node:assert/strict';
import { ControlRules } from '../public/js/game/controlrules.js';
import { CAT, categoryOf } from '../public/js/game/projflight.js';
import { SpaceShooter } from '../public/js/game/spaceshooter.js';

const { crashDamage, leastHullHit, leastShieldHit, chaserOf } = SpaceShooter.prototype;
const usual = new ControlRules().values;
const deadly = { ...usual, Least_Hull_Hit: 0.3, Least_Hull_Hit_Bomber: 0.2, Least_Shield_Hit: 0.2, Crash_Speed: 2, Crash_Fatal: 1.5, Fighter_Damage_Taken: 0.5 };
const near = (value, wanted, what) => assert(Math.abs(value - wanted) < 1e-6, `${what}: ${value} for ${wanted}`);

// ---- crashes ----
const craft = { maxHealth: 80, maxShield: 20, shield: 0, squad: { isBomber: false } };
const crash = (control, speed) => crashDamage.call({ control }, craft, speed, 100);
near(crash(usual, 0), 6, 'a slow crash as always');
near(crash(usual, 100), 24, 'a fast crash as always');
assert.equal(crash(deadly, 40), 0, 'a touch does no harm');
near(crash(deadly, 50) * deadly.Fighter_Damage_Taken, 29.5, 'a slow deadly crash');
near(crash(deadly, 100) * deadly.Fighter_Damage_Taken, 53, 'half of the deadly speed');
assert(crash(deadly, 150) * deadly.Fighter_Damage_Taken > 100, 'fatal');

// ---- who gets the kill ----
const enemy = { dead: false, player: { id: 1 } };
const chased = (control, seconds) => chaserOf.call({ control, me: craft, hurtBy: enemy, hurtAt: 0, world: { time: seconds } }, craft);
assert.equal(chased(usual, 1), null);
assert.equal(chased(deadly, 1), enemy.player);
assert.equal(chased(deadly, 9), null);

// ---- blasters ----
const shot = category => {
  const kinds = [
    { Projectile_Category: 'LASER' },
    { Projectile_Category: 'ROCKET' }
  ].map(values => ({ values, val: name => values[name] || '', str: name => values[name] || '', num: (_, other) => other ?? 0, bool: () => false }));
  return kinds.find(kind => categoryOf(kind) === category);
};
const laser = shot(CAT.LASER),
  rocket = shot(CAT.ROCKET);
assert(laser && rocket);
const least = (control, target, proj) => leastHullHit.call({ control }, target, {}, { proj });
assert.equal(least(usual, craft, laser), 0);
assert.equal(least(deadly, craft, laser), 0.3);
assert.equal(least(deadly, { ...craft, squad: { isBomber: true } }, laser), 0.2);
assert.equal(least(deadly, craft, rocket), 0);
assert.equal(least(deadly, { ...craft, shield: 5 }, laser), 0, 'shields first');
const leastOfShield = (control, target, proj) => leastShieldHit.call({ control }, target, { proj });
const ion = { ...laser, num: name => (name === 'Projectile_Ion_Stun_Duration' ? 1 : 0) };
assert.equal(leastOfShield(usual, { ...craft, shield: 5 }, laser), 0);
assert.equal(leastOfShield(deadly, { ...craft, shield: 5 }, laser), 0.2);
assert.equal(leastOfShield(deadly, craft, laser), 0, 'shields are down');
assert.equal(leastOfShield(deadly, { ...craft, shield: 5 }, ion), 0, 'ion guns do what they do');
assert.equal(leastOfShield(deadly, { ...craft, shield: 5 }, rocket), 0);
console.log('hard hits ok');
