// Leaving a page of the game (public/js/leaveguard.js), on stubs, with no game data: a battle asks first, a way out by the
// game's own buttons does not, and a page the browser kept for its Back button is told to go as the next one opens.
import assert from 'node:assert/strict';

const heard = {},
  sent = [],
  went = [];
globalThis.window = globalThis;
globalThis.top = globalThis;
globalThis.location = { assign: url => went.push(url) };
globalThis.addEventListener = (type, act) => (heard[type] = act);
globalThis.BroadcastChannel = class {
  constructor(name) {
    this.name = name;
  }
  postMessage() {
    sent.push(this);
  }
};
const { leaveTo, guardLeaving } = await import('../public/js/leaveguard.js');

// a frame within the page does neither
globalThis.top = {};
guardLeaving();
assert.equal(sent.length, 0);
assert.deepEqual(Object.keys(heard), []);

globalThis.top = globalThis;
guardLeaving();
assert.equal(sent.length, 1, 'one message as the page opens');
assert.equal(typeof sent[0].onmessage, 'function', 'it listens too, or it would not be let go in its turn');

const asks = () => {
  let asked = false;
  heard.beforeunload({ preventDefault: () => (asked = true) });
  return asked;
};
assert.equal(asks(), false, 'the menu');
globalThis.game = { setup: { attract: true } };
assert.equal(asks(), false, 'the battle behind the menu');
globalThis.game = { setup: {} };
assert.equal(asks(), true, 'a battle');
leaveTo('index.html');
assert.deepEqual(went, ['index.html']);
assert.equal(asks(), false, 'left by the buttons of the game');
heard.pageshow();
assert.equal(asks(), true, 'a page shown again');

console.log('leave guard ok');
