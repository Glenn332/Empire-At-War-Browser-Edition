// A route is worked out on another thread and comes some frames after it was asked for. Ships fly on until then and go over
// to it smoothly: they never turn faster than they can, and never turn back to a point they have passed. The same holds
// when a ship goes on with a route on which it was held up.
import assert from 'node:assert/strict';
import { db } from '../public/js/gamedata.js';
import { Pathfinder } from '../public/js/game/pathfind.js';
import { readFileSync } from 'node:fs';
import { joinCourse, playFlight, startFlight } from '../public/js/game/spaceflight.js';
import { SpaceRecorder } from '../public/js/game/spacerecord.js';
import { PLACED_FLAG, UnitPoses } from '../public/js/game/unitposes.js';
import { SpaceNet } from '../public/js/game/spacenet.js';
import { RemotePilot } from '../public/js/game/remotepilot.js';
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

// A ship under way is sent to a place with a facing, near or far. Returns the sharpest turn in one frame, how often it flew
// backwards and how far it ended from that place and facing.
async function faced(kind, late, course, distance, face) {
  const { world, planner, clock, deliver, ship } = await shipUnderWay(kind, late, 0),
    order = { kind: 'move', x: distance * Math.cos(course), y: distance * Math.sin(course), face };
  planner.searchMs = Infinity;
  let sharpest = 0,
    backwards = 0;
  for (; clock.frame < 6000 && (clock.frame < 60 || ship.speed > 0 || ship.order === order || ship.tip !== undefined); clock.frame++) {
    world.time += FRAME;
    if (clock.frame === 5) ship.order = order;
    deliver();
    planner.sync();
    const before = { x: ship.x, y: ship.y, heading: ship.heading };
    world.flyShip(ship, FRAME, ship.order.kind === 'move' ? ship.order : clock.frame < 5 ? { x: 9000, y: 0 } : null, 5, null, false, 0);
    sharpest = Math.max(sharpest, Math.abs(between(before.heading, ship.heading)) / (kind.turnRate * FRAME));
    if ((ship.x - before.x) * Math.cos(before.heading) + (ship.y - before.y) * Math.sin(before.heading) < -1e-6) backwards++;
  }
  return { sharpest, backwards, arrived: ship.order !== order, missed: Math.hypot(ship.x - order.x, ship.y - order.y) };
}

for (const [name, kind] of Object.entries(SHIPS))
  for (const late of [1, 12])
    for (const distance of [500, 1500])
      for (let course = 0; course < 4; course++)
        for (const face of [-2.5, -1, 0.5, 2, 3]) {
          const { sharpest, backwards, arrived, missed } = await faced(kind, late, course, distance, face),
            what = `${name}, sent ${distance} units on course ${course} to face ${face}, answers ${late} frames late`;
          assert.ok(sharpest < 1.6, `${what}: turned ${sharpest.toFixed(1)} times as fast as it can`);
          assert.equal(backwards, 0, `${what}: flew backwards`);
          assert.ok(arrived && missed < kind.speed ** 2 / (2 * kind.accel * 1.5) + 2, `${what}: ended ${missed.toFixed(0)} units from its place`);
        }

// The planner itself, in both of its versions: a ship turns towards the bend it arrives on before it flies there.
const wasm = await WebAssembly.instantiate(readFileSync(new URL('../public/js/game/pathsearch.wasm', import.meta.url)), {
  env: { now: () => performance.now(), cos: Math.cos, sin: Math.sin, atan2: Math.atan2, acos: Math.acos }
});
for (const compiled of [null, { ex: wasm.instance.exports, mem: wasm.instance.exports.memory }])
  for (const [name, kind] of Object.entries(SHIPS))
    for (let course = 0; course < 6; course++)
      for (let face = -3; face < 3; face++) {
        const { planner, ship } = await shipUnderWay(kind, 1, 0),
          points = (planner.searchMs = Infinity) && (planner.wasm = compiled, planner.find(ship, 1500 * Math.cos(course), 1500 * Math.sin(course), face));
        let from = { x: 0, y: 0, h: 0 };
        for (const point of points) {
          const direction = Math.atan2(point.y - from.y, point.x - from.x),
            what = `${name} to ${course} facing ${face}, ${compiled ? 'compiled' : 'plain'} planner`;
          if (!point.turn && Math.hypot(point.x - from.x, point.y - from.y) > 0.01) {
            assert.ok(Math.abs(between(from.h, direction)) < 0.5, `${what}: a leg that leaves another way than the ship heads`);
          }
          from = point;
        }
      }

// Flies a course to its end: the largest turn in one frame, whether it ever went backwards, and the heading it ends with.
function fly(points, heading, speed, more = {}) {
  const ship = { x: 0, y: 0, heading, speed, cruise: 60, maxSpeed: 60, turnRate: 0.4, accel: 15, deceleration: 22.5, ...more },
    course = startFlight(ship, { pts: points }, 0, { idleSpeed: 0, rots: 24 });
  let turned = 0,
    backwards = false;
  for (let frame = 0, going = true; going; frame++) {
    const before = { ...ship };
    going = playFlight(course, frame / 30, ship);
    turned = Math.max(turned, Math.abs(between(before.heading, ship.heading)));
    backwards ||= (ship.x - before.x) * Math.cos(before.heading) + (ship.y - before.y) * Math.sin(before.heading) < -1e-6;
  }
  return { turned, backwards, heading: ship.heading };
}
// It stops facing the way it came, not the way it faced when it set off.
for (let end = 9; end < 9 + FRAME; end += 0.00005) {
  const { heading } = fly([{ x: 0, y: 0, h: 0, speed: 0, t: 5, turn: true }, { x: 100, y: 0, h: 0, speed: 60, t: end }], 2, 0);
  assert.ok(Math.abs(heading) < 1e-6, `it turned to ${heading.toFixed(2)} as it arrived at ${end.toFixed(4)}`);
}
// A leg much too short to slow down on is not flown back and forth.
assert.ok(!fly([{ x: 100, y: 0, h: 0, speed: 60, t: 1.67 }, { x: 101.5, y: 0, h: 0, speed: 12, t: 1.85 }, { x: 150, y: 0, h: 0, speed: 12, t: 5.9 }], 0, 60).backwards, 'a short leg is flown backwards');
// A small change of speed in a bend does not leave the whole turn for the end of it.
const slowing = fly([{ x: 38, y: 5, h: 0.26, speed: 57, t: 0.655 }, { x: 100, y: 21.5, h: 0.26, speed: 57, t: 1.8 }], 0, 60);
assert.ok(slowing.turned < (0.4 / 30) * 1.6, `a slowing bend turned ${((slowing.turned / 0.4) * 30).toFixed(1)} times as fast as it can`);

// An answer later than planned for goes on from where the ship is by then, and a route it cannot take up any more is refused.
const planned = { x: 0, y: 0, heading: 0 },
  points = [{ x: 100, y: 0, t: 7, h: 0, speed: 50 }],
  latecomer = { x: 25, y: 0, heading: 0, speed: 50, cruise: 50, turnRate: 0.5, accel: 10, deceleration: 15 },
  [end] = joinCourse(points, planned, 50, latecomer, 5.5, 50, false);
assert.deepEqual([end.x, end.y, end.t], [100, 0, 7]);
assert.equal(joinCourse(points, planned, 50, { ...latecomer, y: 60 }, 5.5, 50, false), null);

// What the page draws between two steps: the largest turn of a craft's top from one frame to the next, in radians.
function drawnRoll(before, after, change) {
  const poses = new UnitPoses(),
    craft = { x: 0, y: 0, z: 0, ...before, poseSlot: -1, syncObj() {}, obj: { matrix: { elements: new Float64Array(16) }, scale: { x: 1 }, position: { set() {} } } };
  poses.remember([craft]);
  Object.assign(craft, { x: 1 }, after, change);
  poses.remember([craft]);
  const tops = [];
  for (const part of [0, 0.25, 0.5, 0.75, 1]) {
    const shown = [];
    poses.present([craft], part, shown);
    if (shown.length) tops.push([...craft.obj.matrix.elements.slice(8, 11), ...craft.obj.matrix.elements.slice(4, 7)]);
    poses.settle(shown);
  }
  let most = 0;
  for (let i = 1; i < tops.length; i++)
    for (const at of [0, 3]) most = Math.max(most, Math.acos(Math.min(1, tops[i][at] * tops[i - 1][at] + tops[i][at + 1] * tops[i - 1][at + 1] + tops[i][at + 2] * tops[i - 1][at + 2])));
  return most;
}
// A fighter over the top of its loop, just level by then, does not spin round.
assert.ok(drawnRoll({ heading: 0, pitch: 1.5, roll: 0.01 }, { heading: Math.PI, pitch: 1.5, roll: Math.PI }, { flip: true }) < 0.1, 'a loop is drawn as one');
assert.ok(drawnRoll({ heading: 0, pitch: -1.5, roll: -0.01 }, { heading: Math.PI, pitch: -1.5, roll: -Math.PI }, { flip: true }) < 0.1, 'a loop the other way too');
// A craft flown by a player says nothing of a loop, on any of the pages that show it.
assert.ok(drawnRoll({ heading: 0.4, pitch: 1.55, roll: 0.2 }, { heading: 0.4 - Math.PI, pitch: 1.56, roll: 0.2 - Math.PI }) < 0.1, 'a loop of a player');
const topOf = ({ heading, pitch, roll }) => [
    -Math.sin(heading) * Math.sin(roll) - Math.cos(heading) * Math.sin(pitch) * Math.cos(roll),
    Math.cos(heading) * Math.sin(roll) - Math.sin(heading) * Math.sin(pitch) * Math.cos(roll),
    Math.cos(pitch) * Math.cos(roll)
  ],
  apart = (a, b) => Math.acos(Math.min(1, topOf(a).reduce((sum, value, i) => sum + value * topOf(b)[i], 0))),
  before = [0, 0, 0, -0.4, 1.4, 0.2],
  after = [1, 0, 9, -0.41 + Math.PI, 1.5, 0.21 - Math.PI],
  poseFrom = p => ({ x: p[0], y: p[1], z: p[2], heading: p[3], pitch: p[4], roll: p[5], syncObj() {}, isFighter: true, maxSpeed: 90 });
{
  const own = poseFrom(after),
    page = { ownSteps: { u: own, prev: before, cur: after }, game: { spaceShooter: { me: own } } };
  SpaceNet.prototype.showOwn.call(page, 0.5);
  assert.ok(apart(own, poseFrom(after)) < 0.3, 'the page of the pilot');
  const copy = poseFrom(before);
  RemotePilot.prototype.place.call({ volleyOwed: [], pose: [...after, 90], velocity: null, follow: 12 }, copy, FRAME);
  assert.ok(apart(copy, poseFrom(after)) < 0.3, 'the page of the host');
}
// A unit put somewhere else in one step is not shown on its way.
assert.ok(drawnRoll({ heading: 0, roll: 0 }, { heading: 3, roll: 0 }, { isPlaced: true }) < 1e-6, 'a unit put in its place is there at once');
// The page that draws a battle of the battle thread is told of it.
{
  const type = { num: (name, fallback) => fallback },
    ship = { id: 1, x: 0, y: 0, z: 0, heading: 1, type, isPlaced: true, hardpoints: [] },
    record = new SpaceRecorder({ units: [ship], squads: [], projectiles: [], players: [], teams: [] });
  record.write();
  assert.equal(record.units[1] & PLACED_FLAG, PLACED_FLAG);
  assert.equal(ship.isPlaced, false, 'told once');
}
// A swarm that goes for another ship turns to it as fast as it can turn.
{
  const player = { id: 0, team: 0 },
    prey = { x: -900, y: 1, targetableUnit: true, hitRadius: 10, player: { id: 1, team: 1 } },
    swarm = { x: 0, y: 0, heading: 0, turnRate: 1, player, swarm: { dps: 1, chase: 5000, reach: 0, speed: 30 } };
  World.prototype.updateSwarm.call({ units: [swarm, prey] }, swarm, FRAME);
  assert.ok(swarm.heading > 0 && swarm.heading <= FRAME + 1e-9);
  assert.ok(swarm.x < 0, 'and is on its way to it');
}
console.log('late routes: ok');
process.exit(0);
