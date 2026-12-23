// A route is worked out on another thread and comes some frames after it was asked for. Ships fly on until then and go over
// to it smoothly: they never turn faster than they can, and never turn back to a point they have passed.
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

// Chases a ship that keeps moving, with a new order now and then. Returns the sharpest turn in one frame, as a multiple of
// what the ship can do, and how often it went backwards.
async function chase(kind, late, course) {
  const { speed, turnRate, accel, radius, distance, stopAt } = kind,
    world = Object.assign(Object.create(World.prototype), {
      time: 0, min: { x: -9000, y: -9000 }, max: { x: 9000, y: 9000 }, fields: [], solid: [], hazardous: () => false
    }),
    planner = (world.paths = new Pathfinder(world)),
    clock = { frame: 0 };
  await planner.wasmReady;
  const deliver = slowThread(world, planner, clock, late),
    ship = {
      id: 1, x: 0, y: 0, speed, cruise: speed, maxSpeed: speed, heading: course, turnRate, accel, deceleration: accel * 1.5, radius,
      layer: 4, order: { kind: 'attack' }, bonus: {}, type: { num: (name, fallback) => fallback }, sizeClass: 'CAPITAL', syncObj() {}, pathExt: { ax: radius, sd: radius / 2, r: radius * 1.1, softRadius: radius }
    },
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

// An answer later than planned for: what the ship has already flown takes no time, and a route too short for that is refused.
const asked = { x: 0, y: 0, heading: 0, time: 5 },
  points = [{ x: 100, y: 0, t: 7, h: 0, speed: 50 }];
assert.equal(continueFrom(points, asked, { x: 0, y: 0, heading: 0 }), points);
assert.equal(continueFrom(points, asked, { x: 80, y: 0, heading: 0 }), null);
const [end] = continueFrom(points, asked, { x: 25, y: 0, heading: 0 });
assert.deepEqual([end.x, end.y, end.t], [100, 0, 6.5]);
console.log('late routes: ok');
process.exit(0);
