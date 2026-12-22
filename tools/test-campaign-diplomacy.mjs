import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';

const mod = process.env.SWR_TEST_MOD;
if (!mod) process.exit(0);
const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)), [mod]);
if (![...archive.index.keys()].some(name => name.endsWith('\\MPGC_DIPLOMACY.LUA'))) process.exit(0);
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find?q=')) {
    const pattern = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return Response.json([...archive.index.keys()].filter(name => pattern.test(name)));
  }
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '')));
  return key ? new Response(new Uint8Array(archive.read(key))) : new Response(null, { status: 404 });
};

const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { loadCampaignData, startingGalaxy } = await import('../public/js/game/galaxy.js');
const { GalacticStoryHost } = await import('../public/js/game/galacticstory.js');
const { availableUnits, queueUnit, stepProduction, productionKind } = await import('../public/js/game/galacticproduction.js');
const data = await loadCampaignData();
const campaign = data.campaigns.get('MULTIPLAYER_SANDBOX_SOAFE_MEDIUM_GC80_D');
const galaxy = startingGalaxy(data, campaign);
const game = { galaxy, me: 'Empire', setup: {} };
const host = await GalacticStoryHost.create(game);
async function advance(story) {
  await story.fetchSources();
  for (let i = 0; i < 35; i++) story.update(0.2);
  assert.deepEqual([...story.errors], []);
}
await advance(host);
assert.equal(host.values.get('MPGC_ALLY_READY'), 1);
const heartbeat = host.values.get('MPGC_ALLY_BEAT');
assert(heartbeat > 0);
const planet = galaxy.planets.find(planet => planet.owner === game.me && planet.station);
const ally = db.type('ALLY_EMPIRE_REBEL');
const war = db.type('WAR_EMPIRE_REBEL');
const visible = type => availableUnits(galaxy, planet.index, game.me, productionKind(type)).includes(type);
for (const [action, other, relation] of [[ally, war, 0], [war, ally, 1]]) {
  assert(visible(action) && !visible(other));
  assert.equal(queueUnit(galaxy, planet.index, game.me, action), null);
  stepProduction(galaxy, 5);
  await advance(host);
  assert.equal(galaxy.diplomacy['EMPIRE|REBEL'], relation);
  assert.equal(galaxy.diplomacy['REBEL|EMPIRE'], relation);
  assert(visible(other) && !visible(action));
  assert(!host.objectScriptHolders().some(([record]) => record.type === action));
}
galaxy.storyLuaSaved = galaxy.storyLuaSnapshot();
const stations = galaxy.storyLuaSaved.objectScripts.filter(entry => entry.at.l === 's');
assert(stations.length > 1);
const restored = await GalacticStoryHost.create({ ...game, setup: { restore: {} } });
await advance(restored);
for (const station of stations) {
  const record = restored.stationRecord(galaxy.planets[station.at.p]);
  assert.equal(restored.objectScripts.get(record)?.oid, station.oid);
}
assert(restored.values.get('MPGC_ALLY_BEAT') > heartbeat);

const { ScriptHost } = await import('../public/js/game/scripts.js');
const { World, Player, Team } = await import('../public/js/game/sim.js');
const { Scene } = await import('../public/vendor/three/build/three.module.js');
const { loadMap } = await import('../public/js/ted.js');
const mapName = [...archive.index.keys()].find(name => /_SPACE_PLANET_.*KUAT.*\.TED$/.test(name));
const map = await loadMap(mapName.split('\\').pop());
const world = new World({ scene: new Scene(), fx: {}, audio: {}, map });
world.modelOpts = { headless: true };
world.artReady = () => true;
world.onEvent = () => {};
world.fog = true;
const team = world.addTeam(new Team(0, 'Empire'));
const fighter = world.addPlayer(new Player(0, team, {}));
const spectator = world.addPlayer(new Player(1, team, { faction: 'Rebel' }));
const scripts = await ScriptHost.create({ world, map, setup: { campaign: {} }, ais: [], human: spectator });
world.spawn(db.type('Star_Destroyer_E3'), fighter, 0, 0);
await scripts.warm();
for (let i = 0; i < 100; i++) {
  world.time += 0.1;
  scripts.update(0.1);
}
assert.deepEqual([...scripts.errors], []);
assert.deepEqual(world.reveals.map(reveal => reveal.playerOnly), [spectator.id]);
const hidden = { seenBy: 0 };
assert.equal(world.canSee(spectator, hidden), true);
assert.equal(world.canSee(fighter, hidden), false);
console.log('Campaign alliance and war production, station script restore and spectator fog passed');

const { LandScripts } = await import('../public/js/game/landscripts.js');
const { LandWorld, LandSquad } = await import('../public/js/game/land.js');
const factions = ['Empire', 'Rebel', 'Neutral'];
const sidePlayers = factions.map((factionName, id) => ({ factionName, id, team, faction: db.faction(factionName) }));
const land = Object.assign(Object.create(LandWorld.prototype), {
  time: 0, sidePlayers, squads: [], units: [], points: [], reveals: [], wild: 2,
  team: [0, 0, 2], pings: [], revealUntil: [0, 0, 0]
});
const infantry = [...db.types.values()].find(type =>
  type.tag === 'GroundInfantry' && type.list('LandBehavior').includes('SELECTABLE') && !type.str('Lua_Script')
);
const squad = new LandSquad(land, infantry, 0);
squad.members.push({ type: infantry, side: 0 });
land.squads.push(squad);
const landScripts = await LandScripts.create({
  world: land, setup: { campaign: {} }, me: 1, map: {}, players: sidePlayers, factions
});
await landScripts.host.warm();
for (let i = 0; i < 100; i++) {
  land.time += 0.1;
  landScripts.host.update(0.1);
}
assert.deepEqual([...landScripts.host.errors], []);
assert.equal(land.sightEyes(0).all, false);
assert.equal(land.sightEyes(1).all, true);
console.log('Land spectator fog passed');
