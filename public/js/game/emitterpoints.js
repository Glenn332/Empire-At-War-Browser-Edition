import * as THREE from '../../vendor/three/build/three.module.js';

const MOST = 40;
const _toModel = new THREE.Matrix4(),
  _mesh = new THREE.Matrix4(),
  _bone = new THREE.Matrix4();

// The mesh an effect on `bone` streams from (an engine's nozzles, say): the one on its bone, or on that bone's parent.
function emitterMesh(model, bone) {
  for (const holder of [bone, bone.parent]) {
    if (!holder) continue;
    for (const group of model.meshByName.values()) {
      if ((group.userData.bone || group.parent) !== holder) continue;
      const mesh = group.children.find(child => child.isMesh);
      if (mesh) return { group, mesh };
    }
  }
  return null;
}

// Where on that mesh the particles start, from the bone on, `scale` times as large; null without a mesh.
export function emitterPoints(model, bone, scale) {
  const source = emitterMesh(model, bone);
  if (!source) return null;
  const { group, mesh } = source;
  model.root.updateWorldMatrix(true, true);
  _toModel.copy(model.root.matrixWorld).invert();
  const place = (group.userData.bone ? group.matrix : _mesh.multiplyMatrices(_toModel, mesh.matrixWorld)).elements,
    from = _bone.multiplyMatrices(_toModel, bone.matrixWorld).elements,
    { position } = mesh.geometry.attributes,
    seen = new Set(),
    points = [];
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      y = position.getY(i),
      z = position.getZ(i),
      point = [0, 1, 2].map(axis => place[axis] * x + place[4 + axis] * y + place[8 + axis] * z + place[12 + axis] - from[12 + axis]),
      key = point.map(Math.round).join();
    if (seen.has(key)) continue;
    seen.add(key);
    points.push(point.map(value => value * scale));
  }
  const step = Math.max(1, Math.ceil(points.length / MOST));
  return points.filter((_, i) => i % step === 0);
}
