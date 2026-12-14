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
assert.equal(source.holder.visible, true);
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
  Projectile_Category: 'DEFAULT',
  Max_Speed: 15,
  Projectile_Max_Lifetime: 5,
  Projectile_Max_Flight_Distance: 10,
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
scripts.host = {
  update() {
    assert.equal(scripts.spawnNow(projectile, { id: 1 }, soldier), null);
    assert.equal(world.shots.length, 1);
    assert.equal(soldier.stunUntil, undefined);
    assert.equal(world.projectileMods.live.length, 0);
  }
};
scripts.update(1 / 30);
assert.equal(world.shots.length, 0);
const deadline = world.time + 6;
assert.equal(soldier.stunUntil, deadline);
// The adjacent model overlaps the area even though its center is outside the radius.
assert.equal(world.projectileMods.live.length, 2);
const neighbor = world.projectileMods.live[1].u;
assert.ok(Math.hypot(neighbor.x - soldier.x, neighbor.y - soldier.y) > 5);
assert.equal(world.projectileMods.live[0].u, soldier);
assert.equal(world.projectileMods.live[0].pm.value, -0.5);
// Direct collision is separate from eligibility for area effects.
const recipient = register('GroundVehicle', 'Test_Area_Recipient', {
  LandBehavior: 'WEAPON',
  CategoryMask: 'Infantry',
  Collidable_By_Projectile_Living: 'No'
});
const sample = { type: recipient, side: 0, x: 2000, y: 2000, z: 0 };
world.units.push(sample);
world.scriptDetonation(projectile, 0, sample);
assert.equal(sample.cmods, undefined);
world.scriptDetonation(projectile, 1, sample);
assert.ok(sample.cmods);
assert.equal(sample.stunUntil, undefined);
world.units.pop();
world.time = 12;
world.projectileMods.tick(world.time, (unit, modifier) => world.dropCombatMod(unit, modifier));
assert.equal(await world.spawn(projectile.name, soldier.x, soldier.y, 0, 1, [{ type: projectile.name }]), null);
assert.equal(world.projectileMods.live.length, 0);
assert.equal(soldier.stunUntil, deadline);
assert.equal(world.units.length, count);
assert.equal(world.squads.length, soldiers.mates.length + 1);
// An unarmed shot misses in the air. Crossing its XML flight distance does not end it.
world.time = 5;
const point = { x: 1000, y: 1000, z: 5000 };
scripts.host.update = () => scripts.spawnNow(projectile, { id: 1 }, point);
scripts.update(1 / 30);
assert.equal(world.shots.length, 1);
const shot = world.shots[0];
assert.equal(shot.x, point.x + 15);
world.update(1 / 60);
assert.equal(shot.x, point.x + 15);
world.update(1 / 60);
assert.equal(shot.done, true);
assert.equal(shot.x, point.x + 30);
// A horizontal shot crosses a slope but can skim a flat triangle at its starting height.
const terrain = { size: 2, heights: [0, 20, 0, 20] };
const flight = Object.assign(Object.create(LandWorld.prototype), {
  terrain, units: [], time: 6, shots: [], groundZ: () => 0,
  scriptDetonation(type, side, center) {
    this.effectX = center.x;
  }
});
function effectPosition(z) {
  flight.placeProjectile(projectile, { x: 1, y: 5, z }, 1);
  assert.equal(flight.flyShot(flight.shots.pop(), 1 / 30), false);
  return flight.effectX;
}
assert.equal(effectPosition(10), 1);
terrain.heights.fill(0);
assert.equal(effectPosition(0), 16);
console.log('Land sight helpers, script projectile flight, effects and old squad slots passed.');
