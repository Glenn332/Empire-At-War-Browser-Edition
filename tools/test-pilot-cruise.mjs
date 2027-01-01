// Computer pilots that cruise (pilotcruise.js): on a long way, with their wing, behind a person who cruises and over land, and
// what keeps them from it or ends it. Flown by the steps of the battle itself, without game files.
import assert from 'node:assert/strict';
import { tellCruise } from '../public/js/game/craftcruise.js';
import { ControlRules } from '../public/js/game/controlrules.js';
import { FighterDecisions } from '../public/js/game/fighterdecisions.js';
import { FighterMoves } from '../public/js/game/fightermoves.js';
import { FlightGround } from '../public/js/game/flightground.js';
import { cruisingOf } from '../public/js/game/pilotcruise.js';
import { RemotePilot } from '../public/js/game/remotepilot.js';
import { ShooterBattle } from '../public/js/game/shooterbattle.js';
import { World } from '../public/js/game/sim.js';

const TICK = 1 / 30,
  TOP = 200,
  SLOTS = [
    [0, 0],
    [-40, 40],
    [-40, -40],
    [-80, 80]
  ];
const RULES = { Cruise_Speed: 2, Cruise_Build: 4 };

// A squadron on its way along x, the first craft at the start of it.
function flight({ rules = RULES, far = 15000, order = {}, ground = null, count = 4, z = 200, foresight = 0 } = {}) {
  const controlRules = new ControlRules(),
    world = Object.create(World.prototype),
    goal = { kind: 'move', x: far, y: 0, ...order },
    squad = {
      id: 9,
      isSquad: true,
      mode: 'move',
      order: goal,
      goal,
      fighters: [],
      player: { id: 0 },
      speed: TOP,
      travel: TOP,
      tolerance: 0,
      err: 0,
      flightHeight: z
    };
  Object.assign(world, {
    time: 10,
    units: [],
    obstacles: [],
    obstacleGrid: null,
    ahead: null,
    ground,
    groundFlight: null,
    controlRules,
    min: { x: -90000, y: -90000 },
    max: { x: 90000, y: 90000 },
    fighterSpin: 0,
    retreatState: null,
    flight: () => ({ follow: 90, lift: 1.4, roll: 3, thrust: 260, bank: 1, strafe: 200 })
  });
  world.fighterMoves = new FighterMoves(world);
  for (const [name, value] of Object.entries(rules)) controlRules.set(name, value);
  for (const [x, y] of SLOTS.slice(0, count))
    squad.fighters.push({
      id: squad.fighters.length + 1,
      isFighter: true,
      player: squad.player,
      squad,
      x,
      y,
      z,
      heading: 0,
      pitch: 0,
      roll: 0,
      speed: TOP,
      maxSpeed: TOP,
      minSpeed: 60,
      accel: 260,
      turnRate: 1.3,
      hitRadius: 8,
      slot: { x, y, z: 0 },
      fstate: { foresight },
      statuses: [],
      abilities: [],
      isMobile: true,
      bonus: { speed: 1 },
      mods: { speed: 1, turn: 1 },
      type: { name: 'Dart', num: (name, standard) => standard, bool: () => false },
      syncObj() {}
    });
  world.units = squad.fighters;
  // (each step as World has it: where the squadron is, where each craft wants to go, and all of them on)
  const fly = (seconds, seen = () => {}) => {
    for (let i = 0; i < Math.round(seconds / TICK); i++) {
      world.time += TICK;
      const [lead] = squad.fighters;
      squad.err = Math.max(0, ...squad.fighters.slice(1).map(craft => Math.abs(craft.x - lead.x - craft.slot.x)));
      for (const craft of squad.fighters) world.updateFighter(craft, TICK);
      world.fighterMoves.run(TICK);
      seen(squad.fighters);
    }
  };
  return { world, squad, lead: squad.fighters[0], fly };
}
const speeds = ({ squad }) => squad.fighters.map(({ speed }) => Math.round(speed));
const off = (craft, lead) => Math.hypot(craft.x - lead.x - craft.slot.x, craft.y - lead.y - craft.slot.y);

// ---- without the rule nothing of it is asked ----
{
  const plain = flight({ rules: {} });
  plain.fly(12, craft => assert(craft.every(({ speed }) => Math.abs(speed - TOP) < 1)));
  assert(plain.squad.fighters.every(({ fstate, cruiseShare }) => !fstate.cruise && cruiseShare === undefined));
}

// ---- a long way, all of them together ----
{
  const wing = flight();
  wing.fly(3);
  assert(wing.lead.speed > TOP * 1.4 && wing.lead.speed < TOP * 1.9, 'it builds up');
  wing.fly(5);
  assert(wing.lead.speed > TOP * 1.85 && wing.lead.speed <= TOP * 1.9, 'the leader flies a little slower than it could');
  let widest = 0;
  wing.fly(15, ([lead, ...others]) => (widest = Math.max(widest, ...others.map(craft => off(craft, lead)))));
  assert(widest < 120, `the others stay with it: ${widest}`);
  assert(wing.squad.fighters.every(craft => cruisingOf(craft) > 0 && craft.cruiseShare > 0.8));
  wing.fly(40, ([lead]) => assert(lead.x < 15000 - 2600 + 400 || lead.speed < TOP * 1.9));
  assert(wing.squad.fighters.every(craft => !cruisingOf(craft)) && wing.lead.speed < TOP * 1.01, 'near the place it ends');

  const alone = flight({ count: 1 });
  alone.fly(8);
  assert(Math.abs(alone.lead.speed - TOP * 2) < 1, 'a craft by itself flies as fast as it can');
}

// ---- who does not ----
for (const [what, options] of [
  ['a short way', { far: 2500 }],
  ['a guard', { order: { kind: 'guard' } }],
  ['a slow order', { order: { pace: 0.7 }, count: 1 }],
  ['one that keeps to the speed of another', { slow: true, count: 1 }]
]) {
  const wing = flight(options);
  if (options.slow) wing.squad.cruise = TOP * 0.6;
  wing.fly(6, ([lead]) => assert(lead.speed <= TOP + 0.01, what));
}
{
  const wing = flight();
  wing.world.controlRules.orders.setPace(wing.world, wing.squad, { Cruise: false });
  wing.fly(6, craft => assert(craft.every(({ speed }) => speed <= TOP * 1.01)));
  wing.world.controlRules.orders.setPace(wing.world, wing.squad, false);
  wing.fly(6);
  assert(wing.lead.speed > TOP * 1.5, 'until the script lets it');
}

// ---- the rule set back in the middle of it ----
{
  const wing = flight(),
    { fighters } = wing.squad,
    decisions = new FighterDecisions(wing.world);
  wing.fly(8);
  wing.world.controlRules.set('Cruise_Speed', 1);
  assert(!decisions.fitsKernel(wing.squad, fighters), 'until it is over each flies by itself');
  wing.fly(0.5);
  assert(wing.lead.speed > TOP * 1.3, 'it sheds its speed as ever');
  wing.fly(4);
  assert(
    fighters.every(craft => !cruisingOf(craft) && !craft.fstate.cruise && craft.speed < TOP * 1.01),
    `${speeds(wing)}`
  );
  assert(decisions.fitsKernel(wing.squad, fighters));
}

// ---- what ends it ----
{
  const wing = flight({ far: 80000 }),
    [lead, second] = wing.squad.fighters;
  wing.fly(8);
  second.lastHitTime = wing.world.time;
  wing.fly(2);
  assert(!cruisingOf(second) && cruisingOf(lead) && second.speed < TOP * 1.61, 'one that is hit falls back alone');
  wing.fly(35);
  assert(off(second, lead) < 150 && cruisingOf(second), `and catches up: ${speeds(wing)} ${off(second, lead)}`);
  // (the battle tells it of each shot that leaves)
  let leaves = false;
  const { world } = wing,
    shooter = { world, control: world.controlRules.values, me: null, records: { fired() {} } };
  Object.assign(world, { launch: () => leaves, loopEmitters() {}, destroyHardpoint() {}, damage() {}, kill() {} });
  ShooterBattle.prototype.hook.call(shooter);
  Object.assign(world, { evade: null, detour: null });
  world.launch({}, lead, null);
  wing.fly(TICK);
  assert(cruisingOf(lead), 'nothing was fired');
  leaves = true;
  world.launch({}, lead, null);
  wing.fly(0.8);
  assert(!cruisingOf(lead) && Math.abs(lead.speed - TOP * 1.38) < TOP * 0.05, `a shot, and it slows down as a person does: ${lead.speed}`);
  wing.fly(0.9);
  assert(lead.speed < TOP * 1.02);
  wing.fly(6);
  assert(cruisingOf(lead));
  lead.fstate.avoid = 0.5;
  wing.fly(TICK);
  assert(!cruisingOf(lead), 'a ship in its way');
  wing.fly(6);
  assert(cruisingOf(lead));
  lead.fstate.course = { veers: true };
  wing.fly(TICK);
  assert(!cruisingOf(lead), 'a hill');
  lead.fstate.course = null;
  wing.fly(6);
  assert(cruisingOf(lead));
  wing.squad.goal = { x: lead.x, y: 60000 };
  wing.fly(0.1);
  assert(!cruisingOf(lead), 'a hard turn');
}

// ---- one whose pilot decides where it flies (combatpilots.js) ----
{
  const wing = flight({ far: 1000, count: 1 }),
    order = { x: 9000, y: 0, z: 200, v: TOP * 1.2, k: 1 };
  wing.world.evade = () => order;
  wing.fly(6);
  assert(wing.lead.speed > TOP * 1.9, 'after an enemy who is far off');
  order.low = 30;
  wing.fly(2);
  assert(!cruisingOf(wing.lead) && wing.lead.speed <= TOP * 1.2 + 1, 'not low over land');
  order.low = 0;
  wing.fly(6);
  assert(cruisingOf(wing.lead));
  wing.world.detour = () => ({ x: 9000, y: 50, z: 200 });
  wing.fly(TICK);
  assert(!cruisingOf(wing.lead), 'nor round something');
}

// ---- behind a person ----
for (const Wing_Orders of [0, 1]) {
  const wing = flight({ rules: { ...RULES, Wing_Orders } }),
    { world, squad, lead } = wing,
    pilot = new RemotePilot({ world, battle: { correct() {} }, game: {} }, 3, lead);
  squad.pilot = lead.pilot = pilot;
  // (their own page flies the craft, and says how fast and how far into the cruise it is)
  pilot.fighterStep = craft => {
    craft.speed = Math.min(TOP * 2, craft.speed + (TOP / 4) * TICK);
    craft.x += craft.speed * TICK;
    tellCruise(craft, craft.speed / TOP - 1, world.time);
  };
  lead.speed = TOP;
  wing.fly(20);
  assert(
    squad.fighters.slice(1).every(craft => cruisingOf(craft) && craft.speed > TOP * 1.8),
    `the wing of a person: ${speeds(wing)}`
  );
  assert(
    squad.fighters.slice(1).every(craft => Math.hypot(craft.x - lead.x, craft.y - lead.y) < 700),
    'near them'
  );
  pilot.fighterStep = craft => {
    craft.speed = TOP;
    craft.x += TOP * TICK;
    tellCruise(craft, 0, world.time);
  };
  wing.fly(1);
  assert(squad.fighters.slice(1).every(craft => !cruisingOf(craft)));
}

// ---- over land ----
for (const foresight of [0, 1]) {
  const size = 401,
    heights = new Float32Array(size * size);
  for (let row = 0; row < size; row++)
    for (let column = 0; column < size; column++) {
      const [x, y] = [column, row].map(at => (at - (size - 1) / 2) * 40);
      heights[row * size + column] = 130 * (Math.sin(x / 420) * Math.cos(y / 380) + 0.5 * Math.sin((x + y) / 210));
    }
  const side = (size - 1) * 20,
    terrain = { size, heights, layerIndex: new Uint8Array(size * size), layers: [{ texture: 'grass' }], water: null },
    ground = new FlightGround({ objects: [], playMin: [0, 0], playMax: [side, side], terrain }),
    wing = flight({ ground, far: 7000, z: 420, foresight });
  for (const craft of wing.squad.fighters) craft.x -= 7000;
  let fastest = 0,
    lowest = Infinity;
  wing.fly(30, craft => {
    for (const { x, y, z, speed } of craft) {
      fastest = Math.max(fastest, speed);
      lowest = Math.min(lowest, z - ground.surfaceAt(x, y));
    }
  });
  assert(fastest > TOP * 1.8, `it cruises over hills: ${fastest}`);
  assert(lowest > 15, `and clears them: ${lowest}`);
}
console.log('computer pilots that cruise: OK');
