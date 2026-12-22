// Wrecks in space, which a mod asks for with <Wrecks> in <Battle_Rules>: who leaves one, that shots stop on it and ships
// steer around it, saves, what the other players are told, and that a battle without the rule leaves none.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
const W = await import('../public/js/game/wrecks.js');
const { loadMap } = await import('../public/js/ted.js');
const { preloadModels } = await import('../public/js/model.js');
const { animName, loadALA } = await import('../public/js/ala.js');
const { seedSim } = await import('../public/js/game/simrandom.js');
const { execute } = await import('../public/js/game/commands.js');
const { readModScripts } = await import('../public/js/game/gamemodes.js');
const { combinedRules } = await import('../public/js/game/battlerules.js');
const { SpaceState } = await import('../public/js/game/spaceauthority.js');
const { SpaceRecorder } = await import('../public/js/game/spacerecord.js');
const { stepRecord } = await import('../public/js/game/spacebattlehooks.js');

const rulesOf = xml => combinedRules([{ rules: readModScripts(`<Mod_Scripts><Mod_Script Name="A"><Battle_Rules>${xml}</Battle_Rules></Mod_Script></Mod_Scripts>`)[0].rules, settings: {} }]);
const rules = rulesOf('<Wrecks />');
assert.deepEqual(rules, { wrecks: { most: 20, classes: ['FRIGATE', 'CAPITAL', 'SUPER'] } });
assert.deepEqual(rulesOf('<Wrecks Most="3" Classes="Capital" />'), { wrecks: { most: 3, classes: ['CAPITAL'] } });
assert.ok(!/^import /m.test(readFileSync(new URL('../public/js/game/wreckroute.js', import.meta.url), 'utf8')), 'the route threads load wreckroute.js alone');

const big = db.type('Star_Destroyer'),
  foe = db.type('Calamari_Cruiser'),
  frigate = db.type('Nebulon_B_Frigate'),
  corvette = db.type('Corellian_Corvette'),
  names = new Set();
for (const type of [big, foe, frigate, corvette]) {
  S.modelsForType(type, null, names, new Set());
  for (const name of type.list('Death_Clone')) {
    const file = db.type(name)?.str('Space_Model_Name');
    if (file) {
      names.add(file);
      await Promise.resolve(loadALA(animName(file, 'DIE'))).catch(() => null);
    }
  }
}
await preloadModels([...names].filter(Boolean));
const map = await loadMap('_MP_SPACE_ALDERAAN.TED');
const nothing = new Proxy(function () {}, { get: (target, key) => (key === Symbol.toPrimitive ? () => 0 : nothing), apply: () => undefined });

function battle(battleRules = rules) {
  S.resetEntityIds();
  seedSim(7);
  const clones = [],
    fx = new Proxy({}, { get: (target, key) => (key === 'deathClone' ? unit => clones.push(unit.type.name) : nothing) }),
    world = new S.World({ scene: new THREE.Scene(), fx, audio: nothing, map, battleRules });
  world.modelOpts = { headless: true };
  world.artReady = () => true;
  world.onEvent = () => {};
  world.fog = false;
  world.fields = [];
  const [empire, rebel] = ['Empire', 'Rebel'].map((name, id) => world.addPlayer(new S.Player(id, world.addTeam(new S.Team(id, name)), { credits: 1e6, human: false })));
  return { world, empire, rebel, clones };
}
const quiet = ship => {
  ship.noGarrison = true;
  for (const hardpoint of ship.hardpoints) if (hardpoint.isWeapon) hardpoint.cooldown = 1e9;
};
const run = (world, seconds, each) => {
  for (let time = 0; time < seconds; time += 1 / 30) {
    world.update(1 / 30);
    each?.();
  }
};
// a wreck across the middle of the map that stays there
function wall({ world, rebel }) {
  world.kill(world.spawn(big, rebel, 0, 0, Math.PI / 2));
  assert.equal(world.wrecks.length, 1);
  world.wrecks[0].drop = 0;
}

// ---- who leaves one ----
{
  const { world, empire, clones } = battle(null);
  world.kill(world.spawn(big, empire, 0, 0, 0));
  assert.equal(world.wrecks, null, 'none without the rule');
  assert.equal(world.wreckCircles, null);
  assert.equal(clones.length, 1, 'and the usual death animation');
}
{
  const { world, empire, clones } = battle();
  for (const [type, x] of [[big, 0], [frigate, 3000], [corvette, -3000]]) world.kill(world.spawn(type, empire, x, x, 0));
  assert.deepEqual(world.wrecks.map(wreck => wreck.ship), [big.name, frigate.name]);
  assert.deepEqual(clones, [corvette.name], 'a wreck needs no other death animation');
  const [wreck] = world.wrecks,
    fore = Math.max(...wreck.slices.map(slice => slice[0] + slice[3])),
    aft = Math.min(...wreck.slices.map(slice => slice[0] - slice[3]));
  assert.ok(wreck.slices.length >= 3 && fore - aft > 100, 'the slices span the hull: ' + (fore - aft));
  assert.ok(world.wreckCircles.length >= 6, 'routes know them');

  const slice = wreck.slices[wreck.slices.length >> 1],
    x = wreck.x + slice[0],
    y = wreck.y + slice[1],
    z = wreck.z + slice[2],
    across = (from, to, up = 0) => W.wreckStrike(world, x, y + from, z + up, x, y + to, z + up);
  assert.ok(across(2000, -2000) > 0, 'a shot across stops');
  assert.equal(across(2000, -2000, 3000), -1, 'one far above does not');
  assert.equal(across(0, -2000), -1, 'nor one from inside');
}

// ---- not too many, and saves ----
{
  const { world, empire } = battle(rulesOf('<Wrecks Most="5" />'));
  for (let index = 0; index < 8; index++) world.kill(world.spawn(frigate, empire, index * 400 - 1600, 0, 0));
  assert.deepEqual(world.wrecks.map(wreck => wreck.id), [4, 5, 6, 7, 8], 'the oldest went first');
  const saved = JSON.parse(JSON.stringify(W.savedWrecks(world))),
    loaded = battle().world;
  W.restoreWrecks(loaded, saved);
  assert.deepEqual(loaded.wrecks, world.wrecks, 'a save keeps them');
  assert.deepEqual(loaded.wreckCircles, world.wreckCircles);
  assert.equal(loaded.wreckSeq, 8);
  const without = battle(null).world;
  W.restoreWrecks(without, saved);
  assert.equal(without.wrecks, null, 'and a battle without the rule leaves them out');

  // the other players: told once, kept for whoever comes later
  const recorder = new SpaceRecorder(world),
    state = new SpaceState([]),
    first = stepRecord(world, recorder, [], []).message;
  assert.equal(first.wrecks.length, 5);
  state.update(first);
  const second = stepRecord(world, recorder, [], []).message;
  assert.equal(second.wrecks, undefined, 'nothing is sent while nothing changes');
  state.update(second);
  assert.equal(state.capture().wrecks.length, 5);
}

// ---- shots in a battle ----
{
  const damageDone = blocked => {
    const all = battle(),
      { world, empire, rebel } = all,
      shooter = world.spawn(big, empire, -900, 0, 0),
      target = world.spawn(foe, rebel, 900, 0, Math.PI),
      strength = () => target.health + target.shield + target.hardpoints.reduce((total, hardpoint) => total + (hardpoint.health || 0), 0);
    quiet(target);
    shooter.noGarrison = true;
    if (blocked) wall(all);
    for (const ship of [shooter, target]) ship.maxSpeed = ship.speed = 0;
    const before = strength();
    world.update(1 / 30);
    execute(world, empire, { c: 'attack', u: [shooter.id], t: target.id });
    run(world, 15);
    return before - strength();
  };
  const open = damageDone(false),
    behind = damageDone(true);
  assert.ok(open > 0 && behind < open * 0.6, `a wreck covers what is behind it: ${behind.toFixed(0)} damage against ${open.toFixed(0)}`);
}

// ---- routes ----
{
  const fly = (blocked, x) => {
    const all = battle(),
      { world, empire } = all;
    if (blocked) wall(all);
    const ship = world.spawn(frigate, empire, -2200, 0, 0);
    quiet(ship);
    execute(world, empire, { c: 'move', u: [ship.id], x, y: 0 });
    let nearest = Infinity;
    run(world, 110, () => {
      for (const circle of world.wreckCircles || []) nearest = Math.min(nearest, Math.hypot(ship.x - circle.x, ship.y - circle.y) - circle.r);
    });
    return { ship, nearest };
  };
  assert.ok(fly(false, 2200).ship.x > 1500, 'the order moves the ship');
  const around = fly(true, 2200);
  assert.ok(around.ship.x > 1500 && around.nearest > 0, `it goes around the wreck: at ${around.ship.x.toFixed(0)}, nearest ${around.nearest.toFixed(0)}`);
  const onto = fly(true, 0);
  assert.ok(onto.nearest > 0 && Math.hypot(onto.ship.x, onto.ship.y) < 1200, 'ordered onto one, it stops beside it');
}

// ---- guns look past one, and one that sank is out of the way ----
{
  const all = battle(),
    { world, empire, rebel } = all,
    shooter = world.spawn(big, empire, -900, 0, 0),
    hidden = world.spawn(foe, rebel, 900, 0, Math.PI);
  wall(all);
  world.update(1 / 30);
  assert.ok(W.wreckBlocks(world, shooter.hardpoints.find(hardpoint => hardpoint.isWeapon), hidden));
}
{
  const { world, empire } = battle();
  world.kill(world.spawn(big, empire, 0, 0, 0));
  Object.assign(world.wrecks[0], { drop: -2000, sink: 20 });
  assert.ok(W.blocksRoutes(world.wrecks[0], world.time));
  run(world, 22);
  assert.equal(world.wreckCircles.length, 0, 'routes are told that it sank');
}
console.log('wrecks: ok');
