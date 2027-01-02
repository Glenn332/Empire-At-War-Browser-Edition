// How soon a craft changes its speed by the number Pickup of Control.Set_Craft (craftpickup.js): with a person in it and
// without, in a boost and a cruise, and on the page of a player who joined.
import assert from 'node:assert/strict';
import { ControlRules } from '../public/js/game/controlrules.js';
import { craftNumbersFrom } from '../public/js/game/craftnumbers.js';
import { F } from '../public/js/game/fighterflight.js';
import { FighterMoves } from '../public/js/game/fightermoves.js';
import { flownCraft, TICK, TOP } from './flown-craft.mjs';

const SLOWEST = 50,
  RULES = { Boost_Speed: 1, Boost_Drain: 0 };
const near = (value, wanted, off, what) => assert(Math.abs(value - wanted) <= off, `${what}: ${value} for ${wanted}`);
const craft = (Pickup, rules) => flownCraft({ ...RULES, ...rules }, { minSpeed: SLOWEST, numbers: Pickup ? { Pickup } : null });

// The seconds it takes, from its slowest speed up to 97 % of its full one and back down to nearly the slowest.
function seconds(one, input) {
  one.unit.speed = SLOWEST;
  one.fly(0.2, { throttle: 0 });
  const up = one.fly(30, input);
  assert(
    up.every((speed, i) => speed <= TOP && (!i || speed >= up[i - 1])),
    'steadily, and no farther'
  );
  near(up.at(-1), TOP, 0.2, 'all of it');
  const down = one.fly(30, { throttle: 0 });
  return [up.findIndex(speed => speed >= TOP * 0.97) * TICK, down.findIndex(speed => speed <= SLOWEST + TOP * 0.03) * TICK];
}

// ---- a person ----
for (const Pickup of [1, 2, 4, 12]) {
  const [up, down] = seconds(craft(Pickup)),
    [boosted] = seconds(craft(Pickup), { boost: true });
  near(up, Pickup, Pickup * 0.1 + TICK, 'the seconds it was given');
  near(boosted, Pickup / 1.75, Pickup * 0.1 + TICK, 'sooner in a boost');
  near(down, Pickup * 1.5, Pickup * 0.15 + TICK, 'and longer to slow down');
}
{
  // the thrust of its game counts only without the number
  const [weak, strong] = [10, 900].map(thrust => {
    const one = craft(3);
    one.world.flight = () => ({ lift: 0, roll: 2, thrust });
    return seconds(one)[0];
  });
  assert.equal(weak, strong);
  const [light, heavy] = [10, 900].map(thrust => {
    const one = craft();
    one.world.flight = () => ({ lift: 0, roll: 2, thrust });
    return seconds(one)[0];
  });
  assert(heavy < light);
}
{
  // a cruise follows its own seconds, and comes later to a craft that is slow to pick up
  const reached = [1, 5].map(Pickup => {
    const one = craft(Pickup, { Cruise_Speed: 2, Cruise_Build: 4 });
    return one.fly(20).findIndex(speed => speed >= TOP * 1.95) * TICK;
  });
  near(reached[0], 4.1, 0.3, 'a light craft');
  assert(reached[1] > reached[0] + 0.5 && reached[1] < 8, `a heavy one: ${reached[1]}`);
}

// ---- a craft without a person ----
{
  const world = {
      controlRules: new ControlRules(),
      min: { x: -1e6, y: -1e6 },
      max: { x: 1e6, y: 1e6 },
      obstacles: [],
      flight: () => ({ lift: 1, roll: 2, thrust: 400, bank: 1 })
    },
    moves = new FighterMoves(world),
    unit = {
      id: 1,
      x: 0,
      y: 0,
      z: 0,
      heading: 0,
      speed: SLOWEST,
      maxSpeed: TOP,
      minSpeed: SLOWEST,
      turnRate: 1,
      mods: { turn: 1 },
      fstate: {},
      numbers: { Pickup: 3 },
      syncObj() {}
    };
  const fly = (want, time) => {
    for (let i = 0; i < Math.round(time / TICK); i++) {
      moves.request(unit, unit.x + 5000, 0, 0, 0, want, NaN, 1, false, true, NaN);
      moves.run(TICK);
    }
    return unit.speed;
  };
  near(fly(TOP, 1.5), 125, 1, 'half of it in half the time');
  near(fly(TOP, 1.5), TOP, 1, 'and all of it');
  near(fly(TOP * 2, 1), TOP + 50 * 1.75, 2, 'past its full speed as in a boost');
  near(fly(SLOWEST, 1), SLOWEST, 0.01, 'it brakes as its game lets it');
  unit.fstate.cruise = { gain: 90 };
  near(fly(TOP, 1), SLOWEST + 90, 1, 'a cruise may build up faster');
  unit.fstate.cruise = null;
  unit.numbers = null;
  near(fly(SLOWEST, 1), SLOWEST, 0.01, 'without the number');
  near(fly(TOP, 0.3), 170, 1, 'by the thrust of its game');
  const row = new Float64Array(F.STRIDE);
  unit.numbers = { Pickup: 3 };
  moves.packOne(unit, { x: 9000, y: 0, z: 0, speed: TOP, turn: 1 }, row);
  near(row[F.PICKUP], 50, 0.01, 'and a pilot who looks ahead knows it');

  // a ship in its way while it still gains speed: it brakes as one without the number
  const ship = { id: 9, x: 500, y: 500, z: 0, cull: [500, 500, 0, 800, 400, 400], lookBox: [-4000, -90, -90, 4000, 90, 90] };
  Object.assign(world, { obstacles: [ship], obstacleGrid: new Map([[0, [ship]]]) });
  const [usual, slow] = [null, { Pickup: 12 }].map(numbers => {
    Object.assign(unit, { numbers, x: 200, y: 500, z: 0, heading: 0, pitch: 0, speed: 150, fstate: {} });
    const speeds = [];
    for (let i = 0; i < 4; i++) {
      moves.request(unit, 5000, 500, 0, 0, TOP, SLOWEST, 1, false, true, NaN);
      moves.run(TICK);
      speeds.push(unit.speed);
    }
    return speeds;
  });
  near(usual.at(-1), 150 - 400 * 4 * TICK, 0.01, 'by the brakes of its game');
  assert.deepEqual(slow, usual);

  // out of a hangar it comes to its slowest speed as soon as one without the number, and is clear of its station
  const station = { id: 8, x: 0, y: 0, z: 0, cull: [0, 0, 0, 330, 330, 330], lookBox: [-330, -330, -330, 330, 330, 330] },
    cells = [-1, 0].flatMap(x => [-1, 0].map(y => [x * 65536 + y, [station]]));
  Object.assign(world, { obstacles: [station], obstacleGrid: new Map(cells) });
  const [free, late] = [null, { Pickup: 4 }].map(numbers => {
    Object.assign(unit, { numbers, x: 0, y: 0, z: 0, heading: 0, pitch: 0, speed: 0, minSpeed: TOP * 0.65, fstate: {} });
    let time = 0;
    for (; unit.x < 330 && time < 20; time += TICK) fly(TOP, TICK);
    return time;
  });
  assert(late < free + 0.6, `out of it after ${late} s, for ${free} s`);
}

// ---- what a script may give, and a player who joined ----
assert.deepEqual(
  [craftNumbersFrom({ Pickup: 0 }), craftNumbersFrom({ Pickup: 1e9 }), craftNumbersFrom({ Pickup: 'soon' })],
  [{ Pickup: 0.2 }, { Pickup: 60 }, null]
);
{
  const [host, page] = [new ControlRules(), new ControlRules()];
  host.setCraft('Dart', { Pickup: 2.5 });
  page.takeNet(JSON.parse(JSON.stringify(host.netRows())));
  assert.equal(page.craft.of({ type: { name: 'Dart' } }).Pickup, 2.5);
}
console.log('craft pickup: OK');
