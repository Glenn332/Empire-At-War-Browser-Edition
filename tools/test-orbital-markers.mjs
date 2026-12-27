// Orbital structures in a galactic space battle: a structure goes to a map marker that names its type
// (Marker_For_Specific_Object_Type) before the general Orbital Special Structure Position markers, which some mods
// (Awakening of the Rebellion) place behind the station.
import assert from 'node:assert/strict';
import { db } from '../public/js/gamedata.js';
import { battleResult, orbitalStructureSlots, orbitalStructurePlan, orbitalBattleTypes } from '../public/js/game/campaignbattle.js';

const markerType = (name, forTypes = []) => ({ name, list: tag => (tag === 'Marker_For_Specific_Object_Type' ? forTypes : []) });
const structure = name => ({ name, list: () => [] });
const placed = (type, x, y) => ({ type, pos: [x, y, 0], rot: [0, 0, 90] });

const orbitalPosition = markerType('Orbital Special Structure Position'),
  defensivePosition = markerType('Defensive Orbital Structure Position', ['E_Defense_Golan1', 'E_Defense_Golan2']),
  shieldPosition = markerType('Orbital Shield Position', ['Orbital_Shield']);
const map = {
  objects: [
    placed(orbitalPosition, 0, 8000),
    placed(markerType('Space Station Position'), 0, 4000),
    placed(shieldPosition, 500, 500),
    placed(defensivePosition, -1000, 0),
    placed(orbitalPosition, 2000, 8000),
    placed(defensivePosition, 1000, 0)
  ]
};

const pick = orbitalStructureSlots(map),
  at = name => {
    const marker = pick.first(structure(name));
    return marker && [marker.x, marker.y];
  };
assert.deepEqual(at('E_Defense_Golan2'), [-1000, 0], 'a Golan takes the first marker that lists it');
assert.deepEqual(at('E_Defense_Golan1'), [1000, 0], 'the next Golan takes the next free one');
assert.deepEqual(at('Orbital_Shield'), [500, 500], 'other listed types keep their own markers');
assert.deepEqual(at('E_Defense_Golan1'), [0, 8000], 'with its markers taken it falls back to the general markers');
assert.deepEqual(at('Orbital_Jammer'), [2000, 8000], 'unlisted types use the general markers in map order');
assert.equal(at('Orbital_Jammer'), null, 'nothing is left once every marker is taken');
const first = orbitalStructureSlots(map).first(structure('E_Defense_Golan1'));
assert.equal(first.heading, Math.PI / 2, 'the marker facing is kept');

// A stand-in puts another type at every marker listing it, and a structure brings its additional structure along
// (the Golan stations and the uplink command of the Remake mod).
{
  const orbitalType = (name, tags = {}) => ({
    name,
    str: tag => tags[tag] || '',
    list: tag => (tags[tag] ? [tags[tag]] : []),
    behaviors: () => new Set(['DUMMY_ORBITAL_STRUCTURE'])
  });
  const types = [
    orbitalType('Golan', { Place_Other_Type_At_Every_Specific_Marker_Position: 'Golan_Orbital' }),
    orbitalType('Golan_Orbital'),
    orbitalType('Uplink', { Tactical_Additional_Structure_Type: 'Cannons' }),
    orbitalType('Cannons')
  ];
  const { type: lookup, constants } = db;
  db.constants = { num: (_, fallback) => fallback };
  db.type = name => types.find(type => type.name === name) || null;
  const [golan, , uplink, cannons] = types,
    golanMarker = markerType('Golan Marker', ['Golan_Orbital']),
    summary = (objects, structures) =>
      orbitalStructurePlan({ objects }, structures).map(({ type, index, marker }) => [type.name, index, marker.x]);
  const spots = [
    placed(orbitalPosition, 1, 0),
    placed(golanMarker, 2, 0),
    placed(golanMarker, 3, 0),
    placed(markerType('Cannon Marker', ['Cannons']), 4, 0)
  ];
  assert.deepEqual(summary(spots, [uplink, golan]), [
    ['Golan_Orbital', 1, 2],
    ['Golan_Orbital', 1, 3],
    ['Uplink', 0, 1],
    ['Cannons', -1, 4]
  ]);
  assert.deepEqual(summary([spots[0]], [golan]), [], 'without a marker for the other type the stand-in is not built either');
  assert.deepEqual(
    summary(spots, [uplink, cannons]).map(([name]) => name),
    ['Uplink', 'Cannons'],
    'an additional structure the planet already has comes once'
  );
  assert.deepEqual(
    orbitalBattleTypes([golan, uplink]).map(type => type.name),
    ['Golan_Orbital', 'Uplink', 'Cannons']
  );

  // The planet keeps its stand-in as long as one of the placed structures is left on its side.
  const defenders = { players: [] },
    attackers = { players: [] },
    copy = (dead, team = defenders) => ({ type: types[1], dead, player: { team } }),
    survivors = units =>
      battleResult(
        { teams: [attackers, defenders], units },
        { absent: [], entity: new Map(), waiting: [], orbital: new Map([['o:0', units[0]]]) },
        { attacker: { team: 0, units: [] }, defender: { team: 1, units: [], orbital: [{ gid: 'o:0', type: 'Golan' }] } },
        0
      ).alive;
  assert.deepEqual(survivors([copy(true), copy(false)]), ['o:0'], 'a second copy keeps the stand-in');
  assert.deepEqual(survivors([copy(true), copy(true)]), [], 'with every copy destroyed the stand-in is lost');
  assert.deepEqual(survivors([copy(true), copy(false, attackers)]), [], 'a copy on the other side does not keep it');
  Object.assign(db, { type: lookup, constants });
}
console.log('orbital markers ok');
