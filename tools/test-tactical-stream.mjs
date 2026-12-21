import assert from 'node:assert/strict';
import { TacticalStream } from '../public/js/game/tacticalstream.js';
import { Lockstep } from '../public/js/game/netgame.js';
import { tacticalChanges, tacticalPatched } from '../public/js/game/spacepatch.js';
import { SpaceState } from '../public/js/game/spaceauthority.js';

const packets = [];
const applied = [];
const host = {
  host: true, peers: [1, 2], gone: new Set(), started: true, tick: 0,
  game: { speed: 1 }, tx(peer, message) { packets.push({ peer, message }); }
};
const guest = {
  host: false, gone: new Set(), started: true, tick: 0,
  game: {}, get authoritative() { return !!this.tacticalStream; },
  applyPause(value) { this.game.userPaused = value; },
  tx(peer, message) { assert.equal(peer, 0); publisher.receive(1, message); }
};
let now = performance.now() - 3000;
const publisher = new TacticalStream(host, {
  available: () => true,
  capture: () => ({ time: host.tick / 30, health: 100 - host.tick })
});
const receiver = new TacticalStream(guest, {
  apply(state, events) { applied.push([state.health, events]); }
});
async function advance(drop = false) {
  host.tick++;
  publisher.publish(now += 100);
  while (publisher.publisher.connections.get(1).sending) await new Promise(resolve => setImmediate(resolve));
  for (const { peer, message } of packets.splice(0)) if (peer === 1 && !drop) {
    const previous = receiver.subscriber.queue;
    receiver.receive(2, message);
    assert.equal(receiver.subscriber.queue, previous, 'only the host supplies state');
    receiver.receive(0, message);
    receiver.receive(0, message);
  }
  await receiver.subscriber.queue;
}
try {
  assert.equal(Lockstep.prototype.step.call(guest), false, 'a guest cannot advance tactical time');
  await advance();
  publisher.record([['shot', 12]]);
  await advance(true);
  await advance();
  assert.equal(guest.tick, 1, 'a delta without its baseline was ignored');
  await advance();
  assert.deepEqual(applied.at(-1), [96, [['shot', 12]]]);
  for (let step = 0; step < 8; step++) await advance();
  assert.equal(guest.tick, host.tick, 'an unresponsive spectator does not stall other seats');
  assert.equal(publisher.publisher.connections.get(2).sequence, 2, 'limit queued movement for the stalled peer');
  assert.equal(applied.flatMap(([, events]) => events).length, 1);
  host.game.paused = true;
  host.game.speed = 2;
  await advance();
  assert.equal(guest.game.userPaused, true);
  assert.equal(guest.game.speed, 2);
} finally {
  publisher.close();
  receiver.close();
}

// The baseline survives row removals, new projectiles and null aim values.
const ship = id => [id, ...Array(14).fill(Math.fround(id / 3)), null];
const shot = id => [id, ...Array(8).fill(Math.fround(id / 7))];
const baseline = { tick: 1, snapshot: { units: [1, 2, 3].flatMap(ship), shots: shot(1), credits: 5 } };
const latest = { tick: 2, snapshot: { units: [3, 1, 4].flatMap(ship), shots: shot(2), credits: 6 } };
latest.snapshot.units[15] = 1;
latest.snapshot.units[19] = null;
const difference = tacticalChanges(baseline, latest);
const recovered = tacticalPatched({ common: baseline }, JSON.parse(JSON.stringify({ common: difference })));
assert.deepEqual(recovered.common, latest);
assert.equal(baseline.snapshot.units[15], null);
const empty = { tick: 3, snapshot: { units: [], shots: [], credits: 6 } };
assert.deepEqual(tacticalPatched(recovered, { common: tacticalChanges(latest, empty) }).common, empty);

const state = new SpaceState([]);
const frame = {
  units: new Float32Array(16), shots: new Float32Array(0), points: new Float32Array(0),
  abilities: new Float32Array(0), props: [], fresh: [], spawns: []
};
frame.units[0] = 17;
state.update({
  ...frame, spawns: [{ wid: 17 }], props: [[17, [1]]],
  points: Float32Array.of(17, 0, 1, -1, 0.5, 0, 0), abilities: Float32Array.of(17, 0, 1, 0, 5)
});
state.update(frame);
const snapshot = state.capture();
assert.equal(snapshot.spawns[0].wid, 17);
assert.equal(snapshot.points[4], 0.5);
assert.equal(snapshot.abilities[4], 5);
state.update({ ...frame, units: new Float32Array(0) });
const cleared = state.capture();
for (const field of ['points', 'abilities', 'props', 'spawns']) assert.deepEqual(cleared[field], []);
console.log('Tactical authority, recovery, event delivery and space state retention passed');
