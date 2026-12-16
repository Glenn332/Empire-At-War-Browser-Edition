// Orbital structures in a galactic space battle: a structure goes to a map marker that names its type
// (Marker_For_Specific_Object_Type) before the general Orbital Special Structure Position markers, which some mods
// (Awakening of the Rebellion) place behind the station.
import assert from 'node:assert/strict';
import { orbitalStructureSlots } from '../public/js/game/campaignbattle.js';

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
    const marker = pick(structure(name));
    return marker && [marker.x, marker.y];
  };
assert.deepEqual(at('E_Defense_Golan2'), [-1000, 0], 'a Golan takes the first marker that lists it');
assert.deepEqual(at('E_Defense_Golan1'), [1000, 0], 'the next Golan takes the next free one');
assert.deepEqual(at('Orbital_Shield'), [500, 500], 'other listed types keep their own markers');
assert.deepEqual(at('E_Defense_Golan1'), [0, 8000], 'with its markers taken it falls back to the general markers');
assert.deepEqual(at('Orbital_Jammer'), [2000, 8000], 'unlisted types use the general markers in map order');
assert.equal(at('Orbital_Jammer'), null, 'nothing is left once every marker is taken');
const first = orbitalStructureSlots(map)(structure('E_Defense_Golan1'));
assert.equal(first.heading, Math.PI / 2, 'the marker facing is kept');
console.log('orbital markers ok');
