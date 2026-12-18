import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { db } from '../public/js/gamedata.js';
import { PathCore, STILL, MOVING } from '../public/js/game/pathcore.js';
import { Pathfinder } from '../public/js/game/pathfind.js';
import { World } from '../public/js/game/sim.js';

db.constants = { num: (name, fallback) => fallback };
const world = Object.assign(Object.create(World.prototype), {
  time: 0, min: { x: -5000, y: -5000 }, max: { x: 5000, y: 5000 },
  fields: [], solid: [], hazardous: () => false
});
const planner = world.paths = new Pathfinder(world);
await planner.wasmReady;
const unit = {
  id: 1, x: -500, y: 0, speed: 60, cruise: 80, heading: 0, turnRate: 0.5,
  maxSpeed: 80, accel: 20, radius: 20, layer: 4, order: { kind: 'move' },
  pathExt: { ax: 20, sd: 20, r: 20, softRadius: 20 }
};
const tracked = {
  o: { id: 2, layer: 4 }, ext: unit.pathExt, layer: 4,
  ts: [0, 3], xs: [0, 0], ys: [-300, 0], minx: -20, maxx: 20, miny: -320, maxy: 20, hx: 0, hy: 1
};
const plain = new PathCore(world, planner.K, planner.ringStep);
const compiled = new PathCore(world, planner.K, planner.ringStep);
const bytes = readFileSync(new URL('../public/js/game/pathsearch.wasm', import.meta.url));
const env = { now: () => performance.now(), cos: Math.cos, sin: Math.sin, atan2: Math.atan2, acos: Math.acos };
const { instance } = await WebAssembly.instantiate(bytes, { env });
compiled.wasm = { ex: instance.exports, mem: instance.exports.memory };
for (const core of [plain, compiled]) {
  core.tracks = [tracked];
  assert(core.slot(unit, 0, -150), 'avoid parking on the future course');
  assert.equal(core.slot({ ...unit, layer: 2 }, 0, -150), null);
}
for (const destination of [[0, 0], [1000, 0], [500, 300, 0], [1200, -900]]) {
  assert.deepEqual(compiled.find(unit, ...destination), plain.find(unit, ...destination));
}
plain.candFor = unit;
plain.cand = plain.tracks;
plain.sStill = [];
plain.index(plain.cand, 30);
for (const [segment, expected] of [
  [[0, -150, 0, -150, 0, 3], MOVING],
  [[-100, 0, 100, 0, 3, 6], STILL],
  [[-400, 0, 100, 0, 0, 5], STILL],
  [[-100, 200, 100, 200, 0, 6], 0]
]) {
  assert.equal(plain.sweep(unit, unit.pathExt, ...segment), expected);
  assert.equal(compiled.wasm.ex.sweepOnly(...segment), expected);
  assert.equal(compiled.sweep(unit, unit.pathExt, ...segment), expected);
}

unit.route = {
  gx: 0, gy: 0, ver: planner.version, order: unit.order,
  pts: [{ x: -90, y: 0, adjusted: true }], i: 0, check: 10, again: 10, wp: { via: true }
};
const waypoint = planner.next(unit, { x: 0, y: 0 });
assert.equal(waypoint.x, -90);
assert.equal(waypoint.via, false);
unit.flightStop = 12;
const predict = () => {
  const positions = [];
  world.predictShip(unit, 3, 30, [], positions, []);
  return positions;
};
const course = predict();
assert(course.at(-1) < -90 && course.at(-1) > -120);
assert.equal(unit.x, -500);
const flying = world.flightCopy(unit, true);
for (let frame = 0; frame < 10; frame++) {
  world.flyShip(flying, 1 / 30, { x: 0, y: 0 }, 12, null, false, 0, true);
}
world.time = 10 / 30;
unit.x = flying.x;
unit.speed = flying.speed;
const continued = predict();
world.flightPredictions.delete(unit);
assert.deepEqual(predict(), continued, 'reused checkpoints match a fresh replay');
unit.x = -500;
unit.speed = 60;
unit.order = { kind: 'idle' };
unit.flightStop = null;
const braking = predict();
assert(braking.at(-1) < -430 && braking.at(-1) > -450, 'brake instead of following a cancelled order');
unit.order = { kind: 'move' };
unit.route = { ...unit.route, order: unit.order, pts: null, gx: 800, gy: 0 };
unit.speed = 0;
unit.heading = Math.PI / 2;
unit.going = true;
unit.flightStop = 12;
world.solid = [unit];
planner.sync();
assert.equal(planner.still.length, 0, 'a ship turning to depart has a future course');
assert(planner.tracking()[0].xs.at(-1) > 700);
assert.equal(unit.heading, Math.PI / 2, 'replay leaves the live heading alone');
console.log('Space avoidance passed');
