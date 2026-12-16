import assert from 'node:assert/strict';
import { GalacticFreeStore } from '../public/js/game/galacticfreestore.js';
import { GalacticPlanning } from '../public/js/game/galacticplanning.js';

const owner = 'Empire';
const planets = [0, 1].map(index => ({ index, garrison: [], groundStructures: [], orbitalStructures: [] }));
const ship = { type: {} };
const companion = { type: {} };
const transport = { type: {}, carries: {} };
const original = { owner, planet: 0, units: [ship, companion] };
const other = { owner, planet: 0, units: [transport] };
const galaxy = { time: 1, planets, fleets: [original, other] };
const computer = { game: { galaxy, story: {} } };
const plans = new GalacticPlanning(computer);
computer.plans = plans;
const store = new GalacticFreeStore(computer, { player: { faction: owner } }, 'test');
store.entries.add(ship);
plans.network.matrix = () => ({ row: () => ({ cost: [0, 0xffffffff] }) });

// A failed first hop still split the ship off. No other unit should need a new location.
const previous = plans.ownedLocations(owner);
assert.equal(store.moveObject({ __object: ship }, { __planet: planets[1] }), true);
assert.equal(store.statuses[0].done, true);
const split = galaxy.fleets.at(-1);
assert.notEqual(split, original);
assert.equal(store.where(ship).fleet, split);
assert.equal(store.where(companion), previous[1]);
assert.equal(store.where(transport).type, transport.carries);
assert.deepEqual(plans.ownedLocations(owner).map(location => location.record), [companion, transport, ship]);

// A departure changes the planet without moving the fleet to the end of the list.
original.planet = -1;
plans.indexFleet(original);
assert.equal(store.where(companion).planet, null);
const incremental = plans.ownedLocations(owner);
galaxy.time++;
assert.deepEqual(incremental, plans.ownedLocations(owner));
assert.deepEqual(incremental.map(location => location.record), [companion, transport, ship]);
