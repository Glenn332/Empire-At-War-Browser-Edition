// A squadron launches with room between its craft, whatever layout its game gave it.
import assert from 'node:assert/strict';
import { spreadSquad } from '../public/js/game/sfsquadlayout.js';

const squad = (rows, span, heading = 0.7) => {
  const c = Math.cos(heading),
    s = Math.sin(heading);
  return {
    isSquad: true,
    fighters: rows.map(([x, y, z]) => ({
      x: 500 + c * x - s * y, y: -200 + s * x + c * y, heading, scale: 2,
      slot: { x, y, z },
      model: { box: { min: { x: -span / 4, y: -4 }, max: { x: span / 4, y: 4 } } }
    }))
  };
};
const nearest = sq => {
  let d = Infinity;
  for (const a of sq.fighters) for (const b of sq.fighters) if (a !== b) d = Math.min(d, Math.hypot(a.x - b.x, a.y - b.y));
  return d;
};
// Fall of the Republic's ARC-170s (12 apart, 33 wide) and its Vultures (one above another), and a very large craft.
const arc = [[60, 0, 0], [55, 10, 0], [0, -30, 0], [-5, -40, 0], [0, 30, 0]],
  vulture = [[0, 30, 15], [0, 30, 5], [0, 30, -5], [0, 30, -25], [0, -30, 25], [0, -30, 5], [0, -30, -5]],
  xwing = [[30, 0, 0], [0, 15, 0], [0, -15, 0], [-30, 30, 0], [-30, -30, 0]];
for (const [name, rows, span] of [['ARC-170', arc, 33], ['Vulture', vulture, 12], ['large', arc, 160]]) {
  const sq = squad(rows, span),
    { x, y } = sq.fighters[0];
  assert.ok(nearest(sq) < span, `${name}: starts too close`);
  assert.equal(spreadSquad(sq), true);
  assert.ok(nearest(sq) >= span * 1.29, `${name}: ${nearest(sq).toFixed(1)} apart, ${span} wide`);
  assert.deepEqual([sq.fighters[0].x, sq.fighters[0].y], [x, y], `${name}: the leader stays`);
}
// The base game's X-wings have room, so nothing moves.
const x = squad(xwing, 17),
  before = JSON.stringify(x);
assert.equal(spreadSquad(x), false);
assert.equal(JSON.stringify(x), before);
assert.equal(spreadSquad({ isSquad: false }), false);
console.log('test-sf-squad-layout: ok');
