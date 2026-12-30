// The rules a mode sets for the fields of space maps (nebulae, ion storms, asteroids) with <Space_Fields>. main.js reads
// them while it places a map, and the battle keeps to them in sim.js updateFields. The host decides about its fields, so
// every player of a multiplayer battle has those of the host. No mode shipped with the game has them.
import * as THREE from '../../vendor/three/build/three.module.js';
import { isYes } from './effectrows.js';

export function readSpaceFields(node) {
  return node && { height: isYes(node.attrs.Height) };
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
