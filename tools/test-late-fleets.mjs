// Fleets that join a battle of a conquest while it is fought (<Late_Fleets>): how long they travel, who comes and when,
// the population limit, a side that retreats, saves, the way back to the map, auto-resolve, and that nothing of it
// happens without the rule, in multiplayer or in Battlefront battles.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';

const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)), []);
globalThis.fetch = async input => {
  const key = archive.resolve(decodeURIComponent(String(input).replace(/^asset\//, '').split('?')[0])),
    data = key && archive.read(key);
  return new Response(data ? new Uint8Array(data) : null, { status: data ? 200 : 404 });
};
const THREE = await import('../public/vendor/three/build/three.module.js');
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const S = await import('../public/js/game/sim.js');
const { loadMap } = await import('../public/js/ted.js');
const { preloadModels } = await import('../public/js/model.js');
const { seedSim } = await import('../public/js/game/simrandom.js');
const { loadCampaignData, startingGalaxy, applyGalaxy } = await import('../public/js/game/galaxy.js');
const { orderMove, stepFleets, LOGIC_FPS } = await import('../public/js/game/fleets.js');
const { GalacticGame } = await import('../public/js/game/galactic.js');
const { battleResult, placeCampaignBattle } = await import('../public/js/game/campaignbattle.js');
const { campaignSetup } = await import('../public/js/game/savegame.js');
const { readModScripts } = await import('../public/js/game/gamemodes.js');
const { combinedRules } = await import('../public/js/game/battlerules.js');
const { lateFleetLines } = await import('../public/js/game/latefleethud.js');
const L = await import('../public/js/game/latefleets.js');

const [script] = readModScripts('<Mod_Scripts><Mod_Script Name="A"><Battle_Rules><Late_Fleets Window="30" Battle_Seconds="10" Auto_Resolve="5" /></Battle_Rules></Mod_Script></Mod_Scripts>'),
  shipRules = combinedRules([{ rules: script.rules, settings: {} }]);
assert.deepEqual(shipRules, { lateFleets: { window: 30, battleSeconds: 10, autoResolve: 5 } });

// ---- the map ----
const data = await loadCampaignData(),
  campaign = data.campaigns.get('SANDBOX_EQUAL_FOOTING_EMPIRE');
const [destroyer, cruiser] = ['Star_Destroyer', 'Calamari_Cruiser'].map(name => db.type(name));
const same = (a, b) => a.toUpperCase() === b.toUpperCase();
const galaxyNow = () => {
  const galaxy = startingGalaxy(data, campaign),
    find = name => galaxy.players.find(player => same(player.faction, name)).faction;
  galaxy.fleets = [];
  return { galaxy, empire: find('Empire'), rebels: find('Rebel') };
};
const { galaxy, empire, rebels } = galaxyNow();
const target = galaxy.planets.find(planet => planet.owner === empire && !planet.background && galaxy.links[planet.index].some(link => galaxy.planets[link.to].owner === empire)),
  p = target.index,
  from = galaxy.links[p].find(link => galaxy.planets[link.to].owner === empire).to;
const fleet = (owner, planet, types) => {
  const made = { owner, planet, slot: 0, leg: null, path: [], dest: -1, pos: null, units: types.map((type, index) => ({ type, group: 0, unitName: type.name + index })) };
  galaxy.fleets.push(made);
  return made;
};
const here = fleet(empire, p, [destroyer]),
  foes = fleet(rebels, p, [cruiser]),
  late = fleet(empire, from, [destroyer, destroyer]);
const seconds = frames => frames / LOGIC_FPS;
assert.ok(orderMove(galaxy, late, p), 'the fleet leaves');
late.slot = 0;

// what the estimate says is when the fleet arrives
{
  const whole = L.secondsTo(galaxy, late, p);
  assert.ok(whole > 0 && Number.isFinite(whole));
  stepFleets(galaxy, 10, () => {});
  assert.ok(Math.abs(whole - L.secondsTo(galaxy, late, p) - seconds(10)) < 0.05);
  let frames = 0;
  const copy = structuredClone({ ...late, units: [] }),
    alone = { ...galaxy, fleets: [Object.assign(copy, { units: late.units })] },
    eta = L.secondsTo(alone, copy, p);
  while (copy.leg && frames < 1e5) {
    stepFleets(alone, 1, () => {});
    frames++;
  }
  assert.equal(copy.planet, p);
  assert.ok(Math.abs(seconds(frames) - eta) <= seconds(2), `${seconds(frames)} s, not ${eta}`);
  assert.equal(L.secondsTo(galaxy, late, from), Infinity, 'only where it goes');
  assert.equal(L.secondsTo(galaxy, here, p), Infinity, 'a fleet in orbit is no late fleet');
}
// 12 seconds out
const { leg } = late;
const setEta = wanted => {
  leg.t = 0;
  const all = L.secondsTo(galaxy, late, p);
  leg.t = (all - wanted) * LOGIC_FPS;
  for (let axis = 0; axis < 3; axis++) late.pos[axis] = leg.from[axis] + leg.dir[axis] * leg.speed * leg.t;
};
const map = await loadMap(target.type.str('Space_Tactical_Map').trim());

const stub = (state, extra = {}) =>
  Object.setPrototypeOf(
    {
      galaxy: state,
      me: empire,
      setup: {},
      shipRules,
      fleetViews: new Map(),
      victory: { superweaponBattle() {}, tacticalDeaths() {}, ownershipChanged() {} },
      autoResolveFor: () => ({ allowed: true }),
      techLevels: () => ({}),
      blackMarketOwned: () => ({}),
      view: { x: 0, y: 0 },
      cam: { pull: 0 },
      battles: { retreat() {} },
      battle: { p, attacker: rebels, defender: empire, mode: 'space' },
      ...extra
    },
    GalacticGame.prototype
  );
const setupOf = game => game.battleSetup().campaign;
setEta(12);
const setup = setupOf(stub(galaxy));
assert.equal(setup.lateFleets?.length, 1);
assert.equal(setup.lateFleets[0].side, 'defender');
assert.ok(Math.abs(setup.lateFleets[0].at - 120) <= 1, 'twelve seconds of travel are 120 of battle');
assert.equal(setup.lateFleets[0].units.length, 2);
assert.ok(setup.lateFleets[0].units.every(unit => unit.nid > 0));
for (const [what, extra] of [['without the rule', { shipRules: null }], ['in multiplayer', { mpBattles: {} }], ['in a story mission', { battle: { ...stub(galaxy).battle, linked: {} } }]])
  assert.equal(L.lateFleets(stub(galaxy, extra), stub(galaxy, extra).battle, () => [{}]).lateFleets, undefined, what);
galaxy.battleModes = { space: true };
assert.equal(L.lateFleetRules(stub(galaxy)), null, 'in Battlefront battles');
delete galaxy.battleModes;
setEta(31);
assert.equal(setupOf(stub(galaxy)).lateFleets, undefined, 'too far away');
setEta(12);

// ---- the battle ----
const models = new Set();
for (const type of [destroyer, cruiser]) S.modelsForType(type, null, models, new Set());
if (setup.defender.station) S.modelsForType(db.type(setup.defender.station), null, models, new Set());
await preloadModels([...models].filter(Boolean));
const nothing = new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => 0 : nothing), apply: () => undefined });
function fight(campaignSetupOf) {
  S.resetEntityIds();
  seedSim(5);
  const cb = structuredClone(campaignSetupOf),
    world = new S.World({ scene: new THREE.Scene(), fx: nothing, audio: nothing, map });
  world.modelOpts = { headless: true };
  world.artReady = () => true;
  world.onEvent = () => {};
  world.fog = false;
  [rebels, empire].forEach((name, id) => world.addPlayer(new S.Player(id, world.addTeam(new S.Team(id, name)), { credits: 0, human: id === 1 })));
  for (const side of [cb.attacker, cb.defender]) side.units = side.units.map(unit => ({ ...unit, type: db.type(unit.type) }));
  const book = placeCampaignBattle(world, map, world.teams, cb);
  book.called = new Map();
  const told = [];
  return { world, campaignBook: book, setup: { campaign: cb }, told, lateFleetCame: (...values) => told.push(values) };
}
const [first, second] = setup.lateFleets[0].units.map(unit => unit.gid),
  at = setup.lateFleets[0].at;
const battle = fight(setup);
{
  const { world, campaignBook: book } = battle,
    cb = battle.setup.campaign;
  world.time = at - 1;
  L.stepLateFleets(battle);
  assert.ok(!book.entity.has(first), 'not before its time');
  assert.deepEqual(lateFleetLines(cb, 1, world.time), ['Reinforcements in 0:01 (units: 2)']);
  assert.deepEqual(lateFleetLines(cb, 0, world.time), [], 'the enemy hears nothing');
  assert.ok(!('cameLate' in battleResult(world, book, cb, 1)));
  world.time = at;
  battle.retreat = { active: { player: world.players[1] } };
  L.stepLateFleets(battle);
  assert.ok(!book.entity.has(first), 'nobody joins a side that is leaving');
  battle.retreat = null;
  L.stepLateFleets(battle);
  L.stepLateFleets(battle);
  const ship = book.entity.get(first);
  assert.ok(ship && book.entity.has(second));
  assert.equal(battle.told.length, 1, 'it comes once');
  assert.equal(ship.unitName, 'Star_Destroyer0');
  assert.deepEqual(lateFleetLines(cb, 1, world.time + 1), ['Reinforcements have arrived']);
  assert.deepEqual(lateFleetLines(cb, 1, world.time + 10), []);
  const { x, y, toward } = book.anchors[1],
    { entry } = cb.lateFleets[0];
  assert.ok((entry.x - x) * (toward.x - x) + (entry.y - y) * (toward.y - y) < 0, 'behind where its side began');
}
// a save knows who came
{
  const saved = campaignSetup({ setup: battle.setup }).campaign;
  assert.equal(saved.lateFleets[0].arrived, at);
  assert.equal(saved.defender.units.length, 3);
  assert.ok(saved.defender.units.every(unit => typeof unit.type === 'string'));
  const again = fight(saved);
  again.world.time = at + 5;
  L.stepLateFleets(again);
  assert.equal(again.told.length, 0, 'a fleet that came does not come again');
}
// no room under the population limit
{
  const full = fight(setup),
    { world, campaignBook: book } = full,
    player = world.players[1];
  while (world.popRoom(player) >= 2 * S.spacePop(destroyer)) world.spawn(destroyer, player, 0, 0, 0);
  world.time = at;
  L.stepLateFleets(full);
  assert.ok(book.entity.has(first) && !book.entity.has(second));
  assert.deepEqual(book.waiting.map(record => [record.gid, record.team]), [[second, 1]]);
  assert.deepEqual(player.reinforcements, [destroyer]);
  assert.ok(battleResult(world, book, full.setup.campaign, 1).alive.includes(second), 'what waits survives');
}

// ---- back on the map ----
{
  const { world, campaignBook: book } = battle;
  world.kill(book.entity.get(second), null);
  const result = { mode: 'space', sides: [rebels, empire], victoryType: 1, ...battleResult(world, book, battle.setup.campaign, 1) };
  assert.deepEqual(result.cameLate, [first, second]);
  const back = startingGalaxy(data, campaign);
  applyGalaxy(back, setup.galaxy);
  const game = stub(back, { battle: null });
  game.applyResult(structuredClone(result));
  const ships = back.fleets.filter(one => one.planet === p && !one.leg && one.owner === empire).flatMap(one => one.units.map(unit => unit.unitName));
  assert.deepEqual(ships.sort(), ['Star_Destroyer0', 'Star_Destroyer0'], 'the fleet is in orbit without the ship it lost');

  const early = startingGalaxy(data, campaign);
  applyGalaxy(early, setup.galaxy);
  const { cameLate, ...without } = result;
  stub(early, { battle: null }).applyResult({ ...without, unitIds: result.unitIds.filter(([gid]) => !cameLate.includes(gid)) });
  assert.deepEqual(early.fleets.filter(one => one.leg).map(one => one.units.length), [2], 'a fleet that came too late travels on');
}
// auto-resolve
{
  setEta(12);
  L.joinNearby(stub(galaxy), p, [rebels, empire]);
  assert.ok(late.leg, 'twelve seconds are too far for an auto-resolved battle');
  setEta(4);
  L.joinNearby(stub(galaxy, { shipRules: null }), p, [rebels, empire]);
  assert.ok(late.leg, 'and nothing happens without the rule');
  L.joinNearby(stub(galaxy), p, [rebels, empire]);
  assert.ok(!late.leg && late.planet === p);
  assert.equal(foes.planet, p);
}
console.log('late fleets ok');
