import assert from 'node:assert/strict';
import * as THREE from 'three';
import { blast, boardingRecord, disabled, floorPlan, canSee, moveInside, sabotage, trace } from '../public/js/game/boarding.js';
import { BoardingParty } from '../public/js/game/boardingparty.js';
import { accessDoor, buildRoom, disposeRoom } from '../public/js/game/boardingroom.js';

const fighter = { player: { team: 1 } };
const part = kind => ({ kind, destroyable: true, alive: true });
const ship = {
  player: { team: 2 },
  hpDies: true,
  hardpoints: [part('HARD_POINT_ENGINE'), part('HARD_POINT_SHIELD_GENERATOR'), part('HARD_POINT_ENGINE'), part('HARD_POINT_FIGHTER_BAY')]
};
const world = {
  destroyHardpoint(unit, system) {
    assert.ok(unit.hardpoints.includes(system));
    system.alive = false;
  },
  damageProxies() {},
  kill(unit) {
    unit.dead = true;
  },
  damage(unit, amount, options) {
    assert.equal(options.shields, false);
    unit.health -= amount;
  }
};
const record = boardingRecord(ship);
const [propulsion, shields, hangar] = record.targets;
// without a script the systems come in the order of the ship's hardpoints
assert.deepEqual(
  record.targets.map(target => target.name),
  ['engine', 'shield generator', 'fighter bay']
);
assert.equal(sabotage(world, ship, { player: ship.player }, propulsion), false);
assert.ok(sabotage(world, ship, fighter, propulsion));
assert.ok(propulsion.members.every(system => !system.alive));
assert.ok(!disabled(shields));
assert.equal(sabotage(world, ship, fighter, propulsion), false);
assert.equal(boardingRecord(ship), record);
shields.members[0].alive = false;
assert.ok(disabled(shields), 'battle damage updates objectives');
assert.ok(sabotage(world, ship, fighter, hangar));
assert.equal(ship.dead, true);

const custom = { player: { team: 2 }, hardpoints: [part('HARD_POINT_POWER_COUPLING')] };
assert.equal(boardingRecord(custom).targets[0].name, 'power coupling');
const simple = { player: { team: 2 }, hardpoints: [], health: 1200, maxHealth: 1200 };
const reactor = boardingRecord(simple).targets[0];
assert.ok(sabotage(world, simple, fighter, reactor));
assert.equal(simple.health, 900);
assert.equal(sabotage(world, simple, fighter, reactor), false);

for (const count of [1, 2, 3]) {
  const plan = floorPlan(count);
  assert.equal(plan.terminals.length, count);
  const room = buildRoom(plan);
  assert.ok(room.geometry.attributes.position.array.every(Number.isFinite));
  assert.equal(room.geometry.attributes.uv.count, room.geometry.attributes.position.count);
  assert.ok(room.geometry.attributes.uv.array.every(value => value >= 0 && value <= 1));
  assert.equal(room.geometry.attributes.color.count, room.geometry.attributes.position.count);
  assert.ok(room.geometry.attributes.color.array.every(Number.isFinite));
  disposeRoom(room);
  const actor = { x: 0, y: 0 };
  moveInside(plan, actor, 0, 20);
  assert.ok(actor.y < 2, 'long steps stop at walls');
  assert.equal(trace(plan, { x: 0, y: 0 }, 1, 0, 30), 18);
  for (const terminal of plan.terminals) {
    const junction = { x: terminal.x, y: 0 };
    assert.ok(canSee(plan, { x: 0, y: 0 }, junction));
    assert.ok(canSee(plan, junction, terminal));
    if (terminal.y) assert.ok(!canSee(plan, { x: 0, y: 0 }, terminal));
  }
}
disposeRoom(accessDoor());

const corner = floorPlan(2);
const junction = corner.terminals[1].x;
const owner = { team: 1, health: 100, x: junction - 2.8, y: 1.9 };
const enemy = { team: 2, health: 100, x: junction - 2.4, y: 1.9 };
const ally = { ...enemy, team: 1 };
const hidden = { ...enemy, x: junction - 1.9, y: 3 };
const affected = [];
blast(
  corner,
  owner,
  owner,
  [owner, enemy, ally, hidden],
  () => assert.fail(),
  actor => affected.push(actor)
);
assert.deepEqual(affected, [owner, enemy], 'walls and friendly crews are protected, the thrower is vulnerable');

const deck = {
  ship: custom,
  group: new THREE.Group(),
  index: 0,
  span: 20,
  slots: [
    { x: 0, y: 12 },
    { x: 12.8, y: 12 }
  ]
};
const foot = { H: deck, P: 1, x: 0, y: 0, walker: { holder: new THREE.Group() } };
deck.group.add(foot.walker.holder);
const party = new BoardingParty(foot, fighter.player);
assert.equal(party.interact(foot), false);
const pilot = {
  world,
  me: fighter,
  game: { human: fighter.player },
  r: { camera: new THREE.PerspectiveCamera() },
  tone() {},
  sound() {}
};
deck.up = new THREE.Vector3(0, 0, 1);
deck.inverse = new THREE.Quaternion();
foot.walker.set = () => {};
foot.walker.muzzleWorld = point => point.set(foot.x, foot.y, 14000.7);
foot.aimK = 0;
foot.x = party.door.position.x;
foot.y = party.door.position.y - 1;
assert.ok(party.interact(foot));
assert.equal(party.guards.length, 1);
const [guard] = party.guards;
for (let i = 0; i < 24; i++) party.step(foot, pilot, 0.1);
assert.ok(party.health < 100);
assert.ok(guard.fallback.visible, 'a ship without crew models still has visible defenders');
foot.pitch = 0.04;
for (let i = 0; i < 3; i++) assert.ok(party.fire(foot, pilot));
assert.equal(guard.health, 0);
assert.ok(boardingRecord(custom).defeated.has(0));
foot.x = 16.3;
assert.equal(party.prompt(foot), '');
party.interact(foot);
party.step(foot, pilot, 2);
assert.equal(custom.hardpoints[0].alive, true, 'using a console no longer disables it');
foot.x = 8;
foot.firstPerson = true;
foot.pitch = 0;
party.throwCharge(foot, pilot);
party.throwCharge(foot, pilot);
assert.equal(party.ammunition, 1);
for (let i = 0; i < 15; i++) party.step(foot, pilot, 0.1);
assert.equal(party.record.targets[0].health, 3);
assert.equal(guard.health, 0);
foot.pitch = 0.6;
assert.equal(party.fire(foot, pilot), false, 'a floor hit misses the console');
foot.pitch = 0;
for (let i = 0; i < 3; i++) assert.ok(party.fire(foot, pilot));
party.step(foot, pilot, 0.1);
assert.ok(party.plan.terminals[0].dark);
assert.equal(custom.hardpoints[0].alive, false);
foot.x = -1;
assert.ok(party.interact(foot));
assert.equal(party.inside, false);
assert.equal(foot.walker.holder.parent, deck.group);
party.dispose(foot);
const friendly = new BoardingParty(foot, custom.player);
assert.ok(friendly.interact(foot));
assert.equal(friendly.guards.length, 0);
foot.x = 16.3;
assert.equal(friendly.prompt(foot), '');
friendly.dispose(foot);
assert.equal(deck.group.children.length, 1);
console.log('Boarding routes, cover, access, sabotage, friendly protection and custom systems passed');
