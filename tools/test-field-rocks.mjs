// The rocks of asteroid fields in a mode with <Rocks>: a clip that ends elsewhere than it began never leaps, and the cards of
// a field become stones that stay in their places, the same for every player.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from '../public/vendor/three/build/three.module.js';
import { AnimState } from '../public/js/ala.js';
import { turnOf, turnOn } from '../public/js/game/steadyturn.js';

// ---- clips ----
const AXIS = new THREE.Vector3(1, 2, -0.5).normalize(),
  FRAMES = 21;
function clipOf(step) {
  const rot = new Int16Array(FRAMES * 4);
  for (let frame = 0; frame < FRAMES; frame++) {
    const { x, y, z, w } = new THREE.Quaternion().setFromAxisAngle(AXIS, 0.4 + step * frame);
    rot.set(
      [x, y, z, w].map(value => Math.round(value * 32767)),
      frame * 4
    );
  }
  const track = {
    name: 'ROCK',
    index: 0,
    offset: [0, 0, 0],
    scale: [0, 0, 0],
    trans: null,
    rot,
    rotAt: 0,
    rotStride: 4,
    defRot: null,
    vis: null
  };
  return { frames: FRAMES, fps: 10, duration: 2.1, tracks: [track] };
}
function largestStep(clip, isSteady) {
  const bone = new THREE.Object3D(),
    was = new THREE.Quaternion();
  bone.name = 'ROCK';
  const state = new AnimState({ bones: [bone], boneByName: new Map([['ROCK', bone]]), syncFromBones() {} }, clip, { loop: true });
  if (isSteady) turnOn(state);
  let largest = 0;
  for (let i = 0; i < 400; i++) {
    was.copy(bone.quaternion);
    state.step(1 / 60);
    if (i) largest = Math.max(largest, was.angleTo(bone.quaternion));
  }
  return largest;
}
const open = clipOf(0.05),
  closed = clipOf((2 * Math.PI) / (FRAMES - 1));
assert.ok(largestStep(open, false) > 0.1, 'the clip leaps as the game plays it');
assert.ok(largestStep(open, true) < 0.012, 'and turns on evenly when it is steady');
assert.ok(Math.abs(turnOf(open, open.tracks[0]).rate - 0.5) < 0.01, 'as fast as the clip has it');
assert.equal(turnOf(closed, closed.tracks[0]), null, 'a clip that closes stays as it is');

// ---- stones ----
globalThis.document ??= { createElement: () => ({ getContext: () => null, style: {} }) };
const { FieldRocks } = await import('../public/js/game/fieldrocks.js');
const picture = new THREE.Texture();
const fieldOf = (name, isField = true) => {
  const obj = new THREE.Group().add(
    new THREE.Mesh(new THREE.BoxGeometry(), new THREE.ShaderMaterial({ uniforms: { map: { value: picture } } }))
  );
  const card = effect => ({ name: effect, local: new THREE.Vector3(10, 20, 0) });
  return {
    id: 7,
    x: 1000,
    y: 0,
    z: -300,
    heading: 0,
    visualRadius: 700,
    obj,
    type: { name, bool: () => isField },
    pendingProxies: [card('p_asteroid_field00'), card('p_flash')]
  };
};
const stonesOf = rules => {
  const scene = new THREE.Scene(),
    rocks = new FieldRocks(scene, { small: 1, isSteady: true, ...rules }),
    unit = fieldOf('A_Field');
  rocks.add(unit);
  return { scene, rocks, unit, set: rocks.sets.get(picture) };
};
const one = stonesOf(),
  other = stonesOf();
assert.deepEqual(
  one.unit.pendingProxies.map(({ name }) => name),
  ['p_flash'],
  'only the cards go'
);
assert.ok(one.set.count > 0);
assert.deepEqual(one.set.spot.array, other.set.spot.array, 'every player has the same stones');
const heights = Array.from({ length: one.set.count }, (_, i) => one.set.spot.array[i * 4 + 2]);
assert.ok(Math.min(...heights) < -400 && Math.max(...heights) > -200, 'above and below the middle of the field');
assert.equal(stonesOf({ small: 2 }).set.count, one.set.count * 2);
const none = stonesOf({ small: 0 });
assert.deepEqual([none.set, none.unit.pendingProxies.length], [undefined, 2], 'with none the cards of the game stay');
const ship = fieldOf('A_Ship', false);
one.rocks.add(ship);
assert.equal(ship.pendingProxies.length, 2, 'only fields change');
one.unit.anim = new AnimState({ bones: [], boneByName: new Map() }, open, { loop: true });
one.rocks.frame(5);
assert.ok(one.unit.anim.isSteady, 'a clip that comes later is made steady too');
const beside = fieldOf('A_Field'); // of the same rock, so its stones are drawn together with those of the first
one.rocks.add(beside);
const sizesOf = () => {
  const sizes = Array.from({ length: one.set.count }, (_, i) => one.set.spot.array[i * 4 + 3] > 0);
  return [sizes.slice(0, other.set.count), sizes.slice(other.set.count)].map(half => new Set(half).size === 1 && half[0]);
};
one.unit.obj.visible = false;
one.rocks.frame(6);
assert.deepEqual(sizesOf(), [false, true], 'the stones of a field that is not drawn are not drawn');
one.unit.obj.visible = true;
one.rocks.frame(7);
assert.deepEqual(one.set.spot.array.slice(0, other.set.count * 4), other.set.spot.array.slice(0, other.set.count * 4), 'and come back');
one.unit.dead = true;
one.rocks.frame(8);
assert.deepEqual(sizesOf(), [false, true], 'they go with their field');
one.rocks.dispose();
assert.equal(one.scene.children.length, 0);

// ---- both renderers ----
assert.match(readFileSync(new URL('../public/js/gpu/programs-fieldrocks.js', import.meta.url), 'utf8'), /name: 'fieldRocks'/);
console.log('field rocks ok');
