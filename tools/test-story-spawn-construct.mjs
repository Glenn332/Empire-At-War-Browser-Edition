// STORY_CONSTRUCT hears everything placed at a planet, also what a script spawns or a story reward gives: mods build an
// upgrade item whose script swaps in the real structure, and their missions wait for that structure.
// And an empty tag in an object type sets nothing: the earlier or inherited value stays.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';

const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)), []);
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find?q=')) {
    const pattern = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return new Response(JSON.stringify([...archive.index.keys()].filter(name => pattern.test(name))));
  }
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0])),
    data = key && archive.read(key);
  return new Response(data ? new Uint8Array(data) : null, { status: data ? 200 : 404 });
};
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { GalacticStoryHost } = await import('../public/js/game/galacticstory.js');
const { forceKind } = await import('../public/js/game/galaxy.js');

assert.equal(db.type('Han_Solo').str('Icon_Name').toLowerCase(), 'i_button_han_solo.tga', 'an empty Icon_Name keeps the inherited icon');
assert.ok(db.type('Calamari_Cruiser').str('Death_Clone'), 'an empty Death_Clone keeps the earlier one');

const planetType = [...db.types.values()].find(type => type.tag.toLowerCase() === 'planet' && type.bool('Planet_Surface_Accessible', true));
const structure = [...db.types.values()].find(type => forceKind(type) === 'ground structure' && type.list('Affiliation').includes('Empire'));
const station = [...db.types.values()].find(type => forceKind(type) === 'station' && type.list('Affiliation').includes('Empire'));

function makeHost(params) {
  const planet = {
    index: 0,
    name: planetType.name,
    type: planetType,
    owner: 'Empire',
    pos: [0, 0, 0],
    groundStructures: [],
    orbitalStructures: [],
    garrison: []
  };
  const event = { name: 'built', type: 'STORY_CONSTRUCT', params, active: true, plot: { owner: 'Empire' } };
  const fired = [];
  const host = Object.assign(Object.create(GalacticStoryHost.prototype), {
    game: { me: 'Empire', galaxy: { planets: [planet], fleets: [], players: [] } },
    eventTypes: new Map([['STORY_CONSTRUCT', [event]]]),
    reasonCache: new Map(),
    errors: new Map(),
    fire: firedEvent => fired.push(firedEvent.name),
    object: record => ({ __object: record })
  });
  const spawn = (type, owner = 'Empire') => host.spawn({ __type: type }, { __planet: planet }, { __faction: owner });
  return { host, planet, fired, spawn };
}

{
  const { fired, spawn, planet } = makeHost([structure.name, '1']);
  assert.ok(spawn(structure), 'the script gets the structure');
  assert.equal(planet.groundStructures.length, 1);
  assert.deepEqual(fired, ['built'], 'a structure placed by a script counts as constructed');
}
{
  const { fired, spawn } = makeHost([structure.name, '2']);
  spawn(structure);
  assert.deepEqual(fired, [], 'the count asked for is not reached yet');
  spawn(structure);
  assert.deepEqual(fired, ['built']);
}
{
  const { fired, spawn } = makeHost([structure.name, '1']);
  spawn(structure, 'Rebel');
  assert.deepEqual(fired, [], 'what another side places does not count');
}
{
  const { fired, spawn } = makeHost([station.name, '1']);
  spawn(station);
  assert.deepEqual(fired, ['built'], 'a space station placed by a script counts');
}
{
  const { host, fired } = makeHost([structure.name, '2']);
  assert.equal(host.spawnReward([structure.name, planetType.name, '2'], 'Empire'), true);
  assert.deepEqual(fired, ['built'], 'each unit a story reward gives counts');
}
console.log('ok');
