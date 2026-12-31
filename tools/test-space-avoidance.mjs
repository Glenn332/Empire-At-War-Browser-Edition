import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { db } from '../public/js/gamedata.js';
import { PathCore, STILL, MOVING } from '../public/js/game/pathcore.js';
import { Pathfinder } from '../public/js/game/pathfind.js';
import { startFlight, playFlight, flightPosition } from '../public/js/game/spaceflight.js';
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
  [[0, 0, 0, 0, 140, 141], STILL],
  [[-100, 40, 100, 40, 3, 6], 0],
  [[-100, 39, 100, 39, 3, 6], STILL],
  [[-100, 200, 100, 200, 0, 6], 0]
]) {
  assert.equal(plain.sweep(unit, unit.pathExt, ...segment), expected);
  assert.equal(compiled.wasm.ex.sweepOnly(...segment), expected);
  assert.equal(compiled.sweep(unit, unit.pathExt, ...segment), expected);
}

const crossing = {
  ...tracked, ext: { ax: 60, sd: 5, r: 60 }, xs: [-100, 100], ys: [0, 0],
  minx: -160, maxx: 160, miny: -60, maxy: 60, hx: 1, hy: 0
};
const parked = { ...tracked, o: { id: 3, layer: 4 }, ys: [30, 30], maxy: 50 };
const offsetType = {
  num(name, fallback) {
    return { Scale_Factor: 2, Custom_Hard_XExtent: 10, Custom_Hard_YExtent: 10,
      Custom_Hard_XExtent_Offset: 15, Custom_Hard_YExtent_Offset: -80 }[name] ?? fallback;
  },
  str(name) {
    return name === 'Stationary_Space_Layer' ? 'FRIGATE' : 'CAPITAL';
  }
};
const displaced = { ...unit, id: 4, type: offsetType, pathExt: null, x: 0, y: 0, speed: 0, heading: Math.PI / 2 };
const footprint = planner.ext(displaced);
assert.deepEqual(footprint.offset, [30, -160]);
world.solid = [displaced];
planner.sync();
assert.equal(planner.still[0].layer, 2);
assert(Math.abs(planner.still[0].x - 160) < 1e-6);
assert(Math.abs(planner.still[0].y - 30) < 1e-6);
assert.equal(planner.slot(unit, 160, 30), null, 'the stationary layer replaces the moving layer');
assert(planner.slot({ ...unit, layer: 2 }, 160, 30));
world.solid = [];
planner.sync();
planner.tracksAt = -1;
for (const [tracks, expected] of [
  [[crossing], MOVING],
  [[parked, crossing], STILL | MOVING],
  [[crossing, parked], STILL | MOVING]
]) {
  const segment = [0, 30, 0, 30, 1.49, 1.51];
  compiled.tracks = tracks;
  assert.equal(compiled.sweep(unit, unit.pathExt, ...segment), expected);
  // Populate the compiled search with the same tracks before querying it.
  compiled.find(unit, 1000, 0, 0);
  assert.equal(compiled.wasm.ex.sweepOnly(...segment), expected);
}
compiled.tracks = [{ ...tracked, ext: footprint, minx: -200, maxx: 200, miny: -500, maxy: 200 }];
compiled.find(unit, 1000, 0, 0);
for (const [x, expected] of [[160, MOVING], [0, 0]]) {
  const segment = [x, -120, x, -120, 1, 2];
  assert.equal(compiled.sweep(unit, unit.pathExt, ...segment), expected);
  assert.equal(compiled.wasm.ex.sweepOnly(...segment), expected);
  assert.equal(!!compiled.slot(unit, x, -120), !!expected);
}

// The first interval still ends three seconds after the snapshot, even
// when a route starts a quarter of a second later.
world.time = 0.25;
compiled.tracks = [tracked];
compiled.find(unit, 1000, 0, 0);
const afterArrival = [0, 0, 0, 0, 2.8, 2.9];
assert.equal(compiled.sweep(unit, unit.pathExt, ...afterArrival), STILL);
assert.equal(compiled.wasm.ex.sweepOnly(...afterArrival), STILL);
world.time = 0;

unit.route = {
  gx: 0, gy: 0, ver: planner.version, order: unit.order,
  pts: [{ x: -90, y: 0, adjusted: true, speed: 60, h: 0, t: 410 / 60 }], i: 0, check: 10, again: 10
};
unit.flightStop = 12;
const route = planner.next(unit, { x: 0, y: 0 });
const flight = startFlight(unit, route, world.time, planner.K);
assert.equal(flight.keys.at(-1).x, -90);
assert.equal(flight.keys.at(-1).speed, 0);
assert.equal(flight.keys[1].x, -150, 'brake over the final 60 units');
assert.equal(flight.finish, 235);
const predict = (interval = 3, horizon = 30) => {
  const times = [], x = [], y = [];
  world.predictShip(unit, interval, horizon, times, x, y);
  return { times, x, y };
};
function verifyFrames(course) {
  const prediction = predict(1 / 30);
  const flying = { ...unit };
  assert.equal(prediction.x.length, course.finish + 1);
  for (let frame = 0; frame <= course.finish; frame++) {
    const active = playFlight(course, world.time + frame / 30, flying);
    assert.equal(active, frame < course.finish);
    assert.equal(flying.x, prediction.x[frame]);
    assert.equal(flying.y, prediction.y[frame]);
  }
  playFlight(course, world.time + (course.finish + 1) / 30, flying);
  assert.equal(flying.speed, 0);
}
const course = predict(1 / 30);
assert.equal(course.x[0], unit.x);
assert.equal(course.x[30], -440);
assert(Math.abs(course.x.at(-1) + 90 - 1 / 60) < 1e-8, 'one frame of coast');
assert.equal(unit.x, -500);
verifyFrames(flight);
unit.flightStop = null;
const braking = predict();
assert(braking.x.at(-1) < -430 && braking.x.at(-1) > -450, 'brake instead of following a cancelled order');

unit.speed = 0;
unit.heading = Math.PI / 2;
unit.going = true;
unit.flightStop = 12;
world.time = 1;
world.solid = [unit];
planner.sync();
assert.equal(planner.still.length, 0, 'a ship turning to depart has a future course');
const turnTime = Math.PI / 2 / unit.turnRate;
planner.asked.set(unit.id, { rid: 7, u: unit, gx: 800, gy: 0, order: unit.order, at: 0, ver: planner.version, from: { x: -510, y: 0, heading: Math.PI / 2, speed: 0, time: 0 } });
planner.answer({ id: unit.id, rid: 7, pts: [
  { x: -510, y: 0, turn: true, t: turnTime, h: 0, speed: 0 },
  { x: 300, y: 0, t: turnTime + 12, h: 0, speed: 80 },
  { x: 800, y: 0, t: turnTime + 18.25, h: 0, speed: 80 }
] });
assert.equal(planner.untilNext(unit, world.time), false, 'it takes the route up as it flies on');
const turning = startFlight(unit, unit.route, world.time, planner.K);
assert.equal(turning.keys[1].x, unit.x, 'a late reply turns at the live position');
assert.equal(turning.keys[1].t, turnTime, 'keep the whole turn');
const underWay = { ...unit }, atFullSpeed = Math.ceil((turnTime + 4) * 30);
playFlight(turning, world.time + atFullSpeed / 30, underWay);
assert.ok(Math.abs(underWay.speed - 80) < 1e-6 && Math.abs(underWay.x + 340) < 80 / 30, 'reach full speed after accelerating for four seconds');
assert(planner.tracking()[0].xs.at(-1) > 700);
assert.equal(unit.heading, Math.PI / 2, 'prediction leaves the live heading alone');
verifyFrames(turning);

unit.route = { pts: [{ x: -400, y: 100, t: 3, speed: 0, h: Math.PI / 2 }] };
unit.heading = 0;
unit.speed = 30;
unit.turnRate = 5; // enough for a bend this tight
const curved = startFlight(unit, unit.route, world.time, planner.K);
const midway = { ...unit };
playFlight(curved, 2, midway);
assert.equal(midway.x, -442.5);
assert.equal(midway.y, 50);
assert.equal(midway.heading, Math.atan2(75, 67.5));
const directions = [];
world.predictShip(unit, 1, 1, [], [], [], directions);
const before = flightPosition(curved, world.time + 29 / 30);
const after = flightPosition(curved, world.time + 1);
const length = Math.hypot(after.x - before.x, after.y - before.y);
assert(Math.abs(directions[0] - (after.x - before.x) / length) < 1e-10);
assert(Math.abs(directions[1] - (after.y - before.y) / length) < 1e-10);
planner.changedLayers |= unit.layer;
const track = planner.trackOf(unit);
assert.equal(track.flight, curved, 'a route replacement updates tracking on the same frame');
planner.changedLayers |= 2;
assert.equal(planner.trackOf(unit), track, 'an unrelated layer keeps its intervals');
verifyFrames(curved);
assert.equal(predict(1 / 30, 0.5).times.length, 15);
unit.route = { pts: [{ x: 1000, y: 100, t: 500, speed: 0, h: 0 }] };
startFlight(unit, unit.route, world.time, planner.K);
assert.equal(predict(1 / 30, 500).times.length, 9001);
world.time += 300;
assert.equal(predict(1 / 30, 500).times.length, 1, 'a snapshot does not restart the limit');
const interrupted = { kind: 'attackmove', x: 800, y: 0 };
unit.order = interrupted;
unit.route = {
  gx: 800, gy: 0, order: interrupted, paused: true, ver: planner.version, i: 1,
  pts: [{ x: -600, y: 0, t: 1, speed: 80, h: 0 }, { x: 800, y: 0, t: 18.5, speed: 80, h: 0 }],
  check: world.time + 1, again: world.time + 1
};
unit.deceleration = 30;
const resumed = planner.next(unit, interrupted);
assert.equal(resumed.pts.length, 1);
assert(resumed.pts[0].t > world.time);
const resumedFlight = startFlight(unit, resumed, world.time, planner.K);
const resumedPose = { ...unit };
playFlight(resumedFlight, world.time, resumedPose);
assert.equal(resumedPose.x, unit.x, 'an interrupted move resumes without jumping');
planner.asked.set(unit.id, { rid: 8, u: unit, order: interrupted });
unit.order = { kind: 'idle' };
planner.answer({ id: unit.id, rid: 8, pts: [] });
assert.equal(unit.route, resumed, 'ignore replies to superseded orders');
unit.order = { kind: 'attack' };
planner.fixed = true;
planner.batch = [];
planner.ask(unit, { x: 900, y: 0 });
const request = planner.batch[0];
for (let frame = 1; frame <= 20; frame++) {
  world.time += 1 / 30;
  planner.ask(unit, { x: 900 + frame, y: 0 });
}
assert.equal(planner.batch.length, 1, 'a moving target cannot starve the first route request');
planner.answer({ id: unit.id, rid: request.rid, pts: [{ x: 900, y: 0, speed: 80, h: 0, t: world.time + 18 }] });
planner.untilNext(unit, world.time + 1);
assert.equal(unit.route.gx, 900);
console.log('Space avoidance passed');
