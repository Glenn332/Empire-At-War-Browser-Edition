// The computer player's space call-ins (World.reinforceStep) bring a group down in the formation of the player's
// reinforcement hand, each unit in its own slot. One after another on the call-in point itself, every ship landed on
// the one before it, because a ship still coming out of hyperspace does not block the arrival test.
import assert from 'node:assert/strict';
const { World } = await import('../public/js/game/sim.js');

// A ship type as the sim reads it, its footprint (the circle round its origin holding the model) given outright.
const ship = (name, footprint) => ({
  name,
  _footprint: footprint,
  has: () => false,
  num: (k, d) => d,
  str: () => '',
  bool: () => false,
  list: () => [],
  tuples: () => []
});
const destroyer = ship('Destroyer', 480),
  corvette = ship('Corvette', 60);

// A battle as reinforceStep sees it. Every ship it brings in is still in hyperspace, on its way to where it was put
// (hyper.tx, hyper.ty), as a ship is for the five seconds after a call-in.
function battle({ blocked = () => null, heading = 0 } = {}) {
  const units = [];
  return {
    units,
    min: { x: -20000, y: -20000 },
    max: { x: 20000, y: 20000 },
    popRoom: () => 999,
    startFacing: () => heading,
    cantReinforce: (pl, x, y) => blocked(x, y),
    insidePrevention: () => false,
    spawn: (type, pl, x, y, h) => {
      const e = { type, x, y, h, hyper: { tx: x, ty: y } };
      units.push(e);
      return e;
    },
    bonusArrival() {},
    audio: { playFor() {} },
    onEvent() {}
  };
}

function callIn(types, opts = {}) {
  const { world = battle(opts), at = { x: 1000, y: -500 } } = opts;
  const p = {
    factionName: 'Test',
    faction: { str: () => '' },
    reinforcements: [...types],
    aiPool: []
  };
  const pool = types.map(type => ({ type, owner: 'plan' }));
  p.aiPool.push(...pool);
  const first = world.units.length;
  const st = { r: 0 };
  for (let tick = 0; tick < 200 && pool.length; tick++) World.prototype.reinforceStep.call(world, p, pool, at, st);
  return { spawned: world.units.slice(first), pool, p };
}

const group = [destroyer, corvette, destroyer, corvette, corvette, corvette];
const { spawned, pool, p } = callIn(group);
assert.equal(spawned.length, group.length, 'every unit of the call-in arrives');
assert.equal(pool.length, 0, 'and leaves the pool');
assert.equal(p.reinforcements.length + p.aiPool.length, 0, 'and the player keeps none of them waiting');

const spots = spawned.map(e => `${e.x.toFixed(1)},${e.y.toFixed(1)}`);
assert.equal(new Set(spots).size, spawned.length, `no two units share a spot: ${spots.join(' ')}`);
const clash = [];
for (let i = 0; i < spawned.length; i++)
  for (let j = i + 1; j < spawned.length; j++) {
    const a = spawned[i],
      b = spawned[j],
      d = Math.hypot(a.x - b.x, a.y - b.y);
    if (d < a.type._footprint + b.type._footprint) clash.push(`${a.type.name} and ${b.type.name} ${d.toFixed(0)} apart`);
  }
assert.deepEqual(clash, [], 'no two units arrive with their models overlapping');

const cx = spawned.reduce((s, e) => s + e.x, 0) / spawned.length,
  cy = spawned.reduce((s, e) => s + e.y, 0) / spawned.length;
assert(Math.hypot(cx - 1000, cy + 500) < 600, `the group gathers round the call-in point (centre ${cx.toFixed(0)},${cy.toFixed(0)})`);

// The formation is the hand's: four to a row across the arrival heading, the group's first kind first.
const turned = callIn(group, { heading: Math.PI / 2 }).spawned;
const along = e => e.y,
  across = e => e.x;
const front = Math.max(...turned.map(along)),
  rows = [...new Set(turned.map(e => Math.round(along(e))))];
assert.equal(rows.length, 2, `six units stand in two rows across the arrival heading (${rows.join(', ')})`);
assert(
  turned.filter(e => e.type === destroyer).every(e => Math.abs(along(e) - front) < 1),
  'the destroyers, the first kind of the group, are in the front row, ahead along the heading'
);
assert.equal(turned.filter(e => Math.abs(along(e) - front) < 1).length, 4, 'which holds four');
const destroyerRow = turned.filter(e => e.type === destroyer).map(across);
assert(Math.abs(destroyerRow[0] - destroyerRow[1]) >= 2 * 480, 'the two destroyers stand abreast, a full footprint each');

// A unit alone keeps the call-in point.
const one = callIn([corvette]).spawned[0];
assert.deepEqual([one.x, one.y], [1000, -500], 'a single unit still lands on the call-in point');

// A blocked slot is searched round, as the call-in point was: the unit lands 500 out on a later step.
const first = callIn(group).spawned[0];
const dodged = callIn(group, {
  blocked: (x, y) => (Math.hypot(x - first.x, y - first.y) < 1 ? 'Something is in the way of the arrival' : null)
});
const moved = dodged.spawned.find(e => e.type === first.type && Math.abs(Math.hypot(e.x - first.x, e.y - first.y) - 500) < 1);
assert(moved, 'the unit whose slot is blocked arrives on the ring 500 round it');
assert.equal(dodged.spawned.length, group.length, 'and the rest of the group still arrives');

// A ship pushed off its slot is no longer kept clear of the rest of its call-in by the formation. Here the first of two
// destroyers finds its slot taken and can only come down on the ring point nearest the second's slot, 490 from it: the
// second, still to come, then finds its own slot too close and searches round it.
{
  const [s1, s2] = callIn([destroyer, destroyer]).spawned;
  const ring = Array.from({ length: 10 }, (_, i) => ({ x: s1.x - Math.cos(i * 0.6283185) * 500, y: s1.y - Math.sin(i * 0.6283185) * 500 }));
  const near = ring.reduce((m, q) => (Math.hypot(q.x - s2.x, q.y - s2.y) < Math.hypot(m.x - s2.x, m.y - s2.y) ? q : m));
  const pushed = callIn([destroyer, destroyer], {
    blocked: (x, y) =>
      Math.hypot(x - s1.x, y - s1.y) < 600 && Math.hypot(x - near.x, y - near.y) > 1 ? 'Something is in the way of the arrival' : null
  }).spawned;
  assert.equal(pushed.length, 2, 'both arrive');
  assert(Math.hypot(pushed[0].x - near.x, pushed[0].y - near.y) < 1, 'the first is pushed off its slot to the one free ring point');
  const apart = Math.hypot(pushed[0].x - pushed[1].x, pushed[0].y - pushed[1].y);
  assert(apart >= 2 * 480, `and the second does not come down on it (${apart.toFixed(0)} apart)`);
}

// Two call-ins of one ship each at one point, the second while the first is still coming out of hyperspace (the
// computer player's plans each bring their own ship in): the second does not come down on the first.
{
  const world = battle();
  const [a] = callIn([destroyer], { world }).spawned,
    [b] = callIn([destroyer], { world }).spawned;
  assert.deepEqual([a.x, a.y], [1000, -500], 'the first ship lands on the call-in point');
  const apart = Math.hypot(a.x - b.x, a.y - b.y);
  assert(apart >= 2 * 480, `the second lands clear of the first, not on it (${apart.toFixed(0)} apart)`);
  const [c] = callIn([corvette], { world }).spawned;
  assert(Math.min(...[a, b].map(s => Math.hypot(s.x - c.x, s.y - c.y))) >= 480 + 60, 'and so does a third, smaller one');
  // A ship that has landed is no longer in hyperspace: the arrival test proper (cantReinforce) is what keeps others off it.
  for (const u of world.units) u.hyper = null;
  const [d] = callIn([corvette], { world }).spawned;
  assert.deepEqual([d.x, d.y], [1000, -500], 'once they have landed the point is left to the arrival test');
}

// Same call-in, same spots: the layout is part of the lockstep battle.
assert.deepEqual(
  callIn(group).spawned.map(e => [e.x, e.y]),
  spawned.map(e => [e.x, e.y]),
  'the formation comes out the same every time'
);

console.log('PASS: the computer player calls a group in to the formation of the reinforcement hand');
