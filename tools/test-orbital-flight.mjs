import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Color, Group, Mesh, Vector2, PerspectiveCamera, PlaneGeometry, Quaternion, SphereGeometry, Vector3 } from 'three';
import { approachProgress, diveStart, diveStep } from '../public/js/game/orbitdive.js';
import { descentProgress, OrbitCraft } from '../public/js/game/orbitcraft.js';
import { LandInstances } from '../public/js/game/landinstances.js';
import { CloudDeck } from '../public/js/game/orbitclouds.js';
import { OrbitEntry } from '../public/js/game/orbitentry.js';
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

// A bank keeps its world position, size and orientation as the chase camera
// pulls up, rolls and changes zoom. Compare the same four vertices in world space.
{
  const gradient = () => ({ addColorStop() {} });
  const context = {
    createLinearGradient: gradient, createRadialGradient: gradient,
    fillRect() {}, clearRect() {}, drawImage() {}
  };
  const deck = new CloudDeck(THREE, globalThis, { createElement: () => ({ getContext: () => context }) });
  const scene = new THREE.Scene();
  const camera = new PerspectiveCamera();
  const draw = clearance => {
    camera.updateMatrixWorld();
    deck.draw(scene, camera, 1, clearance, 1, [1, 1, 1], Infinity, Infinity, 0);
    const positions = deck.mesh.geometry.attributes.position.array;
    return new Map(deck.order.map((bank, index) => [bank, positions.slice(index * 12, index * 12 + 12)]));
  };
  camera.position.set(0, 0, 950);
  const firstView = draw(50);
  camera.rotation.set(0.35, 0, 0.6);
  const rolled = draw(85);
  camera.position.set(45, 70, 1100);
  const climbed = draw(85);
  let checked = 0;
  for (const [bank, corners] of firstView) {
    if (!rolled.has(bank) || !climbed.has(bank)) continue;
    assert.deepEqual(rolled.get(bank), corners);
    for (let axis = 0; axis < 3; axis++) {
      const center = (points) => (points[axis] + points[axis + 6]) / 2;
      assert.ok(Math.abs(center(corners) - center(climbed.get(bank))) < 0.001);
    }
    checked++;
  }
  assert.ok(checked > 10);
  // Looking down with the camera's reach drawn in: every corner of every bank stays within it, or it is cut straight across.
  const far = 900;
  camera.position.set(0, 0, 700);
  camera.rotation.set(0.2, 0, 0.6);
  camera.updateMatrixWorld();
  deck.draw(scene, camera, 1, 50, 1, [1, 1, 1], far, Infinity, 0);
  const inverse = camera.matrixWorld.clone().invert();
  const points = deck.mesh.geometry.attributes.position.array;
  assert.ok(deck.order.some(bank => bank.depth > far));
  for (let i = 0; i < deck.order.length * 4; i++) {
    const corner = new THREE.Vector3().fromArray(points, i * 3).applyMatrix4(inverse);
    assert.ok(-corner.z <= far * 0.9 + 0.01);
  }
  deck.dispose();
}

// A pilot can cool off, hold altitude inside the cloud, double back and clear it.
{
  const pilot = {};
  const craft = {
    x: 10, y: 10, z: -1980, pitch: -0.8, maxSpeed: 200, speed: 200, isFighter: true,
    pilot, fromSpace: {}, handling: { ceil: 3000, vel: new Vector3(0, 0, -180), shake: 0 }
  };
  const particles = [];
  const spaceShooter = {
    me: craft, state: 'fly', flightLimits: { z: 3200 }, q: new Quaternion(),
    vel: new Vector3(0, 0, -180), cam: { shake: 0 },
    r: { camera: new PerspectiveCamera(), spawnParticle: (...args) => particles.push(args) }
  };
  const shooter = {
    A: pilot, rideQ: { members: [craft] }, state: 'alive', game: {},
    world: { terrain: { size: 2, heights: new Float32Array(4).fill(100) } }
  };
  const link = { shooter, space: { spaceShooter } };
  const entry = link.entry = new OrbitEntry(link);
  const flight = new OrbitCraft(link);
  flight.cue = () => {};
  flight.watchSpace(0.05);
  assert.ok(entry.heat > 0 && entry.heat < 0.12 && spaceShooter.cam.shake > 0);
  assert.equal(particles.length, 0);
  assert.ok(flight.descentSpeedFactor < 0.8);
  const diveSpeed = flight.descentSpeedFactor;
  spaceShooter.vel.z = 100;
  flight.watchSpace(0.05);
  assert.equal(entry.heat, 0);
  assert.equal(flight.descentSpeedFactor, 1);
  spaceShooter.vel.z = -180;
  flight.watchSpace(0.05);
  assert.equal(flight.descentSpeedFactor, diveSpeed);
  // The planet approaches more gradually, then the last 400 units through cloud keep their pace.
  craft.z = -1000;
  flight.watchSpace();
  assert.ok(entry.k > 0.17 && entry.k < 0.18);
  const approachView = entry.k;
  craft.z = -1500;
  flight.watchSpace();
  assert.ok(entry.k > approachView && entry.k < 0.32);
  craft.z = -1000;
  flight.watchSpace();
  assert.equal(entry.k, approachView);
  craft.z = -2540;
  flight.watchSpace();
  assert.ok(Math.abs(entry.k - (1 - 400 / 1584)) < 1e-6);
  // Check the actual handoff and HUD together.
  let progress;
  flight.cue = (label, fraction) => { progress = fraction; };
  flight.dive = () => 'handoff';
  craft.z = -900;
  flight.watchSpace();
  assert.equal(progress, undefined);
  craft.z -= 1;
  flight.watchSpace();
  assert.equal(progress, descentProgress(2789));
  craft.z = -2940;
  flight.watchSpace();
  assert.equal(progress, descentProgress(750));
  craft.z -= 1;
  assert.equal(flight.watchSpace(), 'handoff');
  entry.stop(flight);
  function descend(altitude) {
    craft.z = altitude + 100;
    flight.watchLand(1 / 60);
    return entry.landDepth().e;
  }
  assert.equal(descend(2600), 0);
  assert.equal(progress, descentProgress(750));
  assert.equal(craft.handling.noBoost, true);
  assert.ok(craft.handling.descentSpeedFactor < 0.7);
  const halfway = descend(2225);
  assert.ok(halfway > 0 && halfway < 1);
  shooter.world.time = 60;
  entry.frame();
  assert.equal(descend(2225), halfway);
  assert.ok(descend(2360) < halfway);
  assert.equal(descend(1850), 1);
  assert.equal(craft.handling.noBoost, false);
  assert.equal(craft.handling.descentSpeedFactor, 1);
  assert.equal(shooter.game.fogOver, null);
  assert.equal(descend(2225), halfway);
  craft.dead = true;
  flight.watchLand(0);
  assert.equal(entry.clouded(), false);
}

// The map glow has 25 vertices and is larger than the textured globe.
{
  const scene = new Group();
  const planet = new Group();
  const glow = new Mesh(new PlaneGeometry(14, 14, 4, 4));
  const surface = new Mesh(new SphereGeometry(5));
  planet.add(glow, surface);
  planet.position.z = -300;
  const flare = new Group();
  flare.position.z = -200;
  flare.add(new Mesh(new PlaneGeometry(90, 90, 4, 4)));
  scene.add(planet, flare);
  const space = { spaceShooter: { r: { scene } }, scenery: [{ group: flare }, { group: planet }] };
  const entry = new OrbitEntry({ space, lib: { THREE } });
  assert.equal(entry.mapPlanet(), planet);
  entry.planet = { prop: planet, fades: [] };
  await entry.borrowPlanet(planet);
  assert.equal(entry.planet.root.children.length, 1);
  assert.ok(Math.abs(entry.planet.r0 - 5) < 0.001);
  glow.geometry.addEventListener('dispose', () => assert.fail('map glow must survive the descent'));
  entry.dropPlanet();
  assert.equal(glow.parent, planet);
  assert.ok(glow.visible && planet.visible);
}

// A planet off to either side arcs below the cabin and fills more of the window.
for (const side of [-1, 1]) {
  const entry = new OrbitEntry({ space: { spaceShooter: { r: { skyFar: 30000 } } } });
  const eye = new Vector3(100, 200, 400);
  const root = new Group();
  new Group().add(root);
  entry.planet = {
    root, r0: 1400, base: new Quaternion(), fades: [],
    from: { pos: new Vector3(100, side * 7000, -1800), scale: 1 }
  };
  let previous = 0;
  for (let frame = 0; frame <= 100; frame++) {
    entry.k = frame / 100;
    entry.placePlanet(eye, eye);
    const apparentRadius = 1400 * root.scale.x / root.position.distanceTo(eye);
    assert.ok(apparentRadius >= previous - 1e-8 && apparentRadius < 1);
    previous = apparentRadius;
  }
  assert.ok(previous > 0.99);
  assert.equal(root.position.y, eye.y);
}

// The progress display crosses the boundary without finishing or restarting.
assert.equal(descentProgress(2790), 0);
assert.ok(descentProgress(2789) > 0);
const halfway = descentProgress(750);
assert.ok(halfway > 0 && halfway < 1);
assert.ok(descentProgress(751) < halfway && halfway < descentProgress(749));
assert.equal(descentProgress(0), 1);

// The sun rotates with the flight, while the surface keeps its own lights after drawing.
{
  const lights = () => ({
    sunDir: { value: new Vector3(1,0,0) }, fillDir: { value: new Vector3(0,1,0) }, fillDir2: { value: new Vector3(0,0,1) },
    sunColor: { value: new Color() }, sunSpecular: { value: new Color() }, fillColor: { value: new Color() },
    fillColor2: { value: new Color() }, ambient: { value: new Color() }, fillWrap: { value: 1 }
  });
  const entry = new OrbitEntry({ lib: { lighting: lights() } });
  entry.landDeck = { followDeck() {} };
  entry.crossing(Math.PI / 2);
  const scene = lights();
  scene.fillWrap.value = 0;
  entry.lightFlight(scene, 1);
  assert.ok(scene.sunDir.value.distanceTo(new Vector3(0,1,0)) < 1e-8);
  assert.equal(scene.fillWrap.value, 1);
  entry.restoreLights(scene);
  assert.deepEqual(scene.sunDir.value, new Vector3(1,0,0));
  assert.equal(scene.fillWrap.value, 0);
}

// Pending background uploads must never hide the local fighter on arrival.
{
  const scene = new Group();
  const batches = new LandInstances(scene);
  const fighter = { holder: new Group(), x: 100, y: 200 };
  const background = { holder: new Group(), x: 100, y: 200 };
  for (const unit of [fighter, background]) {
    unit.holder.userData.ready = false;
    scene.add(unit.holder);
  }
  batches.collect([background, fighter], { x: 0, y: 0, r: 1 }, [], null, [], fighter);
  assert.equal(fighter.inView, true);
  assert.equal(fighter.holder.visible, true);
  assert.equal(background.holder.visible, false);
  batches.restore();
}

// Sweep the passenger view over a plain, a foggy map and an abrupt ridge.
for (const fogEnd of [0, 4800]) {
  const game = { camera: new PerspectiveCamera(70, 1, 0.3, 30000), scene: new Group() };
  const world = { time: 0, terrain: { size: 2, heights: new Float32Array(4) } };
  const entry = new OrbitEntry({ shooter: { game, world } });
  entry.landDeck = { draw() {}, hide() {}, followDeck() {} };
  entry.cloud(() => 50);
  let previous = 0;
  let hazyFrames = 0;
  for (let frame = 0; frame < 480; frame++) {
    world.time = frame / 60;
    const altitude = Math.max(100, 2400 - world.time * 300);
    // Fly over a ridge while looking at the same patch of ground beyond it.
    if (frame === 121) world.terrain.heights.fill(600);
    game.camera.position.z = altitude;
    entry.frame();
    const range = new Vector2(fogEnd * 0.4, fogEnd);
    entry.landAir(new Color(), range);
    const visibility = range.y ? Math.max(0, Math.min(1, (range.y - altitude) / (range.y - range.x))) : 1;
    // (the veil lies behind the ground: what hides the ground hides what stands on it just as much)
    if (entry.shell?.visible) assert.ok(entry.shell.scale.x > altitude);
    const ground = visibility;
    assert.ok(ground >= previous - 0.001 && ground - previous < 0.04, JSON.stringify({ frame, previous, ground, fogEnd }));
    if (ground > 0.1 && ground < 0.9) hazyFrames++;
    previous = ground;
  }
  assert.ok(hazyFrames > 60, JSON.stringify({ hazyFrames, fogEnd }));
  assert.equal(previous, 1);
  assert.equal(game.fogOver, null);
  assert.equal(game.scene.children.length, 0);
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
    q: attitude, camera: attitude, stick: { x: 0.21, y: -0.5 }, theta: Math.PI / 2, throttle: 1, velocity: [80, 0, -60],
    scale: 2, angular: { p: 0, y: 0, r: 0 }, meter: 0.4, pull: 0, fov: 71, ceil: 3000
  });
  const craft = { x: 2000, y: 2000, z: 2600, speed: 120, path: [], squad: {}, holder: new Group() };
  const world = { n: 257, time: 0, terrain: { size: 257, heights: new Float32Array(257 * 257) }, setAnim() {}, show() {} };
  const shooter = { world, A: {} };
  assert.ok(flight.vel.distanceTo(new Vector3(0, 160, -120)) < 1e-8);
  assert.equal(flight.meter, 0.4);
  assert.deepEqual(flight.stick, { x: 0.21, y: -0.5 });
  assert.equal(flight.orbitalLight, 1);
  flight.pose(craft);
  assert.equal(craft.holder.position.z, craft.z);
  assert.ok(flight.camQ.angleTo(flight.q) < 1e-7);
  for (let i = 0; i < frequency * 4; i++) {
    world.time += 1 / frequency;
    const before = flight.vel.length();
    flight.step(craft, 1 / frequency, shooter);
    assert.ok(Math.abs(flight.vel.length() - before) < 55 / frequency);
    if (!i) assert.ok(Math.abs(flight.vel.length() - 200) < 0.02);
  }
  assert.equal(flight.orbitalLight, 0);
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
