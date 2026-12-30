import assert from 'node:assert/strict';
import * as THREE from 'three';
import { cinematicOffset, cinematicKeyPosition, TacticalCinematics, installTacticalCinematics } from '../public/js/game/tacticalcinematics.js';
import { LuaVM, loadFengari } from '../public/js/lua.js';
import { openGame } from './megfs.mjs';
import { parseTacticalCameraData } from '../public/js/game/tacticalcameradata.js';
import { fileURLToPath } from 'node:url';
import { parseTED } from '../public/js/ted.js';
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-5, `${a} != ${b}`);
let p = cinematicOffset(100, 30, 90, true);
near(p.x, Math.sqrt(7500));
near(p.y, 0);
near(p.z, 50);
assert.deepEqual(cinematicOffset(1, 2, 3, false), { x: 1, y: 2, z: 3 });
const obj = new THREE.Object3D();
obj.position.set(10, 20, 30);
obj.rotation.z = Math.PI / 2;
const entity = { x: 10, y: 20, z: 30, obj, type: { num: () => 6 } },
  key = { entity, position: { x: 0, y: 0, z: 0 }, offset: { x: 2, y: 3, z: 4 }, rotate: false, muzzle: false };
p = cinematicKeyPosition(key);
assert.deepEqual(p, { x: 12, y: 23, z: 40 });
key.rotate = true;
p = cinematicKeyPosition(key);
near(p.x, 7);
near(p.y, 22);
near(p.z, 40);
entity.dead = true;
obj.position.x = 50;
assert.deepEqual(cinematicKeyPosition(key), p);
{
  // a shot fixed to a fighter's gun follows the fighter, whose model root is not in the scene once its meshes are merged
  // (the X-wings in the opening of Awakening of the Rebellion's Felucia battle)
  const ship = new THREE.Object3D(),
    root = new THREE.Group(),
    muzzle = new THREE.Object3D();
  ship.position.set(-5000, 400, 35);
  ship.rotation.z = Math.PI / 2;
  muzzle.name = 'MuzzleA_01';
  muzzle.position.set(3, 0, 1);
  root.add(muzzle);
  const fighter = { x: -5000, y: 400, z: 35, obj: ship, model: { root, bones: [muzzle] }, type: { num: () => 0 } },
    shot = { entity: fighter, position: { x: 0, y: 0, z: 0 }, offset: { x: 0, y: -90, z: 40 }, rotate: true, muzzle: true };
  let eye = cinematicKeyPosition(shot);
  near(eye.x, -5000);
  near(eye.y, 313);
  near(eye.z, 76);
  ship.add(root);
  eye = cinematicKeyPosition({ ...shot, transform: undefined });
  near(eye.x, -5000);
  near(eye.y, 313);
}
const camera = new THREE.PerspectiveCamera(55, 1, 5, 40000);
camera.position.set(0, 0, 100);
const game = {
    landBattle: true,
    camera,
    view: { x: 0, y: 0 },
    tacticalCameraData: { near: 1, far: 60000, fadeBegin: 10000, fadeEnd: 11000 }
  },
  scripts = { at: o => o, of: o => o?.__entity || null };
const vm = new LuaVM(await loadFengari(), {});
const cine = installTacticalCinematics(game, { ...scripts, vm });
cine.start(false);
assert.equal(camera.near, 1);
assert.equal(camera.far, 10000, 'Native initial projection lease');
cine.key('position', [{ x: 0, y: 0, z: 0 }, 0, 0, 100, 0, null, 0, 0]);
cine.key('position', [{ x: 0, y: 0, z: 0 }, 2, 100, 0, 100, 0, null, 0, 0], true);
cine.update(0.5);
p = cine.evaluate('position');
near(p.x, 12.5);
near(p.z, 100);
cine.update(0);
near(cine.evaluate('position').x, 12.5);
cine.update(1.5);
near(cine.evaluate('position').x, 100);
cine.paint();
near(camera.position.x, 100);
cine.key('target', [{ x: 20, y: 0, z: 0 }, 0, 0, 0, 0, null, 0, 0]);
const originalAngle = camera.fov;
assert.equal(vm.run('Cinematic_Zoom(15, 0.75)', 'Rebel space zoom', vm.environment({})), null);
cine.update(3.75);
// The quarter point falls between frames 112 and 113 of the 450-frame zoom.
near(cine.evaluate('position').x, 100 - 20 * 2 * (112 / 450) ** 2);
cine.update(11.25);
cine.paint();
near(camera.position.x, 80);
near(camera.position.z, 75);
near(camera.fov, originalAngle);
assert.equal(vm.run('Cinematic_Zoom(16, 1.4)', 'Rebel land zoom', vm.environment({})), null);
cine.update(16);
near(cine.evaluate('position').x, 104);
near(cine.evaluate('position').z, 105);
near(cine.evaluate('target').x, 20);
assert.equal(camera.near, 1);
assert.equal(camera.far, 60000);
cine.stop();
near(camera.position.x, 0);
assert.equal(camera.near, 5);
assert.equal(camera.far, 40000);
const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)));
game.tacticalCameraData = parseTacticalCameraData(archive.read(archive.resolve('Data/XML/TacticalCameras.xml')).toString());
cine.start(false);
cine.paint();
assert.equal(camera.far, 60000);
const starPoint = new THREE.Vector3(0, 0, -31729).project(camera);
assert(starPoint.z < 1, 'Native authored star radius fits Unlocked GPU projection');
camera.aspect = 2;
cine.stop();
assert.equal(camera.aspect, 2);
assert.equal(camera.far, 40000);
{
  const { LandGame } = await import('../public/js/game/landgame.js');
  const land = Object.assign(Object.create(LandGame.prototype), {
    landBattle: true,
    camera,
    terrain: { size: 3, heights: new Float32Array(9).fill(15) },
    view: { x: 0, y: 0, dist: 200, pitch: 0, yaw: -Math.PI / 2 },
    cam: { maxDistance: 460 },
    viewTilt: () => Math.PI / 4
  });
  const shot = new TacticalCinematics(land, scripts);
  shot.start(false);
  land.view.x = 50;
  shot.transitionToTactical(1);
  shot.update(1);
  shot.paint();
  near(camera.position.distanceTo(new THREE.Vector3(50, 0, 15)), 460);
  shot.stop();
  near(land.view.dist, 460);
}
const spaceCamera = new THREE.PerspectiveCamera(55, 1, 4, 9000),
  override = () => {};
const space = {
  landBattle: false,
  renderer: { camera: spaceCamera, cameraOverride: override, rig: { x: 0, y: 0 } },
  tacticalCameraData: { near: 2, far: 90000 }
};
const spaceCine = new TacticalCinematics(space, scripts);
spaceCine.start(false);
space.renderer.cameraOverride();
assert.equal(spaceCamera.near, 2);
assert.equal(spaceCamera.far, 90000);
spaceCine.stop();
assert.equal(spaceCamera.far, 9000);
assert.equal(space.renderer.cameraOverride, override);
{
  const { CameraRig } = await import('../public/js/game/render.js');
  const rig = space.renderer.rig = new CameraRig(spaceCamera);
  rig.spec = { distMax: 1900, pitchZoomBegin: -1 };
  rig.fovH = 55;
  rig.apply(0);
  spaceCine.start(false);
  spaceCine.key('target', [{ x: 0, y: 0 }, 0, 0, 0, 0, null, 0, 0]);
  rig.x = 900;
  rig.y = -150;
  spaceCine.transitionToTactical(2);
  spaceCine.update(0.5);
  near(spaceCine.evaluate('target').x, 150);
  spaceCine.update(1.5);
  spaceCine.paint();
  const destination = spaceCamera.position.clone();
  near(destination.distanceTo(new THREE.Vector3(900, -150, 0)), 1900);
  spaceCine.stop();
  rig.apply(0);
  near(spaceCamera.position.distanceTo(destination), 0);
}
const bytes = archive.read(archive.resolve('Data/Art/Maps/EM02_An_Organized_Resistance.TED'));
const map = parseTED(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
assert.equal(map.environments[0].name, 'Afternoon_Sunset');
assert.equal(map.environment, map.environments[map.activeEnvironment]);
assert(!map.environments.some(e => e.name === 'Cinematic'), 'Original Thyferra has no cinematic environment override');
console.log(
  'PASS: native polar axes, attachment transforms, dead-source retention, simulation-timed eased keys, projection restoration and original TED environment names'
);

const { paintFog } = await import('../public/js/game/terrain.js'),
  terrain = { size: 5 };
paintFog(terrain, null, false);
assert(terrain.fog.image.data.every(value => value === 255));
assert(terrain.fogSeen.every(value => value === 0));
paintFog(terrain, [], true, 6, 6);
assert(terrain.fog.image.data.every(value => value === 0), 'Temporary reveal leaves unexplored ground dark');
paintFog(terrain, null);
assert(terrain.fogSeen.every(value => value === 255));
paintFog(terrain, [], true, 6, 6);
assert(terrain.fog.image.data.every(value => value === 150), 'Explored ground stays dimly visible when fog returns');
