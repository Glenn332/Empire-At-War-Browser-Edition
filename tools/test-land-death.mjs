import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { openGame } from './megfs.mjs';
let gameDir = fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url));
for (let up = new URL('../../../', import.meta.url); !existsSync(gameDir) && up.pathname.split('/').length > 3; up = new URL('../', up))
  gameDir = fileURLToPath(new URL('Star Wars Empire at War', up));
const mod = process.env.SWR_TEST_MOD;
const archive = openGame(gameDir, mod ? [mod] : []);
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find?q=')) {
    const re = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return new Response(JSON.stringify([...archive.index.keys()].filter(n => re.test(n))));
  }
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0])),
    bytes = key && archive.read(key);
  return new Response(bytes ? new Uint8Array(bytes) : null, { status: bytes ? 200 : 404 });
};
const THREE = await import('../public/vendor/three/build/three.module.js');
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { LandGame } = await import('../public/js/game/landgame.js');
const { LandWorld, landUnit } = await import('../public/js/game/land.js');
const { loadModel } = await import('../public/js/model.js');
const { loadParticles } = await import('../public/js/particles.js');
const { animName, loadALA } = await import('../public/js/ala.js');

const events = [];
const effects = [];
const locations = [];
const survivorChecks = [];
const game = Object.assign(Object.create(LandGame.prototype), {
  scene: new THREE.Scene(),
  setup: {},
  fx: {
    state: () => 'ready',
    spawn(name, update) {
      const frame = {};
      update(frame);
      assert.ok([frame.x, frame.y, frame.z].every(Number.isFinite));
      const handle = { name: name.toUpperCase(), release() { this.gone = true; } };
      events.push(handle);
      return handle;
    }
  }
});
const world = game.world = Object.assign(Object.create(LandWorld.prototype), {
  time: 0,
  teamColorFor: () => null,
  spawnSurvivors(unit) { survivorChecks.push(unit); },
  blockWreck() {},
  viewFogged: () => false,
  onFx(name, x, y, z) {
    effects.push(name);
    locations.push([x, y, z]);
  },
  onDeathModel: (unit, replacement) => game.trackDeathModel(unit, replacement)
});

async function death(name, damage, forcedClone) {
  events.length = effects.length = 0;
  const type = db.type(name);
  const model = type.str('Land_Model_Name');
  const holder = new THREE.Group();
  const instance = await loadModel(model);
  holder.add(instance.root);
  const unit = landUnit({
    type, holder, inst: instance, x: 10, y: 20, z: 2, heading: 0, dead: true, died: world.time, lastDamage: damage,
    anims: { die: await loadALA(animName(model, 'DIE')) }
  });
  if (forcedClone) {
    assert.ok(type.list('Death_Clone').includes(forcedClone));
    unit.type = Object.create(type);
    unit.type.list = key => key === 'Death_Clone' ? [damage, forcedClone] : type.list(key);
  }
  await world.die(unit);
  return unit;
}

function advance(unit, frame) {
  unit.anim.time = (frame + 0.01) / unit.anim.anim.fps;
  unit.anim.pose();
  game.stepDeathModels();
}

// A vehicle that has nothing for its end but the emitters of its model.
async function silentDeath(name, tags = {}) {
  events.length = effects.length = 0;
  const type = Object.create(db.type(name)),
    holder = new THREE.Group(),
    instance = await loadModel(type.str('Land_Model_Name'));
  type.list = key => tags[key] || (/^Death_/.test(key) ? [] : db.type(name).list(key));
  holder.add(instance.root);
  const unit = landUnit({ type, holder, inst: instance, x: 10, y: 20, z: 2, heading: 0, dead: true, died: world.time, lastDamage: 'Damage_Normal', anims: {} });
  game.trackDeathModel(unit, false);
  return unit;
}

async function checkParticles(unit) {
  assert.ok(events.length);
  for (const name of new Set(events.map(event => event.name))) assert.ok(await loadParticles(name), name);
  unit.gone = true;
  game.stepDeathModels();
  assert.ok(events.every(event => event.gone));
  assert.equal(game.deathModels.length, 0);
}

if (!mod) {
  const burning = await silentDeath('HAV_Juggernaut');
  assert.deepEqual([...new Set(events.map(event => event.name))], ['P_EXPLOSION_MED01'], 'the blasts of the model and not its dust');
  await checkParticles(burning);
  await silentDeath('HAV_Juggernaut', { Death_Explosions: ['Large_Explosion_Land'] });
  assert.equal(events.length, 0, 'a type with an explosion of its own keeps just that');

  const walker = await death('AT_ST_Walker', 'Damage_Normal', 'AT_ST_Walker_Death_Clone_00');
  advance(walker, 26);
  assert.ok(!events.some(event => event.name === 'P_ATST_DIE'));
  advance(walker, 27);
  advance(walker, 32);
  const explosions = events.filter(event => event.name === 'P_ATST_DIE');
  assert.equal(explosions.length, 1);
  assert.ok(!explosions[0].gone);
  advance(walker, 33);
  assert.ok(explosions[0].gone);
  await checkParticles(walker);

  assert.deepEqual(survivorChecks, [walker]);
  world.puppet = () => {};
  const heavy = await death('AT_AT_Walker', 'Damage_Normal', 'AT_AT_Walker_Death_Clone_01');
  delete world.puppet;
  assert.equal(survivorChecks.length, 1, 'Guests must not roll additional survivors on a replicated death');
  assert.deepEqual(effects, ['Medium_Explosion_Land']);
  const chains = () => events.filter(event => event.name === 'P_EXPLOSION_CHAIN_ATAT').length;
  advance(heavy, 16);
  assert.equal(chains(), 1);
  advance(heavy, 73);
  assert.equal(chains(), 2);
  assert.ok(heavy.endFx.includes('Huge_Explosion_Land'));
  world.deathExplosion(heavy, heavy.endFx, true);
  const scale = heavy.deathClone.num('Scale_Factor', 1);
  assert.deepEqual(locations.at(-1), [10 + 33 * scale, 20 + 31 * scale, 2 + heavy.deathClone.num('Ranged_Target_Z_Adjust', 6)]);
  await checkParticles(heavy);

  const infected = await death('Stormtrooper', 'Damage_Infection');
  assert.equal(infected.anim, null);
  assert.ok(events.some(event => event.name === 'P_MELT'));
  await checkParticles(infected);

  const flash = await death('Stormtrooper', 'Damage_Disruptor_Hand', 'Infantry_Disruptor_Death_Clone_00');
  assert.equal(events[0].name, 'P_DISRUPTERFLASH');
  advance(flash, 13);
  assert.ok(events[0].gone);
  await checkParticles(flash);

  const ready = game.fx;
  game.fx = { state: () => 'loading', spawn: () => null };
  const cold = await death('Stormtrooper', 'Damage_Disruptor_Hand', 'Infantry_Disruptor_Death_Clone_00');
  advance(cold, 13);
  game.fx = ready;
  advance(cold, 14);
  assert.equal(events[0].name, 'P_DISRUPTERFLASH');
  assert.ok(!events[0].gone);
  advance(cold, 15);
  assert.ok(events[0].gone);
  await checkParticles(cold);

  const hidden = await death('Stormtrooper', 'Damage_Disruptor_Hand', 'Infantry_Disruptor_Death_Clone_01');
  for (let frame = 0; frame < hidden.anim.anim.frames; frame++) advance(hidden, frame);
  assert.equal(events.length, 0);
} else {
  const ordinary = await death('Imperial_Stormtrooper', 'Damage_Normal');
  assert.equal(effects.length, 1);
  assert.ok(ordinary.type.list('Death_Explosions').includes(effects[0]));
  const { loadLandTables } = await import('../public/js/game/landtables.js');
  const tables = await loadLandTables();
  for (const name of ['Organic_Infantry_Blood', 'Organic_Infantry_Blood_Alt']) {
    const mark = db.type(name).str('Explosion_Scorch_Mark');
    const decal = tables.decals.get(tables.surface.get(mark).get('default').decal);
    assert.equal(decal.mode, 'DIFFUSE_ALPHA');
    assert.deepEqual(decal.slots, [[0, 2]]);
  }
  for (const [damage, effect] of [
    ['DamageL_Flamer', 'P_DEATHFLAME'],
    ['Damage_Force_Lightning', 'P_DEATHELECTRIC'],
    ['DamageL_Plasma', 'P_DEATHPLASMA']
  ]) {
    const soldier = await death('Imperial_Stormtrooper', damage);
    assert.deepEqual(effects, []);
    for (let frame = 0; frame < soldier.anim.anim.frames; frame++) advance(soldier, frame);
    assert.ok(events.some(event => event.name === effect));
    await checkParticles(soldier);
  }

  const victim = await death('Imperial_Stormtrooper', 'DamageL_AntiVehicleBlaster');
  assert.deepEqual(effects, ['Organic_Infantry_Blood_Explosion']);
  await game.effectModel(victim.deathClone, victim.deathClone.str('Land_Model_Name'), 1, 2, 3);
  game.stepEffectModels(0);
  assert.equal(events[0].name, 'P_BLOODDEATH_RED');
  world.time += 2;
  game.stepEffectModels(0);
  assert.ok(events[0].gone);

  const vehicle = await death('A6_Juggernaut', 'Damage_Normal');
  assert.deepEqual(effects, ['Large_Explosion_Land']);
  for (let frame = 0; frame < vehicle.anim.anim.frames; frame++) advance(vehicle, frame);
  assert.ok(events.some(event => event.name === 'P_SMOKE_SMALL_THIN'));
  await checkParticles(vehicle);
}
console.log('Land death models and timed particle attachments passed.');
