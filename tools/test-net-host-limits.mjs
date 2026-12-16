// What a host can make a joiner hold or run: split messages stay within one largest message in all, unfinished ones
// are dropped after a while, and only turns in the shape the host sends are kept.
import assert from 'node:assert/strict';
globalThis.addEventListener ||= () => {};
globalThis.removeEventListener ||= () => {};
const { NetSession } = await import('../public/js/net.js');
const { turnShape } = await import('../public/js/game/netgame.js');

const PART = 20000,
  piece = 'x'.repeat(PART);
const joiner = () => {
  const s = new NetSession();
  s.host = false;
  const got = [];
  s.on('message', (from, m) => got.push(m));
  return { s, got };
};
const held = s => [...s.pieces.values()].reduce((a, v) => a + v.size, 0);

// two big unfinished messages from the host: the older goes once both together pass the cap
{
  const { s } = joiner();
  for (let i = 0; i < 3000; i++) s.receive(0, { _part: 1, i, n: 4000, s: piece });
  for (let i = 0; i < 3000; i++) s.receive(0, { _part: 2, i, n: 4000, s: piece });
  assert.ok(held(s) <= 4000 * PART, 'the host can make a joiner hold at most one largest message: ' + held(s));
  assert.ok(!s.pieces.has('0:1') && s.pieces.has('0:2'), 'the older unfinished message is dropped first');
}

// four open messages at the cap each: still one largest message in all
{
  const { s } = joiner();
  for (let m = 1; m <= 4; m++) for (let i = 0; i < 3999; i++) s.receive(0, { _part: m, i, n: 4000, s: piece });
  assert.ok(held(s) <= 4000 * PART, 'four open messages stay within the cap: ' + held(s));
}

// a message that sits unfinished is dropped once a later piece arrives
{
  const { s } = joiner();
  const real = Date.now;
  let now = real();
  Date.now = () => now;
  try {
    for (let i = 0; i < 10; i++) s.receive(0, { _part: 1, i, n: 20, s: piece });
    now += 301000;
    s.receive(0, { _part: 2, i: 0, n: 2, s: 'a' });
    assert.ok(!s.pieces.has('0:1'), 'an idle unfinished message is dropped');
  } finally {
    Date.now = real;
  }
}

// an ordinary split message still arrives whole
{
  const { s, got } = joiner();
  const text = JSON.stringify({ k: 'big', d: 'y'.repeat(3 * PART) });
  const n = Math.ceil(text.length / PART);
  for (let i = n - 1; i >= 0; i--) s.receive(0, { _part: 7, i, n, s: text.slice(i * PART, (i + 1) * PART) });
  assert.equal(got.length, 1);
  assert.equal(got[0].d.length, 3 * PART);
  assert.equal(s.pieces.size, 0);
}

// turn lists
const ok = (m, now = 5) => turnShape(m, now);
assert.ok(ok({ n: 5, cmds: [] }), 'an empty turn');
assert.ok(ok({ n: 7, cmds: [[0, { c: 'move', u: [1] }], [3, { c: 'speed', s: 2 }]] }), 'a turn with orders');
assert.ok(!ok({ n: 4, cmds: [] }), 'a turn already run');
assert.ok(!ok({ n: 5 + 5000, cmds: [] }), 'a turn far ahead');
assert.ok(!ok({ n: 5.5, cmds: [] }), 'a turn number that is not a whole number');
assert.ok(!ok({ n: 5, cmds: {} }), 'orders that are not a list');
assert.ok(!ok({ n: 5, cmds: [null] }), 'an empty entry');
assert.ok(!ok({ n: 5, cmds: [[0]] }), 'an entry without an order');
assert.ok(!ok({ n: 5, cmds: [['0', { c: 'move' }]] }), 'a player that is not a number');
assert.ok(!ok({ n: 5, cmds: [[0, { c: 3 }]] }), 'an order without a kind');
assert.ok(!ok({ n: 5, cmds: [[0, [1, 2]]] }), 'an order that is a list');
assert.ok(!ok({ n: 5, cmds: new Array(9000).fill([0, { c: 'x' }]) }), 'too many orders');
console.log('net host limits ok');
