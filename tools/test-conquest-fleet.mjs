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
const { ForceRules } = await import('../public/js/game/forcerules.js');
const { ControlScreens } = await import('../public/js/game/controlscreens.js');
const { ControlRules } = await import('../public/js/game/controlrules.js');
const { ConquestFleet, SpaceDirector } = await import('../public/js/game/spacefleet.js');
const { Crews } = await import('../public/js/game/crews.js');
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
const rules = new ForceRules();
function makeWorld() {
  const battle = new World({ scene: new Scene(), fx: {}, audio: { playFor() {} }, map });
  battle.modelOpts = { headless: true };
  battle.artReady = () => true;
  battle.fog = false;
  battle.campaign = true;
  battle.conquestFleet = new ConquestFleet(battle);
  battle.forceRules = rules;
  battle.controlScreens = new ControlScreens();
  battle.controlRules = new ControlRules();
  return battle;
}

const world = makeWorld();

// ---- a ship that a mod flies the way it flies fighters, brought in as a ship ----
{
  const battle = makeWorld(),
    player = battle.addPlayer(new Player(0, battle.addTeam(new Team(0, 'Rebel')), { credits: 0 })),
    corvette = Object.create(db.type('Corellian_Corvette'));
  corvette.behaviors = () => new Set(['FIGHTER_LOCOMOTOR', 'SELECTABLE']);
  assert.ok(battle.spawn(corvette, player, 0, 0).isSquad);
  const ship = battle.spawn(corvette, player, 0, 0, 0, { scriptOrders: true, asShip: true });
  assert.deepEqual([!!ship.isSquad, ship.isFighter, ship.isMobile, ship.asShip, ship.scriptOrders], [false, false, true, true, true]);
  assert.ok(battle.spawn(types[0], player, 0, 0, 0, { asShip: true }).isSquad, 'a squadron stays one');
}

rules.setLimit('Frigate', 0);
rules.setLimit('Capital', 0);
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
const director = new SpaceDirector({ world, crews: new Crews(), game: { setup: { campaign }, campaignBook: book } });
world.time = 0.6;
director.step(0.6);
const active = player => world.units.filter(unit => unit.player === player && !unit.dead && unit.isFighter);
for (const player of world.players) {
  const team = player.team;
  const side = director.sides.get(team);
  assert.equal(side.tickets, 350 * types[player.id].list('Squadron_Units').length);
  assert.equal(active(player).length, 50);
  assert(player.reinforcements.length >= 340);
  const reserves = player.reinforcements.length;
  const fill = () => {
    world.time += 0.7;
    director.step(0.7);
  };
  fill();
  assert.equal(player.reinforcements.length, reserves);
  for (let index = 0; index < 14; index++) {
    const fighter = active(player)[0];
    fighter.dead = true;
    fighter.squad.dead = fighter.squad.fighters.every(member => member.dead);
    world.recountPop();
    fill();
    assert.equal(active(player).length, 50);
    assert.equal(active(world.players[1 - player.id]).length, 50);
  }
  assert(player.reinforcements.length < reserves);
  assert.equal(player.aiPool.length, player.reinforcements.length);
  director.countCraft();
  assert.equal(side.tickets, 350 * types[player.id].list('Squadron_Units').length - 14);
  assert.equal(world.deployReinforcement(player, types[player.id], 0, 0), 'Fighter quota reached');
}
const survivors = battleResult(world, book, campaign, 0).alive;
assert(survivors.length >= 690 && survivors.length < 700);
for (const record of book.waiting.slice(0, 10)) assert(survivors.includes(record.gid));

const player = world.players[0];
const fill = () => world.conquestFleet.fill(player.team, book.anchors[0]);
const group = { type: types[0], want: 1, remaining: 1, live: [] };
const carrier = {
  player, type: db.type('Star_Destroyer'), garrison: [group], startingPlaced: true, handDeploy: false,
  hardpoints: [{ kind: 'HARD_POINT_FIGHTER_BAY', alive: true, worldPos: () => ({ x: 0, y: 0 }) }],
  spawnTimer: 0, spawnDelay: 1, x: 0, y: 0, z: 0, heading: 0, radius: 100
};
world.launches = 0;
world.updateGarrison(carrier, 1);
assert.equal(group.remaining, 1, 'a full side keeps its carrier launch');
active(player)[0].dead = true;
world.updateGarrison(carrier, 1);
assert.equal(group.remaining, 0);
assert.equal(active(player).length, 50);
assert.equal(group.live[0].reserveMembers, types[0].list('Squadron_Units').length - 1);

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
  assert(active(player).length <= 50);
}
fill();
assert.equal(active(player).length, 0);
assert.equal(player.reinforcements.length, 0);
assert.equal(active(world.players[1]).length, 50);
const { SpaceNet } = await import('../public/js/game/spacenet.js');
const host = new SpaceNet({ world }, { role: 'host' });
const record = host.spawnRec(group.live[0]);
assert.equal(record.flight.flightSize, 1);
world.conquestFleet = null;
const mirror = world.spawn(types[0], player, 0, 0, 0, record.flight);
assert.equal(mirror.fighters.length, 1);
const ordinary = world.spawn(types[0], player, 0, 0, 0);
assert.equal(ordinary.fighters.length, types[0].list('Squadron_Units').length);
console.log('PASS: both conquest fleets cap individual fighters and refill from their own reserves');

rules.setLimit('Fighter', 10);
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
  assert.deepEqual(splitForCap(records, 4, null, mixed.conquestFleet.placement(team)).field, [records[0]]);
  assert.deepEqual(splitForCap(records, 2, null, mixed.conquestFleet.placement(team)).field, [records[1]]);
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

const combined = makeWorld();
const combinedSides = fleets.map(([capital], index) => {
  const team = combined.addTeam(new Team(index, index ? 'Empire' : 'Rebel'));
  combined.addPlayer(new Player(index, team, { human: index === 0 }));
  const roster = [...Array(5).fill(types[index]), capital];
  return { team: index, units: roster.map((type, number) => ({ type, gid: index + '-' + number })) };
});
const combinedBook = placeCampaignBattle(combined, map, combined.teams, {
  attacker: combinedSides[0], defender: combinedSides[1], orbital: true,
});
for (const owner of combined.players) {
  const fighters = () => combined.units.filter(unit => unit.player === owner && unit.isFighter && !unit.dead).length;
  assert.equal(fighters(), 10);
  assert.ok(owner.reinforcements.includes(types[owner.id]));
  const corvette = fleets[owner.id][2];
  owner.reinforcements.push(corvette);
  owner.aiPool.push({ type: corvette, owner: null });
  const fill = () => combined.conquestFleet.fill(owner.team, combinedBook.anchors[owner.team.id]);
  for (let attempt = 0; attempt < 8 && owner.reinforcements.includes(corvette); attempt++) fill();
  assert.ok(combined.units.some(unit => unit.type === corvette && unit.player === owner));
  assert.equal(fighters(), 10);
  rules.setLimit('Fighter', 15);
  for (let attempt = 0; attempt < 8 && fighters() < 15; attempt++) fill();
  assert.equal(fighters(), 15);
  rules.setLimit('Fighter', 10);
}
console.log('PASS: full fighter rosters allow warships through and respond to slider increases');

const skirmish = makeWorld();
skirmish.campaign = false;
skirmish.conquestFleet = null;
const skirmishDirector = new SpaceDirector({ world: skirmish, game: { setup: {} } });
skirmishDirector.init();
const skirmishSides = [...skirmishDirector.sides.values()];
assert(skirmishSides.every(side => skirmishDirector.fighterCap(side) === 10));
const before = skirmish.units.length;
skirmishDirector.navy();
assert.equal(skirmish.units.length, before);
assert.equal(typeof skirmish.carrierGate, 'function');
console.log('PASS: Battlefront skirmishes retain the selected fighter and warship limits');
