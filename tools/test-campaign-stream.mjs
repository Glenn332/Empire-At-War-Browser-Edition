import assert from 'node:assert/strict';
import { CampaignPublisher, CampaignSubscriber, changes, patched } from '../public/js/game/campaignstream.js';
import { CampaignEvents, applyStoryView, storyView } from '../public/js/game/campaignview.js';

const initial = { tick: 0, fleets: [{ owner: 'Blue', planet: 2, orders: [1, 2] }], settings: { fog: true } };
const moved = { tick: 6, fleets: [{ owner: 'Blue', planet: 1, orders: [] }], mode: null, settings: { fog: true } };
const next = patched(initial, changes(initial, moved));
assert.deepEqual(next, moved);
assert.equal(next.settings, initial.settings);
assert.equal(initial.fleets[0].planet, 2);
assert.deepEqual(patched(next, changes(next, { tick: 7 })), { tick: 7 });

let now = 0;
const packets = [];
const publisher = new CampaignPublisher((peer, message) => packets.push({ peer, message }));
const received = [];
const subscriber = new CampaignSubscriber(message => publisher.receive(1, message, now), state => received.push(state));
const deliver = async () => {
  for (const { peer, message } of packets.splice(0)) if (peer === 1) subscriber.receive(message);
  await subscriber.queue;
};
publisher.connect(1);
publisher.connect(2);
await publisher.publish(1, initial, now);
const stale = packets[0].message;
await deliver();
await publisher.publish(1, moved, now += 200);
await deliver();
assert.deepEqual(received, [initial, moved]);
subscriber.receive(stale);
assert.equal(received.length, 2);

// Missing a whole update must never apply a patch to the wrong galaxy.
now += 2000;
await publisher.publish(1, { tick: 12 }, now);
packets.length = 0;
await publisher.publish(1, { tick: 18 }, now += 200);
await deliver();
assert.equal(subscriber.sequence, 2);
const large = { tick: 24, planets: Array.from({ length: 10000 }, (_, index) => ({ index, name: String(index * 197) })) };
await publisher.publish(1, large, now += 200);
assert(packets.length > 1);
await deliver();
assert.deepEqual(received.at(-1), large);
assert.equal(subscriber.sequence, 5);
for (let tick = 1; tick <= 5; tick++) await publisher.publish(2, { tick }, now += 100);
assert(!publisher.ready(2, now));
assert(publisher.ready(1, now));
assert(publisher.ready(2, now + 6000));
await publisher.publish(1, large, now += 61000);
await deliver();
assert.equal(subscriber.sequence, 6, 'a periodic baseline repairs a silent display error');

const players = [{ faction: 'Blue' }, { faction: 'Red' }, { faction: 'Red' }];
const events = new CampaignEvents();
events.add('message', ['shared']);
events.add('message', ['side'], { faction: 'RED' });
events.add('message', ['click'], { pid: 1 });
assert.deepEqual(players.map((player, pid) => events.forPlayer(player, pid).length), [1, 3, 2]);
const host = {
  setup: { players }, campaignEvents: events,
  story: {
    storyGoals: [{ id: 1, audience: 'Blue' }, { id: 2, audience: 'Red' }],
    choices: new Map([[7, { owner: 'RED', rows: [{ type: { name: 'Fighter' }, cost: 2, valid: true }] }]])
  },
  holds: new Map([[2, new Set([1])]])
};
const red = storyView(host, 1);
assert.deepEqual(red.goals.map(goal => goal.id), [2]);
assert.deepEqual(storyView(host, 0).choices, []);
assert.deepEqual(storyView(host, 2).holds, []);
let opened = 0;
const client = { me: 'Red', localPid: 1, story: { storyGoals: [], showNextChoice() { opened++; } } };
applyStoryView(client, red, name => ({ name }));
assert.equal(opened, 1);
assert.equal(client.story.choices.get(7).rows[0].type.name, 'Fighter');
assert(client.holds.get(2).has(1));
client.story.storyGoals[0].read = true;
assert.equal(host.story.storyGoals[1].read, undefined);
console.log('Campaign state, recovery, slow readers, private story views and choices passed');
