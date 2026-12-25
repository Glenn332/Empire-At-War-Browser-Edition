// A ship on an attack move leaves its course to fight and takes it up again afterwards. It has drifted on by then, and can have
// turned to face its enemy, so the next point of its course can lie behind or beside it. It must not turn around in one frame,
// fly backwards or stop dead, and it needs no new route: with fights in quick succession that would come too late every time.
import assert from 'node:assert/strict';
import { db } from '../public/js/gamedata.js';
import { Pathfinder } from '../public/js/game/pathfind.js';
import { World } from '../public/js/game/sim.js';

db.constants = { num: (name, fallback) => fallback };
const FRAME = 1 / 30,
  SHIPS = {
    destroyer: { speed: 50, turnRate: 0.188, accel: 10, radius: 200 },
    cruiser: { speed: 60, turnRate: 0.4, accel: 15, radius: 120 },
    gunship: { speed: 120, turnRate: 1.2, accel: 40, radius: 40 }
  },
  between = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

// Answers routes that many frames late like the route thread, in batches when battles are in lockstep, or at once.
function routeThread(world, planner, routes) {
  const mail = [];
  let frame = 0;
  const find = ({ rid, ship, gx, gy, face }) => {
    const now = world.time;
    world.time = ship.time;
    const pts = planner.find({ ...ship, pathExt: ship.ext }, gx, gy, face);
    world.time = now;
    return { id: ship.id, rid, pts, time: ship.time };
  };
  if (routes === 'lockstep') {
    Object.assign(planner, { stepNo: 0, bid: 0, batch: [], due: new Map(), arrived: new Map(), sent: new Map() });
    planner.worker = { postMessage: ({ bid, finds }) => planner.arrived.set(bid, finds.map(find)) };
  } else if (routes) {
    planner.fixed = false;
    planner.worker = { postMessage: message => message.kind === 'find' && mail.push({ frame: frame + routes, answer: find(message) }) };
  }
  return () => {
    frame++;
    while (mail.length && mail[0].frame <= frame) planner.answer(mail.shift().answer);
  };
}

// A ship and a way to play one frame of its flight, which keeps the worst of what it did: turns and braking as a multiple of
// what the ship can do.
async function launch({ speed, turnRate, accel, radius }, routes, course) {
  const world = Object.assign(Object.create(World.prototype), {
      time: 0,
      min: { x: -9000, y: -9000 },
      max: { x: 9000, y: 9000 },
      fields: [],
      solid: [],
      hazardous: () => false,
      turnSlowdown: () => 1
    }),
    planner = (world.paths = new Pathfinder(world)),
    worst = { turn: 0, braking: 0, backwards: 0, idle: 0, searches: 0 };
  planner.fixed = true;
  await planner.wasmReady;
  const find = planner.find;
  planner.find = (...ask) => {
    worst.searches++;
    return find.apply(planner, ask);
  };
  const deliver = routeThread(world, planner, routes),
    ship = {
      id: 1,
      x: 0,
      y: 0,
      speed: 0,
      cruise: speed,
      maxSpeed: speed,
      heading: 0,
      turnRate,
      accel,
      deceleration: accel * 1.5,
      radius,
      asteroidDamage: true,
      layer: 4,
      order: { kind: 'attackmove', x: 5000 * Math.cos(course), y: 5000 * Math.sin(course) },
      bonus: {},
      type: { num: (name, fallback) => fallback },
      sizeClass: 'CAPITAL',
      syncObj() {},
      pathExt: { ax: radius, sd: radius / 2, r: radius * 1.1, softRadius: radius }
    };
  const play = (goal, enemy = null) => {
    world.time += FRAME;
    deliver();
    planner.sync();
    const { x, y, heading, speed: was } = ship;
    world.attackFacing = () => enemy;
    world.flyShip(ship, FRAME, goal, 5, enemy === null ? null : {}, false, 0);
    planner.flush();
    worst.turn = Math.max(worst.turn, Math.abs(between(heading, ship.heading)) / (turnRate * FRAME));
    worst.braking = Math.max(worst.braking, (was - ship.speed) / (ship.deceleration * FRAME));
    if ((ship.x - x) * Math.cos(heading) + (ship.y - y) * Math.sin(heading) < -1e-6) worst.backwards++;
    if (goal && Math.hypot(ship.x - x, ship.y - y) < 0.001 && Math.abs(between(heading, ship.heading)) < 0.0001) worst.idle += FRAME;
  };
  return { world, planner, ship, play, worst };
}

function check({ turn, braking, backwards }, what) {
  assert.ok(turn < 3, `${what}: turned ${turn.toFixed(1)} times as fast as it can`);
  assert.equal(backwards, 0, `${what}: flew backwards`);
  assert.ok(braking < 3, `${what}: braked ${braking.toFixed(1)} times as hard as it can`);
}

// Fights again and again on the way, with the enemy straight ahead or to the side.
for (const [name, kind] of Object.entries(SHIPS))
  for (const routes of [0, 1, 12, 'lockstep'])
    for (const side of [0, 0.7, 1.5])
      for (const fight of [15, 60, 200])
        for (const every of [60, 95, 170])
          for (const course of [0, 1, 2.5]) {
            const { ship, play, worst } = await launch(kind, routes, course),
              { order } = ship;
            for (let frame = 0; frame < 1200; frame++) {
              const fighting = frame % (every + fight) >= every;
              play(fighting ? null : order, fighting && side ? course + side : null);
            }
            const what = `${name}, routes ${routes || 'at once'}, enemy at ${side}, fights of ${fight} frames every ${every}, course ${course}`;
            check(worst, what);
            assert.ok(worst.idle < 2, `${what}: did nothing for ${worst.idle.toFixed(1)} s`);
            assert.ok(worst.searches <= 4, `${what}: asked for ${worst.searches} routes`);
          }

// Puts a ship on a given course and has it fight before it flies any of it. A point is a distance and direction from the one
// before, the speed there and the time it takes. The way it flies after the fight is returned too.
async function leaveCourse(kind, speed, legs, fight, { enemy = null, start = 0, fields = [], fighting = () => {} } = {}) {
  const { world, planner, ship, play, worst } = await launch(kind, 0, 0),
    pts = [],
    way = [];
  world.fields = fields;
  let x = (ship.x = start),
    y = 0,
    t = 0;
  for (const { distance, direction, h = direction, turn = false, end = turn ? 0 : kind.speed, time } of legs) {
    x += distance * Math.cos(direction);
    y += distance * Math.sin(direction);
    t += time;
    pts.push({ x, y, h, speed: end, t, turn });
  }
  const order = (ship.order = { kind: 'attackmove', x, y });
  Object.assign(ship, { speed, heading: legs[0].turn ? 0 : legs[0].direction - (legs[0].h ? 0.125 : 0) });
  planner.sync();
  ship.route = { gx: x, gy: y, face: undefined, ver: planner.version, order, i: 0, plannedAt: 0, check: 9, again: 9, pts };
  for (let frame = 0; frame < fight; frame++) play(null, enemy);
  fighting(ship);
  for (let frame = 0; frame < 400; frame++) {
    way.push({ x: ship.x, y: ship.y, speed: ship.speed });
    play(order);
  }
  return { ...worst, way };
}

for (const [name, kind] of Object.entries(SHIPS)) {
  const { speed, turnRate, accel } = kind,
    straight = (distance, direction) => ({ distance, direction, time: distance / speed });
  // It drifts off the spot where it should turn.
  for (const length of [200, 1500]) {
    const turn = { distance: 0, direction: 0.3, turn: true, time: 0.3 / turnRate },
      leg = { ...straight(length, 0.3), time: length / speed + speed / accel / 2 };
    check(await leaveCourse(kind, speed * 0.6, [turn, leg, straight(3000, 0.3)], 20), `${name}, drifted off its turn, ${length} to go`);
  }
  // It is still at full speed there, and the next point is near, or slow.
  const spot = { distance: 0, direction: 0.3, turn: true, time: 0.3 / turnRate };
  for (const end of [speed, speed / 5])
    check(
      await leaveCourse(kind, speed, [spot, { distance: speed / 2, direction: 0.3, end, time: 2 }, straight(3000, 0.3)], 3),
      `${name}, at full speed where it should turn, then ${end}`
    );
  // It leaves in a bend, where its speed is not exactly that of the bend.
  const bend = direction => ({
      distance: ((2 * speed) / turnRate) * Math.sin(0.125),
      direction: direction + 0.125,
      h: direction + 0.25,
      time: 0.25 / turnRate
    }),
    bends = [0, 0.25, 0.5, 0.75].map(bend);
  check(await leaveCourse(kind, speed * 1.001, [bends[0], straight(3000, 0.25)], 20), `${name}, left in a bend`);
  // It is much faster than the bend.
  const slow = { ...bends[0], distance: bends[0].distance / 5, end: speed / 5 };
  check(await leaveCourse(kind, speed, [slow, straight(3000, 0.25)], 3), `${name}, too fast for its bend`);
  // It drifts out of a bend, and the leg after it is too short to make up for that.
  for (let length = 10; length < 60; length += 10)
    check(
      await leaveCourse(kind, speed, [...bends, straight(length, 1), straight(3000, 1)], 6),
      `${name}, drifted out of a bend, ${length} after it`
    );
}

// It is not faster afterwards than a tractor beam or lost engines let it be.
for (const [name, kind] of Object.entries(SHIPS)) {
  const caught = ship => (ship.cruise = kind.speed / 4);
  for (const [start, end] of [
    [kind.speed, kind.speed],
    [0, kind.speed],
    [kind.speed, 0]
  ]) {
    const leg = { distance: 4000, direction: 0, end, time: 4000 / kind.speed },
      { way } = await leaveCourse(kind, start, [leg], 200, { fighting: caught }),
      fastest = Math.max(...way.map(({ speed }) => speed));
    assert.ok(fastest < kind.speed / 3.5, `${name}: flew at ${fastest.toFixed()} in a tractor beam that allows ${kind.speed / 4}`);
  }
}

// The way back to the course stays on the map and out of asteroids. The course goes up, and the ship faces right.
const north = [{ distance: 3000, direction: 1.5, time: 60 }],
  edge = await leaveCourse(SHIPS.destroyer, SHIPS.destroyer.speed, north, 400, { enemy: 0.1, start: 8850 }),
  asteroid = { x: 300, y: 80, r: 100, asteroid: true },
  beside = await leaveCourse(SHIPS.gunship, SHIPS.gunship.speed, north, 300, { enemy: 0, fields: [asteroid] });
check(edge, 'at the edge of the map');
assert.ok(Math.max(...edge.way.map(({ x }) => x)) < 9000, 'the ship stays on the map');
check(beside, 'beside an asteroid');
assert.ok(
  Math.min(...beside.way.map(({ x, y }) => Math.hypot(x - asteroid.x, y - asteroid.y))) > asteroid.r,
  'the ship keeps out of the asteroid'
);

// A ship that stands still and faces away turns before it gets up to speed.
for (const [name, kind] of Object.entries(SHIPS)) {
  const leg = { distance: 4000, direction: 0, time: 4000 / kind.speed },
    { way } = await leaveCourse(kind, kind.speed, [leg], 600, { enemy: 2.5 });
  assert.ok(Math.min(...way.map(({ x }) => x)) > way[0].x - 1, `${name}: flew further away`);
}
console.log('held course: ok');
process.exit(0);
