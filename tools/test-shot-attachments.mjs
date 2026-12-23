import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { openGame } from './megfs.mjs';
import { loadALO } from '../public/js/alo.js';
import { loadALA, animName, AnimState } from '../public/js/ala.js';
import { buildModel } from '../public/js/model.js';
import { ShotModels } from '../public/js/game/shotmodels.js';
import { Renderer } from '../public/js/game/render.js';

const gameDirectory = fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url));
const archive = openGame(gameDirectory, (process.env.SWR_TEST_MOD || '').split(';').filter(Boolean));
globalThis.fetch = async input => {
  const path = String(input).replace(/^asset\//, '').split('?')[0];
  const key = archive.resolve(decodeURIComponent(path));
  const data = key && archive.read(key);
  return new Response(data ? new Uint8Array(data) : null, { status: data ? 200 : 404 });
};

// Two copies of the same particle file travel around opposite sides of this bolt.
const file = 'P_KRAYTDESTOYER_SUPERBLAST.ALO';
const models = new ShotModels(new THREE.Scene());
await models.load(file);
const look = models.byFile.get(file);
const instance = buildModel(await loadALO(file));
const animation = await loadALA(animName(file, 'IDLE', 0));
const state = new AnimState(instance, animation, { loop: true });
const attachments = instance.proxies.filter(proxy => !proxy.hidden && /p_proton_krayt/i.test(proxy.name));
assert.equal(attachments.length, 2);

const scale = 0.75;
const shot = { x: 90, y: -30, z: 15, vx: 3, vy: 4, vz: 5, age: 0, def: { _shotModel: { scale } } };
const renderer = { shotFx: [], fxParticles: { spawn: (name, update, options) => ({ name, update, options }) } };
const handles = Renderer.prototype.startShotFx.call(renderer, shot, look).filter(handle => /p_proton_krayt/i.test(handle.name));
assert.equal(handles.length, attachments.length);
const flight = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-Math.PI / 4, 0, Math.atan2(4, 3) + Math.PI / 2, 'ZXY'));
const origin = new THREE.Vector3(shot.x, shot.y, shot.z);
for (const index of [0, 5, 10, 15, animation.frames - 2, animation.frames - 1]) {
  shot.age = state.time = index / animation.fps;
  state.pose();
  for (const [i, handle] of handles.entries()) {
    const frame = {};
    assert(handle.update(frame));
    const bone = attachments[i].bone.matrixWorld;
    const position = new THREE.Vector3().setFromMatrixPosition(bone).multiplyScalar(scale).applyMatrix4(flight).add(origin);
    assert(position.distanceTo(new THREE.Vector3(frame.x, frame.y, frame.z)) < 0.001, 'follows its own bone at frame ' + index);
    const expected = new THREE.Matrix4().extractRotation(bone).premultiply(flight);
    const actual = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-frame.pitch, frame.roll, frame.rot, 'ZXY'));
    assert(actual.elements.every((value, component) => Math.abs(value - expected.elements[component]) < 0.001), 'rotation at frame ' + index);
    assert.equal(handle.options.basis, null, 'the particle frame already includes the bone rotation');
    assert.equal(frame.scale, 1, 'model scaling changes the attachment offset only');
  }
}
shot.hidden = true;
assert.equal(handles[0].update({}), false);

const bombFile = 'W_THERMAL_DETONATOR.ALO';
await models.load(bombFile);
const bomb = models.byFile.get(bombFile);
assert(bomb.frames.length > 1 && bomb.parts.length, 'the timed bomb has an animated shell');
const fuse = 4;
assert.equal(models.partsAt(bomb, { age: 0, fuse }), bomb.frames[0]);
assert.equal(models.partsAt(bomb, { age: fuse / 2, fuse }), bomb.frames[Math.floor(bomb.frames.length / 2)]);
assert.equal(models.partsAt(bomb, { age: fuse, fuse }), bomb.frames.at(-1), 'holds the last pose at detonation');
assert.equal(models.partsAt(bomb, { age: bomb.frames.length / bomb.fps }), bomb.frames[0], 'ordinary shots still loop');
console.log('animated shot attachments and bomb timing ok');
