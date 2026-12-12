import assert from 'node:assert/strict';
import { Group, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { approachProgress, diveStart, diveStep } from '../public/js/game/orbitdive.js';
import { SpaceFlight } from '../public/js/game/orbitflight.js';
import { TroopBay } from '../public/js/game/troopbay.js';
import { drawMap } from '../public/js/game/spacemenus.js';
import { flightPose } from '../public/js/game/planetaryflight.js';

for (const height of [0, 1]) {
  const view = flightPose(height);
  assert.equal(view.hud, 1);
  assert.equal(view.mist, 0);
  assert.equal(view.banks, 0);
  assert.ok(Math.abs(view.distance) === 0);
}
for (const height of [0.46, 0.5, 0.54]) {
  assert.equal(flightPose(height).mist, 1);
  assert.equal(flightPose(height).hud, 0);
}
for (let i = 1; i < 50; i++) {
  const progress = i / 100;
  const land = flightPose(progress);
  const orbit = flightPose(1 - progress);
  assert.ok(land.distance > 0 && orbit.distance < 0);
  assert.ok(Math.abs(land.mist - orbit.mist) < 1e-8);
  assert.ok(land.distance > flightPose(progress - 0.01).distance);
  assert.ok(orbit.distance < flightPose(1 - progress + 0.01).distance);
}

const shuttle = { x: 0, y: 0, z: 0, speed: 150 };
diveStart(shuttle);
const interval = 0.001;
diveStep(shuttle, interval);
assert.ok(Math.abs(shuttle.x / interval - 150) < 0.1);
diveStep(shuttle, 9 - 2 * interval);
const beforeCloud = { ...shuttle };
diveStep(shuttle, interval);
const arrivalSpeed = Math.hypot(shuttle.x - beforeCloud.x, shuttle.z - beforeCloud.z) / interval;
const approachSpeed = (approachProgress(interval / 8, 2560, 8) * 2560) / interval;
assert.ok(Math.abs(arrivalSpeed - approachSpeed) < 0.2);
assert.ok(Math.abs(shuttle.z + 3200) < 1e-6);
assert.ok(Math.abs(shuttle.x - 1760) < 1e-6);
assert.equal(approachProgress(1, 2560, 8), 1);

const bay = Object.create(TroopBay.prototype);
bay.group = new Group();
const camera = new PerspectiveCamera();
for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
  bay.me = { yaw, pitch: -0.2 };
  for (const bank of [-0.42, 0, 0.42]) {
    bay.place({ x: 400, y: 120 }, 1.4, 800, 0.25, bank);
    bay.orientCamera(camera);
    const inverse = bay.group.quaternion.clone().invert();
    const localUp = camera.up.clone().applyQuaternion(inverse);
    const forward = camera.getWorldDirection(new Vector3()).applyQuaternion(inverse);
    assert.ok(localUp.distanceTo(new Vector3(0, 0, 1)) < 1e-8);
    assert.ok(Math.abs(forward.z - Math.sin(bay.me.pitch)) < 1e-8);
    assert.ok(Math.cos(Math.atan2(forward.y, forward.x) - yaw) > 0.99999);
  }
}

for (const frequency of [30, 60, 120]) {
  const attitude = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.atan2(60, 80)).toArray();
  const flight = new SpaceFlight({
    q: attitude, camera: attitude, theta: Math.PI / 2, throttle: 1, velocity: [80, 0, -60],
    scale: 2, angular: { p: 0, y: 0, r: 0 }, meter: 0.4, pull: 0, fov: 71, ceil: 3000
  });
  const craft = { x: 2000, y: 2000, z: 2600, speed: 120, path: [], squad: {}, holder: new Group() };
  const world = { n: 257, time: 0, terrain: { size: 257, heights: new Float32Array(257 * 257) }, setAnim() {}, show() {} };
  const shooter = { world, A: {} };
  assert.ok(flight.vel.distanceTo(new Vector3(0, 160, -120)) < 1e-8);
  assert.equal(flight.meter, 0.4);
  assert.ok(flight.camQ.angleTo(flight.q) < 1e-7);
  for (let i = 0; i < frequency * 4; i++) {
    world.time += 1 / frequency;
    const before = flight.vel.length();
    flight.step(craft, 1 / frequency, shooter);
    assert.ok(Math.abs(flight.vel.length() - before) < 55 / frequency);
    if (!i) assert.ok(Math.abs(flight.vel.length() - 200) < 0.02);
  }
  assert.ok(Math.abs(flight.vel.length() - craft.speed) < 0.05);
}

const draws = [];
const context = new Proxy({}, { get: (target, method) => (...values) => draws.push([method, ...values]) });
const canvas = { width: 760, getContext: () => context };
const fighter = { x: 500, y: 500, player: { id: 1, team: 1 }, isFighter: true, targetableUnit: true };
const battle = {
  game: { human: { team: 1 } }, world: { min: { x: 0, y: 0 }, max: { x: 4000, y: 2000 }, units: [fighter] },
  cands: [], mapView: {}, toggleOrbitMap() {}, orbitBackground: { width: 512, height: 512 }
};
drawMap(battle, canvas);
fighter.x += 1000;
drawMap(battle, canvas);
const markers = draws.filter(([method, , , width]) => method === 'fillRect' && width === 3);
assert.equal(markers.length, 2);
assert.equal(markers[1][1] - markers[0][1], 185);
assert.equal(battle.mapView.to, undefined);
assert.equal(draws.filter(([method]) => method === 'drawImage').length, 2);
console.log('Orbital flight, passenger orientation and live space map passed');
