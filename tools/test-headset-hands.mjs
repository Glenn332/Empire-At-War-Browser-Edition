// What the two controllers in the hands of a player in a VR headset do to the table, and how a hand steers.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Centre, TABLE, dragTable, overTable, placeEye, placeOnTable, newSeat, tableSeat, tiltOf } from '../public/js/game/headsetview.js';

const near = (actual, expected, what, within = 1e-6) =>
  assert.ok(Math.abs(actual - expected) < within, `${what}: ${actual} is not ${expected}`);
const turnOf = (axis, angle) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(...axis), angle);

// The player sits askew in the room. A hand straight over the table is where the eyes see it.
const centre = new Centre(),
  askew = turnOf([0, 1, 0], 0.6);
centre.set({ position: new THREE.Vector3(0.2, 1.2, 0.1), orientation: askew });
const inRoom = (right, up, back) => new THREE.Vector3(right, up, back).applyQuaternion(askew).add(new THREE.Vector3(0.2, 1.2, 0.1));
const table = { x: 400, y: -150, heading: 0.8, scale: 2000 },
  seat = newSeat(),
  eye = new THREE.Object3D();
tableSeat(seat, table);
for (const [right, back] of [
  [0, -TABLE.ahead],
  [0.3, -0.9],
  [-0.4, -0.5]
]) {
  const hand = inRoom(right, -TABLE.down, back),
    place = placeOnTable(table, overTable(hand, centre));
  placeEye({ position: hand, orientation: askew }, centre, seat, eye);
  near(eye.position.x, place.x, 'the place under the hand', 1e-6);
  near(eye.position.y, place.y, 'the place under the hand', 1e-6);
  near(eye.position.z, 0, 'the hand is on the table', 1e-6);
}

// What the hands hold stays under them, with one hand without a turn and with two at any.
const limits = [100, 20000];
const hold = (...spots) => spots.map(([ahead, left]) => ({ ahead, left }));
{
  const moved = { ...table },
    held = hold([0.1, 0.2]).map(hand => placeOnTable(table, hand)),
    now = hold([0.3, -0.1]);
  dragTable(moved, now, held, ...limits);
  const place = placeOnTable(moved, now[0]);
  near(place.x, held[0].x, 'one hand');
  near(place.y, held[0].y, 'one hand');
  assert.deepEqual([moved.heading, moved.scale], [table.heading, table.scale]);
}
{
  const moved = { ...table },
    held = hold([0, 0.2], [0, -0.2]).map(hand => placeOnTable(table, hand)),
    now = hold([0.1, 0.5], [-0.2, -0.3]);
  dragTable(moved, now, held, ...limits);
  now.forEach((hand, index) => {
    const place = placeOnTable(moved, hand);
    near(place.x, held[index].x, 'two hands');
    near(place.y, held[index].y, 'two hands');
  });
  assert.ok(moved.scale < table.scale, 'hands apart make it larger');
  dragTable(moved, hold([0, 0.01], [0, -0.01]), held, ...limits);
  near(moved.scale, limits[1], 'not smaller than the whole battlefield');
}

// A hand as a flight stick, from any way it was held. Poses of a headset have plain points for their turns.
const plain = ({ x, y, z, w }) => ({ x, y, z, w });
const ownAxis = axis => new THREE.Vector3(...axis).applyQuaternion(askew).toArray();
const start = askew.clone().multiply(turnOf([1, 0, 0], -0.5)),
  turned = (axis, angle) => plain(turnOf(ownAxis(axis), angle).multiply(start));
const level = tiltOf(start, plain(start), centre);
near(level[0], 0, 'still');
near(level[1], 0, 'still');
const small = 0.2;
assert.ok(tiltOf(start, turned([0, 1, 0], -small), centre)[0] > 0.3, 'pointed to the right');
assert.ok(tiltOf(start, turned([0, 0, 1], -small), centre)[0] > 0.3, 'tilted to the right');
assert.ok(tiltOf(start, turned([1, 0, 0], -small), centre)[1] > 0.3, 'its front down');
near(tiltOf(start, turned([1, 0, 0], -small), centre)[0], 0, 'and not to the side');
near(tiltOf(start, turned([0, 1, 0], 2), centre)[0], -1, 'never more than all the way');
console.log('VR controllers: the table and the flight stick hand passed');
