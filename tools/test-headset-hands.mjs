// What the two controllers in the hands of a player in a VR headset do to the table, and how a hand steers.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { pageOf } from '../public/js/game/headsetboard.js';
import { Hand } from '../public/js/game/headsetcontrollers.js';
import {
  Centre,
  TABLE,
  captainSeat,
  dragTable,
  overTable,
  placeEye,
  placeOnTable,
  newSeat,
  tableSeat,
  tiltOf
} from '../public/js/game/headsetview.js';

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
// A captain is behind and over the ship and looks along it, level; turned round, the seat is before the bow.
captainSeat(seat, { x: 100, y: 200, z: 30 }, Math.PI / 2, 50);
near(seat.origin.x, 100, 'in line with the ship');
assert.ok(seat.origin.y < 150 && seat.origin.z > 50, 'behind and over the ship');
placeEye({ position: centre.position, orientation: askew }, centre, seat, eye);
const looks = new THREE.Vector3(0, 0, -1).applyQuaternion(eye.quaternion);
near(looks.y, 1, 'along the ship');
near(looks.z, 0, 'level');

// A button held while the player goes somewhere else does nothing there before it was let go.
const button = { pressed: true, value: 1 },
  source = { gamepad: { buttons: [button], axes: [] } },
  hand = new Hand(),
  readHand = () => hand.read(source, { getPose: () => null }, null);
readHand();
assert.ok(hand.isDown(0), 'pressed');
hand.rest();
readHand();
assert.ok(!hand.isHeld(0) && !hand.isUp(0), 'still held from before');
Object.assign(button, { pressed: false, value: 0 });
readHand();
Object.assign(button, { pressed: true, value: 1 });
readHand();
assert.ok(hand.isDown(0), 'pressed again');

// The rows of the board over the left hand: what does not fit goes on with the next page.
const many = { items: Array.from({ length: 14 }, (_, index) => index), rows: 2 };
assert.deepEqual(pageOf({ items: [1, 2, 3] }, 4, 3), { shown: [1, 2, 3], page: 0, pages: 1 });
assert.deepEqual(pageOf(many, 0, 4), { shown: [0, 1, 2, 3, 4, 5, 6], page: 0, pages: 2 });
assert.deepEqual(pageOf(many, 3, 4), { shown: [7, 8, 9, 10, 11, 12, 13], page: 1, pages: 2 });
console.log('VR controllers: the table and the flight stick hand passed');
