import * as THREE from 'three';
import { cameraEase } from './tacticalsuperweaponcamera.js';

const integer = (low, high) => low + Math.floor(Math.random() * (high - low + 1));
const side = () => Math.random() < 0.5 ? 1 : -1;
const curve = value => value * (0.5 + value * (1.5 - value));

function landPath(unit, frames, eyeStart, eyeEnd, aimStart, aimEnd, { infantry = false, fixedAim = false } = {}) {
  const holder = unit.holder;
  holder.updateWorldMatrix(true, false);
  // The shot extents already include Scale_Factor.
  const pose = new THREE.Matrix4().extractRotation(holder.matrixWorld).copyPosition(holder.matrixWorld);
  const fixed = point => new THREE.Vector3(...point).applyMatrix4(pose);
  const from = fixed(eyeStart), to = fixed(eyeEnd);
  const first = fixedAim ? fixed(aimStart) : new THREE.Vector3(...aimStart);
  const last = fixedAim ? fixed(aimEnd) : new THREE.Vector3(...aimEnd);
  const adjust = unit.type.num('Ranged_Target_Z_Adjust', 0);
  const duration = frames / 30;
  return {
    unit, duration, screenShake: infantry,
    camera(time, output) {
      output.lerpVectors(from, to, curve(cameraEase(time / duration, infantry ? 0.25 : 0, 0.25)));
    },
    look(time, output) {
      const weight = cameraEase(time / duration, 0.25, fixedAim ? 0 : 0.25);
      output.lerpVectors(first, last, fixedAim ? curve(weight) : weight);
      if (!fixedAim) {
        holder.updateWorldMatrix(true, false);
        pose.extractRotation(holder.matrixWorld).copyPosition(holder.matrixWorld);
        output.applyMatrix4(pose);
        output.z += adjust;
      }
    }
  };
}

export function infantryShot(unit, [x, y, z]) {
  const frames = integer(120, 150);
  const height = z * integer(30, 40) / 20;
  const lateral = side() * x;
  return landPath(unit, frames, [2 * lateral, 2 * y, 2 * height], [lateral, 2 * y, height],
    [0, 0, 0.25 * height], [0, -2 * y, 0.1 * height], { infantry: true });
}

export function vehicleShot(unit, [x, y, z]) {
  const frames = 2 * integer(60, 90);
  const lateral = side() * x;
  const height = Math.max(50, Math.min(125, 5 * z));
  switch (integer(0, 2)) {
    case 0:
      return landPath(unit, frames, [3 * lateral, 2 * y, height], [2 * lateral, 0, z], [0, 0, 0], [0, -3 * y, 0]);
    case 1:
      return landPath(unit, frames, [3 * lateral, -3 * y, height], [2 * lateral, -y, z], [0, -y, 0], [0, 0, 0]);
    default:
      return landPath(unit, frames, [2 * lateral, -3 * y, 7], [2 * lateral, -2 * y, 7],
        [0, 0, 30], [0, 0, 20], { fixedAim: true });
  }
}

export function flyingShot(unit, [x, y, z]) {
  const eye = [side() * x, -y, z];
  return landPath(unit, integer(60, 90), eye, eye, [0, 0, 0], [0, 0, 0]);
}
