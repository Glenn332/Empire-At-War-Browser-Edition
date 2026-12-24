import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';
const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)), []);
globalThis.fetch = async input => {
  const key = archive.resolve(
      decodeURIComponent(
        String(input)
          .replace(/^asset\//, '')
          .split('?')[0]
      )
    ),
    data = key && archive.read(key);
  return new Response(data ? new Uint8Array(data) : null, { status: data ? 200 : 404 });
};
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { loadCampaignData } = await import('../public/js/game/galaxy.js');
const { startingGalaxy, snapshotGalaxy, applyGalaxy } = await import('../public/js/game/galaxy.js');
const { GalacticGame } = await import('../public/js/game/galactic.js');

// A ship loss shifts the company to slot zero before the surface result is applied.
for (const persistent of [true, false]) {
  const company = { nid: 42 };
  const fleet = { planet: 1, units: [{ nid: 41 }, company] };
  let surfaceResult;
  const campaign = {
    galaxy: { fleets: [fleet] }, battles: { retreat() {} },
    applyResult(result) {
      if (result.mode === 'space') fleet.units.shift();
      else surfaceResult = result;
    }
  };
  GalacticGame.prototype.applyOrbitalResult.call(campaign, {
    mode: 'orbital',
    space: { mode: 'space', planet: 1, winner: 'attacker', sides: ['Empire', 'Rebel'] },
    land: { mode: 'land', planet: 1, participants: ['0:1'], alive: ['0:1'], reserves: ['0:1'],
      unitIds: persistent ? [['0:1', 42]] : [] }
  });
  for (const field of ['participants', 'alive', 'reserves'])
    assert.deepEqual(surfaceResult[field], [persistent ? '0:1' : '0:0']);
}
const { GalacticBattles } = await import('../public/js/game/galacticbattles.js');
const { applyGroundAutoResolve } = await import('../public/js/game/campaignsettings.js');
const { OrbitalRTS, orbitalSpaceSetup } = await import('../public/js/game/orbitalrts.js');
const { World, Team, Player } = await import('../public/js/game/sim.js');
const { orderMove } = await import('../public/js/game/orders.js');
const THREE = await import('three');
const data = await loadCampaignData();
const campaign = data.campaigns.get('SANDBOX_EQUAL_FOOTING_REBEL');
const galaxy = startingGalaxy(data, campaign);
const game = Object.assign(Object.create(GalacticGame.prototype), {
  galaxy,
  setup: {},
  pendingBattle: { allowed: () => false },
  me: 'Rebel',
  viewSnap: () => ({}),
  galacticPerceptions: () => ({}),
  globalValues: () => ({})
});
game.battles = new GalacticBattles(game);
const planet = galaxy.planets.find(candidate => candidate.owner === 'Empire' && candidate.type.str('Land_Tactical_Map'));
game.battle = { p: planet.index, attacker: game.me, defender: planet.owner, mode: 'space' };
applyGroundAutoResolve(galaxy, { options: { battleModes: { land: true } } });
assert.equal(game.orbitalWanted(game.battle), false);
assert.equal(game.battleSetup().spaceShooter, false);
assert.equal(game.landBattleSetup().shooter, true);
galaxy.battleModes = { space: true };
assert.equal(game.battleSetup().spaceShooter, true);
assert.equal(game.landBattleSetup().shooter, false);
galaxy.battleModes = { land: true, space: true, rts: true };
const saved = snapshotGalaxy(galaxy);
applyGalaxy(galaxy, saved);
applyGroundAutoResolve(galaxy, { restore: saved, options: { battleModes: {} } });
assert.equal(game.orbitalWanted(game.battle), true);
const company = [...db.types.values()].find(
  type => type.has('Company_Transport_Unit') && type.has('Company_Units') && type.list('Affiliation').includes('Rebel')
);
const { companyTransport } = await import('../public/js/game/invasion.js');
galaxy.fleets.push({ planet: planet.index, owner: game.me, path: [], units: [{ type: companyTransport(company), carries: company, owner: game.me }] });
const { PendingBattle } = await import('../public/js/game/galacticpending.js');

const { standaloneSpace } = await import('../public/js/game/orbitlink.js');
function invadeHypori(escorted, modes = { rts: true }) {
  const galaxy = startingGalaxy(data, campaign);
  const planet = galaxy.planets.find(candidate => candidate.type.name.toUpperCase() === 'HYPORI');
  const invasion = Object.assign(Object.create(GalacticGame.prototype), {
    galaxy,
    setup: {},
    me: 'Rebel',
    viewSnap: () => ({}),
    galacticPerceptions: () => ({}),
    globalValues: () => ({}),
    setFastForward() {},
    planetInfo: { close() {} },
    select() {},
    fadeEl: {},
    ai: { plans: {}, controllers: new Map() }
  });
  Object.defineProperty(invasion, 'noSave', { value: true });
  invasion.battles = new GalacticBattles(invasion);
  invasion.pendingBattle = new PendingBattle(invasion);
  invasion.battles.dirty.clear();
  const brigade = db.type('Rebel_Light_Tank_Brigade');
  const units = [{ type: companyTransport(brigade), carries: brigade, owner: invasion.me }];
  const fleet = { planet: planet.index, owner: invasion.me, path: [], units };
  galaxy.fleets.push(fleet);
  assert.equal(invasion.surfaceRaid(fleet, planet.index), true);
  galaxy.battleModes = modes;
  assert.equal(invasion.surfaceRaid(fleet, planet.index), false);
  if (escorted) units.push({ type: db.type('Calamari_Cruiser'), owner: invasion.me });
  invasion.checkConflict(fleet, planet.index);
  invasion.battles.update();
  return invasion.battleSetup();
}

const convoy = invadeHypori(false);
assert.equal(convoy.mode, 'space');
assert.equal(convoy.campaign.attacker.units.length, 1);
assert.ok(db.type(convoy.campaign.attacker.units[0].type).bool('Hyperspace'));
const paired = invadeHypori(true);
assert.equal(paired.orbitalRTS, true);
assert.equal(paired.campaign.orbital.from, 'space');
const hypori = new OrbitalRTS({ setup: paired, world: {} });
assert.deepEqual(hypori.spaceSetup.campaign.attacker.units.map(unit => unit.type), ['Calamari_Cruiser']);
const fallback = standaloneSpace(paired);
assert.equal(fallback.orbitalSpace, false);
assert.deepEqual(fallback.campaign.attacker.units.map(unit => unit.type), [convoy.campaign.attacker.units[0].type, 'Calamari_Cruiser']);

const battlefrontConvoy = invadeHypori(false, { orbital: true });
assert.equal(battlefrontConvoy.mode, 'space');
assert.equal(battlefrontConvoy.spaceShooter, true);
assert.deepEqual(battlefrontConvoy.campaign.attacker.units, convoy.campaign.attacker.units);
const battlefrontPair = invadeHypori(true, { orbital: true });
assert.ok(battlefrontPair.shooter && battlefrontPair.campaign.orbital.space.spaceShooter);
const battlefrontFallback = standaloneSpace(battlefrontPair);
assert.ok(battlefrontFallback.spaceShooter && !battlefrontFallback.orbitalSpace);
assert.deepEqual(battlefrontFallback.campaign.attacker.units, fallback.campaign.attacker.units);

const { MpBattles } = await import('../public/js/game/galacticmpbattle.js');
const { runCommand } = await import('../public/js/game/galacticnet.js');
game.net = { lock: { hostPlayer: 0 } };
game.setup.net = { me: 0, session: {} };
game.setup.players = ['Rebel', 'Empire'].map((faction, peer) => ({ faction, peer, human: true }));
game.isHuman = faction => game.setup.players.some(player => player.faction === faction);
game.playable = () => true;
game.playerName = faction => faction;
game.actingPid = 1;
runCommand(game, 'Empire', { c: 'battleModes', modes: { orbital: true } });
assert.equal(galaxy.battleModes.rts, true);
game.actingPid = 0;
runCommand(game, 'Rebel', { c: 'battleModes', modes: { orbital: true } });
assert.equal(galaxy.battleModes.rts, false);
runCommand(game, 'Rebel', { c: 'battleModes', modes: { rts: true } });
assert.equal(game.orbitalWanted(game.battle), true);
game.orbitalForces(game.battle);
assert.ok(!game.battle.orbital);
assert.ok(game.battleSetup().campaign.attacker.units.some(unit => unit.type === companyTransport(company).name));
galaxy.fleets.at(-1).units.push({ type: db.type('Calamari_Cruiser'), owner: game.me });
game.orbitalForces(game.battle);
new MpBattles(game).begin(game.battle);
const land = game.battle.setup;
assert.equal(land.net.me, 0);
assert.ok(!land.shooterNet && !land.orbitalNet);
const orbit = orbitalSpaceSetup(land);
// Only the parent has the session that sends multiplayer loading progress.
const { showLoadScreen } = await import('../public/js/game/loadscreen.js');
const embedded = { ...orbit, net: { me: land.net.me, spectators: land.net.spectators } };
let dialogOpened = false;
globalThis.document = {
  get body() {
    dialogOpened = true;
    throw new Error('Unexpected loading dialog in the space frame');
  }
};
try {
  assert.equal(await showLoadScreen({ setup: embedded, land: false }), null);
  assert.equal(dialogOpened, false);
} finally {
  delete globalThis.document;
}
assert.equal(land.orbitalRTS, true);
assert.equal(land.shooter, false);
assert.equal(orbit.spaceShooter, false);
assert.deepEqual(orbit.players.map(player => player.peer), [0, 1]);
assert.deepEqual(land.players.map(player => player.peer), [0, 1]);
assert.notEqual(land.seed, orbit.seed);
assert.equal(orbit.spaceWorker, false);
assert.equal(orbit.campaign.planet, planet.index);
const invasion = game.battle;
game.battle = { ...invasion, mode: 'land', orbital: false };
assert.equal(game.orbitalWanted(game.battle), false);
assert.ok(!game.landBattleSetup().orbitalRTS);
game.battle = invasion;
galaxy.battleModes = { orbital: true };
const battlefront = game.battleSetup();
assert.ok(battlefront.shooter && battlefront.campaign.orbital.space.spaceShooter);
const terrain = { size: 101, heights: new Float32Array(101 * 101) };
const surface = {
  world: { units: [], squads: [], terrain },
  terrain,
  factions: ['Rebel', 'Empire'],
  setup: { orbitalRTS: true },
  say() {},
  keys: new Set(),
  me: 0
};
const link = new OrbitalRTS(surface);
const space = new World({ scene: new THREE.Scene(), map: { playMin: [-4000, -4000], playMax: [4000, 4000] } });
for (const [index, faction] of surface.factions.entries()) space.addPlayer(new Player(index, space.addTeam(new Team(index, faction))));
link.frame = { contentWindow: { addEventListener() {} } };
const shuttle = () => ({ side: 0, x: 800, y: 1200, hold: 0, typeName: company.name, craft: { squad: {} }, holder: { visible: true } });
const { tacticalKeys, keysOf } = await import('../public/js/game/keybinds.js');
assert.deepEqual(keysOf('ORBITAL_MAP'), ['KeyM']);
assert.deepEqual(tacticalKeys('MOVE', surface.setup), ['Shift+KeyM']);
assert.deepEqual(tacticalKeys('MOVE', {}), ['KeyM']);
const first = shuttle();
surface.world.orbitalLaunch(first);
assert.ok(first.inOrbit && !first.holder.visible);
link.join({ world: space, fetchArt: async () => {} }, { THREE, db, orderMove });
await Promise.resolve();
assert.equal(link.drops.drops.length, 1);
link.drops.step(0.1);
const flight = link.drops.drops[0];
assert.ok(space.units.includes(flight.unit));
assert.equal(surface.world.units.length, 0);
Object.assign(flight.unit, flight.to);
link.drops.step(0.1);
link.drops.step(10);
assert.ok(!first.inOrbit && first.holder.visible);
assert.equal(surface.world.units[0], first.craft);
assert.ok(flight.unit.dead && flight.unit.leftSpace);
const second = shuttle();
surface.world.orbitalLaunch(second);
await Promise.resolve();
link.drops.step(0.1);
link.drops.drops[0].unit.dead = true;
link.drops.step(0.1);
assert.ok(second.craft.dead && !second.inOrbit);
assert.equal(surface.world.units.length, 1);
surface.begun = true;
link.space.ui = { keys: new Set() };
link.overview = {
  open: false,
  toggle() { this.open = !this.open; }
};
const press = (code, shiftKey = false) => link.key({ code, shiftKey, preventDefault() {}, stopImmediatePropagation() {} });
for (const inSpace of [true, false]) {
  link.inSpace = inSpace;
  press('KeyM', true);
  assert.equal(link.overview.open, false);
  press('KeyM');
  assert.equal(link.overview.open, true);
  press('Escape');
  assert.equal(link.overview.open, false);
}
delete link.overview;
// Loading a transport can delay a tick, but only the simulation can launch it.
surface.lock = {};
link.space.settle = () => {};
link.space.artHeld = () => false;
let finishLoading;
link.companies.loading.clear();
link.space.fetchArt = () => new Promise(resolve => { finishLoading = resolve; });
const waiting = shuttle();
surface.world.orbitalLaunch(waiting);
assert.equal(link.prepareTick(), false);
finishLoading();
await Promise.resolve();
assert.equal(link.drops.drops.length, 0);
assert.ok(link.prepareTick());
assert.equal(link.drops.drops[0].F.o, waiting);
const { frontRules } = await import('./front-rules.mjs');
(await frontRules())(Object.assign(surface, { teams: [0, 1], myTeam: 0 }));
const results = [];
surface.end = won => results.push(won);
link.fronts.spaceWon(space.teams[1]);
assert.ok(!waiting.inOrbit);
assert.deepEqual(results, []);
link.fronts.surfaceWon(0);
assert.deepEqual(results, [true]);
assert.match(link.fronts.title, /Land won .* Space lost/);
console.log('Campaign choices, paired setups, shuttle arrival, loading and loss passed');
