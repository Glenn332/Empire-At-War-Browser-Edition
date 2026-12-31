// Engines on parts of a craft that move, such as wings that open: findNozzles in flighteffects.js hangs each place on the
// bone it belongs to, and the flames are drawn where that bone has it now.
import * as THREE from 'three';

const _point = new THREE.Vector3(),
  _matrix = new THREE.Matrix4();

// place: { x, y, z } in the unit's own frame, where the bone has it as it stands now. With `atRest` it is the place the bone
// has at rest, as the points of a hull that bends with its bones are.
export function hangOn(bone, place, unit, atRest = false) {
  const scale = unit.scale || 1,
    into = atRest ? bone.userData.restInv : unit.modelMatrix(bone, _matrix).invert();
  // (a bone that is flat, as hidden ones can be, holds nothing)
  if (!into || !into.elements.every(Number.isFinite) || !into.determinant()) return place;
  return { ...place, bone, own: new THREE.Vector3(place.y / scale, -place.x / scale, place.z / scale).applyMatrix4(into) };
}

// The nozzles as they are now, in the unit's own frame.
export function nozzlesNow(nozzles, unit) {
  const root = unit.model?.root,
    scale = unit.scale || 1;
  return nozzles.map(nozzle => {
    if (!nozzle.bone) return nozzle;
    _point.copy(nozzle.own);
    for (let bone = nozzle.bone; bone && bone !== root; bone = bone.parent)
      _point.multiply(bone.scale).applyQuaternion(bone.quaternion).add(bone.position);
    return { ...nozzle, x: -_point.y * scale, y: _point.x * scale, z: _point.z * scale };
  });
}
