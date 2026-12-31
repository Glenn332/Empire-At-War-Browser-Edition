// When the computer player wants out of a conquest battle in space: a defender whose station still stands fights on
// however outnumbered it is, one without a station leaves, and an attacker leaves later than a defender.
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
const nothing = new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => 0 : nothing), apply: () => undefined });
const THREE = await import('../public/vendor/three/build/three.module.js');
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const S = await import('../public/js/game/sim.js');
const { loadMap } = await import('../public/js/ted.js');
const { preloadModels } = await import('../public/js/model.js');
const { seedSim } = await import('../public/js/game/simrandom.js');
const { placeCampaignBattle } = await import('../public/js/game/campaignbattle.js');
const { spaceRetreat } = await import('../public/js/game/spacecampaign.js');
const { loadSpaceBrain, SpaceMind } = await import('../public/js/game/spacebrain.js');
const { snapshot, restore } = await import('../public/js/game/savegame.js');

const FACTIONS = ['Empire', 'Underworld'],
  STATION = 'Underworld_Star_Base_2',
  MAP = '_Space_Planet_Fondor_01.ted';
const map = await loadMap(MAP),
  brains = await Promise.all(FACTIONS.map(faction => loadSpaceBrain(faction)));
const names = new Set();
for (const name of [STATION, 'Vengeance_Frigate', 'Victory_Destroyer', 'Acclamator_Assault_Ship', 'Imperial_Landing_Craft'])
  S.modelsForType(db.type(name), null, names, new Set());
await preloadModels([...names].filter(Boolean));

const roster = (side, types) => types.map((name, index) => ({ gid: side + ':' + index, type: db.type(name) }));
const fleet = Array(8).fill('Victory_Destroyer');

function battle({ attackers = fleet, defenders = ['Vengeance_Frigate'], station = STATION, computer = 1, campaign = true } = {}) {
  S.resetEntityIds();
  seedSim(3);
  const world = new S.World({ scene: new THREE.Scene(), fx: nothing, audio: nothing, map });
  world.modelOpts = { headless: true };
  world.artReady = () => true;
  world.onEvent = () => {};
  world.campaign = campaign;
  world.skirmish = !campaign;
  const teams = FACTIONS.map((faction, id) => world.addTeam(new S.Team(id, faction))),
    players = teams.map((team, id) => world.addPlayer(new S.Player(id, team, { human: id !== computer, credits: 0 })));
  const setup = { attacker: { team: 0, units: roster('0', attackers) }, defender: { team: 1, units: roster('1', defenders), station, orbital: [] } };
  const rig = { x: 0, y: 0, dist: 1, yaw: 0, pitch: 0 };
  const game = { world, map, setup: { mode: 'space', mapFile: MAP, teamFactions: FACTIONS, players: [], campaign: setup }, human: players[1 - computer], audio: nothing, renderer: { rig }, ui: { groups: new Map(), selection: [] }, speed: 1 };
  const book = (game.campaignBook = placeCampaignBattle(world, map, teams, setup));
  // the attackers are out of their jump
  for (const unit of world.units) unit.hyper = null;
  game.retreat = spaceRetreat(game, setup);
  const mindAt = seconds => {
    world.time = seconds;
    return new SpaceMind(brains[computer], world, players[computer], { enemies: [] });
  };
  return { world, game, book, mindAt, leaves: seconds => mindAt(seconds).fn('SHOULD_RETREAT_FROM_SPACE', null) > 0 };
}

const level = db.type(STATION).num('Base_Level', 0),
  stationForce = db.type(STATION).num('AI_Combat_Power', 0);
assert.ok(level > 0 && stationForce > 0);

{
  const { world, book, mindAt, leaves } = battle();
  const mind = mindAt(60);
  assert.ok(mind.sum(mind.foes, null) >= 4 * db.type('Vengeance_Frigate').num('AI_Combat_Power', 0), 'the ships alone are far outnumbered');
  assert.equal(mind.level, level, 'the station of a planet counts from the start');
  assert.ok(mind.sum(mind.friends, null) > stationForce, 'and so does its strength');
  for (const seconds of [31, 60, 300]) assert.equal(leaves(seconds), false, `a defender with a station stays at ${seconds} s`);
  book.station.health = book.station.maxHealth * 0.1;
  assert.equal(leaves(60), false, 'a damaged station still stands');
  for (const unit of world.units) if (unit.player.id === 1 && unit !== book.station) unit.dead = true;
  assert.equal(leaves(60), false, 'with its last ship lost the station fights on');
}
// the level of a station falls with its lost hard points
{
  const { book, mindAt, leaves } = battle();
  const parts = book.station.hardpoints.filter(part => part.destroyable);
  const lose = count => parts.forEach((part, index) => (part.alive = index >= count));
  assert.ok(parts.length >= 4);
  lose(Math.ceil(parts.length / level) - 1);
  assert.equal(mindAt(60).level, level, 'a few lost hard points change nothing');
  lose(parts.length - 1);
  assert.equal(mindAt(60).level, 1, 'with one hard point left it is a station of the first level');
  assert.equal(leaves(60), false, 'and still one to stay for');
  assert.equal(battle({ computer: 0 }).mindAt(60).theirLevel, level, 'the attacker counts the same station');
  lose(parts.length);
  assert.equal(mindAt(60).level, 0);
}
{
  const { book, leaves } = battle();
  book.station.dead = true;
  assert.equal(leaves(60), true, 'once the station is gone the outnumbered defender leaves');
}
{
  const { leaves } = battle({ station: null });
  assert.equal(leaves(25), false, 'nobody leaves in the first 30 seconds');
  assert.equal(leaves(31), true, 'an outnumbered defender without a station leaves');
  assert.equal(battle({ station: null, attackers: ['Acclamator_Assault_Ship'] }).leaves(60), false, 'one that is not outnumbered stays');
}
{
  const outnumbered = { attackers: ['Acclamator_Assault_Ship'], defenders: Array(8).fill('Vengeance_Frigate'), station: null, computer: 0 };
  assert.equal(battle(outnumbered).leaves(119), false, 'an attacker gives it two minutes');
  assert.equal(battle(outnumbered).leaves(121), true, 'and then leaves when outnumbered');
  assert.equal(battle({ computer: 0 }).leaves(300), false, 'a strong attacker stays');
}
// a save made before this kept the planet's station as one a skirmish begins with
{
  const old = battle();
  const save = snapshot(old.game);
  const saved = save.battle.entities.find(entity => entity.type === STATION);
  assert.equal(saved.first, undefined);
  saved.first = true;
  const { game, world, leaves } = battle();
  restore(game, save);
  assert.equal(world.teams[1].station.type.name, STATION);
  assert.equal(world.teams[1].firstStation, null);
  assert.equal(leaves(60), false, 'a loaded battle keeps to the same rule');
}
// the station a skirmish begins with still counts for nothing
{
  const { world, book, mindAt } = battle({ campaign: false });
  world.teams[1].firstStation = book.station;
  assert.equal(mindAt(60).level, 0);
}
// The ships turn to the way out behind the cut to the shot of the retreat: at once, not in view of the player.
{
  const { world, game } = battle({ computer: 1 }),
    shots = [];
  game.retreatCameraStart = () => shots.push('start');
  game.retreatCameraFrame = frame => shots.push(frame);
  world.time = 100;
  world.retreatDir = { x: 0, y: 1 };
  assert.equal(game.retreat.request(game.human), 0);
  const { list } = world.retreatState;
  for (let i = 0; i < 3000 && !shots.length; i++) game.retreat.step(1 / 30);
  assert.deepEqual(shots.slice(0, 2), ['start', 0], 'the shot is there from the step on in which they turn');
  const going = [...list].flatMap(entity => entity.fighters || [entity]);
  assert.ok(going.length > 0);
  for (const unit of going) {
    assert.ok(Math.abs(unit.heading - Math.PI / 2) < 1e-9);
    assert.equal(unit.isPlaced, true, 'it is not drawn on its way round');
  }
}
console.log('space AI retreat ok');
process.exit(0);
