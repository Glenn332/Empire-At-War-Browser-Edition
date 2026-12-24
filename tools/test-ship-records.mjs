// What a ship of a conquest remembers between battles, which a mod asks for with <Lasting_Damage> and <Ship_Ranks>: damage and
// rank onto the field, experience in the battle, the result back into the fleets, auto-resolve, saves, results from
// other players, and that nothing of it exists without the rules.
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
    bytes = key && archive.read(key);
  return new Response(bytes ? new Uint8Array(bytes) : null, { status: bytes ? 200 : 404 });
};
const THREE = await import('../public/vendor/three/build/three.module.js');
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const S = await import('../public/js/game/sim.js');
const R = await import('../public/js/game/shiprecords.js');
const { loadMap } = await import('../public/js/ted.js');
const { preloadModels } = await import('../public/js/model.js');
const { seedSim } = await import('../public/js/game/simrandom.js');
const { readModScripts } = await import('../public/js/game/gamemodes.js');
const { combinedRules } = await import('../public/js/game/battlerules.js');
const { battleResult, placeCampaignBattle } = await import('../public/js/game/campaignbattle.js');
const { loadCampaignData, startingGalaxy, snapshotGalaxy, applyGalaxy } = await import('../public/js/game/galaxy.js');
const { autoCombatant, resolveAutoBattle } = await import('../public/js/game/galacticautoresolve.js');

const near = (value, wanted, what) => assert.ok(Math.abs(value - wanted) <= 2e-3, `${what}: ${value}, not ${wanted}`);
const [script] = readModScripts(`<Mod_Scripts><Mod_Script Name="A"><Battle_Rules>
  <Lasting_Damage Auto_Resolve="0.5" />
  <Ship_Ranks Survive="50" Kill="30" Station="150">
    <Rank Name="Veteran" Experience="100" Fire_Rate="1.05" Shield_Regen="1.1" /><Rank Name="Regular" Experience="0" />
  </Ship_Ranks></Battle_Rules></Mod_Script></Mod_Scripts>`);
const rules = combinedRules([{ rules: script.rules, settings: {} }]);
assert.deepEqual(rules.lastingDamage, { autoResolve: 0.5 });
assert.deepEqual(rules.ranks.levels.map(level => level.name), ['Regular', 'Veteran'], 'the ranks come in order');
assert.equal(combinedRules([{ rules: readModScripts('<Mod_Scripts><Mod_Script Name="A"><Battle_Rules><Ship_Ranks /></Battle_Rules></Mod_Script></Mod_Scripts>')[0].rules, settings: {} }]), null, 'ranks without a rank are no rule');

const destroyer = db.type('Star_Destroyer'),
  cruiser = db.type('Calamari_Cruiser'),
  fighters = db.type('TIE_Fighter_Squadron'),
  names = new Set();
for (const type of [destroyer, cruiser, fighters]) S.modelsForType(type, null, names, new Set());
await preloadModels([...names].filter(Boolean));
const map = await loadMap('_MP_SPACE_ALDERAAN.TED');
const nothing = new Proxy(function () {}, { get: (target, key) => (key === Symbol.toPrimitive ? () => 0 : nothing), apply: () => undefined });

function fight(battleRules, empire, rebels) {
  S.resetEntityIds();
  seedSim(5);
  const sounds = [],
    audio = new Proxy({}, { get: (target, key) => (...values) => void sounds.push([key, ...values]) }),
    world = new S.World({ scene: new THREE.Scene(), fx: nothing, audio, map, battleRules });
  world.modelOpts = { headless: true };
  world.artReady = () => true;
  world.onEvent = () => {};
  world.fog = false;
  ['Empire', 'Rebel'].forEach((name, id) => world.addPlayer(new S.Player(id, world.addTeam(new S.Team(id, name)), { credits: 0, human: !id })));
  const setup = {
      planet: 0,
      attacker: { team: 0, units: empire.map((unit, index) => ({ gid: '0:' + index, ...unit })) },
      defender: { team: 1, units: rebels.map((unit, index) => ({ gid: '1:' + index, ...unit })) }
    },
    book = placeCampaignBattle(world, map, world.teams, setup);
  book.called = new Map();
  return { world, setup, book, sounds, result: () => battleResult(world, book, setup, world.teams[0]) };
}

// ---- without the rules ----
const points = destroyer.list('HardPoints').length,
  half = Array(points).fill(0.5);
half[0] = 0;
{
  const { book, result } = fight(null, [{ type: destroyer, kept: { hull: 0.4, points: half, experience: 500 } }], [{ type: cruiser }]),
    ship = book.entity.get('0:0');
  assert.equal(ship.health, ship.maxHealth, 'a ship starts whole');
  assert.equal(ship.earned, null);
  assert.equal(ship.shipRank, 0);
  assert.ok(!('kept' in result()), 'and the result says nothing');
}

// ---- onto the field ----
const battle = fight(rules, [{ type: destroyer, kept: { hull: 0.4, points: half, experience: 120 } }, { type: destroyer }, { type: fighters }], [{ type: cruiser }]);
{
  const { world, book, sounds } = battle,
    [veteran, fresh] = ['0:0', '0:1'].map(gid => book.entity.get(gid));
  near(veteran.health / veteran.maxHealth, 0.4, 'the hull');
  assert.equal(veteran.hardpoints.length, points);
  veteran.hardpoints.forEach((hardpoint, index) => {
    if (!hardpoint.destroyable) return;
    assert.equal(hardpoint.alive, index !== 0, 'hardpoint ' + index);
    if (index) near(hardpoint.health / hardpoint.maxHealth, 0.5, 'hardpoint ' + index);
  });
  assert.deepEqual(sounds.filter(([, name]) => /Hardpoint|Destroyed/i.test(String(name))), [], 'nobody calls out old damage');
  assert.equal(veteran.shipRank, 1);
  near(veteran.bonus.fireRate / fresh.bonus.fireRate, 1.05, 'a veteran fires faster');
  assert.equal(fresh.earned, 0);
  assert.equal(fresh.health, fresh.maxHealth);

  // two ships share a kill by the damage they did
  const target = book.entity.get('1:0'),
    worth = 30 * cruiser.num('Population_Value', 0);
  world.damage(target, 300, { from: veteran, damageType: 'Damage_Default' });
  world.damage(target, 100, { from: fresh, damageType: 'Damage_Default' });
  world.damage(fresh, 100, { from: veteran, damageType: 'Damage_Default' });
  world.kill(target);
  assert.deepEqual([veteran.earned, fresh.earned], [Math.round(worth * 0.75), Math.round(worth * 0.25)]);
  fresh.health = fresh.maxHealth * 0.7;
}

// ---- back to the map ----
const data = await loadCampaignData(),
  campaign = data.campaigns.get('SANDBOX_EQUAL_FOOTING_EMPIRE'),
  galaxyWith = units => {
    const galaxy = startingGalaxy(data, campaign);
    galaxy.fleets = [{ owner: 'Empire', planet: 0, slot: 0, leg: null, path: [], dest: -1, pos: null, units }];
    return galaxy;
  };
{
  const result = battle.result();
  assert.deepEqual(result.kept.map(([gid]) => gid), ['0:0', '0:1'], 'ships that came out; no squadrons');
  const records = [{ type: destroyer, kept: { hull: 0.4, points: half, experience: 120 } }, { type: destroyer }, { type: fighters }],
    galaxy = galaxyWith(records),
    promoted = R.takeKept(galaxy, JSON.parse(JSON.stringify(result)), null, rules);
  near(R.hullOf(records[1]), 0.7, 'the damage came home');
  assert.equal(R.lostHardpoints(records[0]), 1);
  const worth = 30 * cruiser.num('Population_Value', 0);
  assert.equal(records[0].kept.experience, 120 + 50 + Math.round(worth * 0.75));
  assert.equal(records[1].kept.experience, 50 + Math.round(worth * 0.25));
  assert.deepEqual(promoted.map(([record]) => record), records[1].kept.experience >= 100 ? [records[1]] : [], 'only a new rank is told');
  assert.equal(records[2].kept, undefined);

  // through a save, and gone with the mod
  const saved = JSON.parse(JSON.stringify(snapshotGalaxy(galaxy))),
    loaded = startingGalaxy(data, campaign);
  applyGalaxy(loaded, saved);
  assert.deepEqual(loaded.fleets[0].units[0].kept, records[0].kept);
  R.dropUnusedRecords(loaded, { lastingDamage: rules.lastingDamage });
  assert.equal(loaded.fleets[0].units[0].kept.experience, undefined);
  R.dropUnusedRecords(loaded, null);
  assert.ok(loaded.fleets[0].units.every(unit => !('kept' in unit)));

  // another player's result
  const roster = new Map([['0:0', {}]]);
  assert.deepEqual(R.checkedKept([['0:0', { hull: 0.5, points: [1] }, 10], ['9:9', null, 5], ['0:0', { hull: 7, points: [] }, 'x'], 'x'], roster), [
    ['0:0', { hull: 0.5, points: [1] }, 10],
    ['0:0', null, 0]
  ]);
}

// ---- repairs ----
{
  const record = { type: destroyer, kept: { hull: 0.4, points: [0, 0.5, 1] } };
  R.repair(record, 0.3, false);
  assert.deepEqual(record.kept, { hull: 0.7, points: [0, 0.8, 1] });
  R.repair(record, 0.3, true);
  assert.deepEqual(record.kept.points, [0.3, 1, 1]);
  R.repair(record, 0.7, true);
  assert.equal(record.kept, undefined, 'a whole ship remembers nothing');
}

// ---- the reserve: the strongest ship comes first, and its record comes back to the right place ----
{
  const reserve = Array.from({ length: 12 }, (none, index) => ({ type: destroyer, kept: { hull: index === 9 ? 0.9 : 0.3 + index / 100 } })),
    { world, book, result } = fight(rules, reserve, [{ type: cruiser }]),
    call = () => {
      const player = world.players[0],
        ship = world.spawn(destroyer, player, 0, 0, 0);
      player.reinforcements.splice(player.reinforcements.indexOf(destroyer), 1);
      if (!book.called.has(0)) book.called.set(0, []);
      book.called.get(0).push(ship);
      R.reinforcementArrived(world, book, ship, 0);
      return ship;
    };
  assert.ok(book.waiting.length >= 3, 'some wait: ' + book.waiting.length);
  const strongest = book.waiting.reduce((best, record) => (record.kept.hull > best.kept.hull ? record : best)),
    first = call(),
    second = call();
  near(first.health / first.maxHealth, strongest.kept.hull, 'the strongest came');
  assert.ok(second.health < first.health);
  first.health = first.maxHealth * 0.2;
  world.kill(second);
  const end = result(),
    lost = reserve.map((record, index) => '0:' + index).filter(gid => !end.alive.includes(gid));
  near(end.kept.find(([gid]) => gid === strongest.gid)[1].hull, 0.2, 'its new damage');
  assert.equal(lost.length, 1);
  assert.ok(book.waiting.find(record => record.gid === lost[0]).arrived === 2, 'and the one lost is the one that came second');
}

// ---- on the page of a player who joined, the ships are called by rank too ----
{
  const ship = unitName => ({ hardpoints: [], unitName, shipRank: 0 }),
    veteran = ship('Avenger'),
    recruit = ship('Devastator'),
    unnamed = ship(null),
    book = { entity: new Map([['0:0', veteran], ['0:1', recruit], ['1:0', unnamed]]) };
  R.nameRanks(book, { attacker: { units: [{ gid: '0:0', kept: { experience: 120 } }, { gid: '0:1' }, { gid: '0:2', kept: { experience: 120 } }] }, defender: { units: [{ gid: '1:0', kept: { experience: 120 } }] } }, rules.ranks);
  assert.deepEqual([veteran.unitName, recruit.unitName, unnamed.unitName], ['Avenger (Veteran)', 'Devastator', null]);
  assert.equal(veteran.shipRank, 0, 'what a rank does is for the host');
}

// ---- auto-resolve ----
{
  const whole = { type: destroyer },
    weak = { type: destroyer, kept: { hull: 0.5 } };
  near(autoCombatant(destroyer, 'Empire', { record: weak }).power / autoCombatant(destroyer, 'Empire', { record: whole }).power, 0.5, 'half a ship');
  const empire = [whole, { type: destroyer }, { type: destroyer }],
    contrast = new Map(),
    result = resolveAutoBattle(empire.map(record => autoCombatant(destroyer, 'Empire', { record })), [autoCombatant(cruiser, 'Rebel', { record: { type: cruiser } })], contrast, { space: true });
  R.keepAfterAutoBattle(result, rules);
  const alive = empire.filter(record => [...result.sides[0].alive].some(unit => unit.record === record));
  assert.ok(alive.length && alive.every(record => record.kept.experience === 50 && R.hullOf(record) <= 1), 'the survivors have experience');
}
console.log('ship records: ok');
