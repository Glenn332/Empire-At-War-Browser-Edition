import assert from 'node:assert/strict';
import { Group, Mesh, PerspectiveCamera, PlaneGeometry, Quaternion, SphereGeometry, Vector3 } from 'three';
import { approachProgress, diveStart, diveStep } from '../public/js/game/orbitdive.js';
import { SpaceFlight } from '../public/js/game/orbitflight.js';
import { TroopBay } from '../public/js/game/troopbay.js';
import { drawMap } from '../public/js/game/spacemenus.js';
import { approachPlanet, flightPose, planetSphere } from '../public/js/game/planetaryflight.js';

// A panned view must reach the globe, ignoring its larger halo and neighbouring planet.
{
  const scene = new Group();
  const group = new Group();
  group.position.set(4200, 1700, -6300);
  group.scale.setScalar(2);
  group.add(new Mesh(new PlaneGeometry(4000, 4000)), new Mesh(new SphereGeometry(1200)));
  const companion = new Group();
  companion.position.set(-5000, 0, -8000);
  companion.add(new Mesh(new SphereGeometry(3100)));
  scene.add(group, companion);
  const scenery = [{ group: companion, type: { name: 'Gas_Backdrop' } }, { group, type: { name: 'YavinIV_Backdrop' } }];
  const globe = planetSphere({ renderer: { scene }, scenery, map: { planet: 'Yavin' } });
  assert.ok(globe.center.distanceTo(group.position) < 0.01);
  assert.ok(Math.abs(globe.radius - 2400) < 0.01);
  let previous = Infinity;
  for (let i = 0; i <= 100; i++) {
    const eye = new PerspectiveCamera(43, 16 / 9, 20, 90000);
    eye.position.set(-3000, -4000, 800);
    const progress = i / 100;
    approachPlanet(eye, globe, progress);
    eye.updateMatrixWorld();
    const distance = eye.position.distanceTo(globe.center);
    assert.ok(distance < previous && distance > globe.radius + eye.near);
    previous = distance;
    if (progress >= 0.46) {
      const centre = globe.center.clone().project(eye);
      assert.ok(Math.hypot(centre.x, centre.y) < 1e-6);
    }
  }
  assert.ok(previous < 1.05 * globe.radius);
}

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
  assert.ok(orbit.mist <= land.mist);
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
