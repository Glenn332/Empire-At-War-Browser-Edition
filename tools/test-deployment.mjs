// The moment before a space battle of a conquest: what the object Deployment tells a script, what a script decides about
// the ships and what the battle makes of it, how long a battle waits, and that a battle nobody asks about is as always.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';

const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)), []);
const LUA = `
  function On_Battle_Preparing(planet, attacker, defender)
    asked = planet.Get_Type().Get_Name() .. " " .. attacker.Get_Faction_Name() .. " " .. defender.Get_Faction_Name()
    ships, limit, distance = Deployment.Get_Ships(defender), Deployment.Get_Population_Limit(defender), Deployment.Get_Distance()
    others = Deployment.Get_Ships(attacker)
    if fails then error("a mistake") end
    if show then
      Screen.Show("Plan", { Title = "Plan", On_Close = function() Screen.Hide("Plan") end, { Type = "Text", Text = "Plan" } })
      Deployment.Hold_For("Plan")
    end
    if decide then decide() end
  end
  function Reserve_First()
    Deployment.Set_Beginning(Find_Player("Empire"), { ships[table.getn(ships)].Id })
    Deployment.Set_Places({ { Id = ships[table.getn(ships)].Id, X = 100, Y = 300, Facing = 90 } })
  end
  function Far_Ahead()
    Deployment.Set_Places({ { Id = ships[1].Id, X = 0, Y = 100000, Facing = 0 } })
  end
  function Room() return Deployment.Make_Room({ { Id = ships[1].Id, X = 0, Y = 0, Facing = 0 }, { Id = ships[2].Id, X = 10, Y = 0, Facing = 0 } }, { ships[1].Id }, 5000) end
`;
const added = new Map([
  ['DATA\\XML\\MODSCRIPTS\\PLANNER.XML', '<Mod_Scripts><Mod_Script Name="Planner"><Galaxy_Script>Mods/Planner</Galaxy_Script></Mod_Script></Mod_Scripts>'],
  ['DATA\\SCRIPTS\\MODS\\PLANNER.LUA', LUA]
]);
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find?q=')) {
    const pattern = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return new Response(JSON.stringify([...added.keys(), ...archive.index.keys()].filter(name => pattern.test(name))));
  }
  const file = decodeURIComponent(path.replace(/^asset\//, '').split('?')[0]),
    own = added.get(file.replace(/\//g, '\\').toUpperCase());
  if (own !== undefined) return new Response(own);
  const key = archive.resolve(file),
    bytes = key && archive.read(key);
  return new Response(bytes ? new Uint8Array(bytes) : null, { status: bytes ? 200 : 404 });
};
globalThis.localStorage = { getItem: () => null, setItem() {} };

const THREE = await import('../public/vendor/three/build/three.module.js');
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const S = await import('../public/js/game/sim.js');
const { loadMap } = await import('../public/js/ted.js');
const { preloadModels } = await import('../public/js/model.js');
const { seedSim } = await import('../public/js/game/simrandom.js');
const { loadCampaignData, startingGalaxy } = await import('../public/js/game/galaxy.js');
const { GalacticStoryHost } = await import('../public/js/game/galacticstory.js');
const { readModScripts } = await import('../public/js/game/gamemodes.js');
const { acceptsOrder } = await import('../public/js/game/netorders.js');
const { chosenToBegin, makeRoom, touching } = await import('../public/js/game/fleetplacing.js');
const { allowed } = await import('../public/js/game/spaceauthority.js');
const { describeShip, noteArrival, offerReserve, shipsInReserve } = await import('../public/js/game/reservechoice.js');
const { reinforcementArrived } = await import('../public/js/game/shiprecords.js');
const { gatheringPlaces, placeCampaignBattle } = await import('../public/js/game/campaignbattle.js');

const data = await loadCampaignData(),
  galaxy = startingGalaxy(data, data.campaigns.get('SANDBOX_EQUAL_FOOTING_EMPIRE'));
const nothing = () => {};
const shown = new Map();
const game = {
  galaxy,
  galactic: true,
  me: galaxy.active,
  setup: {},
  scriptUI: { visibility: nothing, enable: nothing, text: nothing, icon: nothing, click: nothing },
  neutralizePopup: { open: nothing, close: nothing },
  onLoadCampaign: nothing,
  showStoryDialog: nothing,
  showScreenText: nothing,
  message: nothing,
  modeHud: nothing,
  modeMessage: nothing,
  modeScreen: (mode, id, screen, player) => (screen ? shown.set(id, { mode, player, ...screen }) : shown.delete(id)),
  audio: { speech: { replace: nothing, stopActive: nothing } },
  movies: { play: nothing, stop: nothing }
};
const host = await GalacticStoryHost.create(game, { modScripts: readModScripts([...added.values()][0]) });
host.mods.begin();
const scripts = host.mods,
  [inst] = scripts.running,
  run = code => host.vm.run(code, 'test', inst.env);
const value = name => host.vm.read(inst.env, name);

// ---- a fleet over the limit: more population than fits, a squadron and a ship without a population ----
const empire = galaxy.players.find(player => /^empire$/i.test(player.faction)).faction,
  rebels = galaxy.players.find(player => /^rebel$/i.test(player.faction)).faction,
  LIMIT = db.faction(empire).num('Space_Tactical_Unit_Cap', 0);
const destroyer = db.type('Star_Destroyer'),
  perShip = S.spacePop(destroyer),
  fleet = [...Array(Math.floor(LIMIT / perShip) + 2)].map((_, index) => ({ type: destroyer, unitName: index ? '' : 'Devastator', kept: { hull: index === 1 ? 0.5 : 1, experience: 0 } })),
  records = { [empire]: fleet, [rebels]: [{ type: db.type('Calamari_Cruiser') }] };
const roster = owner => records[owner].map((record, index) => ({ record, unit: { gid: `${owner}:${index}`, type: record.type.name, kept: record.kept, ...(record.unitName ? { unitName: record.unitName } : {}), pathfinder: false } }));
const planet = galaxy.planets.findIndex(candidate => !candidate.background),
  MAP = galaxy.planets[planet].type.str('Space_Tactical_Map').trim();
const wait = async battle => {
  for (let turn = 0; turn < 2000 && battle.preparing.loading; turn++) await new Promise(done => setTimeout(done, 5));
};
const prepare = async () => {
  const battle = { p: planet, attacker: rebels, defender: empire, mode: 'space' };
  assert.equal(scripts.battleReady(battle, roster, MAP), false, 'the battle waits while the ships are read');
  await wait(battle);
  return battle;
};
const setupOf = battle => {
  const units = owner => roster(owner).map(({ record, unit }) => ({ ...unit, ...battle.preparing.choiceFor(record), type: db.type(unit.type) }));
  return { planet, attacker: { team: 1, units: units(rebels) }, defender: { team: 0, units: units(empire) } };
};

// ---- what a script is told ----
{
  const battle = await prepare();
  assert.equal(scripts.battleReady(battle, roster, MAP), true, 'nobody holds the battle');
  assert.match(value('asked'), new RegExp(` ${rebels} ${empire}$`, 'i'));
  assert.equal(value('limit'), LIMIT);
  assert.ok(value('distance') > 500);
  assert.deepEqual([...host.errors], []);
  assert.deepEqual(setupOf(battle).defender.units.map(unit => [unit.begins, unit.place]), fleet.map(() => [undefined, undefined]), 'nothing was decided');
  assert.equal(scripts.preparing, null);
}

const nullProxy = new Proxy(function () {}, { get: (target, key) => (key === Symbol.toPrimitive ? () => 0 : nullProxy), apply: () => undefined });
const map = await loadMap(MAP),
  models = new Set();
for (const type of [destroyer, db.type('Calamari_Cruiser')]) S.modelsForType(type, null, models, new Set());
await preloadModels([...models].filter(Boolean));
function fight(setup, battleRules = null) {
  S.resetEntityIds();
  seedSim(5);
  const world = new S.World({ scene: new THREE.Scene(), fx: nullProxy, audio: nullProxy, map, battleRules });
  world.modelOpts = { headless: true };
  world.artReady = () => true;
  world.onEvent = nothing;
  world.fog = false;
  [empire, rebels].forEach((name, id) => world.addPlayer(new S.Player(id, world.addTeam(new S.Team(id, name)), { credits: 0, human: !id })));
  const book = placeCampaignBattle(world, map, world.teams, setup);
  book.called = new Map();
  return { world, book };
}
const spots = book => [...book.entity].map(([gid, ship]) => [gid, ship.x, ship.y, ship.heading]);

// ---- what the battle makes of a decision ----
const usual = fight(setupOf({ preparing: { choiceFor: () => undefined } }));
const last = `${empire}:${fleet.length - 1}`;
assert.ok(!usual.book.entity.has(last), 'the last ship waits by itself');
{
  run('decide = Reserve_First');
  const battle = await prepare(),
    { book } = fight(setupOf(battle));
  assert.deepEqual([...book.entity.keys()].filter(gid => gid.startsWith(empire)), [last], 'only the chosen ship begins');
  assert.equal(book.waiting.filter(unit => unit.team === 0).length, fleet.length - 1, 'the others wait');
  const { defend, entry } = gatheringPlaces(map),
    toEnemy = Math.atan2(entry.y - defend.y, entry.x - defend.x),
    ship = book.entity.get(last);
  assert.ok(Math.hypot(ship.x - (defend.x + 300 * Math.cos(toEnemy) + 100 * Math.sin(toEnemy)), ship.y - (defend.y + 300 * Math.sin(toEnemy) - 100 * Math.cos(toEnemy))) < 1, 'it stands where it was put');
  assert.ok(Math.cos(ship.heading - (toEnemy - Math.PI / 2)) > 0.999, 'turned to the right');
  const theirs = spots(book).filter(([gid]) => gid.startsWith(rebels));
  assert.deepEqual(theirs, spots(usual.book).filter(([gid]) => gid.startsWith(rebels)), 'the enemy is where they always are');
}
{
  run('decide = Far_Ahead');
  const battle = await prepare(),
    { book } = fight(setupOf(battle)),
    ship = book.entity.get(`${empire}:0`),
    enemy = book.entity.get(`${rebels}:0`);
  assert.ok(Math.hypot(ship.x - enemy.x, ship.y - enemy.y) > 0.3 * value('distance'), 'no ship begins near the enemy');
}

// ---- holding, closing and mistakes ----
{
  run('decide = nil show = true');
  const battle = await prepare();
  for (let turn = 0; turn < 3; turn++) assert.equal(scripts.battleReady(battle, roster, MAP), false, 'the battle waits for the screen');
  const screen = shown.get('Plan');
  scripts.input(screen.mode, screen.close, [], screen.player);
  assert.equal(scripts.battleReady(battle, roster, MAP), true, 'and begins once it is closed');
  run('show = nil fails = true');
  const broken = await prepare();
  assert.equal(scripts.battleReady(broken, roster, MAP), true, 'a mistake in a script does not stop the battle');
}

// ---- room ----
{
  const boxes = [...Array(30)].map((_, index) => ({ x: index, y: 0, facing: index * 20, length: 200, beam: 90 })),
    out = makeRoom(boxes, new Set([0]), 5000).map(box => ({ ...box, length: box.length - 4, beam: box.beam - 4 }));
  assert.deepEqual([out[0].x, out[0].y], [0, 0], 'the ship that was moved stays');
  for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) assert.ok(!touching(out[i], out[j]), `${i} and ${j} touch`);
}

// ---- who begins ----
{
  const unit = (id, begins, more) => ({ id, type: destroyer, begins, ...more }),
    all = [unit(1, false), unit(2, true), unit(3, true)],
    split = { field: all.slice(0, 2), waiting: all.slice(2) },
    none = () => false;
  assert.deepEqual(chosenToBegin(split, 2 * perShip, none).field.map(({ id }) => id), [2, 3]);
  assert.deepEqual(chosenToBegin(split, perShip, none).field.map(({ id }) => id), [2], 'the population limit holds');
  assert.equal(chosenToBegin(split, 2 * perShip, none, () => false), split, 'an empty choice is no choice');
  const led = { field: [unit(1, false, { pathfinder: true })], waiting: [unit(2, true)] };
  assert.equal(chosenToBegin(led, 9 * perShip, none), led, 'a pathfinder keeps the fleet together');
}

// ---- the ship that is picked comes ----
{
  const rules = { chooseReinforcements: true, lastingDamage: { autoResolve: 1 } },
    { world, book } = fight(setupOf({ preparing: { choiceFor: () => undefined } }), rules),
    waiting = shipsInReserve(book, 0, destroyer);
  assert.equal(waiting.length, 2);
  const weakest = waiting.at(-1);
  const ranks = { levels: [{ name: 'Regular', experience: 0 }, { name: 'Veteran', experience: 100 }] },
    power = destroyer.num('AI_Combat_Power', 0);
  assert.deepEqual(describeShip({ ...weakest, unitName: 'Avenger', kept: { hull: 0.5, experience: 120 } }, { ...rules, ranks }), [
    'Avenger',
    `Strength ${Math.round(power / 2)}/${power}`,
    'Hull 50%',
    '★ Veteran'
  ]);
  world.pickedShip = weakest.gid;
  const unit = world.spawn(destroyer, world.players[0], 0, 0, 0);
  assert.equal(reinforcementArrived(world, book, unit, 0), weakest);
  assert.ok(weakest.arrived);
  assert.deepEqual(shipsInReserve(book, 0, destroyer), [waiting[0]]);
  // a player who joined has no rules of their own in the battle: the host's come with the setup
  const entry = {},
    joiner = { setup: { hostRules: rules }, campaignBook: { waiting: [{ ...weakest, unitName: 'Avenger', arrived: 0 }], called: new Map([[0, [{ type: destroyer, unitName: '' }]]]) } };
  offerReserve({ game: joiner }, entry, destroyer, false);
  assert.equal(typeof entry.oncontextmenu, 'function', 'someone who joined can choose too');
  noteArrival(joiner, weakest.gid, 1);
  assert.deepEqual(shipsInReserve(joiner.campaignBook, 0, destroyer), []);
  assert.equal(joiner.campaignBook.called.get(0)[0].unitName, 'Avenger');
  assert.ok(allowed(['game', 'shipArrived', [weakest.gid, 1]]), 'the host tells which ship came');
  offerReserve({ game: { setup: {}, campaignBook: joiner.campaignBook } }, (entry.plain = {}), destroyer, false);
  assert.ok(!entry.plain.oncontextmenu, 'without such a mod there is nothing to choose');
  const lock = { playing: new Set([1]), game: {} },
    order = ship => acceptsOrder(lock, 1, { c: 'reinforce', type: destroyer.name, x: 0, y: 0, ship });
  assert.ok(order(undefined) && order('0:1'));
  assert.ok(!order({ id: 1 }), 'an order names a ship by its id');
}
console.log('deployment ok');
