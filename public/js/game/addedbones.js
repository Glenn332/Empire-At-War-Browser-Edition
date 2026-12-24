// Places a mod's type adds to its model (madetypes.js): points with a direction that hardpoints find by name like any
// bone of the model. X runs along yaw and pitch, as in the bones shots come from.
import * as THREE from '../../vendor/three/build/three.module.js';
import { addedBones } from './madetypes.js';

const DEGREES = Math.PI / 180;

export function placeAddedBones(model, type) {
  const bones = addedBones(type);
  if (!bones) return;
  for (const bone of bones) {
    const place = new THREE.Object3D();
    place.name = bone.name;
    place.position.fromArray(bone.at);
    place.quaternion.setFromEuler(new THREE.Euler(0, -bone.pitch * DEGREES, bone.yaw * DEGREES, 'ZYX'));
    model.root.add(place);
    model.boneByName.set(bone.name, place);
  }
  model.root.updateMatrixWorld(true);
}
