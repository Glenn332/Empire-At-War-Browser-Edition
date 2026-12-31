// A route is worked out on another thread and comes some frames after it was asked for. Ships fly on until then and go over
// to it smoothly: they never turn faster than they can, and never turn back to a point they have passed. The same holds
// when a ship goes on with a route on which it was held up.
import assert from 'node:assert/strict';
import { db } from '../public/js/gamedata.js';
import { Pathfinder } from '../public/js/game/pathfind.js';
import { continueFrom } from '../public/js/game/spaceflight.js';
import { World } from '../public/js/game/sim.js';

db.constants = { num: (name, fallback) => fallback };
const FRAME = 1 / 30,
  SHIPS = {
    destroyer: { speed: 50, turnRate: 0.188, accel: 10, radius: 200, distance: 4000, stopAt: 1000 },
    cruiser: { speed: 60, turnRate: 0.4, accel: 15, radius: 120, distance: 1500, stopAt: 500 },
    gunship: { speed: 120, turnRate: 1.2, accel: 40, radius: 40, distance: 900, stopAt: 300 }
  },
  between = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

// Stands in for the route thread: answers each request that many frames later.
function slowThread(world, planner, clock, late) {
  const mail = [];
  planner.worker = {
    postMessage(message) {
      if (message.kind !== 'find') return;
      const { ship, rid, gx, gy, face } = message,
        now = world.time;
      world.time = ship.time;
      const pts = planner.find({ ...ship, pathExt: ship.ext }, gx, gy, face);
      world.time = now;
      mail.push({ frame: clock.frame + late, answer: { id: ship.id, rid, pts, time: ship.time } });
    }
  };
  return () => {
    while (mail.length && mail[0].frame <= clock.frame) planner.answer(mail.shift().answer);
  };
}

// A ship under way, whose route answers come that many frames later.
async function shipUnderWay({ speed, turnRate, accel, radius }, late, course) {
  const world = Object.assign(Object.create(World.prototype), {
      time: 0, min: { x: -9000, y: -9000 }, max: { x: 9000, y: 9000 }, fields: [], solid: [], hazardous: () => false
    }),
    planner = (world.paths = new Pathfinder(world)),
    clock = { frame: 0 };
  await planner.wasmReady;
  const deliver = slowThread(world, planner, clock, late),
    ship = {
      id: 1, x: 0, y: 0, speed, cruise: speed, maxSpeed: speed, heading: course, turnRate, accel, deceleration: accel * 1.5, radius,
      layer: 4, order: { kind: 'attack' }, bonus: {}, type: { num: (name, fallback) => fallback }, sizeClass: 'CAPITAL', syncObj() {}, setOrder(order) { this.order = order; }, pathExt: { ax: radius, sd: radius / 2, r: radius * 1.1, softRadius: radius }
    };
  return { world, planner, clock, deliver, ship };
}

// Chases a ship that keeps moving, with a new order now and then. Returns the sharpest turn in one frame, as a multiple of
// what the ship can do, and how often it went backwards.
async function chase(kind, late, course) {
  const { speed, turnRate, distance, stopAt } = kind,
    { world, planner, clock, deliver, ship } = await shipUnderWay(kind, late, course),
    target = { x: distance * Math.cos(course * 2.3), y: distance * Math.sin(course * 2.3) };
  let sharpest = 0,
    backwards = 0,
    flown = 0;
  for (; clock.frame < 1200; clock.frame++) {
    world.time += FRAME;
    const heading = course + clock.frame / 400;
    target.x += (Math.cos(heading) * speed) / 36;
    target.y += (Math.sin(heading) * speed) / 36;
    if (clock.frame % 210 === 100) {
      ship.order = { kind: 'attack' };
      target.x = ship.x + distance * Math.cos(clock.frame);
      target.y = ship.y + distance * Math.sin(clock.frame);
    }
    deliver();
    planner.sync();
    const before = { x: ship.x, y: ship.y, heading: ship.heading };
    world.flyShip(ship, FRAME, Math.hypot(target.x - ship.x, target.y - ship.y) > stopAt ? target : null, stopAt, null, false, 200);
    sharpest = Math.max(sharpest, Math.abs(between(before.heading, ship.heading)) / (turnRate * FRAME));
    const x = ship.x - before.x,
      y = ship.y - before.y;
    if (x * Math.cos(before.heading) + y * Math.sin(before.heading) < -1e-6) backwards++;
    flown += Math.hypot(x, y);
  }
  assert.ok(flown > speed * 1200 * FRAME * 0.5, 'the ship is under way');
  return { sharpest, backwards };
}

for (const [name, kind] of Object.entries(SHIPS))
  for (const late of [1, 4, 12])
    for (let course = 0; course < 4; course++) {
      const { sharpest, backwards } = await chase(kind, late, course),
        what = `${name}, answers ${late} frames late, course ${course}`;
      assert.ok(sharpest < 3, `${what}: turned ${sharpest.toFixed(1)} times as fast as it can`);
      assert.equal(backwards, 0, `${what}: flew backwards`);
    }

// A ship under way is ordered to a place with a facing, again and again. Its answers can be so late that it has slowed down
// or stopped by then. Returns the longest way flown in one frame, as a multiple of what the ship can do.
async function redirect(kind, late, course) {
  const { world, planner, clock, deliver, ship } = await shipUnderWay(kind, late, 0),
    { speed, distance } = kind;
  let fastest = 0;
  for (; clock.frame < 1500; clock.frame++) {
    world.time += FRAME;
    if (clock.frame % 300 === 0) {
      const direction = course + clock.frame / 200;
      ship.order = { kind: 'move', x: ship.x + distance * Math.cos(direction), y: ship.y + distance * Math.sin(direction), face: direction + course };
    }
    deliver();
    planner.sync();
    const { x, y } = ship;
    world.flyShip(ship, FRAME, ship.order.kind === 'move' ? ship.order : null, 5, null, false, 0);
    fastest = Math.max(fastest, Math.hypot(ship.x - x, ship.y - y) / (speed * FRAME));
  }
  return fastest;
}

for (const [name, kind] of Object.entries(SHIPS))
  for (const late of [1, 12, 36, 50])
    for (let course = 0; course < 4; course++) {
      const fastest = await redirect(kind, late, course);
      assert.ok(fastest < 2, `${name}, sent elsewhere, answers ${late} frames late, course ${course}: flew ${fastest.toFixed(1)} times as fast as it can`);
    }

// A ship on an attack-move stops for each enemy it meets and goes on when that one is gone. It drifts on while it brakes, so
// it can be past the next points of its route by then, beside a bend, or just before or past the end. Returns the sharpest
// turn in one frame, how often it flew backwards, and how far from its goal it ended.
async function interrupted(kind, late, course, distance, every) {
  const { speed, turnRate } = kind,
    { world, planner, clock, deliver, ship } = await shipUnderWay(kind, late, 0),
    order = { kind: 'attackmove', x: distance * Math.cos(course), y: distance * Math.sin(course) };
  ship.order = order;
  ship.speed = 0;
  planner.searchMs = Infinity;
  let sharpest = 0,
    backwards = 0;
  for (; clock.frame < 9000 && ship.order === order; clock.frame++) {
    world.time += FRAME;
    deliver();
    planner.sync();
    const before = { x: ship.x, y: ship.y, heading: ship.heading },
      fighting = clock.frame % every > every * 0.7;
    world.flyShip(ship, FRAME, fighting ? null : order, 12, null, false, 0);
    sharpest = Math.max(sharpest, Math.abs(between(before.heading, ship.heading)) / (turnRate * FRAME));
    if ((ship.x - before.x) * Math.cos(before.heading) + (ship.y - before.y) * Math.sin(before.heading) < -1e-6) backwards++;
  }
  return { sharpest, backwards, arrived: ship.order !== order, missed: Math.hypot(ship.x - order.x, ship.y - order.y) };
}

for (const [name, kind] of Object.entries(SHIPS))
  for (const late of [1, 12])
    for (const every of [97, 160, 230])
      for (const distance of [250, 1200, 3000])
        for (let course = 0; course < 4; course++) {
          const { sharpest, backwards, arrived, missed } = await interrupted(kind, late, course, distance, every),
            what = `${name}, held up every ${every} frames on ${distance} units, answers ${late} frames late, course ${course}`,
            stopping = kind.speed ** 2 / (2 * kind.accel * 1.5);
          assert.ok(sharpest < 1.5, `${what}: turned ${sharpest.toFixed(1)} times as fast as it can`);
          assert.equal(backwards, 0, `${what}: flew backwards`);
          // A goal inside its turning circle can take a ship that is held up all the time many rounds.
          if (distance > 250) assert.ok(arrived, `${what}: never arrived`);
          if (arrived) assert.ok(missed < stopping + 2, `${what}: ended ${missed.toFixed(0)} units from its goal`);
        }

// An answer later than planned for: what the ship has already flown takes no time, and a route too short for that is refused.
const asked = { x: 0, y: 0, heading: 0, time: 5 },
  points = [{ x: 100, y: 0, t: 7, h: 0, speed: 50 }];
assert.equal(continueFrom(points, asked, { x: 0, y: 0, heading: 0 }), points);
assert.equal(continueFrom(points, asked, { x: 80, y: 0, heading: 0 }), null);
const [end] = continueFrom(points, asked, { x: 25, y: 0, heading: 0 });
assert.deepEqual([end.x, end.y, end.t], [100, 0, 6.5]);
console.log('late routes: ok');
process.exit(0);
