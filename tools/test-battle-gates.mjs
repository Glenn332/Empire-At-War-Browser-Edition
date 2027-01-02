// Gates a mode's script sets up (battlegates.js): rings, frames and balls, craft too fast to be seen in them, the moment
// within a step, the way through, and what the script hears of whom.
import assert from 'node:assert/strict';
import { Gates, gateFrom, gatesObject, passesOf } from '../public/js/game/battlegates.js';
import { ModeHost } from '../public/js/game/modehost.js';
import { ShooterBattle } from '../public/js/game/shooterbattle.js';

const at = (x, y = 0, z = 0) => ({ x, y, z }),
  near = (one, other) => assert(Math.abs(one - other) < 1e-9, `${one} is not ${other}`);

// ---- a ring ----
{
  const ring = gateFrom(at(100), { Facing: 0, Radius: 50 }),
    pass = (from, to) => passesOf(ring, from, to);
  assert.deepEqual(pass(at(0), at(400)), [{ share: 0.25, forward: true }]);
  assert.deepEqual(pass(at(400), at(0)), [{ share: 0.75, forward: false }], 'the wrong way');
  assert.deepEqual(pass(at(0, 60), at(400, 60)), [], 'past it');
  assert.deepEqual(pass(at(0, 0, 60), at(400, 0, 60)), []);
  assert.deepEqual(pass(at(0), at(99)), []);
  assert.equal(pass(at(0), at(100)).length + pass(at(100), at(200)).length, 1, 'once, also when a step ends in it');
  assert.deepEqual(pass(at(100), at(100)), [], 'one that stands in it');
  assert.equal(
    passesOf(gateFrom(at(0), { Facing: 0, Pitch: 90, Radius: 50 }), at(0, 0, -10), at(0, 0, 10))[0].forward,
    true,
    'straight up'
  );
}

// ---- a frame ----
{
  const frame = gateFrom(at(0), { Facing: 90, Width: 200, Height: 40 }),
    count = (x, z) => passesOf(frame, at(x, -10, z), at(x, 10, z)).length;
  assert.deepEqual([count(0, 0), count(99, 0), count(-99, 19), count(101, 0), count(0, 21)], [1, 1, 1, 0, 0]);
  assert.equal(passesOf(gateFrom(at(0), { Facing: 0, Width: 100 }), at(-1, 0, 49), at(1, 0, 49)).length, 1, 'as high as wide');
}

// ---- a ball ----
{
  const ball = gateFrom(at(0), { Radius: 10 }),
    through = passesOf(ball, at(-20), at(20));
  assert.deepEqual(
    through,
    [
      { share: 0.25, forward: true },
      { share: 0.75, forward: false }
    ],
    'in and out in one step'
  );
  assert.deepEqual(
    passesOf(ball, at(-20), at(0)).map(({ forward }) => forward),
    [true]
  );
  assert.deepEqual(
    passesOf(ball, at(0), at(0, 20)).map(({ forward }) => forward),
    [false]
  );
  assert.deepEqual(passesOf(ball, at(-20, 11), at(20, 11)), []);
}
assert.throws(() => gateFrom(at(0), {}), /Radius/);
for (const values of [{ Radius: -5 }, { Radius: 1e99 }, { Width: 1, Height: 'x', Facing: 'y' }])
  assert(
    Object.values(gateFrom(at(0), values))
      .flat()
      .every(value => value === null || Number.isFinite(value))
  );

// ---- in a battle: who, when and in which order ----
const craft = (x, more = {}) => {
  const unit = { ...at(x), isFighter: true, dead: false, hyper: null, pilot: null, ...more };
  unit.squad = { fighters: [unit] };
  return unit;
};
const heard = [],
  first = craft(0),
  second = craft(0, { pilot: { isRemote: true, peer: 3 } }),
  computer = craft(0),
  ship = craft(0, { isFighter: false }),
  arriving = craft(0, { hyper: {} }),
  wingman = craft(0),
  world = { time: 10, units: [first, second, computer, ship, arriving, wingman] };
first.squad.fighters.push(wingman);
wingman.squad = first.squad;
const scripts = {
    world,
    game: { spaceShooter: true },
    at: where => where,
    absent: () => () => undefined,
    pos: (x, y, z) => ({ x, y, z }),
    wrap: entity => entity
  },
  object = gatesObject(scripts),
  battle = Object.assign(Object.create(ShooterBattle.prototype), {
    world,
    me: first,
    game: { scripts: { modes: { gatesPassed: ModeHost.prototype.gatesPassed, scripts, flush() {}, tell: (...row) => heard.push(row) } } }
  }),
  step = far => {
    world.time += 0.1;
    for (const [unit, share] of far) unit.x += share;
    battle.gatesStep(0.1);
  };
battle.gatesStep(0.1);
assert.equal(world.gates, undefined, 'nothing is counted without a gate');
object.Set('Finish', at(100), { Facing: 0, Radius: 30 });
step([]);
step(world.units.map(unit => [unit, 40]));
assert.equal(heard.length, 0);
step([
  [first, 100],
  [second, 200],
  [computer, 400],
  [ship, 200],
  [arriving, 200],
  [wingman, 200]
]);
assert.deepEqual(
  heard.map(([call, name, unit, person, time, forward]) => [
    call,
    name,
    person,
    Math.round(time * 1000) / 1000,
    forward,
    unit.fighters.length
  ]),
  [
    ['On_Gate_Passed', 'Finish', undefined, 10.215, true, 1],
    ['On_Gate_Passed', 'Finish', 3, 10.23, true, 1],
    ['On_Gate_Passed', 'Finish', 0, 10.26, true, 2]
  ],
  'in the order of time, only leaders, and neither a ship of the computer nor one that arrives'
);
near(heard[2][4], 10.26);

// ---- put somewhere else, moved and taken away ----
heard.length = 0;
world.gates.forget(first);
first.x = 0;
step([]);
assert.equal(heard.length, 0, 'a craft that was put elsewhere passed nothing');
object.Set('Finish', at(50), { Facing: 0, Radius: 30 });
step([[first, 60]]);
assert.equal(heard.length, 1);
// ships count for a gate that asks for them, and a script can ask what it set and who is inside
object.Set('Ships', at(1000), { Radius: 30, Units: 'Ships' });
ship.x = 960;
step([]);
const before = heard.length;
step([
  [ship, 30],
  [first, 890]
]);
assert.deepEqual(
  heard.slice(before).map(([, name, unit]) => [name, unit === ship || unit === ship.squad]),
  [['Ships', true]]
);
assert.deepEqual(object.Get_Inside('Ships').length, 1);
assert.deepEqual(object.Get('Ships'), { Radius: 30, Units: 'Ships', Position: at(1000) });
assert.deepEqual([object.Get_Names(), object.Get('No')], [['Finish', 'Ships'], undefined]);
assert.throws(() => object.Set('Ships', at(0), { Radius: 1, Units: 'Birds' }), /units/);
heard.length = 1;
first.x -= 890;
step([]);
object.Remove('Ships');
object.Remove('Finish');
step([[first, -100]]);
assert.equal(heard.length, 1);
for (let number = 0; number < 256; number++) object.Set(number, at(0), { Radius: 5 });
assert.throws(() => object.Set('One more', at(0), { Radius: 5 }), /256/);
object.Remove_All();
assert.equal(world.gates.byName.size, 0);

// ---- a gate that is set up after a while without one ----
heard.length = 0;
first.x = 0;
object.Set('Early', at(-500), { Facing: 0, Radius: 30 });
step([]);
object.Remove('Early');
for (let i = 0; i < 5; i++) step([[first, 100]]);
object.Set('Late', at(250), { Facing: 0, Radius: 30 });
step([[first, 10]]);
assert.equal(heard.length, 0, 'what was flown before the gate stood does not count');
step([[first, -300]]);
assert.equal(heard.length, 1);
object.Remove_All();
assert.throws(() => gatesObject({ ...scripts, land: true }).Set('A', at(0), { Radius: 5 }), /space/);
console.log('battle gates ok');
