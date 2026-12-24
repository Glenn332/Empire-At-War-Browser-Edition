import assert from 'node:assert/strict';
import * as THREE from '../public/vendor/three/build/three.module.js';
import { fitCapitalBay, CapitalBays } from '../public/js/game/capitalbay.js';
import { intact } from '../public/js/game/shipdisplay.js';

function hull(source, geometry, flattened) {
  const root = new THREE.Group();
  const flat = flattened ? new THREE.Group() : null;
  const group = new THREE.Group();
  group.name = 'Hull';
  group.matrixAutoUpdate = false;
  group.matrix.makeTranslation(11, 0, 0);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
  group.add(mesh);
  (flat || root).add(group);
  const marker = new THREE.Group();
  marker.name = 'Hangar';
  marker.position.set(11, 0, -3);
  root.add(marker);
  const box = new THREE.Box3().setFromObject(group);
  const model = { root, flat, box, model: source, bones: [marker], meshByName: new Map([['Hull', group]]) };
  return { model, mesh };
}

const source = {};
const geometry = new THREE.BoxGeometry(28, 54, 6);
const original = geometry.attributes.position.array.slice();
const first = hull(source, geometry, true);
const other = hull(source, geometry, true);
const ship = new THREE.Group();
ship.position.set(400, 900, 0);
ship.rotation.set(0.7, 0.1, 1.6);
ship.scale.setScalar(3);
ship.add(first.model.flat);
ship.updateMatrixWorld(true);
const bay = await fitCapitalBay(first.model);
assert.ok(bay?.anchored);
assert.equal(bay.entrance.parent, first.model.flat);
assert.ok(bay.depth);
assert.equal(bay.entrance.position.x, 25);
assert.ok(Math.abs(bay.depth * bay.span - 28) < 0.001);
assert.notEqual(first.mesh.geometry, geometry);
assert.equal(other.mesh.geometry, geometry);
assert.deepEqual(geometry.attributes.position.array, original);
assert.equal(first.mesh.geometry.attributes.position.count, first.mesh.geometry.attributes.uv.count);
assert.ok(first.mesh.geometry.attributes.uv.array.every(Number.isFinite));
assert.equal(bay.field.material.depthWrite, false);
assert.equal(bay.field.material.transparent, true);
assert.equal(bay.field.material.side, THREE.DoubleSide);
assert.equal(bay.field.material.blending, THREE.AdditiveBlending);
const membrane = bay.field.geometry.attributes.position;
assert.equal(membrane.count, 16);
for (let i = 0; i < membrane.count; i++) {
  const lip = i < 8 ? -0.085 : -bay.depth + 0.085;
  assert.ok(Math.abs(membrane.getZ(i) - lip) < 0.00001);
}
const center = bay.entrance.getWorldPosition(new THREE.Vector3());
const outward = new THREE.Vector3(0, 0, 1).transformDirection(bay.entrance.matrixWorld);
const outside = center.clone().addScaledVector(outward, 30);
const ray = new THREE.Raycaster(outside, outward.clone().negate());
first.mesh.material.side = THREE.DoubleSide;
const reverse = new THREE.Raycaster(center.clone().addScaledVector(outward, -120), outward);
for (const sightline of [ray, reverse]) {
  assert.equal(sightline.intersectObject(ship, true).length, 0, 'both mouths and the runway are clear');
}
assert.equal(bay.entrance.children[0].material.defines.THROUGH_DECK, 1);
const wall = new THREE.Raycaster(
  bay.entrance.localToWorld(new THREE.Vector3(0, 0, -bay.depth / 2)),
  new THREE.Vector3(0, -1, 0).transformDirection(bay.entrance.matrixWorld)
);
assert.ok(wall.intersectObject(bay.entrance, true).length, 'continuous floor between the openings');
const deck = bay.entrance.children[0].geometry;
assert.equal(deck.attributes.uv.count, deck.attributes.position.count);
assert.ok(deck.attributes.uv.array.every(value => value >= 0 && value <= 1));
deck.computeBoundingBox();
assert.ok(deck.boundingBox.min.z < -3, 'room for the side pads and approach');
assert.ok(bay.entrance.children[0].material.userData.bayPortal);
const copy = await fitCapitalBay(other.model);
assert.equal(copy.entrance.children[0].geometry, deck);
assert.equal(first.mesh.geometry, other.mesh.geometry);
bay.remove();
assert.equal(first.mesh.geometry, geometry);
assert.equal(bay.entrance.parent, null);
assert.notEqual(other.mesh.geometry, geometry);
copy.remove();
// A large flat bridge would win a search based on opening size alone.
const wedge = hull({}, new THREE.BoxGeometry(28, 54, 2), false);
const tower = new THREE.Mesh(new THREE.BoxGeometry(14, 24, 12), new THREE.MeshBasicMaterial());
tower.position.z = 7;
wedge.mesh.parent.add(tower);
wedge.model.box.setFromObject(wedge.mesh.parent);
const flank = await fitCapitalBay(wedge.model);
assert.ok(flank?.depth);
assert.equal(flank.entrance.position.x, 25);
assert.equal(flank.depth * flank.span, 28);
assert.ok(Math.abs(flank.entrance.position.z) < 1, 'entrance stays below bridge');
assert.equal(tower.geometry.attributes.position.count, 24);
const narrow = hull({}, new THREE.BoxGeometry(2.4, 54, 6), false);
const single = await fitCapitalBay(narrow.model);
assert.ok(single && !single.depth, 'retain a single entrance when the passage cannot fit');
assert.equal(single.field.geometry.attributes.position.count, 8);
assert.equal(single.field.material, bay.field.material);
const thin = hull({}, new THREE.BoxGeometry(32, 54, 0.05), false);
assert.equal(await fitCapitalBay(thin.model), null);
const blast = new THREE.Group();
other.model.meshByName.set('HP_M-L_BLAST', blast);
intact(other.model);
assert.equal(blast.visible, false);

const capital = { model: other.model, sizeClass: 'CAPITAL', isMobile: true };
const station = { ...capital, isStation: true };
const fighter = { ...capital, sizeClass: 'FIGHTER', type: { str: () => 'Fighter' } };
const bays = new CapitalBays({ world: { units: [capital, station, fighter], time: 1 } });
bays.update();
assert.equal(bay.field.material.uniforms.time.value, 1);
bays.game.world.time = 1.05;
bays.update();
assert.equal(bay.field.material.uniforms.time.value, 1.05, 'shimmer updates between placement scans');
assert.deepEqual([...bays.fitted.keys()], [capital]);
bays.update(false);
assert.equal(bays.fitted.size, 0, 'a mode without landing in ships keeps the hulls closed');
await new Promise(resolve => setImmediate(resolve));
assert.equal(other.mesh.geometry, geometry);
bays.game.world.time = 2;
bays.update(true);
assert.equal(bays.fitted.size, 1);
bays.dispose();
await new Promise(resolve => setImmediate(resolve));
assert.equal(other.mesh.geometry, geometry);
console.log('Capital bay hull cut, deck depth, moving ships, shared models, exclusion and cleanup passed');
