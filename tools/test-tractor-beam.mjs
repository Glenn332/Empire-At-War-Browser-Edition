import assert from 'node:assert/strict';
import * as THREE from 'three';
import { db, ObjType } from '../public/js/gamedata.js';
import { TractorBeams } from '../public/js/game/tractorbeam.js';
import { beamOrigin } from '../public/js/game/render.js';

// Inspect the draw buffers without a game install or a graphics context.
globalThis.fetch = async () => new Response(null, { status: 404 });
const scene = new THREE.Scene();
const ship = new THREE.Group();
ship.position.set(200, 15, 30);
ship.rotation.z = Math.PI / 2;
ship.scale.setScalar(1.5);
const skeleton = new THREE.Group();
const muzzle = new THREE.Object3D();
muzzle.position.set(0, -60, 10);
skeleton.add(muzzle);
const origin = new THREE.Vector3();
for (const flat of [true, false]) {
  if (!flat) ship.add(skeleton);
  const unit = { obj: ship, model: { flat } };
  for (const height of [10, 25]) {
    muzzle.position.z = height;
    beamOrigin(unit, muzzle, origin);
    assert(origin.distanceTo(new THREE.Vector3(290, 15, 30 + height * 1.5)) < 1e-6);
  }
}
const camera = new THREE.PerspectiveCamera();
camera.position.set(0, 0, 200);
const first = { a: { id: 1 }, b: { id: 2 }, from: new THREE.Vector3(), to: new THREE.Vector3(100, 0, 0), age: 1 / 30 };
const second = { ...first, b: { id: 3 }, age: 26 / 30 };
db.constants = new ObjType('GameConstants', 'GameConstants');
db.constants.props.set('tractor_beam_color', ['0, 75, 0']);
db.constants.props.set('tractor_beam_width', ['10']);
const tractor = new TractorBeams(scene);
tractor.update(0, [first, second], camera);
const line = tractor.mesh.geometry;
const dots = tractor.dots.geometry;
assert.equal(line.drawRange.count, 12);
assert.equal(dots.drawRange.count, 48);
assert.equal(tractor.mesh.material, tractor.lightning.mats.get('TRACTOR_BEAM00.TGA'));
assert.equal(tractor.dots.material, tractor.lightning.mats.get('W_GALAXY_DOT.TGA'));
for (const geometry of [line, dots]) {
  assert.deepEqual([...geometry.attributes.uv.array.slice(0, 8)], [0, 1, 1, 1, 0, 0, 1, 0]);
}
assert.deepEqual([...line.attributes.position.array.slice(0, 12)], [0, 5, 0, 0, -5, 0, 100, 5, 0, 100, -5, 0]);
assert.deepEqual([...dots.attributes.position.array.slice(0, 6)], [41.25, 1.75, 0, 41.25, -1.75, 0]);
const colorBytes = geometry => [...geometry.attributes.color.array.slice(0, 4)].map(value => Math.round(value * 255));
assert.deepEqual(colorBytes(line), [0, 75, 0, 255]);
assert.deepEqual(colorBytes(dots), [0, 52, 0, 178]);
const centers = () =>
  Array.from(
    { length: dots.drawRange.count / 6 },
    (_, index) => (dots.attributes.position.getX(index * 4) + dots.attributes.position.getX(index * 4 + 2)) / 2
  );
assert.deepEqual(centers(), [43, 68, 48, 87, 93, 18, 98, 37]);
first.age += 50 / 30;
tractor.update(0.5, [first], camera);
assert.deepEqual(centers(), [43, 68, 48, 87]);
assert.equal(tractor.arcs.size, 1);
first.to.set(60, 0, 80);
tractor.update(0, [first], camera);
const corner = index => new THREE.Vector3().fromBufferAttribute(dots.attributes.position, index);
assert.ok(
  corner(2)
    .sub(corner(0))
    .distanceTo(new THREE.Vector3(2.1, 0, 2.8)) < 1e-5
);
tractor.update(0, [], camera);
assert.equal(tractor.arcs.size, 0);
assert.equal(tractor.dots.visible, false);
assert.equal(tractor.mesh.visible, false);

db.constants.props.clear();
assert.equal(new TractorBeams(scene).width, 2);
db.constants.props.set('tractor_beam_color', ['0 0 0 128']);
db.constants.props.set('tractor_beam_width', ['0']);
db.constants.props.set('tractor_beam_texture', ['custom.tga']);
const custom = new TractorBeams(scene);
assert.equal(custom.mesh.material, custom.lightning.mats.get('CUSTOM.TGA'));
custom.mesh.material.uniforms.map.value = { image: { width: 64 } };
custom.update(0, [first], camera);
assert.equal(custom.mesh.geometry.attributes.position.getY(0), 32);
assert.deepEqual(colorBytes(custom.mesh.geometry), [0, 0, 0, 128]);
assert.deepEqual(colorBytes(custom.dots.geometry), [0, 0, 0, 89]);
console.log('Tractor beam geometry, textures, colors and independent timing passed');
