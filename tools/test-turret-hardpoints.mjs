// Turret hardpoints point at what they fire at, whichever way up they are mounted, and shots leave the barrels of the
// model a hardpoint attaches.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';

const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)));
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
globalThis.localStorage ||= { getItem: () => null, setItem() {} };
const THREE = await import('../public/vendor/three/build/three.module.js');
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const S = await import('../public/js/game/sim.js');
const { loadMap } = await import('../public/js/ted.js');
const { preloadModels } = await import('../public/js/model.js');

const STEP = 1 / 30,
  DEG = Math.PI / 180;

// A turret on a mount with these axes (left, back and up of the mount in the ship's frame), 100 above the centre of
// its ship, at rest along the mount's forward.
function mounted([left, back, up], limits = {}) {
  const unit = Object.create(S.Unit.prototype),
    hardpoint = {
      alive: true,
      target: null,
      coneWidth: 30,
      attach: { ox: 0, oy: 0, oz: 100, xx: left[0], xy: left[1], xz: left[2], yx: back[0], yy: back[1], yz: back[2], zx: up[0], zy: up[1], zz: up[2] },
      turretPivot: {
        x: 0, y: 0, z: 100, axisX: up[0], axisY: up[1], axisZ: up[2], turns: true, lifts: true, hasBarrel: true,
        liftX: 0, liftY: 0, liftZ: 100, liftAxisX: -left[0], liftAxisY: -left[1], liftAxisZ: -left[2],
        aimX: -back[0], aimY: -back[1], aimZ: -back[2], yawLimit: 85 * DEG, pitchLimit: 85 * DEG, speed: 90 * DEG, restYaw: 0, restPitch: 0, yaw: 0, pitch: 0,
        ...limits
      }
    };
  Object.assign(unit, { x: 500, y: -200, z: 0, heading: 0.7, pitch: 0, roll: 0, hardpoints: [hardpoint] });
  return { unit, hardpoint, pivot: hardpoint.turretPivot };
}
// The way the barrels end up pointing, from a point ahead of the turret carried round by it.
function barrelWay({ unit, hardpoint, pivot }) {
  const tip = { x: pivot.x + pivot.aimX, y: pivot.y + pivot.aimY, z: pivot.z + pivot.aimZ },
    turned = { ...unit.turnedOnTurret(hardpoint, tip, {}) };
  return new THREE.Vector3(turned.x - pivot.x, turned.y - pivot.y, turned.z - pivot.z);
}
const turnFor = (turret, seconds) => {
  for (let step = Math.round(seconds / STEP); step > 0; step--) turret.unit.turnTurretHardpoints(STEP);
};

const MOUNTS = {
  'on top': [[0, 1, 0], [-1, 0, 0], [0, 0, 1]],
  'under the hull': [[0, -1, 0], [-1, 0, 0], [0, 0, -1]],
  'on the side': [[0, 0, -1], [-1, 0, 0], [0, 1, 0]]
};
for (const [place, axes] of Object.entries(MOUNTS)) {
  const [left, back, up] = axes.map(axis => new THREE.Vector3(...axis)),
    turret = mounted(axes),
    // 70 degrees round the mount, past half of the travel, and 20 above it
    way = back.clone().negate().applyAxisAngle(left.clone().negate(), 20 * DEG).applyAxisAngle(up, 70 * DEG),
    ahead = S.placeOnUnit(turret.unit, way.x * 900, way.y * 900, 100 + way.z * 900, {});
  turret.hardpoint.target = { ...ahead, dead: false };
  assert(!turret.unit.isTurretAimed(turret.hardpoint, turret.hardpoint.target), place + ': holds its fire before it has turned');
  turnFor(turret, 3);
  const off = barrelWay(turret).angleTo(way) / DEG;
  assert(off < 0.1, place + ': the barrels point at the target, off by ' + off);
  assert(turret.unit.isTurretAimed(turret.hardpoint, turret.hardpoint.target), place + ': may fire once turned');
  turret.hardpoint.target = null;
  turnFor(turret, 3);
  assert(Math.abs(turret.pivot.yaw) < 1e-6 && Math.abs(turret.pivot.pitch) < 1e-6, place + ': turns back to rest');
}
{
  const turret = mounted(MOUNTS['on top'], { yawLimit: 40 * DEG });
  turret.hardpoint.target = { ...S.placeOnUnit(turret.unit, 0, 900, 100, {}), dead: false };
  turnFor(turret, 3);
  assert(Math.abs(turret.pivot.yaw - 40 * DEG) < 1e-6, 'a turret stops at its extent to each side');
}

// From the game's own data: the station cannon is a turret, and a Calamari cruiser's batteries fire from the models
// attached to them.
const map = await loadMap('_MP_SPACE_ALDERAAN.TED'),
  nothing = new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => 0 : nothing), apply: () => undefined });
const world = new S.World({ scene: new THREE.Scene(), fx: nothing, audio: nothing, map });
world.modelOpts = { headless: true };
world.artReady = () => true;
const player = world.addPlayer(new S.Player(0, world.addTeam(new S.Team(0, 'Rebel')), { credits: 0, human: true }));
async function spawned(name) {
  const type = db.type(name),
    names = new Set();
  S.modelsForType(type, null, names, new Set());
  await preloadModels([...names].filter(Boolean));
  return world.spawn(type, player, 0, 0, 0);
}
const station = await spawned('Underworld_Star_Base_3'),
  cannon = station.hardpoints.find(hardpoint => hardpoint.def.name === 'HP_Underworld_L3_Station_Main_Cannon');
assert(cannon?.turretPivot?.turns, 'the station cannon turns with its fire bones');
const cruiser = await spawned('Calamari_Cruiser');
let moved = 0;
for (const hardpoint of cruiser.hardpoints) {
  const boneName = hardpoint.def.str('Fire_Bone_A').toUpperCase(),
    bone = boneName && hardpoint.model?.boneByName.get(boneName);
  if (!bone) continue;
  const root = hardpoint.model.root;
  root.updateMatrixWorld(true);
  const inModel = new THREE.Matrix4().copy(root.matrixWorld).invert().multiply(bone.matrixWorld),
    place = cruiser.modelMatrix(hardpoint.bone, new THREE.Matrix4()).multiply(inModel).elements,
    [fire] = hardpoint.fireLocal;
  const gap = Math.hypot(fire.x + place[13] * cruiser.scale, fire.y - place[12] * cruiser.scale, fire.z - place[14] * cruiser.scale);
  assert(gap < 0.01, hardpoint.def.name + ' fires from its attached model, off by ' + gap);
  moved++;
}
assert(moved > 0, 'the cruiser has batteries with fire bones of their own');
// A page whose model of a turret arrives after the battle said how the turret stands draws it that way.
{
  const bones = Object.fromEntries(['Turret', 'Barrel', 'Muzzle'].map(name => [name, new THREE.Object3D()])),
    root = new THREE.Object3D(),
    shipRoot = new THREE.Object3D(),
    mount = new THREE.Object3D(),
    values = { Turret_Bone_Name: 'Turret', Barrel_Bone_Name: 'Barrel' },
    def = { str: key => values[key] || '', num: (key, usual) => usual, list: () => [] },
    hardpoint = { def, turret: 0, toldAim: null, model: { root, bone: name => bones[name] } },
    unit = Object.assign(Object.create(S.Unit.prototype), { model: { root: shipRoot }, type: { num: () => 1 } });
  Object.defineProperty(unit, 'scale', { value: 1 });
  shipRoot.add(mount);
  root.add(bones.Turret);
  bones.Turret.add(bones.Barrel);
  bones.Barrel.add(bones.Muzzle);
  unit.findTurretPivot(hardpoint, mount, [bones.Muzzle]);
  assert.deepEqual([hardpoint.turretPivot.yaw, hardpoint.turretPivot.pitch], [0, 0], 'at rest at first');
  hardpoint.toldAim = { yaw: 1.2, pitch: 0.3 };
  unit.findTurretPivot(hardpoint, mount, [bones.Muzzle]);
  assert.deepEqual([hardpoint.turretPivot.yaw, hardpoint.turretPivot.pitch], [1.2, 0.3], 'as the battle holds it');
}
console.log('turret hardpoints: ok');
process.exit(0);
