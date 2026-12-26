// What the station a skirmish begins with counts for to the computer players: one made at a team's marker counts for
// nothing until it is upgraded, one that stands on the map itself counts from the start.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';

const game = process.argv[2];
if (!game) {
  for (const id of ['eaw', 'foc']) {
    const run = spawnSync(process.execPath, [fileURLToPath(import.meta.url), id], { stdio: 'inherit' });
    assert.equal(run.status, 0, `the ${id} maps`);
  }
  // the map loader and the battle thread leave it to the one rule
  for (const file of ['main.js', 'game/spacebattleworker.js']) {
    const source = readFileSync(new URL('../public/js/' + file, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /firstStation/, file);
    assert.match(source, /\.beginWith\(/, file);
  }
  console.log('skirmish station and the computer player ok');
  process.exit(0);
}

const onMap = game === 'eaw',
  archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)), [], { expansion: !onMap });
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
const nothing = new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => 0 : nothing), apply: () => undefined });
(await import('../public/js/edition.js')).useEdition(game);
const THREE = await import('../public/vendor/three/build/three.module.js');
const { db, loadGameData, skirmishStation } = await import('../public/js/gamedata.js');
await loadGameData();
const S = await import('../public/js/game/sim.js');
const { loadMap, skirmishMaps } = await import('../public/js/ted.js');
const { preloadModels } = await import('../public/js/model.js');
const { seedSim } = await import('../public/js/game/simrandom.js');
const { loadSpaceBrain, SpaceMind } = await import('../public/js/game/spacebrain.js');
const { snapshot, restore } = await import('../public/js/game/savegame.js');

const FACTIONS = ['Rebel', 'Empire'],
  owners = [...db.factions.values()].map(faction => faction.name);
const standing = map => map.objects.filter(o => o.type.tag.toLowerCase() === 'starbase' && FACTIONS.includes(owners[o.owner])),
  marked = map => map.objects.filter(o => /^TEAM_\d\d_SPACE_STATION$/i.test(o.type.name));

// every skirmish map of a game places its stations in the same one of the two ways
const maps = (await skirmishMaps()).space;
assert.ok(maps.length >= 16);
for (const name of maps) {
  const map = await loadMap(name);
  assert.equal(standing(map).length > 0, onMap, name);
  assert.equal(marked(map).length > 0, !onMap, name);
}

const MAP = '_MP_SPACE_KUAT.TED',
  map = await loadMap(MAP),
  brains = await Promise.all(FACTIONS.map(faction => loadSpaceBrain(faction)));
const names = new Set();
for (const faction of FACTIONS)
  for (let type = skirmishStation(faction); type; type = db.type(type.str('Next_Level_Base').trim())) S.modelsForType(type, null, names, new Set());
await preloadModels([...names].filter(Boolean));

function battle() {
  S.resetEntityIds();
  seedSim(3);
  const world = new S.World({ scene: new THREE.Scene(), fx: nothing, audio: nothing, map });
  world.modelOpts = { headless: true };
  world.artReady = () => true;
  world.onEvent = () => {};
  world.skirmish = true;
  world.mapObjects = new Map();
  const teams = FACTIONS.map((faction, id) => world.addTeam(new S.Team(id, faction))),
    players = teams.map((team, id) => world.addPlayer(new S.Player(id, team, { human: id === 0, credits: 0 })));
  if (onMap)
    for (const o of standing(map)) {
      const side = FACTIONS.indexOf(owners[o.owner]),
        station = world.spawn(o.type, players[side], o.pos[0], o.pos[1], 0);
      teams[side].beginWith(station);
      station.mapIndex = map.objects.indexOf(o);
      world.mapObjects.set(station.mapIndex, [station]);
    }
  else
    for (const [side, faction] of FACTIONS.entries())
      teams[side].beginWith(world.spawn(skirmishStation(faction), players[side], side * 4000, 0, 0), { fromMarker: true });
  world.time = 60;
  const mind = side => new SpaceMind(brains[side], world, players[side], { enemies: [] });
  const page = { world, map, setup: { mode: 'space', mapFile: MAP, teamFactions: FACTIONS, players: [] }, human: players[0], audio: nothing, renderer: { rig: { x: 0, y: 0, dist: 1, yaw: 0, pitch: 0 } }, ui: { groups: new Map(), selection: [] }, speed: 1 };
  return { world, teams, players, mind, page };
}
const strength = (mind, side) => mind.sum(side, null, [], 0);

const begin = onMap ? 1 : 0;
{
  const { world, teams, players, mind } = battle();
  for (const side of [0, 1]) {
    assert.equal(mind(side).level, begin, `${game}: own station at the start`);
    assert.equal(mind(side).theirLevel, begin, `${game}: the enemy's`);
    assert.equal(strength(mind(side), mind(side).friends) > 0, onMap);
    assert.equal(strength(mind(side), mind(side).foes) > 0, onMap);
  }
  world.upgradeStation(players[1]);
  assert.equal(teams[1].station.type.num('Base_Level', 0), 2);
  assert.equal(mind(1).level, 2, 'an upgraded station counts either way');
  assert.equal(mind(0).theirLevel, 2);
  assert.ok(strength(mind(1), mind(1).friends) > 0);
}
// a loaded battle goes by the same rule, and has each station once
{
  const saved = battle();
  saved.world.upgradeStation(saved.players[1]);
  const save = JSON.parse(JSON.stringify(snapshot(saved.page)));
  const { world, teams, mind, page } = battle();
  restore(page, save);
  assert.equal(world.units.filter(unit => unit.isStation && !unit.dead).length, 2);
  assert.deepEqual(teams.map(team => team.station?.type.num('Base_Level', 0)), [1, 2]);
  assert.equal(mind(0).level, begin);
  assert.equal(mind(1).level, 2);
}
// a station that is lost stays lost
{
  const lost = battle();
  lost.world.kill(lost.teams[1].station, null);
  const save = JSON.parse(JSON.stringify(snapshot(lost.page)));
  const { teams, mind, page } = battle();
  restore(page, save);
  assert.equal(teams[1].station, null);
  assert.equal(mind(1).level, 0);
  assert.equal(mind(0).theirLevel, 0);
}
console.log(game, maps.length, 'maps ok');
process.exit(0);
