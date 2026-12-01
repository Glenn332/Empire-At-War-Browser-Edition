// attackSlots on a target no spot can be found around (a ship flown off the map by a retreat) has to give up, not
// loop: the minimum attack distance once pushed the search ring back out to where it was, forever.
import assert from 'node:assert/strict';
import { db } from '../public/js/gamedata.js';
import { attackSlots } from '../public/js/game/orders.js';

db.constants ||= { num: (k, d) => d, str: () => '' };
const world = { time: 564, min: { x: -9600, y: -9600 }, max: { x: 9600, y: 9600 }, units: [], fields: [], paths: null };
const type = (min, max) => ({
  name: 'Test_Destroyer',
  num: (k, d) => (k === 'Targeting_Min_Attack_Distance' ? min : k === 'Targeting_Max_Attack_Distance' ? max : d)
});
// the AotR Endor case: an MC40 (reach 2400 + target radius, minimum distance 0 + target radius) on the Executor at x 37694
const ship = {
  world,
  type: type(0, 2400),
  x: 4313,
  y: 2757,
  heading: 0,
  maxSpeed: 60,
  turnRate: 0.5,
  maxRange: 5000,
  layer: 'FRIGATE',
  radius: 120
};
const target = {
  world,
  type: type(0, 0),
  x: 37694,
  y: 799,
  heading: Math.PI,
  speed: 0,
  maxSpeed: 40,
  isMobile: true,
  hitRadius: 2378,
  layer: 'CAPITAL'
};
world.units.push(ship, target);
const started = Date.now();
const out = attackSlots([ship], target);
assert.ok(Date.now() - started < 2000, 'the search ends');
assert.ok(out instanceof Map, 'a result comes back');
assert.ok(!out.has(ship), 'no spot is given off the map');

// an ordinary attack inside the map still gets its spot
{
  const near = { ...target, x: 2000, y: 2757, hitRadius: 300 };
  world.units = [ship, near];
  const slots = attackSlots([ship], near);
  assert.ok(slots.has(ship), 'a reachable target gives the ship a spot');
}
console.log('attack slots ok');
