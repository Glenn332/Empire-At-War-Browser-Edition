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
game.orbitalForces(game.battle);
const land = game.battleSetup();
const orbit = orbitalSpaceSetup(land);
assert.equal(land.orbitalRTS, true);
assert.equal(land.shooter, false);
assert.equal(orbit.spaceShooter, false);
assert.equal(orbit.spaceWorker, false);
assert.equal(orbit.campaign.planet, planet.index);
game.battle.mode = 'land';
const cleared = game.battleSetup().campaign.orbital.space;
const { campaignCheck } = await import('../public/js/game/spacecampaign.js');
let victor;
campaignCheck({
  setup: cleared,
  world: { teams: ['invader', 'defender'], units: [], squads: [] },
  tacticalVictory: {
    request: team => {
      victor = team;
    }
  }
});
assert.equal(victor, 'invader');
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
const company = [...db.types.values()].find(
  type => type.has('Company_Transport_Unit') && type.has('Company_Units') && type.list('Affiliation').includes('Rebel')
);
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
const results = [];
surface.end = won => results.push(won);
link.decided(true, false);
assert.deepEqual(results, []);
link.decided(false, true);
assert.deepEqual(results, [true]);
assert.match(link.title, /Land won .* Space lost/);
console.log('Campaign choices, save restoration, paired setups, shuttle arrival and loss passed');
