// Where the eyes of a player in a VR headset are in the battle: in the seat of a craft and at the table.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  Centre,
  TABLE,
  cockpitSeat,
  fovOver,
  followSeat,
  newSeat,
  pilotSeat,
  placeEye,
  projectEye,
  standSeat,
  tableSeat
} from '../public/js/game/headsetview.js';
import { frameNumbers } from '../public/js/game/headsetpage.js';

const near = (actual, expected, what, within = 1e-6) => {
  const given = actual.toArray ? actual.toArray() : actual;
  given.forEach((value, index) => assert.ok(Math.abs(value - expected[index]) < within, `${what}: ${given} is not ${expected}`));
};
const ahead = eye => new THREE.Vector3(0, 0, -1).applyQuaternion(eye.quaternion),
  up = eye => new THREE.Vector3(0, 1, 0).applyQuaternion(eye.quaternion),
  right = eye => new THREE.Vector3(1, 0, 0).applyQuaternion(eye.quaternion);
const turnOf = (axis, angle) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(...axis), angle);
const pose = (position, orientation = new THREE.Quaternion()) => ({ position: new THREE.Vector3(...position), orientation });

const centre = new Centre(),
  seat = newSeat(),
  eye = new THREE.Object3D();

// Centred while the player sits askew in the room and looks down: that way is ahead, and up stays up.
const askew = turnOf([0, 1, 0], 0.7).multiply(turnOf([1, 0, 0], -0.4)),
  sitting = [0.3, 1.2, -0.4];
centre.set(pose(sitting, askew));

// In a craft that flies along y, at its seat and looking ahead with the head level.
const north = turnOf([0, 0, 1], Math.PI / 2);
pilotSeat(seat, { x: 100, y: 200, z: 30 }, north, 16);
assert.equal(seat.scale, 2);
placeEye(pose(sitting, turnOf([0, 1, 0], 0.7)), centre, seat, eye);
near(eye.position, seat.origin.toArray(), 'the centred head is at the seat');
near(ahead(eye), [0, 1, 0], 'it looks where the craft flies');
near(up(eye), [0, 0, 1], 'with the top of the craft up');
near(right(eye), [1, 0, 0], 'and its right to the right');
// half a metre to the player's right is a unit to the right of the craft
const toTheRight = new THREE.Vector3(0.5, 0, 0).applyQuaternion(turnOf([0, 1, 0], 0.7)).add(new THREE.Vector3(...sitting));
placeEye(pose(toTheRight.toArray()), centre, seat, eye);
near(
  eye.position,
  seat.origin
    .clone()
    .add(new THREE.Vector3(1, 0, 0))
    .toArray(),
  'the head leans with the scale of the seat'
);
// looking down in the room is looking down in the craft
placeEye(pose(sitting, askew), centre, seat, eye);
assert.ok(ahead(eye).z < -0.38 && ahead(eye).y > 0.9);

// A craft on its back has its seat under it and the sky below.
pilotSeat(seat, { x: 0, y: 0, z: 0 }, turnOf([1, 0, 0], Math.PI), 16);
placeEye(pose(sitting, turnOf([0, 1, 0], 0.7)), centre, seat, eye);
assert.ok(eye.position.z < 0);
near(up(eye), [0, 0, -1], 'upside down');

cockpitSeat(seat, new THREE.Vector3(1, 2, 3), north, 4);
near(seat.origin, [1, 2, 3], 'the eye of a cockpit');

// The middle of the table is ahead of and below a player who looks along the heading.
tableSeat(seat, { x: 500, y: -300, heading: Math.PI, scale: 1000 });
placeEye(pose(sitting, turnOf([0, 1, 0], 0.7)), centre, seat, eye);
near(eye.position, [500 + TABLE.ahead * 1000, -300, TABLE.down * 1000], 'the player behind the table', 1e-3);
near(ahead(eye), [-1, 0, 0], 'looks along the heading');

// On foot the eyes are where the soldier's are, the world is as large as that makes it, and a deck that lies askew is level.
const standing = newSeat(),
  deck = turnOf([1, 0, 0], 0.6);
standSeat(standing, { x: 10, y: 20, z: 30 }, null, Math.PI / 2, 3.3);
near([standing.scale], [2], 'two units for a metre');
placeEye(pose(sitting, askew), centre, standing, eye);
near([ahead(eye).x], [0], 'along the heading');
standSeat(standing, { x: 0, y: 0, z: 0 }, deck, 0, 1.65);
const upOnDeck = new THREE.Vector3(0, 1, 0).applyQuaternion(standing.turn),
  deckUp = new THREE.Vector3(0, 0, 1).applyQuaternion(deck);
near(upOnDeck, deckUp.toArray(), 'up is up from the deck');

// Seen from outside, the vehicle is ahead of and below the eyes, and as large as asked for.
followSeat(standing, { x: 100, y: 0, z: 5 }, 0, { size: 14, metres: 7, back: 1, up: 0.5 });
near([standing.scale], [2], 'the size of a vehicle');
near(standing.origin, [86, 0, 12], 'behind and over it');

// An eye's picture is not the same to both sides: that stays, while near and far change.
const headset = new THREE.Matrix4().makePerspective(-0.1, 0.08, 0.09, -0.11, 0.1, 1000),
  camera = new THREE.PerspectiveCamera();
projectEye(headset.toArray(), 5, 9000, camera);
const seen = (x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(camera.projectionMatrix);
near(seen(-5, 4.5, -5), [-1, 1, -1], 'left and top at the nearest distance', 1e-5);
near(seen(0.8 * 9000, -1.1 * 9000, -9000), [1, -1, 1], 'right and bottom at the farthest', 1e-4);

// One picture from the middle of the head has in it what either eye sees.
const mirrored = new THREE.Matrix4().makePerspective(-0.08, 0.1, 0.09, -0.11, 0.1, 1000);
for (const aspect of [0.6, 1, 2.2]) {
  const half = Math.tan(THREE.MathUtils.degToRad(fovOver([headset.toArray(), mirrored.toArray()], aspect) / 2));
  assert.ok(half >= 1.1 && half * aspect >= 1, `wide enough at ${aspect}`);
}

const frames = Array.from({ length: 100 }, (_, index) => [index * 10 + (index > 50 ? 10 : 0), index === 7 ? 30 : 4]);
assert.deepEqual(frameNumbers(frames), { perSecond: 99, work: 4, worst: 30, late: 1 });
assert.equal(frameNumbers([]).perSecond, 0);
console.log('headset view: ok');
