import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { openGame } from './megfs.mjs';
import { db, ObjType } from '../public/js/gamedata.js';
import { Shots } from '../public/js/game/landshots.js';

const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)));
globalThis.fetch = async input => {
  const path = String(input)
    .replace(/^asset\//, '')
    .split('?')[0];
  const key = archive.resolve(decodeURIComponent(path));
  const data = key && archive.read(key);
  return new Response(data ? new Uint8Array(data) : null, { status: data ? 200 : 404 });
};

function projectile(file, mode = 0) {
  const type = new ObjType('Projectile', file);
  type.props.set('land_model_name', [file]);
  type.props.set('projectile_custom_render', [String(mode)]);
  return type;
}

const effects = {
  spawn(name, update) {
    return {
      name,
      update,
      released: false,
      release() {
        this.released = true;
      }
    };
  }
};
db.constants = new ObjType('GameConstants', 'GameConstants');
const shots = new Shots(new THREE.Scene(), effects);
const camera = new THREE.PerspectiveCamera();
const files = ['p_proton_Vengance_small.alo', 'P_mz8Shot.alo', 'w_thermal_detonator_underworld.alo', 'W_THERMAL_DETONATOR.ALO'];
const salvo = files.map(file => ({ w: { proj: projectile(file) }, x: 10, y: 20, z: 30, vx: 4, vy: 3, vz: 0, age: 0 }));
const models = await Promise.all(salvo.map(shot => shots.lookOf(shot.w.proj).ready));
shots.update(salvo, camera);
for (const [index, model] of models.entries()) {
  const pose = shots.live.get(salvo[index]);
  assert(pose, files[index]);
  assert.equal(model.parts.length > 0, index === 3, files[index]);
  assert.equal(model.proxies.length, [1, 3, 1, 1][index], files[index]);
  assert.equal(pose.handles.length, model.proxies.length);
  for (const handle of pose.handles) {
    const frame = {};
    assert(handle.update(frame));
    assert([frame.x, frame.y, frame.z, frame.pitch, frame.rot].every(Number.isFinite));
  }
}
const shell = shots.live.get(salvo[3]);
assert.equal(shell.loopIdle, false);
salvo[3].age = 100;
shots.update(salvo, camera);
assert(
  models[3].frames.at(-1).every(part => part.im.visible),
  'a non-looping shell holds the last pose'
);
const handles = [...shots.live.values()].flatMap(pose => pose.handles);
shots.update([], camera);
assert(handles.every(handle => handle.released));
assert.equal(shots.live.size, 0);
assert(shots.models.pools.every(pool => !pool.im.visible));

const spaceOnly = projectile('');
spaceOnly.props.set('space_model_name', [files[0]]);
assert.equal(shots.lookOf(spaceOnly).kind, 'none');
const beam = shots.lookOf(projectile('W_LASER_INVISIBLE.ALO', 1));
assert.equal(beam.kind, 'pill');
assert.equal(beam.long, 4);
assert.equal(beam.wide, 1);
console.log('Land projectile models, attachments, particle-only shots and custom beams passed.');
