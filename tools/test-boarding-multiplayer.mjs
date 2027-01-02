import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SpaceShooter } from '../public/js/game/spaceshooter.js';
import { SpaceNet } from '../public/js/game/spacenet.js';
import { accessPoint, boardingRecord } from '../public/js/game/boarding.js';

const ship = { id: 1, player: { team: 2 }, model: {}, obj: new THREE.Group(), scale: 1, health: 400, maxHealth: 400, hardpoints: [] };
const entrance = new THREE.Group();
entrance.position.x = 60;
entrance.scale.set(30, 18, 30);
ship.obj.add(entrance);
const bay = { entrance, depth: 4, span: 30, pads: [-0.64, 0, 0.64].map(offset => ({ along: -2 + offset, across: 0.6 })) };
const fighter = team => ({
  health: 70,
  targetableUnit: true,
  isFighter: true,
  player: { team, id: team },
  obj: new THREE.Group(),
  x: 0,
  y: 0,
  z: 0,
  syncObj() {}
});
const messages = new Map();
const world = {
  units: [ship],
  players: [],
  squads: [],
  damage(target, amount) {
    target.health -= amount;
  },
  kill(target) {
    target.dead = true;
  }
};
const pilot = {
  world,
  lastBy: new WeakMap(),
  records: { watch: (unit, options, strike) => strike() },
  died() {},
  toEuler: SpaceShooter.prototype.toEuler,
  bayFlight: { passage: target => (target === ship ? bay : null) },
  seats: { free() {} }
};
SpaceShooter.prototype.hook.call(pilot);
world.players = [{ team: 1 }, { team: 2 }];
const setup = { players: [{ human: true, peer: 1, peers: [2, 4, 5, 10] }, { human: true, peer: 3 }] };
const network = new SpaceNet({ spaceShooter: pilot, world, setup }, { role: 'host' });
network.session = {
  send(peer, message) {
    messages.set(peer, structuredClone(message));
  }
};
const boarding = network.boarding;
function send(peer, command, extra = {}) {
  const member = boarding.members.get(peer);
  network.hostMessage(peer, { k: 'ss-interior', command, serial: 1, x: member?.x || 0, y: member?.y || 0, face: 0, ...extra });
}
function join(peer, team) {
  network.remote.set(peer, { me: fighter(team) });
  send(peer, 'join', { ship: 1, index: 0 });
  return boarding.members.get(peer);
}
function tick(count) {
  for (let i = 0; i < count; i++) boarding.tick(1 / 30, true);
}
function walk(peer, x, y = 0) {
  const member = boarding.members.get(peer);
  const steps = Math.ceil(Math.hypot(x - member.x, y - member.y) / (member.inside ? 1 : member.height));
  for (let i = steps; i > 0; i--) {
    tick(10);
    send(peer, 'move', { x: member.x + (x - member.x) / i, y: member.y + (y - member.y) / i });
  }
}
function enter(peer) {
  const member = boarding.members.get(peer);
  const door = accessPoint(member.deck, member.index);
  walk(peer, door.x, door.y - member.height);
  send(peer, 'enter');
  assert.ok(member.inside);
}
send(11, 'join', { ship: 1, index: 0 });
assert.equal(messages.has(11), false, 'spectators cannot issue boarding commands');
send(10, 'join', { ship: 1, index: 0 });
assert.equal(messages.get(10).rejected, true);
const first = join(1, 1),
  second = join(2, 1),
  defender = join(3, 2);
assert.equal(join(4, 1), undefined, 'no more free pads');
assert.deepEqual([first.index, second.index, defender.index], [0, 1, 2]);
assert.equal(second.fighter.targetableUnit, false);
world.damage(second.fighter, 80);
assert.equal(second.fighter.health, 70, 'outside damage cannot kill a pilot on the flight deck');
ship.obj.position.set(45, 10, 5);
ship.obj.rotation.z = 0.8;
ship.obj.updateMatrix();
boarding.park(2, second.fighter);
assert.ok(second.fighter.x > 5);
assert.ok(Math.abs(second.fighter.heading - 0.8) < 0.001);
const mirror = new SpaceNet({ world }, { role: 'client' });
const visible = fighter(1);
mirror.mirror = { byW: new Map([[20, visible]]) };
mirror.clientMessage({ k: 'ss-who', w: [], parked: [[20, 0.2]] });
assert.equal(visible.obj.scale.x, 0.2);
mirror.clientMessage({ k: 'ss-who', w: [], parked: [] });
assert.equal(visible.obj.scale.x, 1);
send(1, 'enter');
assert.ok(messages.get(1).denied);
enter(1);
enter(2);
enter(3);
walk(3, -1);
tick(1);
assert.equal(messages.get(2).rows.length, 2);
send(1, 'use', { x: 16.5 });
assert.equal(boardingRecord(ship).targets[0].health, 8);
const fire = { origin: [0, 0, 0.72], aim: [1, 0, 0] };
for (let i = 0; i < 3; i++) {
  send(1, 'fire', fire);
  send(1, 'fire', fire);
  tick(8);
  assert.equal(messages.get(2).guards[0][5], 2 - i);
}
assert.ok(boardingRecord(ship).defeated.has(0));
walk(3, 5);
send(2, 'fire', fire);
assert.equal(defender.health, 75);
walk(3, 16.3);
send(3, 'fire', { origin: [16.3, 0, 0.8], aim: [1, 0, 0] });
send(1, 'use');
tick(62);
assert.equal(ship.health, 400);
assert.equal(messages.get(2).integrity[0], 8, 'friendly fire and old commands cannot damage a console');
walk(3, -1);
walk(1, 8);
send(1, 'throw', { aim: [4, 0, 0] });
assert.equal(first.ammunition, 2);
send(1, 'throw', { aim: [1, 0, 0] });
send(1, 'throw', { aim: [1, 0, 0] });
tick(2);
assert.equal(messages.get(1).ammunition, 1);
assert.equal(messages.get(2).charges.length, 1);
tick(40);
assert.equal(messages.get(2).integrity[0], 3);
send(1, 'fire', { origin: [8, 0, 0.8], aim: [1, 0, 0] });
send(2, 'fire', fire);
tick(8);
assert.equal(messages.get(1).integrity[0], 1);
send(1, 'fire', { origin: [8, 0, 0.8], aim: [1, 0, 0] });
send(2, 'fire', fire);
tick(1);
walk(3, 16.3);
assert.equal(ship.health, 300);
assert.ok(messages.get(2).offline[0]);
send(2, 'exit');
assert.ok(second.inside);
walk(2, -0.8);
send(2, 'exit');
assert.equal(second.inside, false);
send(2, 'leave');
assert.ok(!boarding.members.has(2));
assert.equal(second.fighter.targetableUnit, true);
world.damage(second.fighter, 10);
assert.equal(second.fighter.health, 60, 'normal damage resumes on takeoff');
send(1, 'leave', { serial: 0 });
assert.ok(boarding.members.has(1));
walk(1, 12);
for (let i = 0; i < 3; i++) {
  send(1, 'fire', { origin: [12, 0, 0.72], aim: [1, 0, 0] });
  tick(8);
}
assert.ok(defender.fighter.dead);
assert.ok(!boarding.members.has(3));
ship.obj.position.set(0, 0, 0);
ship.obj.updateMatrix();
const replacement = join(5, 1);
enter(5);
tick(2);
assert.equal(messages.get(5).guards[0][5], 0);
assert.ok(messages.get(5).offline[0]);
assert.equal(replacement.health, 100);
network.remote.delete(5);
network.drop(5);
assert.ok(!boarding.members.has(5));
assert.equal(replacement.fighter.targetableUnit, true);
ship.dead = true;
tick(1);
assert.equal(boarding.members.size, 0);
assert.equal(first.fighter.targetableUnit, true);
// a guard that takes two and a half hits falls with the third
const sturdy = { index: 0, health: 2.5 };
const attacker = { room: { record: boardingRecord(ship) } };
for (let i = 0; i < 3; i++) boarding.strike(attacker, sturdy);
assert.equal(sturdy.health, 0);
console.log('Shared defenders, player combat, pad allocation, team checks, shared console damage, detonators and cleanup passed');
