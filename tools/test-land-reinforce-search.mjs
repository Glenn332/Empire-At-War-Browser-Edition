// A script's Reinforce_Unit looks for a landing spot around the place it names. While the side's population is full
// no spot can do, so the army is counted once and not again at each of the 305 spots.
import assert from 'node:assert/strict';

const { db } = await import('../public/js/gamedata.js');
const { LandWorld } = await import('../public/js/game/land.js');
const { LandScripts } = await import('../public/js/game/landscripts.js');

const type = { name: 'Reinforce_Search_Company' };
db.types.set(type.name.toUpperCase(), type);

function setup({ used, cap = 10, open = () => true }) {
  const seen = { counts: 0, spots: 0, drops: [] };
  const world = Object.assign(Object.create(LandWorld.prototype), {
    points: [{ reinforce: true, side: 0, x: 0, y: 0, enable: 300 }],
    units: [],
    ally: (a, b) => a === b,
    popUsed: () => (seen.counts++, used),
    popOf: () => 2,
    popCap: () => cap,
    isOpen: (x, y) => (seen.spots++, open(x, y)),
    nearestOpen: (x, y) => ({ x, y }),
    reinforce: async (side, name, x, y) => void seen.drops.push({ side, name, x, y })
  });
  const scripts = Object.assign(Object.create(LandScripts.prototype), { game: { world }, host: { plans: { block: () => 'blocked' } } });
  return { seen, world, ask: (at, obeyZones) => scripts.reinforceAt(type, { id: 0 }, at, obeyZones) };
}

{
  const { seen, world, ask } = setup({ used: 10 });
  assert.equal(ask({ x: 0, y: 0 }, true), null, 'a full side gets no reinforcements');
  assert.equal(seen.counts, 1, 'the population is counted once');
  assert.equal(seen.spots, 0, 'and no spot is searched');
  assert.match(world.cantReinforce(0, type.name, 0, 0), /Population limit/);
  assert.equal(ask({ x: 0, y: 0 }, false), 'blocked', 'a script that ignores the zones still lands its unit');
}
{
  const { seen, world, ask } = setup({ used: 8 });
  assert.equal(ask({ x: 400, y: 0 }, true), 'blocked', 'with room the search goes on to a spot that will do');
  assert(seen.spots > 1, 'open spots out of reach of the held point are passed over');
  assert.equal(seen.counts, 1, 'without counting the population again for each');
  assert.equal(seen.drops.length, 1);
  const { x, y } = seen.drops[0];
  assert(Math.hypot(x, y) <= 300, 'near the held point');
  assert.equal(world.cantReinforce(0, type.name, x, y), null);
  assert.match(world.cantReinforce(0, type.name, 900, 0), /Not near a reinforcement point/);
  assert.match(world.cantReinforce(0, type.name, x, y, 1), /Population limit/, 'units already on order count too');
  assert.equal(world.cantReinforce(0, 'No_Such_Company', x, y), 'Unknown unit');
}
console.log('ok');
