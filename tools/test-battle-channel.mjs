import assert from 'node:assert/strict';
import { channel } from '../public/js/game/galacticmpbattle.js';

// The lobby connection: counts how often each handler is taken off again.
const listeners = new Map();
let removals = 0;
const connection = {
  id: 'lobby',
  host: true,
  on(event, handler) {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(handler);
    return () => {
      removals++;
      listeners.get(event).delete(handler);
    };
  },
  send() {},
  broadcast() {}
};
const listening = () => [...listeners.values()].reduce((count, handlers) => count + handlers.size, 0);
const deliver = message => {
  for (const handler of [...listeners.get('message')]) handler(1, message, 10);
};

const heard = [];
const galaxy = channel(connection, 'galaxy');
galaxy.on('message', (from, message) => heard.push(['galaxy', message]));
galaxy.on('leave', () => {});

// Every battle talks through the galaxy's channel, which stays open for the whole campaign.
for (let id = 1; id <= 3; id++) {
  const battle = channel(galaxy, 'b' + id);
  battle.on('message', (from, message) => heard.push(['battle ' + id, message]));
  battle.on('leave', () => {});
  battle.on('closed', () => {});
  deliver({ k: 'galaxy', m: { k: 'b' + id, m: 'shot' } });
  assert.deepEqual(heard.pop(), ['battle ' + id, 'shot'], 'a battle hears its own messages');
  heard.length = 0;
  battle.close();
  assert.equal(listening(), 2, 'a closed battle leaves only the galaxy listening');
  battle.close();
}
assert.equal(removals, 9);

// Closing the galaxy takes off its own two handlers. It must not still know those of the finished battles: each of
// them holds a whole battle, so a campaign would grow by one battle's memory every time.
galaxy.close();
assert.equal(listening(), 0);
assert.equal(removals, 11, 'the galaxy forgot the handlers of its finished battles');
console.log('battle channels let go of finished battles: ok');
