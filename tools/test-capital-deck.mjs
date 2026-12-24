import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SpaceShooter } from '../public/js/game/spaceshooter.js';
import { BayFlight } from '../public/js/game/bayflight.js';

const ship = { model: {}, obj: new THREE.Group(), scale: 1.4 };
ship.obj.scale.setScalar(ship.scale);
const entrance = new THREE.Group();
entrance.position.set(60, -26, 4);
entrance.rotation.set(Math.PI / 2, Math.PI / 2, 0);
entrance.scale.set(30, 18, 30);
ship.obj.add(entrance);
const pads = [
  { across: 0.6, along: -2, occupied: true },
  { across: -0.6, along: -2.64, occupied: false }
];
const bay = { entrance, depth: 4, span: 30, pads };
const flight = new BayFlight({ fitted: new Map([[ship, { model: ship.model, bay }]]) });
const fighter = {
  obj: new THREE.Group(),
  model: { box: new THREE.Box3(new THREE.Vector3(-8, -9, -6), new THREE.Vector3(8, 9, 6)) },
  type: {},
  health: 47,
  maxSpeed: 120,
  bonus: { speed: 1 },
  mods: { speed: 1 },
  syncObj() {
    this.obj.position.copy(this);
  }
};
const pilot = Object.assign(Object.create(SpaceShooter.prototype), {
  me: fighter,
  kind: 'fighter',
  state: 'fly',
  bayFlight: flight,
  q: new THREE.Quaternion(),
  qPrev: new THREE.Quaternion(),
  vel: new THREE.Vector3(),
  cam: { q: new THREE.Quaternion() },
  stick: {},
  av: {},
  ammo: 3,
  r: { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera() },
  startFoot(deck, at) {
    this.state = 'foot';
    this.foot = { H: deck, ...at, walker: { set() {}, dispose() {} } };
  },
  say() {},
  tone() {}
});
let time = 0;
function move() {
  time += 1 / 30;
  ship.obj.position.set(time * 17, time * 8, time * 3);
  ship.obj.rotation.set(0.28 * Math.sin(time), time * 0.08, time * 0.32);
  ship.obj.updateMatrixWorld(true);
}
function advance(count) {
  for (let i = 0; i < count; i++) {
    move();
    pilot.fighterStep(fighter, 1 / 30);
  }
}
for (const direction of [1, -1]) {
  move();
  flight.carrier = ship;
  pilot.q.copy(ship.obj.quaternion);
  if (direction < 0) pilot.q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI));
  Object.assign(fighter, entrance.localToWorld(new THREE.Vector3(0, 0, direction < 0 ? -0.5 : -3.5)));
  fighter.speed = 90;
  assert.equal(pilot.landPad(fighter), null);
  fighter.speed = 40;
  pilot.press('KeyE');
  const deck = pilot.lift.H;
  assert.equal(deck.index, 1, 'occupied pad skipped');
  advance(92);
  assert.equal(pilot.state, 'foot');
  assert.equal(pilot.foot.near, 1);
  assert.equal(deck.group.parent, pilot.r.scene);
  const slot = deck.slots[1];
  for (let i = 0; i < 60; i++) {
    advance(1);
    const expected = entrance.localToWorld(new THREE.Vector3(-0.6, -0.39, -2.64));
    const floor = deck.toWorld(slot.x, slot.y, 0, new THREE.Vector3());
    assert.ok(floor.distanceTo(expected) < 1e-6);
    assert.ok(floor.addScaledVector(deck.up, slot.rest).distanceTo(fighter) < 1e-6);
  }
  const actual = new THREE.Vector3().copy(fighter);
  move();
  deck.refresh();
  deck.showParked(fighter);
  const drawn = new THREE.Vector3().setFromMatrixPosition(fighter.obj.matrix);
  assert.ok(drawn.distanceTo(deck.toWorld(slot.x, slot.y, slot.rest, new THREE.Vector3())) < 1e-6);
  assert.equal(actual.distanceTo(fighter), 0);
  pilot.board(0);
  assert.equal(pilot.state, 'foot');
  pilot.footPress('KeyE');
  assert.equal(pilot.state, 'fly');
  assert.equal(deck.group.parent, null);
  advance(97);
  assert.equal(pilot.lift, null);
  assert.equal(flight.carrier, ship);
  assert.equal(pilot.me, fighter);
  assert.equal(fighter.health, 47);
  assert.equal(pilot.ammo, 3);
  assert.equal(fighter.obj.scale.x, 1);
  assert.equal(slot.holder, false);
  const center = entrance.localToWorld(new THREE.Vector3(0, 0, -2.64));
  assert.ok(center.distanceTo(fighter) < 1e-6);
  const relative = ship.obj.quaternion.clone().invert().multiply(pilot.q);
  assert.ok(Math.abs(new THREE.Vector3(1, 0, 0).applyQuaternion(relative).x - direction) < 1e-6);
}
// A network frame can update the displayed matrix without touching the simulation quaternion.
const displayed = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.13, -0.26, 1.4));
ship.obj.matrix.compose(ship.obj.position, displayed, ship.obj.scale);
bay.deck.refresh();
assert.ok(bay.deck.group.quaternion.angleTo(displayed) < 1e-6);
flight.locate(ship, bay);
flight.remember(ship);
assert.ok(flight.previousRotation.angleTo(displayed) < 1e-6);
ship.dead = true;
assert.ok(bay.deck.gone);
assert.equal(pilot.landPad(fighter), null);
console.log('Moving capital ship landing, pad reuse, dismount, reboarding and launch passed');
