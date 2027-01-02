// The tweak that lets every fighter and every soldier of a player take orders alone: the squads part for the players
// alone, what is counted by squads stays as it was, joined pages and saves follow, and nothing changes with it off.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';

const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)), []);
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find?q=')) {
    const pattern = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return Response.json([...archive.index.keys()].filter(name => pattern.test(name)));
  }
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0]));
  return key ? new Response(new Uint8Array(archive.read(key))) : new Response(null, { status: 404 });
};
const THREE = await import('../public/vendor/three/build/three.module.js');
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { World, Team, Player, modelsForType } = await import('../public/js/game/sim.js');
const { preloadModels } = await import('../public/js/model.js');
const { loadMap } = await import('../public/js/ted.js');
const { orderMove } = await import('../public/js/game/orders.js');
const { chooseSingleUnits, flightsOf, standsForSquadron } = await import('../public/js/game/singleunits.js');
const { hookBattle, stepRecord } = await import('../public/js/game/spacebattlehooks.js');
const { SpaceRecorder } = await import('../public/js/game/spacerecord.js');
const { SpaceState } = await import('../public/js/game/spaceauthority.js');
const { SpaceMirror } = await import('../public/js/game/spacemirror.js');
const { battleResult } = await import('../public/js/game/campaignbattle.js');
const { snapshot, restore } = await import('../public/js/game/savegame.js');

const nothing = new Proxy(function () {}, { get: (target, key) => (key === Symbol.toPrimitive ? () => 0 : nothing), apply: () => undefined });
const STEP = 1 / 30;

// ---- who decides ----
{
  const decided = (setup, isBattlefront) => (chooseSingleUnits(setup, isBattlefront), !!setup.singleUnits);
  assert.equal(decided({}), false, 'off unless chosen');
  globalThis.singleUnits = true;
  assert.equal(decided({}), true);
  assert.equal(decided({}, true), false, 'never in Battlefront');
  assert.equal(decided({ attract: true }), false);
  assert.equal(decided({ net: {}, battlefront: { singleUnits: false } }), false, 'the host decides');
  assert.equal(decided({ replay: {} }), false, 'a replay stays as it was recorded');
  globalThis.singleUnits = false;
  assert.equal(decided({ net: {}, battlefront: { singleUnits: true } }), true);
  assert.equal(decided({ restore: {}, singleUnits: true }), true, 'a saved battle stays as it was fought');
  assert.equal(decided({ singleUnits: true }), false);
}

// ---- space ----
const map = await loadMap([...archive.index.keys()].find(name => /_SPACE_PLANET_.*KUAT.*\.TED$/.test(name)).split('\\').pop());
const squadron = db.type('Rebel_X-Wing_Squadron'),
  enemies = db.type('TIE_Fighter_Squadron'),
  size = squadron.list('Squadron_Units').length;
const models = new Set();
for (const type of [squadron, enemies]) modelsForType(type, null, models, new Set());
await preloadModels([...models].filter(Boolean));

function makeWorld(singleUnits) {
  const world = new World({ scene: new THREE.Scene(), fx: nothing, audio: nothing, map, singleUnits });
  world.modelOpts = { headless: true };
  world.artReady = () => true;
  world.fog = false;
  for (const [index, faction] of ['Rebel', 'Empire'].entries())
    world.addPlayer(new Player(index, world.addTeam(new Team(index, faction)), { human: index === 0, credits: 0 }));
  world.viewer = world.players[0];
  return world;
}
const flying = (world, side) => world.squads.filter(squad => !squad.dead && squad.player === world.players[side]);
const membersOf = flights => flights.flatMap(flight => flight.fighters.map(fighter => fighter.member)).sort((a, b) => a - b);
const everyMember = Array.from({ length: size }, (none, index) => index);

{
  const world = makeWorld(false);
  world.spawn(squadron, world.players[0], 0, 0);
  world.update(STEP);
  assert.deepEqual(flying(world, 0).map(squad => squad.fighters.length), [size], 'off: the squadron stays whole');
}

const world = makeWorld(true),
  events = [],
  spawns = [];
const page = makeWorld(false),
  mirrorOf = shown => SpaceMirror.headless(new Proxy({ world: shown, reveal: false }, { get: (game, key) => (key in game ? game[key] : key === 'lock' || key === 'advisor' ? undefined : nothing) }));
hookBattle(world, events, spawns);
const recorder = new SpaceRecorder(world),
  mirror = mirrorOf(page),
  state = new SpaceState([]);
const step = (count = 1) => {
  for (let index = 0; index < count; index++) {
    world.update(STEP);
    const { message } = stepRecord(world, recorder, spawns, events);
    spawns.length = events.length = 0;
    state.update(structuredClone(message));
    mirror.apply(structuredClone(message));
  }
};

const first = world.spawn(squadron, world.players[0], -1500, 0);
first.setOrder({ kind: 'move', x: 0, y: 500 });
world.spawn(enemies, world.players[1], 2500, 2500);
const population = world.players[0].pop;
step();
{
  const mine = flying(world, 0);
  assert.equal(mine.length, size, 'every fighter of the player is a squadron');
  assert(mine.every(flight => flight.fighters.length === 1 && flight.fighters[0].squad === flight));
  assert.deepEqual(membersOf(mine), everyMember);
  assert(mine.every(flight => flight.order.kind === 'move' && flight.order.x === 0 && flight.order.y === 500), 'with the order the squadron had');
  assert.equal(flying(world, 1).length, 1, 'the computer keeps its squadrons');
  world.recountPop();
  assert.equal(world.players[0].pop, population, 'and the population stays');
  assert.equal(world.ownedCount(world.players[0], squadron.name), 1, 'as does the count for the build limits');
  assert(mine.every(flight => flight.healthFrac === 1));
  assert.equal(flying(page, 0).length, size, 'the page shows the same');
  assert.equal(flying(page, 0).filter(standsForSquadron).length, 1);
}

// an order for one of them moves that one alone
{
  const [one, ...others] = flying(world, 0).slice().reverse();
  for (const flight of flying(world, 0)) flight.setOrder({ kind: 'idle' });
  step(30);
  const before = others.map(flight => [flight.x, flight.y]);
  orderMove([one], one.x - 1500, one.y, false);
  step(150);
  assert(others.every(flight => flight.order.kind === 'idle'));
  assert(one.x < Math.min(...others.map(flight => flight.x)) - 200, 'it flies off by itself');
  const drift = Math.max(...others.map((flight, index) => Math.hypot(flight.x - before[index][0], flight.y - before[index][1])));
  assert(drift < 900, `the others stay (${drift})`);
  const shown = mirror.byW.get(one.id);
  assert(Math.abs(shown.fighters[0].x - one.fighters[0].x) < 1, 'the page shows it there');
}

// the first of them dies: the others still count as the squadron
{
  world.kill(first.fighters[0], null);
  step(2);
  assert(first.dead);
  assert.equal(flightsOf(first).length, size - 1);
  world.recountPop();
  assert.equal(world.players[0].pop, population);
  assert.equal(world.ownedCount(world.players[0], squadron.name), 1);
  assert.equal(flying(page, 0).length, size - 1);
  assert.equal(flying(page, 0).filter(standsForSquadron).length, 1);
}

// a page that joins now sees the same fighters
{
  const late = makeWorld(false),
    lateMirror = mirrorOf(late),
    record = structuredClone(state.capture());
  lateMirror.apply({ ...record, units: record.units.map(value => (value === null ? NaN : value)), events: [] });
  assert.deepEqual(membersOf(flying(late, 0)), everyMember.slice(1));
  assert.equal(flying(late, 0).length, size - 1);
  assert.equal(flying(late, 0).filter(standsForSquadron).length, 1);
}

// the result of a conquest battle counts the fighters of all of them
{
  const campaign = { attacker: { team: 0, units: [{ gid: 'a', type: squadron }] }, defender: { team: 1, units: [] } },
    book = { entity: new Map([['a', first]]), absent: [], waiting: [], called: new Map(), orbital: new Map(), anchors: {} };
  assert.deepEqual(battleResult(world, book, campaign, 0).alive, ['a'], 'the squadron lives with its other fighters');
  const copy = { ...first, split: first.split.map((flight, index) => Object.assign(Object.create(Object.getPrototypeOf(flight)), flight, { dead: true, retreated: index === 0 })) };
  for (const flight of copy.split) flight.partOf = copy;
  assert.deepEqual(battleResult(world, { ...book, entity: new Map([['a', copy]]) }, campaign, 1).alive, ['a'], 'and gets away with any of them');
}

// a save keeps them
{
  const game = new Proxy(
    { world, map, human: world.players[0], setup: { mapFile: 'x', teamFactions: ['Rebel', 'Empire'], players: world.players.map(player => ({ human: player.human, team: player.team.id })), singleUnits: true }, scripts: null, renderer: { rig: { x: 0, y: 0, dist: 1, yaw: 0, pitch: 0 } }, ui: { groups: new Map(), selection: [] } },
    { get: (target, key) => (key in target ? target[key] : undefined) }
  );
  const saved = JSON.parse(JSON.stringify(snapshot(game)));
  assert.equal(saved.setup.singleUnits, true);
  const loaded = makeWorld(true);
  restore({ world: loaded }, saved);
  loaded.update(STEP);
  const mine = flying(loaded, 0);
  assert.deepEqual(membersOf(mine), everyMember.slice(1));
  assert.equal(mine.length, size - 1);
  assert.equal(mine.filter(standsForSquadron).length, 1);
  loaded.recountPop();
  assert.equal(loaded.players[0].pop, population);
  assert.equal(flying(loaded, 1)[0].fighters.length, enemies.list('Squadron_Units').length);
}

// ---- land ----
{
  const { LandWorld } = await import('../public/js/game/land.js'),
    { canGarrison, putInside, usedOf } = await import('../public/js/game/landbase.js');
  const ground = new LandWorld(await loadMap('_Land_Planet_Bestine_02.ted'), new THREE.Scene());
  ground.fixed = true;
  ground.time = 1;
  ground.isHumanSide = side => side === 0;
  const company = db.type('Imperial_Stormtrooper_Squad'),
    soldiers = company.list('Company_Units').length;
  const made = async side => {
    const before = ground.squads.length;
    await ground.spawn(company.name, 700, 700, 0, side);
    return ground.squads.slice(before);
  };
  const usual = (await made(0)).map(squad => squad.members.length);
  assert(usual.every(count => count > 1), 'off: the soldiers stay in their squads');
  ground.singleUnits = true;
  const mine = await made(0);
  assert.deepEqual(mine.map(squad => squad.members.length), Array(soldiers).fill(1));
  assert.equal(new Set(mine.map(squad => squad.company)).size, 1, 'they stay one company');
  assert.deepEqual((await made(1)).map(squad => squad.members.length), usual, 'the computer keeps its squads');

  // as many of them fit in a transport as in squads
  const host = { type: db.type('HAV_Juggernaut') || company, side: 0, dead: false, slots: 1, ports: 0, holds: [], hitRadius: 10, x: 0, y: 0 };
  const boarding = mine.filter(squad => canGarrison(ground, squad, host) && putInside(ground, squad, host));
  assert.equal(boarding.length, usual[0], 'one squad of them fills one place');
  assert(Math.abs(usedOf(host) - 1) < 1e-6);
}
console.log('single units: ok');
process.exit(0);
