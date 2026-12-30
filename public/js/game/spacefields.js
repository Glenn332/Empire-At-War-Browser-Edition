// The rules a mode sets for the fields of space maps (nebulae, ion storms, asteroids) with <Space_Fields>. main.js reads
// them while it places a map, and the battle keeps to them in sim.js updateFields. The host decides about its fields, so
// every player of a multiplayer battle has those of the host. No mode shipped with the game has them.
import * as THREE from '../../vendor/three/build/three.module.js';
import { colorOf, isNo, isYes, numberIn } from './effectrows.js';

const KINDS = ['Nebula', 'Ion_Storm'];
// What a <Solid_Cloud> can say in a number: what it is when left out, and from where to where it goes.
const NUMBERS = { Density: [1, 0, 3], Size: [1, 0.3, 3], Brightness: [1, 0, 4] };

function readCloud(node, kind) {
  const amount = name => numberIn(node.attrs[name], ...NUMBERS[name]);
  return {
    color: colorOf(node.attrs.Color),
    density: amount('Density'),
    size: amount('Size'),
    brightness: amount('Brightness'),
    lightning: node.attrs.Lightning ? isYes(node.attrs.Lightning) : kind === 'Ion_Storm'
  };
}

// How the rocks of asteroid fields are drawn (fieldrocks.js): how many small stones, and whether the large ones never leap.
const MOST_STONES = 3;
function readRocks(node) {
  if (!node) return null;
  return { small: numberIn(node.attrs.Small, 1, 0, MOST_STONES), isSteady: !isNo(node.attrs.Steady) };
}

// { height, clouds, rocks }: whether fields have a height, by kind how its solid cloud looks (fieldclouds.js), or null, and
// what <Rocks> says, or null.
export function readSpaceFields(node, warn = text => console.warn(text)) {
  if (!node) return null;
  const clouds = {};
  for (const row of node.all('Solid_Cloud')) {
    const given = (row.attrs.Kind || '').trim(),
      kind = KINDS.find(name => name.toUpperCase() === given.toUpperCase());
    if (kind) clouds[kind] = readCloud(row, kind);
    else warn(`Solid_Cloud: there is no kind ${given || 'without a name'}`);
  }
  return {
    height: isYes(node.attrs.Height),
    clouds: Object.keys(clouds).length ? clouds : null,
    rocks: readRocks(node.child('Rocks'))
  };
}

// Gives a field the height it is drawn with: `z` is its middle and `h` half its height. It is measured along the axes of its
// own model, because maps tilt some fields. A field that is only an effect has a hidden ball in its model that tells its
// size. One without any model keeps the height it has.
export function measureField(field, { obj }) {
  const back = new THREE.Matrix4(),
    toField = new THREE.Matrix4(),
    box = new THREE.Box3(),
    part = new THREE.Box3();
  obj.updateWorldMatrix(true, true);
  back.copy(obj.matrixWorld).invert();
  const isShown = mesh => {
    for (let node = mesh; node && node !== obj; node = node.parent) if (!node.visible) return false;
    return true;
  };
  const measure = hiddenToo =>
    obj.traverse(mesh => {
      if (!mesh.isMesh || !mesh.geometry.attributes.position || !(hiddenToo || isShown(mesh))) return;
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      box.union(part.copy(mesh.geometry.boundingBox).applyMatrix4(toField.multiplyMatrices(back, mesh.matrixWorld)));
    });
  measure(false);
  if (box.isEmpty()) measure(true);
  if (!(box.max.z > box.min.z)) return;
  field.h = ((box.max.z - box.min.z) / 2) * obj.scale.z;
  field.z = box.getCenter(new THREE.Vector3()).applyMatrix4(obj.matrixWorld).z;
}
