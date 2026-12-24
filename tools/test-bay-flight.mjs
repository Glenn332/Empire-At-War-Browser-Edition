import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BayFlight } from '../public/js/game/bayflight.js';

const ship = { name: 'Carrier', obj: new THREE.Group(), model: {}, scale: 1.4 };
ship.obj.scale.setScalar(ship.scale);
const entrance = new THREE.Group();
entrance.scale.set(30, 18, 30);
entrance.rotation.set(Math.PI / 2, Math.PI / 2, 0);
entrance.position.set(60, -26, 4);
ship.obj.add(entrance);
const bay = { entrance, depth: 4, front: 0.3, rear: -4.4, span: 30 };
const bays = { fitted: new Map([[ship, { model: ship.model, bay }]]) };
const flight = new BayFlight(bays);
const fighter = { height: 7, hitRadius: 10 };
const pilot = { q: new THREE.Quaternion(), vel: new THREE.Vector3(), cam: { ready: true, q: new THREE.Quaternion() } };
const world = (x, y, z) => entrance.localToWorld(new THREE.Vector3(x, y, z));
const sweep = point => flight.sweep(fighter, point.x, point.y, point.z);
const place = point => Object.assign(fighter, point);
const step = 1 / 30;

for (const direction of [1, -1]) {
  flight.reset();
  ship.obj.rotation.set(0, 0, 0);
  const start = direction > 0 ? -4.6 : 0.5;
  const speed = 0.1 * direction;
  place(world(0, 0, start));
  pilot.vel.subVectors(world(0, 0, start + speed), fighter).divideScalar(step);
  pilot.q.setFromUnitVectors(new THREE.Vector3(1, 0, 0), pilot.vel.clone().normalize());
  pilot.cam.q.copy(pilot.q);
  for (let tick = 1; tick <= 51; tick++) {
    if (tick > 1) {
      ship.obj.position.add(new THREE.Vector3(0.7, 0.4, 0.1));
      ship.obj.rotation.set(tick * 0.007, tick * -0.003, tick * 0.01);
      ship.obj.updateMatrixWorld(true);
    }
    flight.carry(fighter, pilot, step);
    const next = new THREE.Vector3().copy(fighter).addScaledVector(pilot.vel, step);
    assert.equal(sweep(next), null);
    assert.equal(flight.candidate, ship);
    assert.ok(next.distanceTo(world(0, 0, start + tick * speed)) < 1e-6);
    assert.ok(new THREE.Vector3(1, 0, 0).applyQuaternion(pilot.q).dot(pilot.vel.clone().normalize()) > 0.99999);
    place(next);
    flight.finish(pilot.vel);
    if (tick < 51) assert.equal(flight.carrier, ship);
  }
  assert.equal(flight.carrier, null);
  assert.ok(Math.abs(pilot.vel.length() - 126) > 0.01, 'exit retains carrier motion');
  const eye = world(0, 0.7, -2);
  flight.constrainCamera(fighter, eye);
  assert.ok(entrance.worldToLocal(eye).y < 0.3);
}

flight.reset();
place(world(0, 0, 1.5));
const approach = world(0, 0, 1.4);
sweep(approach);
assert.equal(flight.candidate, null, 'approach does not bypass hull collision');
flight.finish(pilot.vel);
assert.equal(flight.approach, ship);
place(approach);
ship.obj.position.x += 1;
ship.obj.rotation.z += 0.02;
ship.obj.updateMatrixWorld(true);
flight.carry(fighter, pilot, step);
assert.ok(world(0, 0, 1.4).distanceTo(fighter) < 1e-6);
sweep(world(0.4, 0, 1.5));
flight.finish(pilot.vel);
assert.equal(flight.approach, null, 'breaking off releases the moving frame');
place(world(0, 0, 1));
assert.equal(sweep(world(0, 0, -6)), null);
assert.equal(flight.candidate, ship, 'fast pass across both lips');
flight.finish(pilot.vel);
assert.equal(flight.carrier, null);
place(world(1.3, 0, 1));
sweep(world(1.3, 0, -1));
assert.equal(flight.candidate, null, 'outside the aperture the hull remains solid');
place(world(0, 0, 1));
assert.equal(sweep(world(0, 0, -1)), null);
flight.finish(pilot.vel);
place(world(0, 0, -1));
for (const [x, y] of [
  [0.8, 0],
  [-0.8, 0],
  [0, -0.6],
  [0, 0.6]
]) {
  const hit = sweep(world(x, y, -2));
  assert.ok(hit.normal.dot(world(x, y, -1).sub(world(0, 0, -1))) < 0);
}
ship.obj.position.x += 200;
ship.obj.updateMatrixWorld(true);
const beforeJump = new THREE.Vector3().copy(fighter);
flight.carry(fighter, pilot, step);
assert.equal(flight.carrier, null);
assert.equal(beforeJump.distanceTo(fighter), 0);
place(world(0, 0, 1));
sweep(world(0, 0, -1));
flight.finish(pilot.vel);
assert.equal(flight.carrier, ship);
ship.dead = true;
flight.carry(fighter, pilot, step);
assert.equal(flight.carrier, null);
ship.dead = false;
bay.depth = undefined;
sweep(world(0, 0, 1));
assert.equal(flight.candidate, null, 'closed bays do not grant passage');
console.log('Moving through-hangars, exit momentum, chase camera, hull and deck collisions passed');
