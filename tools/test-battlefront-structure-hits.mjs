// In land Battlefront a player's shot hits a building or turret wherever it is drawn, also low on its walls, and passes
// beside it where nothing is drawn.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { openGame } from './megfs.mjs';

const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)));
globalThis.fetch = async input => {
  const key = archive.resolve(decodeURIComponent(String(input).replace(/^asset\//, '').split('?')[0])),
    bytes = key && archive.read(key);
  return new Response(bytes ? new Uint8Array(bytes) : null, { status: bytes ? 200 : 404 });
};
globalThis.window ??= new EventTarget();
globalThis.localStorage ??= { getItem: () => null };
const { loadModel, skinOfMesh } = await import('../public/js/model.js');
const { Shooter } = await import('../public/js/game/shooter.js');
const { LandWorld } = await import('../public/js/game/land.js');
const { CAT } = await import('../public/js/game/projflight.js');

const MIDDLE = 200,
  projectile = { num: () => 0, bool: () => false };

async function battleAround(file) {
  const model = await loadModel(file, { alts: true });
  assert.ok(model, file);
  const holder = new THREE.Group();
  holder.add(model.root);
  holder.position.set(MIDDLE, MIDDLE, 0);
  const building = {
    type: { collidable: true, num: (tag, other) => other },
    side: 1,
    structure: true,
    hitRadius: 20,
    speed: 0,
    aimZ: 6,
    x: MIDDLE,
    y: MIDDLE,
    z: 0,
    holder,
    inst: model
  };
  const world = Object.assign(Object.create(LandWorld.prototype), {
    time: 1,
    units: [building],
    terrain: { size: 21, heights: new Float32Array(21 * 21) },
    ally: (one, other) => one === other,
    shotEnds(shot, hit) {
      shot.struck = hit;
      return false;
    }
  });
  const shooter = Object.assign(Object.create(Shooter.prototype), {
    world,
    game: { props: [] },
    shapes: new WeakMap(),
    homes: new Map(),
    liftedOver: true,
    aim: {},
    spot: {},
    closeRocks() {}
  });
  world.shooter = shooter;
  shooter.rockLayer();
  return { world, shooter, building, model };
}

// What a shot of the player's side flying from one place towards another ends at.
function shoot({ world }, from, towards) {
  const way = towards.clone().sub(from).normalize(),
    speed = 600;
  const shot = {
    ...{ x: from.x, y: from.y, z: from.z, sx: from.x, sy: from.y, sz: from.z, bz: from.z },
    ...{ vx: way.x * speed, vy: way.y * speed, vz: way.z * speed, speed, flown: 0, age: 0, total: 600, left: 600, reach: 600 },
    from: { side: 0, x: from.x, y: from.y, hitRadius: 3 },
    target: { spot: true, dead: true, x: towards.x, y: towards.y, z: towards.z },
    w: { proj: projectile },
    cat: CAT.DEFAULT,
    struck: null
  };
  world.shots = [shot];
  world.prepareShotCollisions();
  for (let step = 0; step < 60; step++) if (!world.flyShot(shot, 1 / 30)) break;
  return shot;
}

for (const file of ['RB_TURRET.ALO', 'EB_INFANTRYTURRET.ALO', 'RB_VEHICLETURRET.ALO']) {
  const battle = await battleAround(file),
    { shooter, building } = battle,
    shape = shooter.shapeOf(building),
    { min, max } = shape.box,
    height = max.z - min.z;
  for (let side = 0; side < 8; side++) {
    const angle = (side / 8) * Math.PI * 2;
    for (const share of [0.3, 0.5, 0.7]) {
      const aim = new THREE.Vector3(MIDDLE, MIDDLE, min.z + height * share),
        from = new THREE.Vector3(MIDDLE + Math.cos(angle) * 120, MIDDLE + Math.sin(angle) * 120, 10),
        way = aim.clone().sub(from).normalize();
      assert.equal(shoot(battle, from, aim).struck, building, `${file}: a shot at ${share} of its height is stopped before it`);
      assert.equal(shooter.aimRay(from, way), building, `${file}: the crosshair misses it`);
    }
    // just outside of what is drawn
    const beside = new THREE.Vector3(MIDDLE + Math.cos(angle) * 120, MIDDLE + Math.sin(angle) * 120, max.z + 3);
    assert.equal(shoot(battle, beside, new THREE.Vector3(MIDDLE, MIDDLE, max.z + 3)).struck, null, `${file}: a shot over it hits it`);
  }
}

// A turned turret is hit where its barrel is now, not where it was made.
{
  const { shooter, building, model, world } = await battleAround('RB_TURRET.ALO'),
    shape = shooter.shapeOf(building);
  const skinned = [];
  model.root.traverse(node => node.isMesh && skinOfMesh.has(node) && skinned.push(node));
  assert.ok(skinned.length, 'the turret is moved by its bones');
  const before = shape.box.clone();
  const turret = model.bones.find(bone => /turret/i.test(bone.name) && bone.children.length);
  assert.ok(turret, 'the turret has a bone for its head');
  turret.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2));
  world.time += 1;
  shape.refresh(world.time);
  assert.ok(before.min.distanceTo(shape.box.min) + before.max.distanceTo(shape.box.max) > 1, 'the shape turns with the turret');
}

// Soldiers still walk around a building.
{
  const { rocks } = (await battleAround('RB_TURRET.ALO')).shooter;
  assert.ok(rocks.a.some(top => top > 0), 'a building is still a wall for soldiers');
  assert.ok(!rocks.shotTop.some(top => top > 0), 'its wall cells do not stop shots');
}
console.log('Shots in land Battlefront hit buildings and turrets where they are drawn');
