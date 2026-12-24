// Types a mod's script makes during a conquest (madetypes.js): making them, the rules of their base, building, refits,
// saves, what is refused, a battle with a weapon placed on the hull, and that nothing of it exists without them.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';

const XML = 'Data/XML/ModScripts/Maker.xml',
  LUA = 'Data/Scripts/Mods/Maker.lua';
const MOD = {
  [XML]: '<Mod_Scripts><Mod_Script Name="Maker"><Galaxy_Script>Mods/Maker</Galaxy_Script></Mod_Script></Mod_Scripts>',
  [LUA]: `
  heard = {}
  function Make(name)
    local base = Types.Find("Victory_Destroyer")
    return Types.Make({
      Name = name, Based_On = base, Text = "Test ship",
      Tags = { Build_Cost_Credits = 1234, Max_Speed = 9, HardPoints = { "MY_EMPTY", "MY_GUN" } },
      Hardpoints = {
        { Name = "MY_EMPTY", Based_On = Types.Get_Hardpoints(base)[1], Tags = { Type = "HARD_POINT_DUMMY_ART", Fire_Projectile_Type = "", Is_Targetable = false, Is_Destroyable = false } },
        { Name = "MY_GUN", Based_On = Types.Get_Hardpoints(base)[1], Tags = {
          Model_To_Attach = "", Collision_Mesh = "", Turret_Bone_Name = "", Barrel_Bone_Name = "", Attachment_Bone = "MY_PLACE", Fire_Bone_A = "MY_PLACE", Fire_Bone_B = "MY_PLACE",
          Fire_Cone_Width = 90, Fire_Cone_Height = 90 } }
      },
      Places = { { Name = "MY_PLACE", X = 60, Y = 0, Z = 20, Yaw = 0 } },
      Abilities = { "STAR_DESTROYER:TRACTOR_BEAM" }
    })
  end
  function Look(player)
    local names, ground = {}, Types.Find_Buildable(player, "Ground")
    for _, type in ipairs(ground) do names[type.Get_Name()] = true end
    -- a list ten tables down, and a table that holds itself
    local deep = { Type = "Text", Text = "bottom" }
    for level = 1, 10 do deep = { Type = "Row", deep } end
    local around = { Type = "Text", Text = "around" }
    around.Color = around
    Screen.Show("Deep", { deep, around })
    return { names = names, ship = table.getn(Types.Find_Buildable(player, "Space")), ability = Types.Get_Abilities(Types.Find("Star_Destroyer"))[1] }
  end
  function On_Galaxy_Start()
    ship = Make("MY_SHIP")
    twice = Make("MY_SHIP")
    problem = Types.Get_Problem()
  end
  function On_Refit_Finished(done, type) table.insert(heard, tostring(done) .. " " .. type.Get_Name()) end
`
};
const added = new Map(Object.entries(MOD).map(([file, text]) => [file.replace(/\//g, '\\').toUpperCase(), text]));
const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)), []);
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
const M = await import('../public/js/game/madetypes.js');
const { dataFingerprint } = await import('../public/js/game/datafingerprint.js');
const P = await import('../public/js/game/galacticproduction.js');
const { loadCampaignData, startingGalaxy, snapshotGalaxy, applyGalaxy, stampIds } = await import('../public/js/game/galaxy.js');
const { stepVisibility } = await import('../public/js/game/galacticfog.js');
const { GalacticStoryHost } = await import('../public/js/game/galacticstory.js');
const { readModScripts } = await import('../public/js/game/gamemodes.js');

const data = await loadCampaignData(),
  galaxy = startingGalaxy(data, data.campaigns.get('SANDBOX_EQUAL_FOOTING_EMPIRE')),
  me = galaxy.active,
  own = galaxy.players.find(player => player.faction === me);
stepVisibility(galaxy, me);
const saved = () => JSON.parse(JSON.stringify(snapshotGalaxy(galaxy)));
const typeCount = db.types.size,
  pointCount = db.hardpoints.size;

// ---- nothing without a made type ----
assert.ok(!('madeTypes' in saved()), 'a save has nothing of it');
const base = db.type('Victory_Destroyer');
assert.equal(M.baseOf(base), base);
assert.equal(M.madeVersion(), 0);

// ---- made by a script ----
const game = {
  galaxy,
  galactic: true,
  me,
  setup: {},
  scriptUI: { visibility() {}, enable() {}, text() {}, icon() {}, click() {} },
  neutralizePopup: { open() {}, close() {} },
  onLoadCampaign() {},
  showStoryDialog() {},
  showScreenText() {},
  message() {},
  modeHud() {},
  modeScreen: (mode, id, screen) => (game.screen = screen),
  modeMessage() {},
  audio: { speech: { replace() {}, stopActive() {} } },
  movies: { play() {}, stop() {} }
};
const host = await GalacticStoryHost.create(game, { modScripts: readModScripts(MOD[XML]) });
host.mods.begin();
assert.deepEqual([...host.errors], []);
const ship = db.type('MY_SHIP');
assert.ok(ship);
assert.equal(db.t(ship.str('Text_ID')), 'Test ship');
assert.equal(ship.num('Max_Speed'), 9);
assert.equal(ship.num('Tactical_Health'), base.num('Tactical_Health'), 'the rest is that of the base');
assert.equal(M.baseOf(ship), base);
assert.equal(galaxy.madeTypes.length, 1, 'a second type of the same name is refused');
assert.deepEqual(M.activatedAbilities(ship).map(M.abilityKind), ['TRACTOR_BEAM']);
assert.ok(M.abilityDetails(ship, M.activatedAbilities(ship)[0]), 'with what the ability works with');

// ---- what a planet can build, what an ability is, and screens many tables deep ----
{
  const { error, value } = host.vm.call(host.mods.running[0].env, 'Look', host.player(me));
  assert.ok(!error, error);
  const ground = new Set(galaxy.planets.filter(planet => planet.owner === me).flatMap(planet => P.availableUnits(galaxy, planet.index, me, 'ground').map(type => type.name.toUpperCase())));
  assert.ok(ground.size && value.ship > 0);
  assert.deepEqual(Object.keys(value.names).sort(), [...ground].sort());
  const [ability] = M.activatedAbilities(db.type('Star_Destroyer'));
  assert.deepEqual([value.ability.Kind, value.ability.Recharge, value.ability.Duration, value.ability.From_Black_Market], [M.abilityKind(ability), ability.num('Recharge_Seconds', 0), ability.num('Expiration_Seconds', 0), false]);
  assert.ok(value.ability.Name && !/_/.test(value.ability.Name));
  host.mods.update(1);
  let element = game.screen.children[0];
  while (element.children) [element] = element.children;
  assert.equal(element.text, 'bottom');
  assert.equal(game.screen.children[1].text, 'around');
}

// ---- what is refused ----
for (const [raw, wanted] of [
  [{ name: 'a b', base: base.name }, /letters/],
  [{ name: 'A', base: 'NO_SUCH' }, /no type/],
  [{ name: 'A', base: 'MY_SHIP' }, /itself/],
  [{ name: 'STAR_DESTROYER', base: base.name }, /already/],
  [{ name: 'A', base: base.name, parts: [{ name: 'MY_GUN', base: 'MY_GUN' }] }, /already/],
  [{ name: 'A', base: base.name, parts: [{ name: 'B', base: 'NO_SUCH' }] }, /no known base/],
  [null, /letters/]
])
  assert.match(M.makeType(galaxy, raw), wanted);
assert.equal(db.types.size, typeCount + 1);

// ---- building, by the rules of the base ----
own.credits = 100000;
const at = galaxy.planets.find(planet => planet.owner === me && P.availableUnits(galaxy, planet.index, me, 'space').includes(ship)),
  offered = () => P.availableUnits(galaxy, at.index, me, 'space');
assert.ok(offered().includes(base) && offered().includes(ship));
own.lockedTypes = [...(own.lockedTypes || []), 'VICTORY_DESTROYER'];
assert.ok(!offered().includes(ship), 'a lock on the base counts');
own.lockedTypes.pop();
at.production.space.length = 0;
assert.equal(P.queueUnit(galaxy, at.index, me, ship), null);
assert.ok(M.typeInUse(galaxy, ship) && !M.removeType(galaxy, ship), 'what is being built stays');
const [built] = P.stepProduction(galaxy, 1e5);
assert.equal(built.record.type, ship);

// ---- refits ----
stampIds(galaxy);
const refit = { nid: built.record.nid },
  before = own.credits,
  counts = JSON.stringify(own.builtCounts);
assert.ok(P.refitBlock(galaxy, at.index, me, refit, ship), 'it already is one');
assert.ok(P.refitBlock(galaxy, at.index, me, refit, db.type('Star_Destroyer')), 'another hull is no refit');
assert.equal(P.queueRefit(galaxy, at.index, me, refit, base, 500, 10), null);
assert.equal(own.credits, before - 500);
assert.ok(P.queueRefit(galaxy, at.index, me, refit, base, 500, 10), 'only once at a time');
built.record.kept = { hull: 0.5, experience: 40 };
let [done] = P.stepProduction(galaxy, 1e5);
assert.ok(done.refit && done.done);
assert.equal(built.record.type, base);
assert.deepEqual(built.record.kept, { experience: 40 }, 'it comes out whole');
assert.equal(JSON.stringify(own.builtCounts), counts, 'a refit is no new ship');
assert.equal(host.object(built.record, at, me).Get_Type().Get_Name(), 'VICTORY_DESTROYER');
P.queueRefit(galaxy, at.index, me, refit, ship, 500, 10);
const fleet = galaxy.fleets.find(candidate => candidate.units.includes(built.record)),
  left = own.credits;
fleet.units.splice(fleet.units.indexOf(built.record), 1);
[done] = P.stepProduction(galaxy, 1e5);
assert.ok(done.refit && !done.done);
assert.equal(own.credits, left + 500, 'the price comes back when the ship has left');
built.record.type = ship;
fleet.units.push(built.record);

// ---- retired, saved and removed ----
M.retireType(galaxy, ship, true);
assert.equal(db.type('MY_SHIP'), ship, 'it stays the same object');
assert.ok(!offered().includes(ship));
assert.ok(P.queueUnit(galaxy, at.index, me, ship));
const save = saved();
M.useMadeTypes([]);
assert.deepEqual([db.types.size, db.hardpoints.size, db.type('MY_SHIP')], [typeCount, pointCount, undefined], 'another conquest has none of it');
M.useMadeTypes(save.madeTypes);
const again = startingGalaxy(data, data.campaigns.get('SANDBOX_EQUAL_FOOTING_EMPIRE'));
applyGalaxy(again, save);
const restored = db.type('MY_SHIP');
assert.ok(again.fleets.some(candidate => candidate.units.some(unit => unit.type === restored)));
assert.ok(M.isRetired(restored));
applyGalaxy(again, save);
assert.equal(db.type('MY_SHIP'), restored, 'an update of the map does not make it anew');
M.retireType(again, restored, false);

// ---- in a battle: the placed gun fires to port only, the emptied slot not at all ----
const S = await import('../public/js/game/sim.js');
const { loadMap } = await import('../public/js/ted.js');
const { preloadModels } = await import('../public/js/model.js');
const { seedSim } = await import('../public/js/game/simrandom.js');
const enemy = db.type('Calamari_Cruiser'),
  names = new Set();
for (const type of [restored, enemy]) S.modelsForType(type, null, names, new Set());
await preloadModels([...names].filter(Boolean));
const map = await loadMap('_MP_SPACE_ALDERAAN.TED');
const nothing = new Proxy(function () {}, { get: (target, key) => (key === Symbol.toPrimitive ? () => 0 : nothing), apply: () => undefined });
async function shots(side) {
  S.resetEntityIds();
  seedSim(3);
  const world = new S.World({ scene: new THREE.Scene(), fx: nothing, audio: nothing, map });
  world.modelOpts = { headless: true };
  world.artReady = () => true;
  world.onEvent = () => {};
  world.fog = false;
  world.skirmish = false;
  const [mine, theirs] = ['Empire', 'Rebel'].map((name, id) => world.addPlayer(new S.Player(id, world.addTeam(new S.Team(id, name)), { credits: 0, human: !id })));
  const x = (world.min.x + world.max.x) / 2,
    y = (world.min.y + world.max.y) / 2,
    entity = world.spawn(restored, mine, x, y, 0),
    port = entity.heading + Math.PI / 2;
  world.spawn(enemy, theirs, x + Math.cos(port) * side * 700, y + Math.sin(port) * side * 700, 0);
  assert.equal(entity.hardpoints.length, 2);
  await world.paths.deterministic?.();
  const gun = entity.hardpoints[1],
    heading = entity.heading;
  let salvos = 0;
  for (let step = 0; step < 150; step++) {
    entity.heading = heading;
    const firing = gun.pulsesLeft > 0;
    world.updateBegin(1 / 30);
    world.updateSome(Infinity);
    world.updateEnd();
    assert.ok(!(entity.hardpoints[0].pulsesLeft > 0));
    if (!firing && gun.pulsesLeft > 0) salvos++;
  }
  world.paths.stop?.();
  return salvos;
}
assert.ok((await shots(1)) > 0, 'it fires at a ship to port');
assert.equal(await shots(-1), 0, 'and not at one to starboard');

// ---- a mark on the icon ----
{
  const plain = { name: 'MARKED_ONE', base: restored.parent.name, text: 'Marked', tags: {}, parts: [], bones: [] };
  assert.match(M.readDefinition({ ...plain, mark: 'gold' }), /not a colour/);
  // (someone who joins a battle under way has none of its made types, and is still let in)
  const before = dataFingerprint();
  assert.equal(M.makeType(again, { ...plain, mark: '#ffcd3c' }), null);
  assert.equal(dataFingerprint(), before);
  const marked = db.type('MARKED_ONE');
  assert.equal(marked.str('Icon_Name'), restored.parent.str('Icon_Name').trim() + '@ffcd3c');
  assert.ok(M.removeType(again, marked));
}

for (const candidate of again.fleets) candidate.units = candidate.units.filter(unit => unit.type !== restored);
assert.ok(M.removeType(again, restored));
assert.ok(!('madeTypes' in JSON.parse(JSON.stringify(snapshotGalaxy(again)))));
assert.equal(db.types.size, typeCount);
console.log('made types ok');
process.exit(0);
