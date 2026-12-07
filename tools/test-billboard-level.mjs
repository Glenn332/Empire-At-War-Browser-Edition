// Billboards (model.js updateBillboards) under a camera that rolls, as a starfighter's does: kept level (`level`), a quad
// that faces the camera keeps its turn in the world however the camera rolls; turned with the screen (as the RTS has
// it), it turns with the roll. Remake's black hole has two such quads (its Outline and BH bones).
import assert from 'node:assert/strict';
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const THREE = await import('../public/vendor/three/build/three.module.js');
const { updateBillboards } = await import('../public/js/model.js');

const root = new THREE.Group(),
  holder = new THREE.Object3D(),
  bone = new THREE.Object3D();
root.add(holder);
holder.add(bone);
root.position.set(0, 73000, -12500);
root.updateMatrixWorld(true);
const inst = { billboards: [{ bone, mode: 2 }], poseVersion: 0 };
const at = new THREE.Vector3(0, 73000, -12500);

// The quad's turn in the world, seen from a camera at `from` looking at the black hole, rolled `roll` radians.
function turnAt(from, roll, level) {
  const cam = new THREE.PerspectiveCamera();
  cam.position.copy(from);
  cam.up.set(0, 0, 1);
  cam.lookAt(at);
  cam.rotateZ(roll);
  cam.updateMatrixWorld(true);
  updateBillboards(inst, cam, level);
  root.updateMatrixWorld(true);
  return bone.getWorldQuaternion(new THREE.Quaternion());
}
for (const from of [new THREE.Vector3(-50000, 30000, 8000), new THREE.Vector3(20000, 10000, -30000)]) {
  const still = turnAt(from, 0, true);
  for (const roll of [0.4, 1.6, 2.6]) {
    assert(turnAt(from, roll, true).angleTo(still) < 1e-6, 'kept level, the quad does not turn as the camera rolls');
    assert(Math.abs(turnAt(from, roll, false).angleTo(turnAt(from, 0, false)) - roll) < 1e-6, 'with the screen, it turns as far as the camera rolls');
  }
  // and it still faces the camera
  const facing = new THREE.Vector3(0, 0, 1).applyQuaternion(turnAt(from, 1, true)),
    toward = from.clone().sub(at).normalize();
  assert(facing.dot(toward) > 0.999, 'and it still faces the camera');
}
console.log('billboard level: ok');
