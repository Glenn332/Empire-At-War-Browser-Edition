// What a faction can field in a game a script has no list for (Fleet.Get_Roster): all its stations build, by kind and
// price, its highest station, and its squadrons where the stations build none.
import assert from 'node:assert/strict';
import { db } from '../public/js/gamedata.js';
import { rosterOf } from '../public/js/game/fleetroster.js';

const FIGHTER = new Set(['FIGHTER_LOCOMOTOR']),
  SHIP = new Set(['STARSHIP_LOCOMOTOR']);
const makeType = (name, { tag = 'SpaceUnit', categories = [], behaviors = new Set(), lists = {}, numbers = {}, texts = {}, flags = [] } = {}) => ({
  name, tag, has: key => key in lists || key in numbers || key in texts, list: key => lists[key] || [], num: (key, usual) => numbers[key] ?? usual, str: key => texts[key] || '', bool: key => flags.includes(key),
  sub: () => [], behaviors: () => behaviors, categories: () => new Set(categories)
});
const squadron = (name, craft, cost, affiliation) => makeType(name, { tag: 'Squadron', lists: { Squadron_Units: [craft, craft], Affiliation: [affiliation] }, numbers: { Build_Cost_Credits: cost }, texts: { Text_ID: name.toUpperCase() } });
const station = (name, level, builds) => makeType(name, { tag: 'StarBase', lists: { Affiliation: ['North'], ...Object.fromEntries(['Tactical_Buildable_Objects_Multiplayer', 'Tactical_Buildable_Objects_Campaign'].map(key => [key, builds])) }, numbers: { Base_Level: level }, texts: { Space_Model_Name: 'BASE.ALO' } });
const types = [
  makeType('Dart', { categories: ['FIGHTER'], behaviors: FIGHTER }),
  makeType('Hammer', { categories: ['BOMBER'], behaviors: FIGHTER }),
  squadron('Dart_Squadron', 'Dart', 300, 'North'),
  squadron('Dart_Squadron_Elite', 'Dart', 900, 'North'),
  squadron('Hammer_Squadron', 'Hammer', 200, 'North'),
  squadron('Southern_Darts', 'Dart', 100, 'South'),
  makeType('Cutter', { categories: ['CORVETTE'], behaviors: SHIP, numbers: { Build_Cost_Credits: 700 } }),
  makeType('Flagship', { categories: ['CAPITAL'], behaviors: SHIP, numbers: { Build_Cost_Credits: 9000 } }),
  makeType('Admiral', { categories: ['CAPITAL', 'SPACEHERO'], behaviors: SHIP, numbers: { Build_Cost_Credits: 10 } }),
  station('North_Base_1', 1, ['North', 'Dart_Squadron', 'Cutter']),
  station('North_Base_2', 2, ['South', 'Southern_Darts', 'North', 'Dart_Squadron_Elite', 'Hammer_Squadron', 'Flagship', 'Admiral'])
];
db.types = new Map(types.map(type => [type.name.toUpperCase(), type]));
db.type = name => db.types.get(String(name).toUpperCase());
db.faction = name => ['NORTH', 'SOUTH'].includes(String(name).toUpperCase()) || null;
db.t = id => (id === 'NORTH' ? 'The North' : '');

const playerOf = name => ({ factionName: name, faction: makeType(name, { texts: { Text_ID: name.toUpperCase() } }) });
const north = rosterOf(playerOf('North'));
assert.equal(north.Faction, 'The North');
assert.deepEqual(north.Builds.map(({ Type, Kind, Cost }) => [Type, Kind, Cost]), [
  ['Hammer_Squadron', 'Bomber', 200], ['Dart_Squadron', 'Fighter', 300], ['Cutter', 'Corvette', 700], ['Flagship', 'Capital', 9000], ['North_Base_2', 'Station', 0]
]);
assert.equal(north.Builds[0].Name, 'Hammer Squadron');

// stations that build no craft: every squadron of the faction counts
db.type('North_Base_1').list = key => (/Buildable/.test(key) ? ['North', 'Cutter'] : ['North']);
db.type('North_Base_2').list = key => (/Buildable/.test(key) ? ['North', 'Flagship'] : ['North']);
assert.deepEqual(rosterOf(playerOf('North')).Builds.map(({ Type }) => Type), ['Cutter', 'Flagship', 'Hammer_Squadron', 'Dart_Squadron', 'North_Base_2']);
console.log('fleet roster ok');
