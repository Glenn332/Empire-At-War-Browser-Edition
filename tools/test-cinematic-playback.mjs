import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { openGame } from './megfs.mjs';
import { GloryCamera, parseGloryCinematic } from '../public/js/game/glorycinematics.js';
import { cameraNoise, shakeCamera } from '../public/js/game/camerashake.js';
import { cinematicOpacity } from '../public/js/game/tacticalcameradata.js';
import { fogOpacity } from '../public/js/game/fogfade.js';
import { infantryShot, flyingShot, vehicleShot } from '../public/js/game/landcamerapaths.js';
import { cinematicKeyPosition } from '../public/js/game/tacticalcinematics.js';
import { cinematicShot, shotAngle } from '../public/js/game/spacecinematic.js';

const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)));
globalThis.fetch = async input => {
  const key = archive.resolve(decodeURIComponent(String(input).split('asset/').pop().split('?')[0]));
  return key ? new Response(new Uint8Array(archive.read(key))) : new Response(null, { status: 404 });
};
const files = [...archive.index.keys()].filter(name => name.endsWith('.TEC'));
assert.ok(files.length >= 10);
for (const name of files) {
  const track = parseGloryCinematic(new Uint8Array(archive.read(name)).buffer);
  assert.ok(track?.duration > 0, name);
  for (const key of [...track.eye, ...track.aim]) assert.ok(Number.isFinite(key.offset.length()));
}

const type = { list: () => ['CAM_SDestroyer_Glory01.tec'], num: () => 0 };
const game = { world: { time: 6 }, cine: { on: true }, tacticalCameraData: { near: 1, far: 60000 } };
const glory = new GloryCamera(game);
const camera = new THREE.PerspectiveCamera(45, 16 / 9);
const holder = new THREE.Group();
const scene = new THREE.Scene();
scene.add(holder);
scene.position.x = 50;
holder.rotateZ(0.7);
holder.position.set(100, 200, 300);
await glory.begin(type, holder);
assert.ok(glory.paint(camera));
assert.equal(glory.track.duration, 1800);
assert.ok(glory.track.eye.some(key => key.frame === 209 && key.mode === 2));
assert.equal(camera.far, 60000);
assert.ok(Math.abs(camera.fov - 32.64) < 0.1);
const expected = glory.track.eye[0].offset.clone().applyMatrix4(holder.matrixWorld);
assert.ok(expected.distanceTo(camera.position) < 1e-6);
holder.rotateZ(0.4);
holder.position.x += 9;
expected.x += 9;
glory.paint(camera);
assert.ok(expected.distanceTo(camera.position) < 1e-6);
game.world.time++;
await glory.begin(type, holder);
assert.equal(glory.start, 6);
game.world.time = 66;
assert.equal(glory.paint(camera), false);
const pending = glory.begin(type, holder);
glory.stop();
await pending;
assert.equal(glory.paint(camera), false);

const unit = { holder, type };
const transform = {};
const key = { entity: unit, offset: { x: 1, y: 0, z: 0 } };
const live = cinematicKeyPosition(key, transform);
unit.dead = true;
holder.position.x += 300;
const frozen = cinematicKeyPosition({ ...key, offset: { x: 1, y: 0, z: 3 } }, transform);
assert.deepEqual(frozen, { ...live, z: live.z + 3 });
unit.dead = false;
holder.scale.setScalar(2);
const eye = new THREE.Vector3(), aim = new THREE.Vector3();
for (const createShot of [infantryShot, vehicleShot, flyingShot]) {
  const shot = createShot(unit, [10, 15, 20]);
  assert.ok(shot.duration >= 2 && shot.duration <= 6);
  shot.camera(0, eye);
  shot.look(0, aim);
  const start = eye.clone(), target = aim.clone();
  holder.position.y += 25;
  shot.camera(0, eye);
  shot.look(0, aim);
  assert.ok(eye.equals(start));
  if (createShot !== vehicleShot) assert.ok(Math.abs(aim.y - target.y - 25) < 1e-6);
  if (createShot === flyingShot) assert.ok(Math.abs(eye.distanceTo(target) - Math.hypot(10, 15, 20)) < 1e-6);
}

const fighter = {
  type: { categories: () => new Set(['FIGHTER']), _cinematicExtents: [10, 10, 10] },
  x: 0, y: 0, z: 0, obj: new THREE.Group()
};
const banking = cinematicShot(game, fighter);
banking.camera(0, eye);
const offset = eye.clone();
fighter.obj.rotateY(0.7);
banking.camera(0, eye);
assert.ok(eye.distanceTo(offset.applyQuaternion(fighter.obj.quaternion)) < 1e-6);
assert.ok(banking.duration >= 2 && banking.duration <= 4);
const shot = { zoomMode: 2, zoomTarget: fighter, duration: 5, t: 0 };
assert.equal(shotAngle(shot, 55, 5000), 55);
shot.t = 2.5;
assert.equal(shotAngle(shot, 55, 5000), 55);
shot.t += 7 / 30;
assert.equal(shotAngle(shot, 55, 5000), 32.5);
shot.t += 21 / 30;
assert.equal(shotAngle(shot, 55, 5000), 25);
assert.equal(cameraNoise(-2, 4, 0), 0);
const shake = () => {
  camera.position.set(100, 200, 300);
  camera.lookAt(aim);
  shakeCamera(camera, aim, 0.5, 1, 20, 20, 10);
  return camera.position.clone();
};
assert.deepEqual(shake(), shake());
assert.ok(camera.position.distanceTo(new THREE.Vector3(100, 200, 300)) > 0);

const view = new THREE.PerspectiveCamera(45, 1, 1, 60000);
const lens = { fadeBegin: 10000, fadeEnd: 11000 };
const model = { type: { bool: () => false }, x: 7000, y: 0, z: -10500 };
assert.equal(cinematicOpacity(model, view, lens), 0.5);
assert.equal(cinematicOpacity(model, view, { ...lens, fadeEnd: -1 }), 1);
assert.equal(cinematicOpacity({ ...model, type: { bool: () => true } }, view, lens), 1);
const box = new THREE.Box3(new THREE.Vector3(-30, -40, 0), new THREE.Vector3(30, 40, 0));
holder.position.set(model.x, model.y, model.z);
assert.equal(cinematicOpacity({ ...model, holder, inst: { box } }, view, lens), 0.6);
holder.position.set(0, 0, -76);
assert.equal(cinematicOpacity({ ...model, holder, inst: { box } }, view, lens), 0.5);
const closeShip = { ...model, inst: { box }, x: 0, z: -1 };
assert.equal(cinematicOpacity(closeShip, view, lens), 0.1);
closeShip.x = 50;
assert.equal(cinematicOpacity(closeShip, view, lens), 1);
assert.equal(fogOpacity(model, false, 0, 1), 0);
assert.equal(fogOpacity(model, true, 29, 1), 0);
assert.ok(fogOpacity(model, true, 30, 1) > 0);
const faded = fogOpacity(model, true, 34, 1);
assert.ok(faded > 0 && faded < 1);
assert.equal(fogOpacity(model, true, 34, 1), faded);
assert.ok(fogOpacity(model, false, 49, 1) < faded);
assert.equal(fogOpacity(model, true, 49, 2), 1);
model.type.bool = () => true;
assert.equal(fogOpacity(model, false, 79, 2), 0);
console.log('Cinematic playback passed for', files.length, 'camera files');
