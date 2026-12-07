// The Starfighter scoreboard's order (starfightermode.js rankRows): score first, then kills, assists, fewer deaths,
// who reached the score first, a pilot over an AI pilot, and seat order, so no two rows ever tie. Needs no game files.
import assert from 'node:assert/strict';

const { rankRows } = await import('../public/js/game/starfightermode.js');

const row = (id, o = {}) => ({ id, human: false, score: 0, kills: 0, assists: 0, deaths: 0, scoreAt: 0, ...o });
const order = rows => rankRows(rows).map(r => r.id);

// Score decides first, whatever the kills.
assert.deepEqual(order([row(1, { score: 300, kills: 1 }), row(2, { score: 500, kills: 0 })]), [2, 1], 'the higher score ranks first');
// A pilot who spent BP on a Hero keeps the score they earned (score counts spent BP).
assert.deepEqual(order([row(1, { score: 900, bp: 0 }), row(2, { score: 800, bp: 800 })]), [1, 2], 'spent BP still counts');
// Equal scores: more kills, then more assists, then fewer deaths.
assert.deepEqual(order([row(1, { score: 400, kills: 2 }), row(2, { score: 400, kills: 3 })]), [2, 1], 'kills break a score tie');
assert.deepEqual(order([row(1, { score: 400, kills: 3, assists: 1 }), row(2, { score: 400, kills: 3, assists: 2 })]), [2, 1], 'then assists');
assert.deepEqual(order([row(1, { score: 400, kills: 3, assists: 2, deaths: 4 }), row(2, { score: 400, kills: 3, assists: 2, deaths: 1 })]), [2, 1], 'then fewer deaths');
// All of those equal: whoever got there first.
assert.deepEqual(order([row(1, { score: 400, scoreAt: 95 }), row(2, { score: 400, scoreAt: 60 })]), [2, 1], 'then who reached the score first');
// Nothing to tell them apart (two pilots who have done nothing yet): a pilot over an AI pilot, then seat order.
assert.deepEqual(order([row(3), row(2, { human: true }), row(1)]), [2, 1, 3], 'then pilots over AI pilots, then seat order');

// A full Fleet Battle board (16 a side): every row has its own place, and the order is the same however it arrives.
const board = [];
for (let id = 0; id < 32; id++) board.push(row(id, { human: id % 5 === 0, score: (id % 4) * 100, kills: id % 3, assists: id % 2, deaths: id % 3, scoreAt: id % 4 ? 10 : 0 }));
const once = order(board.slice()),
  again = order(board.slice().reverse());
assert.equal(new Set(once).size, 32, 'every pilot is ranked');
assert.deepEqual(again, once, 'the order does not depend on the order the rows came in');

console.log('starfighter ranking: ok (score, kills, assists, deaths, first to the score, pilots, seat; 32 rows)');
