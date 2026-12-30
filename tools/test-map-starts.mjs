// How a space skirmish starts on a map: at the team markers, or with what the map gives each faction. In Forces of
// Corruption the map's own setting decides, and a map without the setting goes by owner. A side with several star
// bases is beaten when the last one is gone, also after loading a save.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';

const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)), [], { expansion: true });
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find?q=')) {
    const pattern = new RegExp(decodeURIComponent(path.slice(11).split('&')[0]), 'i');
    return new Response(JSON.stringify([...archive.index.keys()].filter(name => pattern.test(name))));
  }
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0])),
    data = key && archive.read(key);
  return new Response(data ? new Uint8Array(data) : null, { status: data ? 200 : 404 });
};
const { useEdition } = await import('../public/js/edition.js');
useEdition('foc');
const { db, loadGameData, skirmishStation } = await import('../public/js/gamedata.js');
await loadGameData();
const { parseTED, loadMap, skirmishMaps } = await import('../public/js/ted.js');
const { startsByOwner, playersForOwner } = await import('../public/js/game/mapowners.js');

// the setting in the map file: on, off, missing
const mapFile = (...fields) => {
  const body = fields.flatMap(([id, ...bytes]) => [id, bytes.length, ...bytes]);
  return new Uint8Array([0, 0, 0, 0, body.length, 0, 0, 0, ...body]).buffer;
};
const kind = [1, 2, 0, 0, 0],
  on = parseTED(mapFile(kind, [0x12, 1])),
  off = parseTED(mapFile(kind, [0x12, 0])),
  missing = parseTED(mapFile(kind));
assert.deepEqual([on.teamStarts, off.teamStarts, missing.teamStarts], [true, false, false]);
const skirmish = { mode: 'space' },
  generated = { dynamic: true, objects: [] };
assert.deepEqual(
  [on, off, missing, generated].map(map => startsByOwner(map, skirmish)),
  [false, true, true, false]
);
for (const other of ['attract', 'campaign', 'linkedTactical', 'instant']) assert.equal(startsByOwner(off, { [other]: {} }), false, other);
useEdition('eaw');
assert.deepEqual(
  [on, off, missing, generated].map(map => startsByOwner(map, skirmish)),
  [true, true, true, true]
);
useEdition('foc');
const maps = (await skirmishMaps()).space;
assert.ok(maps.length >= 24);
for (const name of maps) assert.equal(startsByOwner(await loadMap(name), skirmish), false, name);

// who gets what the map gives a faction
const things = (...yes) => ({ bool: name => yes.includes(name) }),
  faction = (name, playable, ...yes) => ({ name, str: () => (playable ? 'Yes' : 'No'), ...things(...yes) }),
  joins = 'Create_Player_In_Multiplayer_Games';
const players = ['REBEL', 'Empire', 'Empire'].map((factionName, id) => ({ id, factionName })),
  station = things(),
  moon = things('Is_Decoration'),
  litter = things('Is_Decoration', 'Is_Discardable');
assert.deepEqual(playersForOwner(faction('Rebel', true), station, players), [players[0]]);
assert.equal(playersForOwner(faction('Empire', true), station, players)[0], players[1], 'the first of two allies');
assert.equal(playersForOwner(faction('Underworld', true), station, players), null, 'an unused side');
assert.equal(playersForOwner(faction('Imperial', false), station, players), null, 'a faction no player can have');
assert.deepEqual(playersForOwner(faction('Underworld', true), moon, players), []);
assert.equal(playersForOwner(faction('Underworld', true), litter, players), null);
assert.deepEqual(playersForOwner(faction('Neutral', false, 'Is_Neutral', joins), station, players), []);
assert.deepEqual(playersForOwner(faction('Pirates', false, joins), station, players), [], 'raiders join by themselves');

// a side with two star bases
const THREE = await import('../public/vendor/three/build/three.module.js');
const S = await import('../public/js/game/sim.js');
const { preloadModels } = await import('../public/js/model.js');
const { seedSim } = await import('../public/js/game/simrandom.js');
const { snapshot, restore } = await import('../public/js/game/savegame.js');
const nothing = new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => 0 : nothing), apply: () => undefined });
const FACTIONS = ['Rebel', 'Empire'],
  map = await loadMap('_MP_SPACE_KUAT.TED'),
  names = new Set();
for (const side of FACTIONS) S.modelsForType(skirmishStation(side), null, names, new Set());
await preloadModels([...names].filter(Boolean));

function battle() {
  S.resetEntityIds();
  seedSim(3);
  const world = new S.World({ scene: new THREE.Scene(), fx: nothing, audio: nothing, map });
  world.modelOpts = { headless: true };
  world.artReady = () => true;
  world.skirmish = true;
  world.mapObjects = new Map();
  const events = [];
  world.onEvent = event => events.push(event);
  const teams = FACTIONS.map((side, id) => world.addTeam(new S.Team(id, side))),
    owners = teams.map((team, id) => world.addPlayer(new S.Player(id, team, { human: id === 0, credits: 0 })));
  const bases = [0, 1, 1].map((side, index) => {
    const base = world.spawn(skirmishStation(FACTIONS[side]), owners[side], index * 4000, 0, 0);
    base.mapIndex = index;
    world.mapObjects.set(index, [base]);
    return base;
  });
  const page = {
    world,
    map,
    setup: { ...skirmish, mapFile: map.file, teamFactions: FACTIONS, players: [] },
    human: owners[0],
    audio: nothing,
    renderer: { rig: { x: 0, y: 0, dist: 1, yaw: 0, pitch: 0 } },
    ui: { groups: new Map(), selection: [] },
    speed: 1
  };
  return { world, teams, bases, events, page };
}
const over = events => events.includes('gameover');
{
  const { world, teams, bases, events } = battle();
  assert.equal(teams[1].station, bases[1]);
  world.kill(bases[1], null);
  assert.equal(teams[1].station, bases[2], 'the other base takes over');
  assert.equal(over(events), false);
  world.kill(bases[2], null);
  assert.ok(over(events));
  assert.equal(world.winner, teams[0]);
}
{
  const saved = battle();
  saved.world.kill(saved.bases[1], null);
  const { world, teams, bases, events, page } = battle();
  restore(page, JSON.parse(JSON.stringify(snapshot(saved.page))));
  assert.equal(teams[1].station, bases[2]);
  world.kill(bases[2], null);
  assert.ok(over(events), 'a loaded battle ends with the last base');
}
console.log('map starts ok');
process.exit(0);
