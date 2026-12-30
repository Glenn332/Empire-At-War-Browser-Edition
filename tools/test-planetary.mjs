import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';
const mod = process.argv.indexOf('--mod');
const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)), mod < 0 ? [] : [process.argv[mod + 1]]);
globalThis.fetch = async input => {
  const path = String(input);
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0])),
    data = key && archive.read(key);
  return new Response(data ? new Uint8Array(data) : null, { status: data ? 200 : 404 });
};
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { startingGalaxy, loadCampaignData, forceKind, snapshotGalaxy, applyGalaxy } = await import('../public/js/game/galaxy.js');
const { GalacticGame } = await import('../public/js/game/galactic.js');
const { GalacticBattles } = await import('../public/js/game/galacticbattles.js');
const { Fronts } = await import('../public/js/game/fronts.js');
const { frontRules } = await import('./front-rules.mjs');
const { Shooter } = await import('../public/js/game/shooter.js');
const { ForceRules } = await import('../public/js/game/forcerules.js');
const { ControlScreens } = await import('../public/js/game/controlscreens.js');
const { ControlRules } = await import('../public/js/game/controlrules.js');
const { ShuttleWaves } = await import('../public/js/game/shuttle.js');
const { productionMenu, orderCompany } = await import('../public/js/game/planetarydeploy.js');
const { CompanyFlights, OrbitDrops } = await import('../public/js/game/orbitdrops.js');
const { orbitBlockaded } = await import('../public/js/game/galacticforces.js');
const { companyTransport, canLand } = await import('../public/js/game/invasion.js');
const { landInvasionResult, invasionWinner, vehicleReserves } = await import('../public/js/game/campaignland.js');
const { tickGarrisons, isSpawner } = await import('../public/js/game/landgarrison.js');
const { LandWorld } = await import('../public/js/game/land.js');
const { bombingRun, canBombard } = await import('../public/js/game/landbase.js');

// The first ground tick queues bot replacements while players use a separate deploy delay.
{
  const shooter = Object.assign(Object.create(Shooter.prototype), {
    game: { factions: ['Rebel', 'Empire'] },
    world: {
      time: 1, beaten: new Set(), team: [0, 1], transports: [],
      points: [{ reinforce: true, side: 0 }],
      ally: (first, second) => first === second
    },
    respawns: [],
    spawningN: [],
    fieldCap: () => 1,
    popUsed: () => 0
  });
  shooter.respawnBots();
  assert.ok(shooter.respawns[1][0] < shooter.respawns[0][0]);
  assert.ok(Number.isFinite(shooter.respawnDelay));
}

const data = await loadCampaignData();
const campaign = [...data.campaigns.values()].find(record => record.list('Locations').length > 20);
const types = [...db.types.values()];
const company = types.find(type => forceKind(type) === 'company' && companyTransport(type) && type.list('Company_Units').length);
const station = types.find(type => forceKind(type) === 'station' && type.num('Base_Level', 0) > 0);
const factions = [...db.factions.values()].filter(faction => faction.bool('Is_Playable'));
const attacker = factions[0].name;
const defender = factions.find(faction => faction.list('Enemies').some(name => name.toUpperCase() === attacker.toUpperCase())).name;
const sides = [attacker, defender];

const withRules = await frontRules();
function tactical(space, land, first, player) {
  const world = Object.assign(Object.create(LandWorld.prototype), { ready: [[company], [company]], units: [], transports: [], squads: [] });
  const battle = { sides, orbital: {}, attacker: { side: 0, units: [{}] }, defender: { side: 1 } };
  const results = [];
  const said = [];
  const game = withRules({ world, setup: { campaign: battle }, me: player, myTeam: player, teams: [0, 1], end: won => results.push(won), message: text => said.push(text) });
  const link = { game };
  const campaign = new Fronts(link);
  const orbit = () => campaign.spaceDecided({ winner: space });
  const ground = () => campaign.surfaceDecided(land === 'attacker' ? 0 : 1);
  const [begin, finish] = first === 'space' ? [orbit, ground] : [ground, orbit];
  begin();
  assert.equal(results.length, 0);
  assert.equal(said.length, 1);
  assert.match(campaign.label(first, campaign[first === 'space' ? 'space' : 'surface']), /Victory|Defeat/);
  if (first === 'space' && space === 'defender') {
    assert.equal(world.ready[0].length, 0);
    assert.equal(world.ready[1].length, 1);
    assert.equal(campaign.canEvacuate(0), false);
    assert.equal(campaign.canEvacuate(1), true);
    assert.match(LandWorld.prototype.cantReinforce.call(world, 0, company.name, 0, 0), /Orbit lost/);
    assert.match(bombingRun(world, 0, 0, 0), /Orbit lost/);
    assert.equal(canBombard(world, 0), false);
    assert.equal(invasionWinner(world, {}, battle), 1);
    world.transports.push({ side: 0, stage: 'land', craft: {} }, { side: 1, stage: 'land', craft: {} });
    assert.equal(invasionWinner(world, {}, battle), null);
  }
  finish();
  finish();
  assert.deepEqual(results, [player === 0 ? space === 'attacker' || land === 'attacker' : land === 'defender']);
  assert.equal(game.landWinner, land === 'attacker' ? 0 : 1);
  assert.equal(said.length, 2);
  const titles = {
    'attacker attacker': ['Victory: planet taken', 'Defeat: planet lost'],
    'attacker defender': ['Space victory · Invasion repelled', 'Planet held · Orbit lost'],
    'defender attacker': ['Planet captured · Enemy blockade', 'Planet lost · Orbit held'],
    'defender defender': ['Defeat: space battle lost', 'Victory: orbit held']
  };
  assert.equal(campaign.title, titles[space + ' ' + land][player]);
}

function strategic(space, land) {
  const galaxy = startingGalaxy(data, campaign);
  galaxy.battleModes = { rts: true };
  const planet = galaxy.planets.find(candidate => !candidate.background && candidate.type.str('Land_Tactical_Map') &&
    candidate.type.str('Space_Tactical_Map') && candidate.type.bool('Planet_Surface_Accessible', true));
  const index = planet.index;
  Object.assign(planet, { owner: defender, station, stationOwner: null, spaceLevel: 1, groundStructures: [],
    orbitalStructures: [{ type: station, owner: defender }], garrison: [{ type: company, owner: defender }] });
  const transport = () => ({ owner: attacker, type: companyTransport(company), carries: company });
  const deployed = transport(), reserve = transport(), destroyed = transport();
  const fleet = (owner, units) => ({ owner, planet: index, units, leg: null, path: [], dest: -1 });
  galaxy.fleets = [fleet(attacker, [{ type: station, owner: attacker }]), fleet(attacker, [deployed, reserve, destroyed]),
    fleet(defender, [{ type: station, owner: defender }])];
  const game = Object.assign(Object.create(GalacticGame.prototype), {
    galaxy, me: attacker, setup: {}, view: { x: 0, y: 0 }, cam: { pull: 0 },
    autoResolveFor: () => ({ allowed: true }), techLevels: () => ({}), blackMarketOwned: () => ({}),
    victory: { superweaponBattle() {}, tacticalDeaths() {}, ownershipChanged() {} }
  });
  game.battles = new GalacticBattles(game);
  const battle = { p: index, mode: 'space', attacker, defender };
  assert(game.orbitalWanted(battle));
  assert(!game.orbitalWanted({ ...battle, mode: 'land' }));
  game.orbitalForces(battle);
  assert(battle.orbital);
  game.battle = battle;
  const setup = game.battleSetup();
  assert.equal(setup.orbitalRTS, true);
  assert.equal(setup.campaign.orbital.space.campaign.attacker.units.length, 1);
  assert.equal(setup.campaign.attacker.units.length, 3);
  galaxy.battleModes = { orbital: true };
  const battlefront = game.battleSetup();
  assert(battlefront.shooter && battlefront.campaign.orbital.space.spaceShooter);
  const shipsOnly = { p: index, mode: 'space', attacker, defender };
  const fullFleet = galaxy.fleets;
  galaxy.fleets = [fullFleet[0], fullFleet[2]];
  game.orbitalForces(shipsOnly);
  assert(!shipsOnly.orbital);
  galaxy.fleets = fullFleet;
  const participants = ['1:0', '1:1', '1:2'];
  const records = participants.map(gid => ({ gid, type: company.name }));
  const members = company.list('Company_Units').map(name => ({ type: db.type(name), side: 0 }));
  const recruit = { gid: 'local:0', type: company.name };
  const book = { absent: [], trained: [recruit], waiting: [records[1], recruit], structures: new Map(), transports: new Map(),
    companies: new Map([['1:0', [{ members }]]]) };
  const surface = landInvasionResult({}, book, { orbital: {}, planet: index, sides,
    attacker: { side: 0, units: records }, defender: { side: 1, units: [] } }, land === 'attacker' ? 0 : 1);
  assert.deepEqual(surface.reserves, ['1:1']);
  assert(surface.alive.includes('1:0'));
  assert(!surface.alive.includes('1:2'));
  const holds = space === 'defender';
  game.applyResult({ mode: 'orbital', planet: index, sides, winner: land, land: surface,
    space: { planet: index, sides, winner: space, victoryType: 12, station: holds, stationFought: station.name,
      alive: holds ? ['2:0', 'o:0'] : ['0:0'], orbitalFought: ['o:0'] } });
  assert.equal(planet.owner, land === 'attacker' ? attacker : defender);
  assert.equal(planet.garrison.includes(deployed), land === 'attacker');
  assert(!planet.garrison.includes(reserve));
  assert.equal(planet.garrison.filter(unit => unit.owner === defender).length, land === 'defender' ? 1 : 0);
  assert(destroyed.dead);
  const remaining = galaxy.fleets.find(group => group.units.includes(reserve));
  assert(remaining);
  assert.equal(!!remaining.leg, holds);
  assert(galaxy.fleets.filter(group => group.planet === index && !group.leg).every(group => group.owner === (holds ? defender : attacker)));
  assert.equal(!!planet.station, holds);
  assert.equal(planet.orbitalStructures.length, holds ? 1 : 0);
  if (holds && land === 'attacker') {
    assert.equal(planet.stationOwner, defender);
    assert(orbitBlockaded(galaxy, planet));
    assert(orbitBlockaded({ fleets: [] }, planet));
    const orbitFleet = galaxy.fleets.find(group => group.owner === defender && group.planet === index);
    assert(orbitFleet);
    assert(!canLand(galaxy, orbitFleet, index));
    orbitFleet.units.push({ owner: defender, type: companyTransport(company), carries: company });
    assert(canLand(galaxy, orbitFleet, index), 'a counterinvasion needs ground troops');
    assert(!canLand(galaxy, { ...remaining, planet: index, leg: null }, index), 'the blockade prevents relief landings');
    const restored = startingGalaxy(data, campaign);
    applyGalaxy(restored, snapshotGalaxy(galaxy));
    assert.equal(restored.planets[index].owner, attacker);
    assert.equal(restored.planets[index].stationOwner, defender);
    assert(!game.orbitalWanted({ ...battle, attacker, defender }));
  }
  if (!holds && land === 'defender') assert(canLand(galaxy, remaining, index));
}

for (const space of ['attacker', 'defender']) for (const land of ['attacker', 'defender']) {
  for (const first of ['space', 'land']) for (const player of [0, 1]) tactical(space, land, first, player);
  strategic(space, land);
}
const factoryWorld = Object.assign(Object.create(LandWorld.prototype), {
  campaign: true, planetaryDefender: 1, campaignSides: { attacker: 0, defender: 1 }, factions: [defender, defender],
  planetary: { space: 'attacker' }
});
const factory = types.find(type => type.has('Tactical_Buildable_Objects_Multiplayer') &&
  factoryWorld.productionOptions(type, 1).some(option => option.has('Company_Units')));
assert(factory);
assert(factoryWorld.productionOptions(factory, 1).length > factoryWorld.productionOptions(factory, 0).length);

// Use the Battlefront controller with real company and factory data, without rendering.
function battlefrontFixture(orbital = true) {
  const world = Object.assign(Object.create(LandWorld.prototype), {
    team: [0, 1], factions: sides, campaign: true, planetaryDefender: 1, forceRules: new ForceRules(), controlScreens: new ControlScreens(), controlRules: new ControlRules(),
    units: [], transports: [], squads: [], ready: [[], []], beaten: new Set(), time: 100,
    credits: [10000, 10000], owned: [new Set(), new Set(types.map(type => type.name))],
    queues: sides.map(() => ({ units: [], upgrades: [] })), mods: [{ build: 1 }, { build: 1 }],
    combatFactor: () => 1, isHumanSide: () => true
  });
  const book = { companies: new Map(), waiting: [], trained: [], pending: 0 };
  const battle = { orbital: orbital ? {} : null, attacker: { side: 0, units: [] }, defender: { side: 1, units: [] } };
  const game = withRules({ world, me: 0, myTeam: 0, teams: [0, 1], factions: sides, setup: { campaign: battle }, invasionBook: book, end(won) { this.won = won; } });
  const shooter = Object.assign(Object.create(Shooter.prototype), {
    game, world, me: 0, crewed: new Set(), tickets: [0, 0], spawningN: [0, 0],
    sizes: new Map(), madeBy: new Map(), sizedBy: new Set(), dummyOf: new Map(),
    conquest: { pools: new Map(), vehicleCompanies: new Map(), byUnit: new WeakMap(), crewed: new WeakSet() }
  });
  game.shooter = world.shooter = shooter;
  shooter.waves = new ShuttleWaves(shooter);
  const infantry = types.find(type => type.has('Company_Units') && companyTransport(type) &&
    shooter.leafTypes(type).every(unit => !shooter.isDummy(unit)) && shooter.addCompanyPool('trial', type, 0));
  assert(infantry);
  shooter.conquest.pools.clear();
  for (const gid of ['0:0', '0:1']) {
    battle.attacker.units.push({ gid, type: infantry.name });
    book.waiting.push({ gid, side: 0, type: infantry });
    world.ready[0].push(infantry);
  }
  battle.defender.units.push({ gid: 'g:0', type: infantry.name });
  shooter.conquestSetup();
  assert.equal(world.ready[0].length, 0, 'infantry cannot also arrive as a second company');
  assert.equal(book.waiting.length, 2);
  if (!orbital) return { shooter, world, game, infantry };
  const link = { game, shooter, inSpace: false, ready: true, goSpace() { this.inSpace = true; }, goSurface() { this.inSpace = false; } };
  link.fronts = new Fronts(link);
  link.companies = new CompanyFlights(link);
  shooter.link = link;
  return { shooter, world, game, link, infantry };
}

// A GC vehicle company larger than the available slots lands in several loads.
for (const orbital of [false, true]) {
  const { shooter, world, game } = battlefrontFixture(orbital);
  const battle = game.setup.campaign, rules = world.forceRules;
  const book = Object.assign(game.invasionBook, { transports: new Map(), absent: [], structures: new Map() });
  const company = types.find(type => type.has('Company_Units') && type.list('Company_Units').length >= 2 &&
    type.list('Company_Units').length === shooter.vehicleMembers(type).length &&
    shooter.vehicleMembers(type).every(member => member.tag === 'GroundVehicle'));
  assert(company);
  const size = shooter.vehicleMembers(company).length;
  const point = { x: 100, y: 100 };
  shooter.points = () => [point];
  shooter.heroRides = new WeakSet();
  world.nearestOpen = () => point;
  world.cantReinforce = () => null;
  world.spawn = async (name, x, y, heading, side, saved, from, members) => {
    const squads = members.map(type => ({ side, members: [{ side, type }] }));
    for (const squad of squads) shooter.crewed.add(squad);
    squads[0].mates = squads;
    return squads[0];
  };
  world.reinforce = async (side, name, x, y, heading, landed, options) => {
    const flight = { side, stage: 'land', pending: {}, craft: {}, ...options };
    world.transports.push(flight);
    return flight;
  };
  const reserves = vehicleReserves(world, book, battle);
  book.vehicles = reserves;
  assert.equal(shooter.vehicleCap(), 6);
  rules.setLimit('Vehicle', 1);
  const add = (force, gid) => {
    const record = { gid, type: company.name };
    force.units.push(record);
    return reserves.enqueue(record, force.side, company);
  };
  const defender = add(battle.defender, 'defending');
  const attacker = add(battle.attacker, 'invading');
  const waiting = add(battle.attacker, 'waiting');
  await reserves.deploy(defender, point, true);
  assert.equal(defender.vehicles.length, size - 1);
  assert.equal(shooter.vehicleRoom(1), 0);
  assert.equal(shooter.vehicleRoom(0), 1);
  assert(shooter.conquestHolds(1), 'a vehicle still able to land keeps its side in the fight');
  reserves.fill();
  reserves.fill();
  await Promise.resolve();
  assert.equal(world.transports.length, 1);
  assert.equal(shooter.vehicleRoom(0), 0);
  assert.equal(attacker.vehicles.length, size - 1);
  assert.equal(waiting.vehicles.length, size);
  const result = () => landInvasionResult(world, book, battle, 0);
  assert(result().alive.includes('defending'));
  assert(result().alive.includes('waiting'));
  if (orbital) assert(result().reserves.includes('invading'));
  world.transports[0].craft.dead = true;
  if (orbital) assert(!result().reserves.includes('invading'));
  const first = book.companies.get('defending')[0];
  first.members[0].dead = true;
  world.planetary = { cutOff: side => side === 0 };
  reserves.fill();
  await Promise.resolve();
  assert(!shooter.conquestHolds(1));
  assert.equal(world.transports.length, 1, 'no reinforcements through a blockade');
  assert.equal(book.companies.get('defending').length, 2);
  assert.equal(shooter.vehicleRoom(1), 0);
  rules.setLimit('Vehicle', -1);
  assert.equal(shooter.vehicleCap(), Infinity);
  world.planetary = null;
  reserves.fill();
  await Promise.resolve();
  assert.equal(book.companies.get('defending').length, size);
  assert.equal(world.transports.at(-1).vehicleMembers.length, size - 1);
  // The same slots cover a building garrison, including a partial group.
  const building = { side: 1, type: types.find(isSpawner), ...point, heading: 0 };
  const entry = { type: company, remaining: 1, start: 1, out: [] };
  world.units = [building];
  world.garrisons = new Map([[building, { entries: [entry], timer: 0 }]]);
  world.uncountedCompanies = new Set();
  world.garrisonBusy = 0;
  rules.setLimit('Vehicle', size - 1);
  await tickGarrisons(world, true);
  assert.equal(entry.remaining, 1);
  assert.equal(entry.out.length, 0);
  rules.setLimit('Vehicle', size);
  world.time += 60;
  await tickGarrisons(world);
  assert.equal(entry.partial.vehicles.length, size - 1);
  rules.setLimit('Vehicle', -1);
  world.time += 60;
  await tickGarrisons(world);
  assert.equal(entry.remaining, 0);
  assert.equal(entry.out[0].length, size);
}

for (const orbital of [false, true]) {
  const { shooter, world } = battlefrontFixture(orbital);
  const vehicle = types.find(type => type.has('Company_Units') && shooter.leafTypes(type).some(member =>
    member.tag === 'GroundVehicle') && shooter.sizeOf(type) === 0);
  assert(vehicle);
  const rules = world.forceRules;
  rules.setLimit('Soldier', 10);
  world.points = [];
  world.reinforcementPointAt = () => true;
  world.nearestOpen = () => ({ x: 0, y: 0 });
  world.reinforcementBlocked = () => false;
  shooter.respawns = [[], []];
  for (const side of [0, 1]) {
    const pool = [...shooter.conquest.pools.values()].find(record => record.side === side);
    const soldier = { side, speed: 5, foot: true, type: pool.units[0] };
    for (let i = 0; i < 8; i++) world.units.push({ ...soldier });
    world.units.push({ ...soldier, pilot: {} }, { ...soldier, inside: {} });
    assert.equal(world.popUsed(side), 9);
    const passenger = { side, who: 'peer', cls: { gid: pool.gid }, resolve() {} };
    shooter.waves.board = entry => entry;
    shooter.waves.add(passenger);
    assert(shooter.soldierFull(side));
    assert.equal(pool.pending, 1);
    shooter.waves.lose(passenger);
    assert.equal(pool.pending, 0);
    assert(!shooter.soldierFull(side));
    world.units.push({ ...soldier });
    shooter.respawns[side].push(world.time);
    assert.equal(world.cantReinforce(side, vehicle.name, 0, 0), null);
    assert.equal(await shooter.spawnClass({ gid: pool.gid }, {}, 0, side), null);
  }
  shooter.respawnBots();
  assert.deepEqual(shooter.respawns, [[], []]);
  rules.setLimit('Soldier', 15);
  world.transports.push({ side: 0, stage: 'land', typeName: vehicle.name });
  shooter.respawnBots();
  assert.deepEqual(shooter.respawns.map(queue => queue.length), [5, 5]);
}

{
  const { shooter, world, link, game, infantry } = battlefrontFixture();
  const soldier = { side: 0, speed: 5 };
  world.units.push(soldier);
  shooter.claimFor({ members: [soldier] }, '0:0');
  let cancelled = false;
  shooter.waves.queues[0] = [{ who: 'bot', done: () => { cancelled = true; } }];
  const transport = { side: 0, craft: {}, holder: {} };
  world.transports.push(transport);
  world.orbitalLaunch(transport);
  assert(transport.inOrbit);
  link.fronts.spaceDecided({ winner: 'defender' });
  assert(transport.recalled && !transport.inOrbit);
  assert(cancelled);
  assert.equal(shooter.tickets[0], 1);
  assert(world.planetary.cutOff(0), 'the rules of Battlefront leave a landing force cut off from orbit alone');
  assert.deepEqual(shooter.conquestClasses(0), []);
  assert(!shooter.conquestHolds(1));
  assert.equal(await shooter.rideBody({ members: [{}], crew: {} }, 0, null), null);
  const initial = shooter.tickets[1];
  shooter.trainCompany('local:0', infantry, 1);
  game.invasionBook.trained.push({ gid: 'local:0', type: infantry.name });
  assert(shooter.tickets[1] > initial);
  link.fronts.surfaceDecided(0);
  assert(game.won);
  assert.match(shooter.endTitle, /blockade/);
  const result = { alive: [], reserves: ['0:0', '0:1'] };
  shooter.conquestOutcome(result);
  assert.deepEqual(result.reserves, ['0:1']);
  assert(result.alive.includes('0:0'));
  assert(!result.alive.includes('local:0'));
}

{
  const { world, game, shooter, link } = battlefrontFixture();
  link.fronts.spaceDecided({ winner: 'attacker' });
  const building = { structure: true, type: factory, side: 1, builds: world.productionOptions(factory, 1) };
  world.units.push(building);
  const menu = productionMenu(world, 1);
  const offer = menu.options.find(option => !option.why);
  assert(offer);
  assert(orderCompany(world, 0, offer.name));
  assert(world.buy(building, db.type(offer.name), 1), 'the human commander cannot spend automatically');
  assert.equal(orderCompany(world, 1, offer.name), null);
  assert.equal(world.credits[1], menu.credits - offer.cost);
  assert.equal(world.queues[1].units.length, 1);
  building.dead = true;
  assert(orderCompany(world, 1, offer.name));
  shooter.income(60);
  assert.equal(world.credits[1], menu.credits - offer.cost);
  link.fronts.surfaceDecided(1);
  assert(game.won);
  assert.match(shooter.endTitle, /Space victory/);
}

{
  const { link, game, shooter } = battlefrontFixture();
  link.fronts.surfaceDecided(1);
  assert(link.inSpace && !game.over);
  link.fronts.spaceDecided({ winner: 'attacker' });
  assert(!link.inSpace && game.won);
  assert.match(shooter.endTitle, /Space victory/);
}

for (const orbit of ['attacker', 'defender']) for (const ground of [0, 1]) {
  for (const first of ['space', 'land']) for (const player of [0, 1]) {
    const { game, link, shooter } = battlefrontFixture();
    game.me = shooter.me = player;
    const spaceBattle = () => link.fronts.spaceDecided({ winner: orbit });
    const landBattle = () => link.fronts.surfaceDecided(ground);
    const [begin, finish] = first === 'space' ? [spaceBattle, landBattle] : [landBattle, spaceBattle];
    begin();
    assert.equal(game.won, undefined);
    finish();
    assert.equal(game.landWinner, ground);
    assert.equal(game.won, player === 0 ? ground === 0 || orbit === 'attacker' : ground === 1);
    assert(shooter.endTitle);
    assert(!link.inSpace);
  }
}

const arrivals = [];
const drops = ['hold', 'fly', 'dive'].map(stage => ({ stage, F: { side: 0, o: { inOrbit: true } },
  land: () => arrivals.push(stage), lost: () => {} }));
const recalled = drops.slice(0, 2).map(drop => drop.F.o);
const flights = Object.assign(Object.create(OrbitDrops.prototype), { drops });
flights.resolveOrbit({ cutOff: () => true });
assert.deepEqual(arrivals, ['dive']);
assert(recalled.every(transport => transport.recalled));
console.log('PASS Planetary RTS and Battlefront outcomes, blockade, retreats, shuttles, local production, tickets and campaign restore');
