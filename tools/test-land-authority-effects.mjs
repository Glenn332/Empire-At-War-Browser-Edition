// A multiplayer land battle runs on the host. What it plays and shows reaches the other players, whose own machines
// decide what their player hears and sees.
import assert from 'node:assert/strict';
import { db } from '../public/js/gamedata.js';
import { networkLand } from '../public/js/game/landauthority.js';

const type = { name: 'Trooper' };
db.type = name => (name === type.name ? type : null);

function battle(host) {
  const heard = [];
  const unit = { type, side: 0, x: 10, y: 20, z: 0, aimZ: 4, heading: 0, health: 5, maxHealth: 5, shield: 0, maxShield: 0, animKind: 'idle', holds: null };
  const squad = { id: 7, type, side: 0, members: [unit], abilities: [], selected: false };
  unit.squad = squad;
  const point = { side: -1, taker: -1, progress: 0, name: 'pad' };
  const hooks = ['onSound', 'onFx', 'onAttachFx', 'onProxyFx', 'onReady', 'onBounty', 'onOverrun', 'onCaptureStart', 'onReselect'];
  const world = {
    units: [unit], squads: [squad], sites: [], queues: [{ units: [], upgrades: [] }, { units: [], upgrades: [] }], shots: [], points: [point],
    credits: [0, 0], earned: [0, 0], collected: [0, 0], owned: [new Set(), new Set()], ready: [[], []], beaten: new Set(), uncountedCompanies: new Set(),
    time: 1, terrain: null, scene: { remove() {} },
    die() { this.onSound('Scream', 1, 2); },
    spinEnds() {},
    deathEnds() {}
  };
  for (const hook of hooks) world[hook] = (...args) => heard.push([hook, ...args]);
  const sent = [];
  const lock = {
    host, peers: host ? [1] : [0], gone: new Set(), playerOf: new Map(), started: true, closed: false, tick: 0,
    tx: (peer, message) => sent.push(structuredClone(message))
  };
  const game = { world, lock, paused: false, over: false, speed: 1, myTeam: host ? 0 : 1, me: host ? 0 : 1 };
  lock.game = game;
  return { world, unit, squad, point, heard, sent, lock, stream: networkLand(game) };
}

const host = battle(true),
  guest = battle(false);
const settle = () => new Promise(done => setTimeout(done, 20));
const pass = async now => {
  host.stream.publish(now);
  await settle();
  for (const message of host.sent.splice(0)) guest.stream.receive(0, message);
  await settle();
  await guest.stream.view.playUpTo(Infinity);
  for (const message of guest.sent.splice(0)) host.stream.receive(1, message);
};
await pass(1000);
guest.heard.length = host.heard.length = 0;

let burning = true;
host.world.onSound('Heal', 1, 2, 1, host.unit, true);
host.world.onFx('Spark', 1, 2, 3, host.unit);
host.world.onAttachFx(host.unit, 'Weaken', 5);
host.world.onProxyFx(host.unit, 'Flame', () => burning);
host.world.onReady(1, type);
host.world.onBounty(host.unit, 50, 1);
host.world.onOverrun(1);
host.world.onCaptureStart(host.point, 1);
host.world.onReselect(host.squad, null);
host.world.die(host.unit, '');
assert.equal(host.heard.length, 10, 'the host still plays everything itself');
await pass(2000);

const at = hook => guest.heard.filter(row => row[0] === hook).map(row => row.slice(1));
assert.deepEqual(at('onSound'), [['Heal', 1, 2, 1, guest.unit, true]], 'the sound of a death is left to the guest, who plays it itself');
assert.deepEqual(at('onFx'), [['Spark', 1, 2, 3, guest.unit]]);
assert.deepEqual(at('onAttachFx'), [[guest.unit, 'Weaken', 5]]);
assert.deepEqual(at('onReady'), [[1, type]]);
assert.deepEqual(at('onBounty'), [[{ x: 10, y: 20, z: 0, aimZ: 4 }, 50, 1]]);
assert.deepEqual(at('onOverrun'), [[1]]);
assert.deepEqual(at('onCaptureStart'), [[guest.point, 1]]);
assert.deepEqual(at('onReselect'), [[guest.squad, null]]);
const [[flameUnit, flameName, running]] = at('onProxyFx');
assert.equal(flameUnit, guest.unit);
assert.equal(flameName, 'Flame');
assert.equal(running(), true);
burning = false;
await pass(3000);
assert.equal(running(), false, 'the flame goes out with the one on the host');
console.log('What a land battle plays and shows reaches the other players');
process.exit(0);
