import assert from 'node:assert/strict';
import { BattlefrontStream } from '../public/js/game/battlefrontstream.js';
import { SpaceRecorder } from '../public/js/game/spacerecord.js';

const packets = [];
const applied = [];
const corrections = [];
const session = { on() {}, send(peer, message) { packets.push({ peer, message }); } };
const network = { role: 'host', session, peers: new Set([1, 2]), game: { speed: 1 } };
const host = new BattlefrontStream(network, {
  available: () => true,
  capture: () => ({ tickets: [100 - host.tick, 100] }),
  forPeer: (peer, snapshot) => peer === 1 ? { ...snapshot, production: ['trooper'] } : null
});
const guests = [1, 2].map(peer => new BattlefrontStream({
  role: 'client', game: {}, peers: new Set(),
  session: { on() {}, send(target, message) { assert.equal(target, 0); host.receive(peer, message); } },
  correctPosition(id, offset) { corrections.push([peer, id, offset]); }
}, {
  apply(snapshot, events) { applied.push([peer, snapshot, events]); }
}));

async function advance(skip) {
  host.stream.next = 0;
  host.publish([['shot', host.tick]]);
  while ([...host.stream.publisher.connections.values()].some(connection => connection.sending))
    await new Promise(resolve => setImmediate(resolve));
  for (const { peer, message } of packets.splice(0)) if (peer !== skip) guests[peer - 1].receive(0, message);
  await Promise.all(guests.map(guest => guest.stream.subscriber.queue));
}

try {
  host.stream.record([['old']]);
  for (const peer of network.peers) host.connect(peer);
  await advance();
  host.stream.publisher.connections.get(2).refreshed -= 2000;
  await advance(2);
  await advance();
  await advance();
  for (const [peer, snapshot] of applied) assert.equal(!!snapshot.production, peer === 1);
  for (const guest of guests) {
    assert.equal(guest.tick, host.tick);
    assert.deepEqual(guest.stream.subscriber.state.common.snapshot.tickets, [96, 100]);
  }
  assert.deepEqual(applied.filter(([peer]) => peer === 2).flatMap(([, , events]) => events),
    [['shot', 0], ['shot', 1], ['shot', 2], ['shot', 3]]);
  host.correct(1, 42, [8, 3, 0]);
  const { message } = packets.pop();
  guests[0].receive(2, message);
  guests[0].receive(0, message);
  guests[0].receive(0, message);
  assert.deepEqual(corrections, [[1, 42, [8, 3, 0]]]);
  for (const kind of ['sh-me', 'ss-pose']) {
    assert.equal(host.receive(1, { k: kind, revision: 0 }), true);
    assert.equal(host.receive(1, { k: kind, revision: 1 }), false);
    assert.equal(host.receive(2, { k: kind, revision: 0 }), false);
  }
} finally {
  host.close();
  for (const guest of guests) guest.close();
}

const team = { id: 0 };
const player = { id: 0, stats: { earned: 1 }, upgrades: new Set(), team };
const recorder = new SpaceRecorder({ players: [player], teams: [team], units: [], squads: [], projectiles: [] });
recorder.write();
const baseline = recorder.players;
player.stats.earned++;
recorder.write();
assert.equal(baseline[0][8].earned, 1);
assert.equal(recorder.players[0][8].earned, 2);
console.log('Battlefront recovery, private production, position correction and space scores passed');
