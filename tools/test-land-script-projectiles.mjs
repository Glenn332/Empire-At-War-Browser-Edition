import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { openGame } from './megfs.mjs';
let gameDir = fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url));
for (let up = new URL('../../../', import.meta.url); !existsSync(gameDir) && up.pathname.split('/').length > 3; up = new URL('../', up))
  gameDir = fileURLToPath(new URL('Star Wars Empire at War', up));
const archive = openGame(gameDir);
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
const { db, loadGameData, ObjType } = await import('../public/js/gamedata.js');
await loadGameData();
const { LandWorld } = await import('../public/js/game/land.js');
const { loadMap } = await import('../public/js/ted.js');

const map = await loadMap('_Land_Planet_Bestine_02.ted');
const { LandScripts } = await import('../public/js/game/landscripts.js');
const { LandGame } = await import('../public/js/game/landgame.js');
const world = new LandWorld(map, new THREE.Scene());
world.fixed = true;
world.time = 1;
const scripts = Object.assign(Object.create(LandScripts.prototype), { game: { world } });

function register(tag, name, properties) {
  const type = new ObjType(tag, name);
  for (const [key, value] of Object.entries(properties)) type.props.set(key.toLowerCase(), [String(value)]);
  db.types.set(name.toUpperCase(), type);
  return type;
}

const helper = register('UniqueUnit', 'Test_Sight_Source', {
  Land_Model_Name: db.type('AT_AT_Walker').str('Land_Model_Name'),
  LandBehavior: 'IDLE, REVEAL',
  Land_FOW_Reveal_Range: 8000,
  Is_Valid_Target: 'No',
  Collidable_By_Projectile_Living: 'No',
  Is_Visible_On_Radar: 'No',
  Victory_Relevant: 'No',
  Influences_Capture_Point: 'No'
});
const squad = await world.spawn(helper.name, 600, 600, 0, 1);
const source = squad.members[0];
assert.equal(squad.selectable, false);
assert.equal(source.holder.visible, false);
assert.equal(world.sightEyes(1).eyes.some(eye => eye[2] === 8000 ** 2), true);
const view = Object.assign(Object.create(LandGame.prototype), { world, groundAt: () => null, standHit: () => 0 });
globalThis.innerWidth = 800;
globalThis.innerHeight = 600;
view.camera = new THREE.PerspectiveCamera();
assert.equal(view.unitAt(400, 300), null);

const soldiers = await world.spawn('Imperial_Stormtrooper_Squad', 700, 700, 0, 0);
const soldier = soldiers.members[0];
assert.equal(world.targetEnemy(soldier, source), false);
assert.equal(world.targetEnemy(source, soldier), true);
const projectile = register('Projectile', 'Test_Effect', {
  Projectile_Stun_On_Detonation: 'Yes',
  Projectile_Stun_Victims_Category_Mask: 'Infantry',
  Projectile_Stun_Radius: 5,
  Projectile_Stun_Duration_Frames: 180,
  Projectile_Blast_Area_Range: 5,
  Projectile_Combat_Mod: 'COMBAT_MOD_FIRE_RATE',
  Projectile_Combat_Mod_Value: -0.5,
  Projectile_Combat_Mod_Duration: 10,
  Projectile_Combat_Mod_Category_Mask: 'Infantry'
});
const count = world.units.length;
assert.equal(scripts.spawnNow(projectile, { id: 1 }, soldier), null);
assert.equal(soldier.stunUntil, 7);
assert.equal(world.projectileMods.live.length, 1);
assert.equal(world.projectileMods.live[0].u, soldier);
assert.equal(world.projectileMods.live[0].pm.value, -0.5);
world.time = 12;
world.projectileMods.tick(world.time, (unit, modifier) => world.dropCombatMod(unit, modifier));
assert.equal(await world.spawn(projectile.name, soldier.x, soldier.y, 0, 1, [{ type: projectile.name }]), null);
assert.equal(world.projectileMods.live.length, 0);
assert.equal(soldier.stunUntil, 7);
assert.equal(world.units.length, count);
assert.equal(world.squads.length, soldiers.mates.length + 1);
console.log('Land sight helpers, script projectile effects and old squad slots passed.');
