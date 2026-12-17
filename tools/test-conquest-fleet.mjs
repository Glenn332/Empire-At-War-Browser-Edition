import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';

const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)));
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find?q=')) {
    const pattern = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return Response.json([...archive.index.keys()].filter(name => pattern.test(name)));
  }
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0]));
  return key ? new Response(new Uint8Array(archive.read(key))) : new Response(null, { status: 404 });
};
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { ConquestFleet, SpaceDirector } = await import('../public/js/game/spacefleet.js');
const { placeCampaignBattle, battleResult, splitForCap } = await import('../public/js/game/campaignbattle.js');
const { World, Team, Player, modelsForType } = await import('../public/js/game/sim.js');
const { preloadModels } = await import('../public/js/model.js');
const { Scene } = await import('../public/vendor/three/build/three.module.js');
const { loadMap } = await import('../public/js/ted.js');
const map = await loadMap([...archive.index.keys()].find(name => /_SPACE_PLANET_.*KUAT.*\.TED$/.test(name)).split('\\').pop());
const types = ['Rebel_X-Wing_Squadron', 'TIE_Fighter_Squadron'].map(name => db.type(name));
const fleets = [
  ['Calamari_Cruiser', 'Nebulon_B_Frigate', 'Corellian_Corvette'],
  ['Star_Destroyer', 'Victory_Destroyer', 'Tartan_Patrol_Cruiser']
].map(names => names.map(name => db.type(name)));
const models = new Set();
for (const type of [...types, ...fleets.flat()]) modelsForType(type, null, models, new Set());
await preloadModels([...models].filter(Boolean));
function makeWorld() {
  const battle = new World({ scene: new Scene(), fx: {}, audio: { playFor() {} }, map });
  battle.modelOpts = { headless: true };
  battle.artReady = () => true;
  battle.fog = false;
  battle.campaign = true;
  battle.conquestFleet = new ConquestFleet(battle);
  return battle;
}

const world = makeWorld();
globalThis.spaceShooterCap = 10;
globalThis.spaceShooterShips = 0;
globalThis.spaceShooterCapitals = 0;
const sides = ['Rebel', 'Empire'].map((faction, index) => {
  const team = world.addTeam(new Team(index, faction));
  const player = world.addPlayer(new Player(index, team, { credits: 0 }));
  player.human = index === 0;
  return { team: index, units: Array.from({ length: 350 }, (_, number) => ({ gid: index + '-' + number, type: types[index] })) };
});
const campaign = { attacker: sides[0], defender: sides[1] };
const book = placeCampaignBattle(world, map, world.teams, campaign);
book.called = new Map([[0, []], [1, []]]);
world.onEvent = (kind, event) => {
  if (kind === 'built') book.called.get(event.player.team.id).push(event.entity);
};
const director = new SpaceDirector({ world, game: { setup: { campaign }, campaignBook: book } });
world.time = 0.6;
director.step(0.6);
const active = player => world.units.filter(unit => unit.player === player && !unit.dead && unit.isFighter);
for (const player of world.players) {
  const team = player.team;
  const side = director.sides.get(team);
  assert.equal(side.tickets, 350 * types[player.id].list('Squadron_Units').length);
  const squadSize = types[player.id].list('Squadron_Units').length;
  const capacity = player.faction.num('Space_Tactical_Unit_Cap') * squadSize;
  assert.equal(active(player).length, capacity);
  assert(capacity > globalThis.spaceShooterCap);
  assert.equal(player.reinforcements.length, 350 - player.popCap);
  assert.equal(world.deployReinforcement(player, types[player.id], 0, 0), 'Population cap reached');
  const reserves = player.reinforcements.length;
  const fill = () => {
    world.time += 0.7;
    director.step(0.7);
  };
  fill();
  assert.equal(player.reinforcements.length, reserves);
  for (let index = 0; index < squadSize; index++) {
    const fighter = active(player)[0];
    fighter.dead = true;
    fighter.squad.dead = fighter.squad.fighters.every(member => member.dead);
    world.recountPop();
    fill();
    assert.equal(active(player).length, capacity - ((index + 1) % squadSize));
    assert.equal(player.reinforcements.length, reserves - Math.floor((index + 1) / squadSize));
  }
  assert(player.reinforcements.length < reserves);
  assert.equal(player.aiPool.length, player.reinforcements.length);
  director.countCraft();
  assert.equal(side.tickets, 349 * squadSize);
}
const survivors = battleResult(world, book, campaign, 0).alive;
assert.equal(survivors.length, 698);
for (const record of book.waiting.slice(0, 10)) assert(survivors.includes(record.gid));

const player = world.players[0];
const fill = () => world.conquestFleet.fill(player.team, book.anchors[0]);
const group = { type: types[0], want: 1, remaining: 1, live: [] };
const carrier = {
  player, type: db.type('Star_Destroyer'), garrison: [group], startingPlaced: true, handDeploy: false,
  hardpoints: [{ kind: 'HARD_POINT_FIGHTER_BAY', alive: true, worldPos: () => ({ x: 0, y: 0 }) }],
  spawnTimer: 0, spawnDelay: 1, x: 0, y: 0, z: 0, heading: 0, radius: 100
};
const beforeLaunch = active(player).length;
const squadSize = types[0].list('Squadron_Units').length;
world.launches = 0;
world.updateGarrison(carrier, 1);
assert.equal(group.remaining, 0);
assert.equal(active(player).length, beforeLaunch + squadSize);
assert.equal(group.live[0].fighters.length, squadSize);
assert.equal(player.pop, player.popCap, 'carrier squadrons use the carrier garrison');
const { SpaceNet } = await import('../public/js/game/spacenet.js');
const host = new SpaceNet({ world }, { role: 'host' });
const record = host.spawnRec(group.live[0]);
assert.equal(record.flight.flightSize, squadSize);

// Leave just one more squadron in the fleet and lose every flight, including the carrier wave.
player.reinforcements.length = 1;
player.aiPool.length = 1;
director.countCraft();
const available = director.sides.get(player.team).tickets;
for (let index = 0; index < available; index++) {
  const fighter = active(player)[0];
  assert(fighter);
  fighter.dead = true;
  fighter.squad.dead = fighter.squad.fighters.every(member => member.dead);
  world.recountPop();
  fill();
  assert(active(player).length <= beforeLaunch + squadSize);
}
fill();
assert.equal(active(player).length, 0);
assert.equal(player.reinforcements.length, 0);
assert.equal(active(world.players[1]).length, world.players[1].popCap * types[1].list('Squadron_Units').length);
world.conquestFleet = null;
const mirror = world.spawn(types[0], player, 0, 0, 0, record.flight);
assert.equal(mirror.fighters.length, squadSize);
console.log('PASS: GC fighter reserves, carrier launches and multiplayer flights ignore the skirmish limit');

const mixed = makeWorld();
const rosters = fleets.map(([capital, frigate, corvette], index) => {
  const team = mixed.addTeam(new Team(index, index ? 'Empire' : 'Rebel'));
  mixed.addPlayer(new Player(index, team, { human: index === 0 }));
  const roster = [...Array(10).fill(capital), frigate, corvette];
  return { team: index, units: roster.map((type, number) => ({ gid: index + '-' + number, type })) };
});
const battle = { attacker: rosters[0], defender: rosters[1], orbital: true };
const placement = placeCampaignBattle(mixed, map, mixed.teams, battle);
for (const owner of mixed.players) {
  const team = owner.team;
  const [capital, frigate, corvette] = fleets[owner.id];
  const ships = () => mixed.units.filter(unit => !unit.dead && unit.player === owner && !unit.isFighter);
  const replace = () => mixed.conquestFleet.fill(team, placement.anchors[team.id]);
  const capacity = Math.floor((owner.popCap - 5) / 4);
  assert.equal(ships().filter(unit => unit.type === capital).length, capacity);
  assert(ships().some(unit => unit.type === frigate) && ships().some(unit => unit.type === corvette));
  assert.equal(owner.reinforcements.length, 10 - capacity);
  assert.equal(mixed.deployReinforcement(owner, capital, 0, 0), 'Population cap reached');
  const waiting = owner.reinforcements.length;
  replace();
  assert.equal(owner.reinforcements.length, waiting);
  ships().find(unit => unit.type === capital).dead = true;
  mixed.recountPop();
  // A crowded arrival point can require several searches for room.
  for (let attempt = 0; attempt < 8 && owner.reinforcements.length === waiting; attempt++) replace();
  assert.equal(owner.reinforcements.length, waiting - 1);
  assert.equal(ships().length, capacity + 2);
  assert(owner.pop <= owner.popCap);
  const records = [frigate, corvette, capital].map(type => ({ type }));
  records[0].pathfinder = true;
  assert.deepEqual(splitForCap(records, 4, null, true).field, [records[0]]);
  assert.deepEqual(splitForCap(records, 2, null, true).field, [records[1]]);
}
console.log('PASS: Planetary fleets field and replace warships within faction caps with both ship sliders off');

// A campaign override applies from the opening deployment, just as it does to reinforcements.
const custom = makeWorld();
for (const index of [0, 1]) {
  const team = custom.addTeam(new Team(index, index ? 'Empire' : 'Rebel'));
  custom.addPlayer(new Player(index, team, { popCap: 50 }));
}
placeCampaignBattle(custom, map, custom.teams, battle);
for (const owner of custom.players) {
  assert.equal(owner.popCap, 50);
  assert.equal(owner.pop, 45);
  assert.equal(owner.reinforcements.length, 0);
}

const skirmish = makeWorld();
skirmish.campaign = false;
skirmish.conquestFleet = null;
const skirmishDirector = new SpaceDirector({ world: skirmish, game: { setup: {} } });
assert.equal(skirmishDirector.cap, 10);
skirmishDirector.navy();
assert.equal(skirmishDirector.shipCap, 0);
assert.equal(typeof skirmish.carrierGate, 'function');
console.log('PASS: Battlefront skirmishes retain the selected fighter and warship limits');
