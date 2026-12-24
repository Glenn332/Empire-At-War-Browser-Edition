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
const { availableUnits, queueUnit, stepProduction, strategicProductionKind } = await import('../public/js/game/galacticproduction.js');
const data = await loadCampaignData();
const campaign = data.campaigns.get('MULTIPLAYER_SANDBOX_SOAFE_MEDIUM_GC80_D');
const galaxy = startingGalaxy(data, campaign);
// the mod's alliances only work in multiplayer
const net = { me: 0 };
const players = ['Empire', 'Rebel'].map((faction, peer) => ({ human: true, faction, peer }));
const game = { galaxy, me: 'Empire', net, setup: { net, players } };
const host = await GalacticStoryHost.create(game);
async function advance(story) {
  await story.fetchSources();
  for (let i = 0; i < 35; i++) story.update(0.2);
  assert.deepEqual([...story.errors], []);
}
for (let i = 0; i < 3; i++) await advance(host);
assert.equal(host.values.get('MPGC_ALLY_READY'), 1);
const sides = [
  ['EMPIRE', 'REBEL'],
  ['REBEL', 'EMPIRE']
].map(([owner, other]) => ({
  player: galaxy.players.find(player => player.faction.toUpperCase() === owner).faction,
  planet: galaxy.planets.find(planet => planet.owner?.toUpperCase() === owner && planet.station),
  ally: db.type(`ALLY_${owner}_${other}`),
  war: db.type(`WAR_${owner}_${other}`)
}));
const visible = ({ planet, player }, type) => availableUnits(galaxy, planet.index, player, strategicProductionKind(type)).includes(type);
async function build({ planet, player }, type) {
  assert.equal(queueUnit(galaxy, planet.index, player, type), null);
  stepProduction(galaxy, 5);
  await advance(host);
  assert(!host.objectScriptHolders().some(([record]) => record.type === type));
}
const relations = () => [galaxy.diplomacy?.['EMPIRE|REBEL'], galaxy.diplomacy?.['REBEL|EMPIRE']];
// An alliance needs the offer of both sides; either can end it.
assert(sides.every(side => visible(side, side.ally) && !visible(side, side.war)));
await build(sides[0], sides[0].ally);
assert.notEqual(relations()[0], 0);
await build(sides[1], sides[1].ally);
assert.deepEqual(relations(), [0, 0]);
assert(sides.every(side => visible(side, side.war) && !visible(side, side.ally)));
await build(sides[0], sides[0].war);
assert.deepEqual(relations(), [1, 1]);
assert(sides.every(side => visible(side, side.ally) && !visible(side, side.war)));
galaxy.storyLuaSaved = galaxy.storyLuaSnapshot();
const stations = galaxy.storyLuaSaved.objectScripts.filter(entry => entry.at.l === 's');
assert(stations.length > 1);
const restored = await GalacticStoryHost.create({ ...game, setup: { net, players, restore: {} } });
await advance(restored);
for (const station of stations) {
  const record = restored.stationRecord(galaxy.planets[station.at.p]);
  assert.equal(restored.objectScripts.get(record)?.oid, station.oid);
}
assert.equal(restored.values.get('MPGC_ALLY_READY'), 1);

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
assert.deepEqual(
  world.reveals.map(reveal => reveal.playerOnly),
  [spectator.id]
);
const hidden = { seenBy: 0 };
assert.equal(world.canSee(spectator, hidden), true);
assert.equal(world.canSee(fighter, hidden), false);
console.log('Campaign alliance and war production, station script restore and spectator fog passed');

const { LandScripts } = await import('../public/js/game/landscripts.js');
const { LandWorld, LandSquad } = await import('../public/js/game/land.js');
const factions = ['Empire', 'Rebel', 'Neutral'];
const sidePlayers = factions.map((factionName, id) => ({ factionName, id, team, faction: db.faction(factionName) }));
const land = Object.assign(Object.create(LandWorld.prototype), {
  time: 0,
  sidePlayers,
  squads: [],
  units: [],
  points: [],
  reveals: [],
  wild: 2,
  team: [0, 0, 2],
  pings: [],
  revealUntil: [0, 0, 0]
});
const infantry = [...db.types.values()].find(
  type => type.tag === 'GroundInfantry' && type.list('LandBehavior').includes('SELECTABLE') && !type.str('Lua_Script')
);
const squad = new LandSquad(land, infantry, 0);
squad.members.push({ type: infantry, side: 0 });
land.squads.push(squad);
const landScripts = await LandScripts.create({
  world: land,
  setup: { campaign: {} },
  me: 1,
  map: {},
  players: sidePlayers,
  factions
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
