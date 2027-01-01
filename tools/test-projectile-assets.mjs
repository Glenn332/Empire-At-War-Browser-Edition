import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { openGame } from './megfs.mjs';
import { db, loadGameData } from '../public/js/gamedata.js';
import { loadALO } from '../public/js/alo.js';
import { loadDDS } from '../public/js/dds.js';
import { loadParticles } from '../public/js/particles.js';
import { loadLandTables } from '../public/js/game/landtables.js';
import { parseAbilities } from '../public/js/game/abilities.js';
import { LaserBatch } from '../public/js/game/laser.js';
import { MOST_FRAMES_WAITED, ShotModels, atItsGun, startShotIdle, shotEffectFrame, waitsForFlash } from '../public/js/game/shotmodels.js';

const gameDirectory = fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url));
const archive = openGame(gameDirectory);
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find?q=')) {
    const pattern = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return Response.json([...archive.index.keys()].filter(name => pattern.test(name)));
  }
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0]));
  const bytes = key && archive.read(key);
  return new Response(bytes ? new Uint8Array(bytes) : null, { status: bytes ? 200 : 404 });
};

await loadGameData();
const tables = await loadLandTables();
const projectiles = [...db.types.values()].filter(type => type.tag.toLowerCase() === 'projectile');
const textures = new Set([
  'W_LASER_PILL.TGA',
  'P_PARTICLE_MASTER.TGA',
  'W_GALAXY_DOT.TGA',
  db.constants.str('Tractor_Beam_Texture').toUpperCase(),
  tables.lightning.get('TRACTOR_BEAM').texture.toUpperCase()
]);
const effects = new Set();
const files = new Set();
const particles = new Set();
const models = new ShotModels(new THREE.Scene());
const issues = [];
let lasers = 0;
let animated = 0;
for (const type of db.types.values()) {
  for (const tag of ['Damage_Hit_Particles', 'Shield_Hit_Particles']) {
    for (const name of type.list(tag)) effects.add(name.toUpperCase());
  }
  for (const ability of parseAbilities(type)) {
    if (ability.kind === 'SUPER_LASER') textures.add(ability.spec.val('Beam_Texture_Name').trim().toUpperCase());
  }
}
function collectFiles(type) {
  for (const tag of ['Land_Model_Name', 'Space_Model_Name']) {
    const name = type.str(tag).trim().toUpperCase();
    if (name) files.add(name.endsWith('.ALO') ? name : name + '.ALO');
  }
}
const tags = new Set(projectiles.flatMap(type => [...type.props.keys()].filter(tag => /_particle$|_effect$|^death_explosions$/.test(tag))));
for (const type of projectiles) {
  const mode = type.num('Projectile_Custom_Render', 0);
  if (mode) {
    lasers++;
    const look = LaserBatch.lookOf(type);
    assert([1, 2].includes(mode) && look.kite === (mode === 2), type.name);
    assert(
      [look.u, look.v].every(value => value >= 0 && value + look.size <= 1),
      type.name
    );
    assert([look.r, look.g, look.b].every(Number.isFinite), type.name);
    const [red, green, blue] = look.kite ? type.vec('Projectile_Laser_Color', [255, 255, 255]) : [255, 255, 255];
    assert.deepEqual(
      [look.r, look.g, look.b],
      [red / 255, green / 255, blue / 255],
      type.name + ' keeps its full tint, whatever its alpha'
    );
  } else collectFiles(type);
  for (const tag of tags) for (const name of type.list(tag)) effects.add(name.toUpperCase());
  const surface = type.str('Projectile_Ground_Detonation_SurfaceFX').toUpperCase();
  if (surface) {
    assert(tables.surface.has(surface), surface);
    for (const entry of tables.surface.get(surface).values()) if (entry.particle) effects.add(entry.particle.toUpperCase());
  }
}
for (const name of effects) {
  const type = db.type(name);
  assert(type, name);
  collectFiles(type);
}

// Check equipment reached through an ability before scanning all the definitions.
const carriers = [...db.types.values()].filter(type =>
  type
    .sub('Unit_Abilities_Data')
    .some(block =>
      block
        .all('Unit_Ability')
        .some(ability => db.type(ability.val('Spawned_Object_Type'))?.str('Space_Model_Name').toUpperCase() === 'P_SEISMIC_BOMB00.ALO')
    )
);
await models.prepareSpace(carriers);
assert(models.byFile.get('P_SEISMIC_BOMB00.ALO')?.proxies.length);
await models.prepareSpace(projectiles);
for (const type of projectiles) {
  if (type.num('Projectile_Custom_Render', 0) || !type.str('Space_Model_Name')) continue;
  assert(models.lookOf(type), type.name + ' must be ready before the first shot');
}
for (const file of files) {
  const data = await loadALO(file);
  if (!data) {
    issues.push('Missing model ' + file);
    continue;
  }
  if (data.isParticle) particles.add(file);
  else {
    for (const mesh of data.meshes)
      for (const part of mesh.subs) {
        for (const value of Object.values(part.material?.params || {})) {
          if (typeof value === 'string' && /\.(tga|dds)$/i.test(value)) textures.add(value.toUpperCase());
        }
      }
    for (const proxy of data.proxies) if (!proxy.hidden) particles.add(proxy.name.toUpperCase().replace(/\.ALO$/, '') + '.ALO');
  }
  const look = await models.prepare(file);
  if (!look) {
    issues.push('No drawable parts or emitters in ' + file);
    continue;
  }
  if (look.frames) animated++;
  for (const parts of look.frames || [look.parts]) {
    for (const part of parts) assert(part.geo.attributes.position.array.every(Number.isFinite), file);
  }
  for (const proxy of look.proxies) {
    const frame = {};
    shotEffectFrame(frame, { x: 1, y: 2, z: 3, vx: 0, vy: 0, vz: 0, age: 0.1 }, proxy, look, 1);
    assert(Object.values(frame).every(Number.isFinite), file);
    if (!proxy.track) assert.equal(frame.rot, 0);
  }
}
for (const name of particles) {
  const effect = await loadParticles(name);
  if (!effect) {
    issues.push('Missing particle ' + name);
    continue;
  }
  for (const emitter of effect.emitters) textures.add(emitter.texture.toUpperCase());
}
for (const name of textures) {
  const texture = await loadDDS(name);
  if (!texture?.width || !texture.height) issues.push('Unreadable texture ' + name);
}
// the flash of a bolt is given off at the gun, not where the bolt is by the time it is first drawn
{
  const flying = { x: 90, y: 0, z: 0, sx: 50, sy: 0, sz: 0, vx: 2400, vy: 0, vz: 0, age: 1 / 30 },
    placed = shot => {
      const frame = {};
      shotEffectFrame(frame, shot, { x: 0, y: 0, z: 0 }, null, 1);
      return frame.x;
    };
  assert.equal(placed(atItsGun(flying)), 50);
  assert.equal(placed(atItsGun({ ...flying, shownFrom: { x: 10, y: 0, z: 0 } })), 10, 'the gun as it is drawn');
  assert.equal(placed(atItsGun({ ...flying, age: 0.4 })), 50, 'at a low frame rate too');
  assert.equal(placed(atItsGun({ ...flying, age: 0.6 })), 90, 'one first seen on its way');
  assert.equal(placed(atItsGun({ ...flying, seenLate: true })), 90, 'one that comes out of the fog');
}
// a bolt is first drawn together with its flash, and does not wait for ever for one that does not come
{
  let isShown = false;
  const particles = { isShown: () => isShown },
    shot = { fxs: [{}], framesWaited: 0 };
  assert.equal(waitsForFlash(shot, particles), true);
  isShown = true;
  assert.equal(waitsForFlash(shot, particles), false, 'the flash is there');
  isShown = false;
  while (shot.framesWaited < MOST_FRAMES_WAITED) assert.equal(waitsForFlash(shot, particles), true);
  assert.equal(waitsForFlash(shot, particles), false, 'not for ever');
  assert.equal(waitsForFlash({ fxs: [], framesWaited: 0 }, particles), false, 'nor for none');
}
const bomb = models.byFile.get('W_THERMAL_DETONATOR.ALO');
const blinking = models.byFile.get('W_SMALLBOMB.ALO').frames;
assert.equal(new Set(blinking.map(parts => parts.length)).size, 2, 'the light switches on and off');
assert.equal(new Set(blinking.flat()).size, 2, 'unchanged meshes are shared across the full animation');
const shot = { age: 100 };
startShotIdle(shot, db.type('Proj_Cluster_Bomb'), bomb);
assert.equal(shot.loopIdle, false);
assert.equal(models.partsAt(bomb, shot), bomb.frames.at(-1));
startShotIdle(shot, db.type('Proj_TIE_Bomber_Run_Bomb'), bomb);
assert.equal(shot.loopIdle, true);
assert(shot.idleStart >= 0 && shot.idleStart < bomb.frames.length);
assert.equal(models.partsAt(bomb, shot), bomb.frames[(shot.idleStart + 100 * bomb.fps) % bomb.frames.length]);
console.log({
  projectiles: projectiles.length,
  lasers,
  effects: effects.size,
  files: files.size,
  animated,
  particles: particles.size,
  textures: textures.size
});
console.log(issues);
// The original archives omit these two references. Report them, and reject any new gaps.
const missing = new Set(['Missing particle P_BOMB_SPIN.ALO', 'Unreadable texture W_GRENADE.TGA']);
assert.deepEqual(
  issues.filter(issue => !missing.has(issue)),
  []
);

const { landImpact } = await import('../public/js/game/landimpact.js');
const { Decals } = await import('../public/js/game/landdecals.js');
const terrain = { size: 1, layers: [{ kind: 4 }], layerIndex: [0] };
const decals = { world: { terrain, tables }, surface: Decals.prototype.surface, stamp() {} };
const sounds = [];
const bursts = [];
const audio = { play: name => sounds.push(name) };
const burst = file => bursts.push(file.toLowerCase());
const impact = { w: { proj: db.type('Proj_Hand_Blaster_Red') }, ax: 0, ay: 0, z: 0, ground: true };
landImpact(impact, 0.6, decals, audio, burst);
assert.equal(bursts.length, 0);
landImpact(impact, 0.7, decals, audio, burst);
assert.equal(bursts.length, 0, 'No_Particle_Below_Detail_Level is a strict cutoff');
landImpact(impact, 1, decals, audio, burst);
assert.deepEqual(bursts, ['p_desert_ground_puff.alo', 'p_splash_bullet.alo']);
terrain.layers[0].kind = 0;
landImpact(impact, 1, decals, audio, burst);
assert(sounds.includes('Unit_Projectile_Infantry_Ricochet'));
impact.ground = false;
impact.w.proj = db.type('Proj_Ship_Small_Laser_Cannon_Red');
impact.shieldAbsorbed = true;
landImpact(impact, 1, decals, audio, burst);
assert.equal(bursts.at(-1), 'p_shield_blast_small00.alo');
impact.expired = true;
const before = sounds.length;
landImpact(impact, 1, decals, audio, burst);
assert.equal(sounds.length, before, 'no sound when a shot expires without an effect');

const { loadSuperLaserAnimations } = await import('../public/js/game/tacticalsuperweapon.js');
const { SuperLaserBeams } = await import('../public/js/game/superlaserbeam.js');
const { beamMessage, beamFromMessage } = await import('../public/js/game/spacerecord.js');
const { getALA } = await import('../public/js/ala.js');
const { tickAbilities, useAbility } = await import('../public/js/game/abilities.js');
const { World } = await import('../public/js/game/sim.js');
await loadSuperLaserAnimations();
assert(getALA('UV_ECLIPSE_UC_ATTACK_00.ALA'));
assert(getALA('W_PLANET_DEATHSTAR02_II_ATTACK_01.ALA'));
const type = db.type('Eclipse_Super_Star_Destroyer');
const definition = parseAbilities(type).find(ability => ability.kind === 'SUPER_LASER');
const state = { def: definition, active: false, cooldown: 0 };
const clips = [];
const source = {
  id: 1,
  x: 0,
  y: 0,
  player: { id: 0, team: 0 },
  type,
  mods: {},
  statuses: [],
  abilities: [state],
  playAnim: kind => clips.push(kind)
};
const target = { id: 2, x: 1000, y: 0, player: { id: 1, team: 1 }, type: db.type('Corellian_Corvette') };
const units = new Map([
  [1, source],
  [2, target]
]);
const hits = [];
const world = {
  time: 0,
  beams: [],
  beam: World.prototype.beam,
  marketOf: () => null,
  audible: () => false,
  damage: (victim, damage) => hits.push(damage),
  audio: { play() {}, playFrom() {} },
  fx: { ability() {} }
};
assert.equal(useAbility(world, source, 'SUPER_LASER', true, target), null);
assert.equal(clips[0], 'ATTACK');
function step() {
  world.time += 1 / 30;
  tickAbilities(world, source, 1 / 30);
}
for (let i = 0; i < 105; i++) step();
assert.equal(world.beams.length, 0);
step();
assert.equal(world.beams.length, 1);
assert.equal(hits.length, 0);
const renderer = new SuperLaserBeams(new THREE.Scene());
const camera = new THREE.PerspectiveCamera();
camera.position.z = 100;
function draw() {
  const beam = beamFromMessage(units, beamMessage(world.beams[0]));
  const texture = definition.spec.val('Beam_Texture_Name');
  renderer.update([{ ...beam, texture, frames: 5, from: new THREE.Vector3(), to: new THREE.Vector3(1000, 0, 0) }], camera);
  return renderer.meshFor(texture).geometry.attributes.uv.getX(0);
}
assert.equal(draw(), Math.fround(0.2));
assert.equal(draw(), Math.fround(0.2), 'redrawing a paused battle keeps the texture still');
step();
assert.equal(world.beams.length, 1);
assert.deepEqual(hits, [400]);
assert.equal(draw(), Math.fround(0.4));
console.log('Ground impacts and superlaser timing passed');
