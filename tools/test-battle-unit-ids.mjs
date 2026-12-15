import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';

// A galactic battle's result names units by where they stood when the battle began ('fleet:unit', 'g:i'). Fleets that
// share an orbit merge when a single-player galaxy is rebuilt after the battle, and multiplayer players go on moving
// fleets while others fight: the result must still reach the units that fought, and only those.
const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)), process.env.SWR_TEST_MOD ? [process.env.SWR_TEST_MOD] : []);
globalThis.fetch = async input => {
  const key = archive.resolve(decodeURIComponent(String(input).replace(/^asset\//, '').split('?')[0])),
    data = key && archive.read(key);
  return new Response(data ? new Uint8Array(data) : null, { status: data ? 200 : 404 });
};
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { loadCampaignData, startingGalaxy, applyGalaxy, forceKind } = await import('../public/js/game/galaxy.js');
const { GalacticGame } = await import('../public/js/game/galactic.js');
const { checkedResult, MpBattles } = await import('../public/js/game/galacticmpbattle.js');
const { GalacticBattles } = await import('../public/js/game/galacticbattles.js');
const { rosterUnitIds } = await import('../public/js/game/battleunits.js');

const data = await loadCampaignData(),
  campaign = [...data.campaigns.values()].find(c => c.list('Locations').length > 20);
const factions = [...new Set(startingGalaxy(data, campaign).players.map(p => p.faction))];
const [A, B] = factions;
const ships = [...db.types.values()].filter(t => forceKind(t) === 'starship');
const companies = [...db.types.values()].filter(t => forceKind(t) === 'company');
assert(ships.length >= 5 && companies.length >= 4, 'found ship and company types');

const stubGame = galaxy => {
  const game = {
    galaxy,
    me: A,
    setup: {},
    fleetViews: new Map(),
    victory: { superweaponBattle() {}, tacticalDeaths() {}, ownershipChanged() {} },
    retreated: [],
    autoResolveFor: () => ({ allowed: true }),
    techLevels: () => ({}),
    blackMarketOwned: () => ({}),
    view: { x: 0, y: 0 },
    cam: { pull: 0 }
  };
  game.battles = {
    retreat: (p, owner) => game.retreated.push(owner),
    landRecords: ids => GalacticBattles.prototype.landRecords.call({ game }, ids)
  };
  return Object.setPrototypeOf(game, GalacticGame.prototype);
};
const types = fleet => fleet.flatMap(f => f.units.map(u => u.type.name)).sort();
const at = (g, p, owner) => g.fleets.filter(f => f.planet === p && !f.leg && f.owner === owner);

// Space: the defender's ships sit in three fleets of one orbit (story spawns and starting forces stay apart until
// something merges them); the attacker comes in and retreats after one defending ship is destroyed.
const start = startingGalaxy(data, campaign),
  pl = start.planets.find(p => !p.background),
  p = pl.index;
pl.station = null;
pl.orbitalStructures = [];
const fleet = (owner, units) => ({ owner, planet: p, slot: 0, leg: null, path: [], dest: -1, pos: null, units: units.map(type => ({ type })) });
start.fleets = start.fleets.filter(f => f.planet !== p);
const elsewhere = start.fleets.length;
start.fleets.push(fleet(B, [ships[0]]), fleet(B, [ships[1]]), fleet(B, [ships[2]]), fleet(A, [ships[3], ships[4]]));
const game = stubGame(start);
game.battle = { p, attacker: A, defender: B, mode: 'space' };
const cb = GalacticGame.prototype.battleSetup.call(game).campaign;
assert(cb.attacker.units.length === 2 && cb.defender.units.length === 3);
assert(
  [...cb.attacker.units, ...cb.defender.units].every(u => Number.isInteger(u.nid) && u.nid > 0),
  'every roster entry carries the unit id'
);
assert.equal(rosterUnitIds(cb).length, 5);
const destroyed = cb.defender.units.find(u => u.type === ships[1].name).gid;
const result = {
  mode: 'space',
  planet: p,
  sides: [A, B],
  winner: 'defender',
  victoryType: 12,
  station: false,
  stationFought: null,
  orbitalFought: [],
  alive: [...cb.attacker.units, ...cb.defender.units].map(u => u.gid).filter(gid => gid !== destroyed),
  unitIds: rosterUnitIds(cb)
};

// Single player: the galaxy comes back from the battle's own snapshot, and loading it merges the fleets of one orbit.
{
  const back = startingGalaxy(data, campaign);
  applyGalaxy(back, cb.galaxy);
  const after = stubGame(back);
  GalacticGame.prototype.mergeFleets.call(after);
  assert.notEqual(back.fleets.length, cb.galaxy.fleets.length, 'loading the galaxy moved the fleets');
  GalacticGame.prototype.applyResult.call(after, structuredClone(result));
  assert.deepEqual(types(at(back, p, B)), [ships[0].name, ships[2].name].sort(), 'the defender keeps every ship that survived');
  assert.deepEqual(types(at(back, p, A)), [ships[3].name, ships[4].name].sort(), 'the retreating attacker keeps its ships');
  assert.deepEqual(after.retreated, [A], 'only the attacker leaves');
}

// Multiplayer: the galaxy is not rebuilt, but another fleet left the list while the battle was fought.
{
  const live = stubGame(start);
  start.fleets.splice(0, Math.min(3, elsewhere));
  GalacticGame.prototype.applyResult.call(live, structuredClone(result));
  assert.deepEqual(types(at(start, p, B)), [ships[0].name, ships[2].name].sort());
  assert.deepEqual(types(at(start, p, A)), [ships[3].name, ships[4].name].sort());
}

// The checked multiplayer result takes the unit ids from the battle's setup, not from what a player reported.
{
  const b = { p, mode: 'space', attacker: A, defender: B, setup: { campaign: cb } };
  const checked = checkedResult(start, b, { ...result, unitIds: [[destroyed, 999999]] });
  assert.deepEqual(checked.unitIds, rosterUnitIds(cb));
}

// The host has extra fleets elsewhere before combat. Its fleet positions and unit ids are
// different, and one of its fleet positions even names the opposite side on this client.
{
  const galaxy = startingGalaxy(data, campaign);
  const hero = ships.find(type => type.bool('Is_Named_Hero'));
  assert(hero, 'found a named space hero');
  galaxy.fleets = [fleet(A, [hero, ships[0], ships[0]]), fleet(B, [ships[1]])];
  const client = stubGame(galaxy);
  client.battle = { p, attacker: A, defender: B, mode: 'space' };
  client.battles = new GalacticBattles(client);
  client.battle.setup = client.battleSetup();
  const host = structuredClone(client.battle);
  const { attacker, defender } = host.setup.campaign;
  for (const entry of [...attacker.units, ...defender.units]) entry.nid += 35;
  attacker.units[0].type = db.type(attacker.units[0].type);
  attacker.units.forEach((entry, index) => (entry.gid = '1:' + index));
  defender.units[0].gid = '2:0';
  let command;
  const multiplayer = new MpBattles({ order: order => (command = order), message() {} });
  multiplayer.current = host;
  multiplayer.returned({ ...result, alive: ['1:0', '1:2', '2:0'], unitIds: rosterUnitIds(host.setup.campaign) });
  const checked = checkedResult(galaxy, client.battle, JSON.parse(JSON.stringify(command.r)));
  assert.deepEqual(checked.alive, ['0:0', '0:2', '1:0']);
  const survivors = [galaxy.fleets[0].units[0], galaxy.fleets[0].units[2]];
  client.applyResult(checked);
  assert.deepEqual(galaxy.fleets[0].units, survivors);
  assert.equal(galaxy.fleets[0].leg.a, p);
  assert.notEqual(galaxy.fleets[0].leg.b, p);
  assert.equal(galaxy.fleets[1].planet, p);
}

// A ship that was not in the battle (it came after the roster was made) is never lost with it.
{
  const g = startingGalaxy(data, campaign);
  g.fleets = [fleet(B, [ships[0]]), fleet(A, [ships[3]])];
  const local = stubGame(g);
  local.battle = { p, attacker: A, defender: B, mode: 'space' };
  const roster = GalacticGame.prototype.battleSetup.call(local).campaign;
  g.fleets[0].units.push({ type: ships[2] });
  GalacticGame.prototype.applyResult.call(local, {
    mode: 'space',
    planet: p,
    sides: [A, B],
    winner: 'defender',
    victoryType: 12,
    station: false,
    stationFought: null,
    orbitalFought: [],
    alive: roster.defender.units.map(u => u.gid),
    unitIds: rosterUnitIds(roster)
  });
  assert.deepEqual(types(at(g, p, B)), [ships[0].name, ships[2].name].sort());
  assert.deepEqual(types(at(g, p, A)), [], 'the attacker ship that fought and is not among the survivors is lost');
}

// Land: the defender's garrison list shifts before the result comes back; the attacker pulls back.
{
  const g = startingGalaxy(data, campaign),
    planet = g.planets[p];
  planet.owner = B;
  planet.groundStructures = [];
  planet.garrison = [companies[0], companies[1], companies[2]].map(type => ({ type, owner: B }));
  g.fleets = [{ ...fleet(A, []), units: [{ type: ships[3], carries: companies[3] }] }];
  const local = stubGame(g);
  local.battle = { p, attacker: A, defender: B, mode: 'land' };
  const roster = GalacticGame.prototype.landBattleSetup.call(local).campaign;
  assert.equal(roster.defender.units.length, 3);
  assert(roster.defender.units.every(u => u.nid > 0) && roster.attacker.units.every(u => u.nid > 0));
  // one garrison company leaves the planet before the battle ends (a script, another player's order)
  const gone = planet.garrison.shift();
  const lostGid = roster.defender.units.find(u => u.type === companies[1].name).gid;
  GalacticGame.prototype.applyResult.call(local, {
    mode: 'land',
    planet: p,
    sides: [A, B],
    winner: 'defender',
    participants: roster.attacker.units.map(u => u.gid),
    alive: [...roster.attacker.units, ...roster.defender.units].map(u => u.gid).filter(gid => gid !== lostGid),
    unitIds: rosterUnitIds(roster)
  });
  assert.deepEqual(
    planet.garrison.map(u => u.type.name),
    [companies[2].name],
    'the defender loses the company destroyed in the battle and keeps the one that survived'
  );
  assert(!gone.dead, 'the company that had left is untouched');
  assert.equal(at(g, p, A).flatMap(f => f.units).length, 1, 'the attacker keeps its surviving transport');
}

console.log('PASS: galactic battle results reach the units that fought, by id');
