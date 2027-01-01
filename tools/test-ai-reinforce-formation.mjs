// The computer player's space call-ins (World.reinforceStep) bring a group down in the fleet formation a side's ships
// take at the start of a campaign space battle (fleetlayout.js arrange), each unit in its own slot. One after another
// on the call-in point itself, every ship landed on the one before it, because a ship still coming out of hyperspace
// does not block the arrival test.
import assert from 'node:assert/strict';
const { World } = await import('../public/js/game/sim.js');
const { arrange } = await import('../public/js/game/fleetlayout.js');
const { db } = await import('../public/js/gamedata.js');

// A ship type as the sim reads it: its Ship_Class, its CategoryMask, one weapon, and its footprint (the circle round
// its origin holding the model) given outright. It has no model, so the formation gives it the cell it gives any ship
// without one. The formation reads a ship's role from its categories and takes a ship with no weapon for a transport.
db.types.set('TEST_GUN', { name: 'Test_Gun' });
const ship = (name, cls, footprint, categories) => ({
  name,
  _footprint: footprint,
  has: k => k === 'Ship_Class',
  num: (k, d) => d,
  str: k => (k === 'Ship_Class' ? cls : ''),
  bool: () => false,
  list: k => (k === 'Projectile_Types' ? ['Test_Gun'] : []),
  tuples: () => [],
  ownCategories: () => new Set(categories)
});
const destroyer = ship('Destroyer', 'Capital', 480, ['CAPITAL', 'ANTIFRIGATE']),
  corvette = ship('Corvette', 'Corvette', 60, ['CORVETTE', 'ANTIFIGHTER', 'ANTIBOMBER']),
  frigate = ship('Frigate', 'Frigate', 120, ['FRIGATE', 'ANTICORVETTE']);

// A battle as reinforceStep sees it. Every ship it brings in is still in hyperspace, on its way to where it was put
// (hyper.tx, hyper.ty), as a ship is for the five seconds after a call-in.
function battle({ blocked = () => null, heading = 0 } = {}) {
  const units = [];
  return {
    units,
    min: { x: -20000, y: -20000 },
    max: { x: 20000, y: 20000 },
    popRoom: () => 999,
    reinforcementFits: () => true,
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

const group = [destroyer, corvette, destroyer, frigate, corvette, frigate];
const { spawned, pool, p } = callIn(group);
assert.equal(spawned.length, group.length, 'every unit of the call-in arrives');
assert.equal(pool.length, 0, 'and leaves the pool');
assert.equal(p.reinforcements.length + p.aiPool.length, 0, 'and the player keeps none of them waiting');
const spots = spawned.map(e => `${e.x.toFixed(1)},${e.y.toFixed(1)}`);
assert.equal(new Set(spots).size, spawned.length, `no two units share a spot: ${spots.join(' ')}`);

// The spots are the fleet formation's, round the call-in point and facing the arrival heading. The pool is called in
// from its end, so the last unit of the group arrives first.
for (const heading of [0, Math.PI / 2, 2]) {
  const at = { x: 1000, y: -500 },
    entries = group.map(type => ({ type }));
  const want = arrange(entries, at, heading).sort((a, b) => entries.indexOf(b.u) - entries.indexOf(a.u));
  const got = callIn(group, { heading }).spawned;
  assert.deepEqual(
    got.map(e => [e.type.name, Math.round(e.x), Math.round(e.y)]),
    want.map(w => [w.u.type.name, Math.round(w.x), Math.round(w.y)]),
    `each unit lands on its spot of the fleet formation (heading ${heading})`
  );
}

// The capital ships stand in the middle, on the call-in point, with the frigates and the corvettes, escorts built
// against fighters and bombers, at their sides: level with them along the heading, none ahead or behind.
const turned = callIn(group, { heading: Math.PI / 2 }).spawned,
  mean = list => list.reduce((s, e) => s + e.y, 0) / list.length;
const capitals = turned.filter(e => e.type === destroyer),
  others = turned.filter(e => e.type !== destroyer);
assert(Math.abs(capitals.reduce((s, e) => s + e.x, 0) / 2 - 1000) < 1 && Math.abs(mean(capitals) + 500) < 1, 'capitals in the middle');
assert(
  others.every(e => Math.abs(e.y - mean(capitals)) < 1 && Math.abs(e.x - 1000) > Math.min(...capitals.map(c => Math.abs(c.x - 1000)))),
  'the frigates and corvettes stand level with them, out to their sides'
);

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
// destroyers finds its slot and the ring round it taken but for the ring point nearest the second's slot, well inside
// its footprint: the second, still to come, then finds its own slot too close and searches round it.
{
  const [s1, s2] = callIn([destroyer, destroyer]).spawned;
  const ring = Array.from({ length: 10 }, (_, i) => ({ x: s1.x - Math.cos(i * 0.6283185) * 500, y: s1.y - Math.sin(i * 0.6283185) * 500 }));
  const near = ring.reduce((m, q) => (Math.hypot(q.x - s2.x, q.y - s2.y) < Math.hypot(m.x - s2.x, m.y - s2.y) ? q : m));
  const pushed = callIn([destroyer, destroyer], {
    blocked: (x, y) => {
      const d = Math.hypot(x - s1.x, y - s1.y);
      return (d < 1 || Math.abs(d - 500) < 1) && Math.hypot(x - near.x, y - near.y) > 1 ? 'Something is in the way of the arrival' : null;
    }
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

console.log('PASS: the computer player calls a group in to the fleet formation');
