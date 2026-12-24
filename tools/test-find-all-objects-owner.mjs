// Find_All_Objects_Of_Type takes a player and a filter in either order: an object type, or else categories or a
// property flag, in battles as on the galaxy map. Synthetic types, so it needs no game install.
import assert from 'node:assert/strict';
import { db, typeHasProperty } from '../public/js/gamedata.js';
import { ScriptHost } from '../public/js/game/scripts.js';

const type = (name, category, flags = '') => ({
  name,
  categories: () => new Set([category]),
  str: k => (k === 'Property_Flags' ? flags : ''),
  list: () => []
});
const corvette = type('TEST_CORVETTE', 'CORVETTE'),
  cruiser = type('TEST_CRUISER', 'CAPITAL', 'IsBig');
for (const t of [corvette, cruiser]) db.types.set(t.name, t);
assert(typeHasProperty(cruiser, 'IsBig'));

// The registered Lua global of a host whose other globals are not needed.
const global = (Host, fields) => {
  const found = new Map(),
    host = Object.assign(Object.create(Host.prototype), fields, {
      vm: { lua: {}, global: (name, fn) => found.set(name, fn), set() {} }
    });
  host.globals();
  return found.get('Find_All_Objects_Of_Type');
};

// calls: [first, second, expected], with "us" and "them" standing for the two player wrappers
const check = (find, us, them, label, calls) => {
  const value = v => (v === 'us' ? us : v === 'them' ? them : v);
  for (const [a, b, expected] of calls)
    assert.deepEqual(
      find(value(a), value(b))
        .map(o => o.name)
        .sort(),
      [...expected].sort(),
      `${label} (${a}, ${b})`
    );
};
const all = ['their corvette', 'their cruiser', 'our corvette', 'our cruiser'];
const calls = [
  ['TEST_CORVETTE', undefined, ['their corvette', 'our corvette']],
  ['TEST_CORVETTE', 'us', ['our corvette']],
  ['us', 'TEST_CORVETTE', ['our corvette']],
  ['us', undefined, ['our corvette', 'our cruiser']],
  ['us', 'Capital', ['our cruiser']],
  ['Capital', 'us', ['our cruiser']],
  ['Corvette | Capital', 'them', ['their corvette', 'their cruiser']],
  ['them', 'Corvette | Capital', ['their corvette', 'their cruiser']],
  ['IsBig', 'us', ['our cruiser']],
  ['IsBig', undefined, ['their cruiser', 'our cruiser']],
  ['Corvette | Capital', undefined, all],
  [undefined, undefined, []],
  // Find_Object_Type gives nil for a type the game does not have
  [undefined, 'us', []]
];
const entities = players =>
  all.map((name, i) => ({
    name,
    id: i,
    type: name.endsWith('cruiser') ? cruiser : corvette,
    player: name.startsWith('our') ? players[0] : players[1],
    owner: name.startsWith('our') ? 'Empire' : 'Rebel'
  }));

{
  const players = [{ factionName: 'Empire' }, { factionName: 'Rebel' }],
    list = entities(players),
    find = global(ScriptHost, {
      game: {},
      world: { players, selectables: () => list },
      land: true,
      wrap: e => e,
      present: p => p
    });
  check(find, { __player: players[0] }, { __player: players[1] }, 'battle', calls);
}

console.log('ok');
