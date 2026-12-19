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
const { LandWorld, landUnit, landModelName } = await import('../public/js/game/land.js');
const { loadModel } = await import('../public/js/model.js');

const world = Object.assign(Object.create(LandWorld.prototype), {
  time: 0,
  spawnSurvivors() {},
  teamColorFor: () => null
});
const { LandInstances } = await import('../public/js/game/landinstances.js');
const { parseTED } = await import('../public/js/ted.js');

if (!mod) {
  const type = db.type('Urban_Civilian_Spawn_House');
  const instance = await loadModel(type.str('Land_Model_Name'), { alts: true });
  const house = landUnit({
    type,
    inst: instance,
    holder: new THREE.Group(),
    structure: true,
    health: 100,
    maxHealth: 100,
    shield: 0,
    squad: { members: [] },
    anims: {},
    x: 0,
    y: 0,
    z: 0,
    heading: 0
  });
  const battle = Object.assign(Object.create(world), { unstamp() {}, collectBounty() {} });
  battle.hurt(house, 125, null, 'fixed');
  assert.ok(house.dead);
  assert.equal(house.lieFor, Infinity);
  assert.ok(instance.alts[3].some(part => part.visible));
  assert.ok(instance.alts[0].every(part => !part.visible));
}

const { LandGame } = await import('../public/js/game/landgame.js');
const scout = new ObjType('GroundInfantry', 'MountedScout');
scout.props.set('highlight_blob_material_name', ['Role_Mark']);
scout.props.set('select_box_scale', ['10']);
scout.props.set('scale_factor', ['1.5']);
const rider = landUnit({ type: scout, side: 0, heading: 1, x: 5, y: 8 });
const highlights = [];
const view = { world: { units: [rider], ally: (side, player) => side === player }, me: 0, terrain: { size: 2, heights: [2, 2, 2, 2] } };
const rings = { addHighlight: (...values) => highlights.push(values) };
LandGame.prototype.drawHighlights.call(view, rings);
rider.shadow = [80, 30];
rider.heading = 2;
LandGame.prototype.drawHighlights.call(view, rings);
rider.side = 1;
LandGame.prototype.drawHighlights.call(view, rings);
assert.deepEqual(highlights, Array(2).fill(['ROLE_MARK', 5, 8, 2, 15, 0]));

const template = new ObjType('GroundBuildable', 'Template');
template.props.set('land_terrain_model_mapping', ['Desert, Sand.alo, Arctic, Ice.alo, Desert, Other.alo']);
const variant = new ObjType('GroundBuildable', 'Variant');
variant.parent = template;
variant.props.set('land_model_name', ['Default.alo']);
assert.equal(landModelName(variant, { terrainType: 'Desert' }), 'Sand.alo');
assert.equal(landModelName(variant, { terrainType: 'ARCTIC' }), 'Ice.alo');
assert.equal(landModelName(variant, { terrainType: 'Urban' }), 'Default.alo');
assert.equal(landModelName(template, { terrainType: 'Arctic' }), '');

const bunker = db.type('Garrison_Bunker_Capturable');
if (bunker && (!mod || bunker.has('Land_Terrain_Model_Mapping'))) {
  for (const [planet, terrain] of [
    ['HOTH', 'Arctic'],
    ['TATOOINE', 'Desert']
  ]) {
    const bytes = archive.read('DATA\\ART\\MAPS\\_MP_LAND_' + planet + '.TED');
    const map = parseTED(new Uint8Array(bytes).buffer);
    if (!mod) assert.equal(map.terrainType, terrain);
    const mapping = bunker.list('Land_Terrain_Model_Mapping');
    const index = mapping.findIndex((value, position) => position % 2 === 0 && value.toLowerCase() === map.terrainType.toLowerCase());
    const model = landModelName(bunker, map);
    assert.equal(model, index < 0 ? bunker.str('Land_Model_Name') : mapping[index + 1]);
    assert.ok(await loadModel(model), model);
  }
}

// Draw once at rest, then aim after static mesh transforms have been cached.
const vehicle = db.type(mod ? 'AT_TE_Walker' : 'Gargantuan_Battle_Platform');
if (vehicle) {
  const name = vehicle.list('HardPoints').find(key => {
    const hardpoint = db.hardpoint(key);
    return hardpoint?.bool('Is_Turret') && hardpoint.has('Model_To_Attach');
  });
  const hardpoint = db.hardpoint(name);
  const scene = new THREE.Scene();
  const batches = new LandInstances(scene);
  const holder = new THREE.Group();
  scene.add(holder);
  const instance = await loadModel(vehicle.str('Land_Model_Name'));
  holder.add(instance.root);
  const attachment = await loadModel(hardpoint.str('Model_To_Attach'));
  instance.bone(hardpoint.str('Attachment_Bone')).add(attachment.root);
  instance.attachedModels = [attachment];
  const gun = world.hardpointGun({}, instance, name, hardpoint, db.type(hardpoint.str('Fire_Projectile_Type')), true);
  const pivot = attachment.bone(gun.turret.name);
  const muzzle = attachment.bone(hardpoint.str('Fire_Bone_A'));
  gun.turret.bone = pivot;
  gun.turret.base = pivot.quaternion.clone();
  const target = { x: 100, y: 100, spot: true };
  const unit = {
    holder,
    inst: instance,
    guns: [gun],
    x: 0,
    y: 0,
    heading: gun.facing,
    squad: { abilities: [], direct: { firing: true, far: true, target } }
  };
  batches.collect([unit]);
  batches.restore();
  const before = muzzle.matrixWorld.clone();
  world.fireGuns(unit, 0.05);
  batches.collect([unit]);
  batches.restore();
  assert.ok(gun.turret.yaw > 0);
  assert.ok(!muzzle.matrixWorld.equals(before), name);
}

console.log('Land model, damage and turret checks passed.');
