// In WebGL what is alike on the ground is drawn at once for all tiles (groundjoined.js): all that stands in view, or that water
// mirrors there, is drawn once, where it stands and as it was, also as the eye moves and turns and things come and go.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CellsInView, Joined } from '../public/js/game/groundjoined.js';

// (the same numbers in every run)
let seed = 1;
Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

const TILE = 1600,
  WATER = 20,
  between = (low, high) => low + Math.random() * (high - low),
  pick = list => list[Math.floor(Math.random() * list.length)],
  corners = [1, 2, 3].map(size => new THREE.BoxGeometry(size * 40, size * 40, size * 90)),
  materials = [new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial()];

let made = 0;
// a tile's mesh of one part, as groundprops.js makes them: with the corners of the part and lists of its own
function meshIn(column, row) {
  const from = pick(corners),
    geometry = new THREE.BufferGeometry(),
    count = Math.ceil(between(0, 6));
  for (const [name, attribute] of Object.entries(from.attributes)) geometry.setAttribute(name, attribute);
  geometry.setIndex(from.index);
  geometry.userData.from = from;
  geometry.setAttribute('instanceTint', new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4));
  const mesh = new THREE.InstancedMesh(geometry, pick(materials), count);
  for (let i = 0; i < count; i++) {
    mesh.setMatrixAt(i, new THREE.Matrix4().setPosition((column + Math.random()) * TILE, (row + Math.random()) * TILE, between(0, 300)));
    geometry.attributes.instanceTint.setX(i, ++made); // (its own number)
  }
  mesh.computeBoundingSphere();
  return mesh;
}

const cells = [];
for (let column = -6; column < 6; column++)
  for (let row = -6; row < 6; row++) {
    const meshes = Array.from({ length: 6 }, () => meshIn(column, row)),
      ball = new THREE.Sphere().makeEmpty();
    for (const mesh of meshes) ball.union(mesh.boundingSphere);
    cells.push({ meshes, ball });
  }

const joined = new Joined(),
  inView = new CellsInView(),
  camera = new THREE.PerspectiveCamera(60, 3440 / 1440, 1, 60000),
  shownIn = cell => cell.meshes.filter(mesh => mesh.visible);
camera.up.set(0, 0, 1);

// what is drawn: by the number of a thing its place and its corners and material
function drawn() {
  const all = new Map();
  for (const draw of joined.root.children) {
    if (!draw.visible) continue;
    const tint = draw.geometry.attributes.instanceTint;
    for (let i = 0; i < draw.count; i++) {
      assert.ok(!all.has(tint.getX(i)), 'nothing is drawn twice');
      all.set(tint.getX(i), {
        place: [...draw.instanceMatrix.array.slice(i * 16, i * 16 + 16)],
        position: draw.geometry.attributes.position,
        material: draw.material
      });
    }
  }
  return all;
}

let heading = 0,
  gathered = 0,
  asked = 0,
  steps = 0;
const at = new THREE.Vector3(-2000, 500, 300),
  frustum = new THREE.Frustum();
for (let round = 0; round < 300; round++) {
  steps++;
  heading += 0.02;
  if (round % 60 === 59) at.set(between(-8000, 8000), between(-8000, 8000), between(30, 900));
  at.x += Math.cos(heading) * 12;
  camera.position.copy(at);
  camera.lookAt(at.x + Math.cos(heading), at.y + Math.sin(heading), at.z - 0.2);
  camera.updateMatrixWorld();
  // now and then other models of some are shown
  let isOther = round === 0;
  if (round % 25 === 0)
    for (const cell of cells)
      for (const mesh of cell.meshes) {
        mesh.visible = Math.random() < 0.7;
        isOther = true;
      }
  if (inView.changes(cells, camera, WATER) || isOther) {
    gathered++;
    joined.gather([...inView.taken].flatMap(shownIn));
  }
  frustum.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const all = drawn();
  for (const cell of cells)
    for (const mesh of cell.meshes) {
      const { center, radius } = mesh.boundingSphere,
        mirrored = new THREE.Sphere(new THREE.Vector3(center.x, center.y, 2 * WATER - center.z), radius);
      if (!mesh.visible) {
        for (let i = 0; i < mesh.count; i++)
          assert.ok(!all.has(mesh.geometry.attributes.instanceTint.getX(i)), 'what is not shown is not drawn');
        continue;
      }
      if (!frustum.intersectsSphere(mesh.boundingSphere) && !frustum.intersectsSphere(mirrored)) continue;
      for (let i = 0; i < mesh.count; i++) {
        const thing = all.get(mesh.geometry.attributes.instanceTint.getX(i));
        asked++;
        assert.ok(thing, 'all that is in view is drawn');
        assert.deepEqual(thing.place, [...mesh.instanceMatrix.array.slice(i * 16, i * 16 + 16)], 'where it stands');
        assert.ok(thing.position === mesh.geometry.attributes.position && thing.material === mesh.material, 'as it was');
      }
    }
  assert.ok(joined.root.children.length <= corners.length * materials.length, 'in one draw for each part and material');
}
assert.ok(asked > 10000, `${asked} things asked for`);
assert.ok(gathered < steps * 0.4, `not gathered again at every step (${gathered} of ${steps})`);

// ---- the same things again send nothing ----
{
  const meshes = cells.slice(0, 3).flatMap(cell => cell.meshes);
  joined.gather(meshes);
  const sent = joined.root.children.map(draw => draw.instanceMatrix.version);
  joined.gather(meshes);
  assert.deepEqual(
    joined.root.children.map(draw => draw.instanceMatrix.version),
    sent
  );
  joined.gather([]);
  assert.ok(
    joined.root.children.every(draw => !draw.visible),
    'and none is drawn when there is none'
  );
}
joined.dispose();
console.log('ground joined ok');
