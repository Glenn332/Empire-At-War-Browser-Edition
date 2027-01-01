// Cruising (craftcruise.js, the rule Cruise_Speed and those after it): how the craft of a person gains its cruising speed
// and sheds it again, what ends it, what a mode sets for types and single craft, and who hears how far a craft is into it.
import assert from 'node:assert/strict';
import * as THREE from '../public/vendor/three/build/three.module.js';
import { controlObject, ControlRules } from '../public/js/game/controlrules.js';
import { Cruise } from '../public/js/game/craftcruise.js';
import { craftNumbersFrom } from '../public/js/game/craftnumbers.js';
import { RemotePilot } from '../public/js/game/remotepilot.js';
import { SpaceShooter } from '../public/js/game/spaceshooter.js';

const TICK = 1 / 30,
  TOP = 200,
  RULES = { Cruise_Speed: 2, Cruise_Fastest: 0, Cruise_Build: 4, Cruise_Drop: 1.6, Boost_Speed: 1, Boost_Drain: 0 };
const near = (value, wanted, off, what) => assert(Math.abs(value - wanted) <= off, `${what}: ${value} for ${wanted}`);

// A craft with a person in it, flown by the steps of the flight model alone.
function craft(rules = RULES, more = {}) {
  const control = new ControlRules(),
    unit = {
      id: 1,
      x: 0,
      y: 0,
      z: 0,
      speed: TOP,
      maxSpeed: TOP,
      minSpeed: 60,
      turnRate: 1.2,
      isFighter: true,
      bonus: { speed: 1, fireRate: 1 },
      mods: { speed: 1, turn: 1, weaponDelay: 1 },
      type: { name: 'Dart' },
      player: { id: 0, team: 1 },
      engineAlive: () => true,
      syncObj() {},
      ...more
    },
    world = {
      time: 100,
      units: [unit],
      controlRules: control,
      min: { x: -1e7, y: -1e7 },
      max: { x: 1e7, y: 1e7 },
      flight: () => ({ lift: 0, roll: 2, thrust: 0 }),
      launch: () => true
    },
    pilot = Object.assign(Object.create(SpaceShooter.prototype), {
      world,
      game: {},
      me: unit,
      ent: unit,
      kind: 'fighter',
      ctl: { pitch: 0, yaw: 0, roll: 0 },
      throttle: 1,
      boost: 1,
      boosting: false,
      cruise: new Cruise(),
      energy: 1,
      energyWait: 0,
      sa: 0,
      pow: [2, 2, 2],
      sys: 3,
      av: { p: 0, y: 0, r: 0 },
      q: new THREE.Quaternion(),
      qPrev: new THREE.Quaternion(),
      vel: new THREE.Vector3(TOP, 0, 0),
      feel: { turning: 0 },
      warnings: { crash: 0 },
      director: { pilotTurn: () => 1.2, hangarOf: () => null },
      bayFlight: { carry() {}, sweep: () => null, finish() {} },
      stats: { shots: 0 },
      cam: { shake: 0 }
    });
  for (const [name, value] of Object.entries(rules)) control.set(name, value);
  // (what does not belong to the flight)
  for (const name of ['gunsStep', 'lockStep', 'refit', 'fighterGuns', 'sticky']) pilot[name] = () => {};
  const fly = (seconds, input = {}) => {
    const { throttle = 1, ...keys } = input,
      speeds = [];
    Object.assign(pilot, { throttle, ctl: { pitch: 0, yaw: 0, roll: 0, ...keys } });
    for (let i = 0; i < Math.round(seconds / TICK); i++) {
      world.time += TICK;
      pilot.fighterStep(unit, TICK);
      speeds.push(unit.speed);
    }
    return speeds;
  };
  return { unit, world, control, pilot, fly };
}
const isCruising = ({ pilot }) => pilot.cruise.speed > 0;

// ---- off without the rule ----
{
  const plain = craft({ Boost_Speed: 1.75, Boost_Drain: 0 });
  assert(plain.fly(10).every(speed => speed === TOP));
  near(plain.fly(4, { boost: true }).at(-1), TOP * 1.75, 0.01, 'a boost is as it was');
  plain.control.setCraft('Dart', { Cruise: 2 });
  near(plain.fly(10).at(-1), TOP, 0.01, 'nor by the numbers of a type alone');
  assert.deepEqual([plain.unit.cruiseShare, plain.pilot.cruising, plain.pilot.surge, plain.pilot.cruiseSpeed], [undefined, 0, 0, 0]);
}

// ---- the speed it gains, and how it sheds it ----
{
  const one = craft(),
    up = one.fly(8),
    half = up.findIndex(speed => speed >= TOP * 1.5) * TICK,
    full = up.findIndex(speed => speed >= TOP * 1.99) * TICK;
  near(half, 2.2, 0.4, 'half way');
  near(full, 4.3, 0.5, 'all of it');
  assert(
    up.every((speed, i) => speed <= TOP * 2 && speed >= (up[i - 1] || 0)),
    'steadily'
  );
  near(one.pilot.cruising, 1, 0.001, 'in full');
  near(one.pilot.surge, 0.6, 0.001, 'seen as part of a boost');
  one.unit.lastHitTime = one.world.time;
  const down = one.fly(4.8);
  near(down.findIndex(speed => speed <= TOP + 0.01) * TICK, 1.6, 0.1, 'shed again');
  near(down[Math.round(0.8 / TICK)], TOP * 1.5, 8, 'steadily as well');
  assert(down.slice(60).every(speed => Math.abs(speed - TOP) < 0.01));
  assert.equal(one.pilot.cruising, 0);
  near(one.fly(1).at(-1), TOP * 1.1, TOP * 0.1, 'after the wait it builds up again');
}

// ---- what ends it, and for how long ----
for (const [what, end, wait] of [
  ['a shot', one => one.pilot.cruise.fired(one.control.values, one.world.time), 3],
  ['a hit', one => (one.unit.lastHitTime = one.world.time), 5],
  ['a hard turn', one => one.fly(0.5, { yaw: 1 }), 1.5],
  ['less throttle', one => one.fly(0.1, { throttle: 0.5 }), 0],
  ['ions', one => (one.unit.ionUntil = one.world.time + 2), 2]
]) {
  const one = craft();
  one.fly(6);
  one.fly(0.7, { yaw: 0.5 });
  assert(isCruising(one), 'an easy turn does not');
  end(one);
  one.fly(TICK, wait ? {} : { throttle: 0.5 });
  assert(!isCruising(one), what);
  if (wait > 0.5) one.fly(wait - 0.4);
  assert(!isCruising(one), `${what}: the wait`);
  one.fly(3);
  assert(isCruising(one), `${what}: and again`);
}

// the real triggers
{
  const one = craft(),
    { pilot, unit, world } = one,
    gun = { proj: { vec: () => [1, 2, 3, 4] }, range: 500, speed: 900, mi: 0 };
  one.fly(6);
  Object.assign(pilot, { cockpit: { isInside: true }, hearGun() {}, aimDistance: () => 400 });
  pilot.fireGun(gun, gun, {});
  near(pilot.cruise.until, world.time + 3, 1e-9, 'a bolt');
  delete pilot.fighterGuns;
  Object.assign(pilot, {
    guns: [],
    gun2: [],
    alternate: { step() {}, leavesOut: () => false },
    target: null,
    ammo: 2,
    sub: -1,
    ctl: { fire2: true }
  });
  Object.defineProperty(pilot, 'armedLaunchers', { value: [{ ...gun, cd: 0, every: 1 }] });
  Object.defineProperty(pilot, 'needsLock', { value: () => false });
  world.time += 1;
  pilot.fighterGuns(unit, TICK);
  assert.equal(pilot.ammo, 1);
  near(pilot.cruise.until, world.time + 3, 1e-9, 'a missile');
}

// ---- a boost ----
{
  const one = craft();
  one.unit.speed = 90;
  assert(
    one.fly(1.2, { boost: true, throttle: 0.4 }).every(speed => speed <= TOP * 1.05),
    'outside a cruise a boost takes it to its top speed'
  );
  const two = craft();
  two.fly(2);
  const before = two.unit.speed,
    boosted = two.fly(2, { boost: true });
  assert(boosted[10] > before * 1.1);
  near(boosted.at(-1), TOP * 2.4, 3, 'past the cruising speed');
  two.fly(0.5, { boost: true, yaw: 1 });
  assert(isCruising(two), 'a turn has to be harder than it can turn in a boost');
  near(two.fly(2).at(-1), TOP * 2, 1, 'let go, back to it');
  assert(isCruising(two));
}

// ---- a boost that did not begin in a cruise leaves the seconds of Cruise_Build as they are ----
{
  const [boosted, plain] = [1.75, 1].map(Boost_Speed => craft({ ...RULES, Cruise_Build: 10, Boost_Speed }));
  for (const one of [boosted, plain]) one.fly(1.5, { boost: true });
  assert(boosted.unit.speed > TOP * 1.6 && plain.unit.speed < TOP * 1.2);
  for (const one of [boosted, plain]) one.fly(1.5);
  near(boosted.unit.speed, plain.unit.speed, 8, 'let go, it falls back to what the cruise gave it until then');
}

// ---- with the throttle closed it brakes at least as well as without a cruise, however little that gave it ----
{
  const stopIn = (rules, type, more = () => {}) => {
    const one = craft({ ...RULES, ...rules });
    if (type) one.control.setCraft('Dart', type);
    one.fly(8);
    more(one);
    const down = one.fly(20, { throttle: 0 });
    return [down.findIndex(speed => speed <= 60.5) * TICK, down, one];
  };
  const [usual] = stopIn({ Cruise_Speed: 1 });
  for (const [what, rules, type] of [
    ['twice as fast', {}],
    ['a limit just above its top speed', { Cruise_Fastest: 230 }],
    ['a type that gains little', {}, { Cruise: 1.1 }],
    ['one that sheds it slowly', { Cruise_Drop: 10 }]
  ]) {
    const [seconds, down, one] = stopIn(rules, type);
    assert(seconds > 0 && seconds < usual + (down[0] - TOP) / 100, `${what}: ${seconds} s, ${usual} without`);
    assert(down.every((speed, i) => !i || speed <= down[i - 1]));
    assert.equal(one.pilot.cruising, 0);
  }
  // power to the engines takes its top speed past the most that craft cruise at
  const lift = one => (one.unit.maxSpeed = 320),
    [seconds, , one] = stopIn({ Cruise_Fastest: 300 }, null, lift);
  assert(seconds > 0 && seconds < usual + 1.5, `a top speed past the limit: ${seconds}`);
  assert.equal(one.pilot.cruising, 0);
  const faster = craft({ ...RULES, Cruise_Fastest: 300 });
  faster.fly(8);
  lift(faster);
  near(faster.fly(3).at(-1), 320, 0.01, 'and it goes on to that speed');
  assert.equal(faster.pilot.cruising, 0);
  // or nearly there: what it sheds is still what it gained
  const nearly = craft({ ...RULES, Cruise_Fastest: 300 });
  nearly.fly(8);
  nearly.unit.maxSpeed = 290;
  nearly.unit.lastHitTime = nearly.world.time;
  nearly.fly(0.1);
  near(nearly.pilot.cruising, 0.94, 0.02, 'how far into it');
  near(nearly.fly(0.2).at(-1), 290, 0.01, 'and it is gone as soon');
}

// ---- a drift ends it, and the craft sheds it on its way ----
{
  const one = craft();
  one.fly(8);
  const down = one.fly(1.7, { drift: true });
  near(down[24], TOP * 1.48, 10, 'on its way');
  near(down.at(-1), TOP, 0.01, 'down to its top speed');
}

// ---- a wait or a loss of speed in between ----
{
  const one = craft();
  one.fly(6);
  one.world.time += 3;
  one.unit.speed = TOP;
  near(one.fly(0.2).at(-1), TOP, TOP * 0.06, 'out of a jump it starts afresh');
  near(one.pilot.cruise.speed, TOP * 1.05, TOP * 0.03, 'from its top speed');
  one.fly(6);
  one.unit.speed = 50;
  assert(one.fly(0.2).at(-1) < TOP * 0.97 && !isCruising(one), 'and so it does after a crash');
  one.fly(8);
  one.control.orders.hold(one.unit, true);
  one.fly(0.1);
  one.control.orders.hold(one.unit, false);
  assert(one.fly(0.5).at(-1) < TOP, 'let go again');
}

// ---- what a mode says of types and single craft ----
{
  const slow = craft({ ...RULES, Cruise_Fastest: 250 });
  near(slow.fly(8).at(-1), 250, 0.01, 'the most any craft cruises at');
  near(slow.pilot.cruiseSpeed, 250, 0.01, 'known to the HUD');
  const heavy = craft();
  heavy.control.setCraft('Dart', { Cruise: 1.3 });
  near(heavy.fly(8).at(-1), TOP * 1.3, 0.01, 'a type of its own');
  heavy.control.setCraft('Dart', { Cruise: 1 });
  near(heavy.fly(8).at(-1), TOP, 0.01, 'a type without');
  assert.deepEqual(craftNumbersFrom({ Cruise: 9 }), { Cruise: 3 });

  const one = craft(),
    { unit, world, control } = one,
    Control = controlObject({ world, game: {}, at: where => where, absent: () => () => undefined }),
    handle = { __entity: unit },
    page = new ControlRules();
  Object.assign(unit, { statuses: [], abilities: [], isMobile: true });
  one.fly(8);
  near(Control.Get_Cruise(handle), 1, 0.001, 'a script asks');
  Control.Set_Pace(handle, { Cruise: false, Seconds: 9 });
  assert.equal(Control.Get_Pace(handle).Cruise, false);
  page.takeNet(JSON.parse(JSON.stringify(control.netRows())));
  assert.deepEqual(
    [page.values.Cruise_Speed, page.orders.mayCruise(1, world.time), page.orders.mayCruise(1, world.time + 10)],
    [2, false, true]
  );
  assert(Math.abs(one.fly(3).at(-1) - TOP) < 0.01 && Control.Get_Cruise(handle) === 0);
  Control.Set_Pace(handle, { Speed: 1.5 });
  page.takeNet(JSON.parse(JSON.stringify(control.netRows())));
  assert(page.orders.mayCruise(1, world.time) && !('Cruise' in Control.Get_Pace(handle)));
  Control.Set_Pace(handle, false);
}

// ---- on the side that runs the battle, for a craft another page flies ----
{
  const world = { time: 50, controlRules: new ControlRules() },
    unit = { id: 4, x: 0, y: 0, z: 0, maxSpeed: TOP, isFighter: true, fighters: null },
    corrections = [],
    host = { world, battle: { correct: (...what) => corrections.push(what) } },
    pilot = new RemotePilot(host, 3, unit),
    Control = controlObject({ world, game: {}, at: where => where, absent: () => () => undefined }),
    pose = x => [x, 0, 0, 0, 0, 0, TOP * 3.6];
  let now = 0;
  Object.defineProperty(pilot, 'clock', { get: () => now });
  const gap = 1 / 15;
  for (let i = 1; i <= 60; i++) {
    now = i * gap * 1000;
    // the fastest the rules allow: three times its top speed, in a boost
    pilot.hear(pose(i * gap * TOP * 3.9), now, undefined, 0.75);
  }
  assert.deepEqual(corrections, [], 'nothing of it is cut short');
  assert.equal(pilot.pose[6], TOP * 3.6);
  assert.equal(Control.Get_Cruise({ __entity: unit }), 0.75);
  pilot.hear(pose(60 * gap * TOP * 3.9), now + 60, undefined, NaN);
  assert.equal(Control.Get_Cruise({ __entity: unit }), 0);
}
console.log('craft cruise, and end it: OK');
