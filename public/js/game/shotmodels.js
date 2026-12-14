import * as THREE from 'three';
import { buildModel } from '../model.js';
import { loadALO } from '../alo.js';
import { AnimState, animName, loadALA } from '../ala.js';
import { loadParticles } from '../particles.js';
import { basisOf } from '../particlesim.js';

// The model faces along its local negative Y axis. Meshes and attached particles use the same flight axes.
const flight = new THREE.Matrix4();
function flightRotation(dx, dy, dz) {
  if (!dx && !dy && !dz) return flight.identity();
  let upX = -dz * dx,
    upY = -dz * dy,
    upZ = 1 - dz * dz;
  const length = Math.hypot(upX, upY, upZ);
  if (length < 1e-4) {
    upX = 1;
    upY = upZ = 0;
  } else {
    upX /= length;
    upY /= length;
    upZ /= length;
  }
  return flight.set(
    dz * upY - dy * upZ, -dx, upX, 0,
    dx * upZ - dz * upX, -dy, upY, 0,
    dy * upX - dx * upY, -dz, upZ, 0,
    0, 0, 0, 1
  );
}

const sampleSize = 7; // position and unit quaternion
const attachmentPosition = new THREE.Vector3();
const nextPosition = new THREE.Vector3();
const attachmentRotation = new THREE.Quaternion();
const nextRotation = new THREE.Quaternion();
const attachmentAngles = new THREE.Euler();

// Keep a single set of samples per model, shared by every projectile. A particle file can appear on
// several independently animated bones, so each attachment has its own track even when names repeat.
function sampleAttachment(proxy, bone, frame) {
  const offset = frame * sampleSize;
  attachmentPosition.setFromMatrixPosition(bone.matrixWorld).toArray(proxy.track, offset);
  flight.extractRotation(bone.matrixWorld);
  attachmentRotation.setFromRotationMatrix(flight).normalize().toArray(proxy.track, offset + 3);
}

// A timed bomb plays its idle animation once over its fuse. Other shots loop at the file rate.
function animationFrame(look, shot) {
  const age = Math.max(0, shot.age || 0);
  const count = look.frames.length;
  if (shot.fuse > 0) return Math.min(count - 1, (age / shot.fuse) * count);
  return (age * look.fps) % count;
}

export function shotEffectFrame(frame, shot, proxy, look) {
  const inverseSpeed = 1 / (Math.hypot(shot.vx, shot.vy, shot.vz) || 1);
  const rotation = flightRotation(shot.vx * inverseSpeed, shot.vy * inverseSpeed, shot.vz * inverseSpeed);
  const track = proxy.track;
  if (track) {
    const time = animationFrame(look, shot);
    const start = Math.floor(time) * sampleSize;
    const end = (start + sampleSize) % track.length;
    const fraction = time - Math.floor(time);
    attachmentPosition.fromArray(track, start).lerp(nextPosition.fromArray(track, end), fraction);
    attachmentRotation.fromArray(track, start + 3).slerp(nextRotation.fromArray(track, end + 3), fraction);
    nextRotation.setFromRotationMatrix(rotation).multiply(attachmentRotation);
    // The particle frame applies roll, negative pitch, then heading.
    attachmentAngles.setFromQuaternion(nextRotation, 'ZXY');
    frame.rot = attachmentAngles.z;
    frame.pitch = -attachmentAngles.x;
    frame.roll = attachmentAngles.y;
  } else {
    attachmentPosition.set(proxy.x, proxy.y, proxy.z);
    frame.rot = Math.atan2(shot.vy, shot.vx) + Math.PI / 2;
    frame.pitch = Math.asin(Math.max(-1, Math.min(1, shot.vz * inverseSpeed)));
    frame.roll = 0;
  }
  attachmentPosition.multiplyScalar(shot.def._shotModel.scale).applyMatrix4(rotation);
  frame.x = shot.x + attachmentPosition.x;
  frame.y = shot.y + attachmentPosition.y;
  frame.z = shot.z + attachmentPosition.z;
  frame.scale = 1;
  frame.vx = shot.vx;
  frame.vy = shot.vy;
  frame.vz = shot.vz;
  return !shot.hidden;
}

export class ShotModels {
  constructor(scene) {
    this.scene = scene;
    this.byFile = new Map();
    this.pools = [];
  }

  lookOf(P) {
    let look = P._shotModel;
    if (look === undefined) {
      const file = P.num('Projectile_Custom_Render', 0) > 0 ? '' : P.str('Space_Model_Name');
      look = P._shotModel = file ? { file: file.toUpperCase(), scale: P.num('Scale_Factor', 1) } : null;
    }
    if (!look) return null;
    const f = look.file;
    if (!this.byFile.has(f)) {
      this.byFile.set(f, null);
      this.load(f);
    }
    return this.byFile.get(f);
  }

  async load(file) {
    const data = await loadALO(file).catch(() => null);
    let parts = [],
      frames = null,
      fps = 0;
    const proxies = [];
    if (data && data.isParticle) proxies.push({ name: file, x: 0, y: 0, z: 0, basis: null });
    else if (data) {
      const inst = buildModel(data);
      inst.root.updateMatrixWorld(true);
      inst.syncSkins();
      const attachments = inst.proxies.filter(proxy => !proxy.hidden);
      for (const proxy of attachments) {
        const elements = proxy.bone.matrixWorld.elements;
        proxies.push({ name: proxy.name, x: elements[12], y: elements[13], z: elements[14], basis: basisOf(elements) });
      }
      // A shot model plays its idle animation while it flies, as in the original game: a laser bolt whose bones
      // stretch it out (a skinned bolt) is short only at the muzzle. Each frame of the loop is laid out once.
      const idle = await Promise.resolve(loadALA(animName(file, 'IDLE', 0))).catch(() => null);
      if (idle && idle.frames > 1) {
        const state = new AnimState(inst, idle, { loop: true });
        frames = [];
        fps = idle.fps;
        const count = idle.frames - 1;
        for (const proxy of proxies) {
          proxy.track = new Float32Array(count * sampleSize);
          proxy.basis = null; // The frame already includes the animated bone rotation.
        }
        for (let frame = 0; frame < count; frame++) {
          state.time = frame / fps;
          state.pose();
          for (let i = 0; i < proxies.length; i++) sampleAttachment(proxies[i], attachments[i].bone, frame);
          frames.push(this.layOut(inst));
        }
        parts = frames[0];
      } else parts = this.layOut(inst);
    }
    const files = await Promise.all(proxies.map(px => Promise.resolve(loadParticles(px.name)).catch(() => null)));
    const live = proxies.filter((px, i) => files[i]);
    this.byFile.set(file, parts.length || live.length ? { parts, frames, fps, proxies: live } : null);
  }

  // The parts of a shot model to draw at this age of the shot (its idle animation's frame).
  partsAt(look, shot) {
    if (!look.frames) return look.parts;
    return look.frames[Math.floor(animationFrame(look, shot))];
  }

  // The model's visible meshes in its current pose, one instanced pool per material.
  layOut(inst) {
    const skinOf = new Map(inst.skins.map(skin => [skin.mesh, skin.mats]));
    const byMat = new Map();
    for (const group of inst.meshByName.values()) {
      if (!group.parent || !group.visible) continue;
      let shown = true;
      for (let bone = group.parent; bone && bone !== inst.root; bone = bone.parent) if (!bone.visible) shown = false;
      if (!shown) continue;
      for (const mesh of group.children) {
        if (!mesh.isMesh) continue;
        let list = byMat.get(mesh.material);
        if (!list) byMat.set(mesh.material, (list = []));
        list.push(mesh);
      }
    }
    const parts = [];
    for (const [mat, meshes] of byMat) parts.push(this.pool(mat, meshes, skinOf));
    return parts;
  }

  // skinOf: a skinned mesh's bone palette in the pose being laid out; its vertices are skinned here and then bound to
  // the first bone alone, which the shot's material keeps at rest
  pool(mat, meshes, skinOf = null) {
    const names = Object.keys(meshes[0].geometry.attributes).filter(k => meshes.every(m => m.geometry.attributes[k]));
    let nv = 0,
      ni = 0;
    for (const m of meshes) {
      nv += m.geometry.attributes.position.count;
      ni += m.geometry.index.count;
    }
    const out = {},
      index = new Uint32Array(ni),
      _v = new THREE.Vector3(),
      _n = new THREE.Matrix3();
    for (const k of names) out[k] = new Float32Array(nv * meshes[0].geometry.attributes[k].itemSize);
    let v0 = 0,
      i0 = 0;
    for (const m of meshes) {
      const g = m.geometry,
        n = g.attributes.position.count;
      _n.getNormalMatrix(m.matrixWorld);
      const palette = skinOf && g.attributes.skinIndex ? skinOf.get(m) : null;
      for (const k of names) {
        const src = g.attributes[k],
          size = src.itemSize,
          dst = out[k];
        for (let i = 0; i < n; i++) {
          if (k === 'position') {
            _v.fromBufferAttribute(src, i);
            if (palette) skinVertex(_v, palette, g.attributes.skinIndex, g.attributes.skinWeight, i, true);
            _v.applyMatrix4(m.matrixWorld);
            _v.toArray(dst, (v0 + i) * 3);
          } else if (k === 'normal' || k === 'tangent' || k === 'binormal') {
            _v.fromBufferAttribute(src, i);
            if (palette) skinVertex(_v, palette, g.attributes.skinIndex, g.attributes.skinWeight, i, false);
            _v.applyMatrix3(_n).normalize();
            _v.toArray(dst, (v0 + i) * 3);
          } else if (palette && k === 'skinIndex') dst.fill(0, (v0 + i) * size, (v0 + i + 1) * size);
          else if (palette && k === 'skinWeight') {
            dst.fill(0, (v0 + i) * size, (v0 + i + 1) * size);
            dst[(v0 + i) * size] = 1;
          } else for (let c = 0; c < size; c++) dst[(v0 + i) * size + c] = src.array[i * size + c];
        }
      }
      const idx = g.index.array;
      for (let i = 0; i < idx.length; i++) index[i0 + i] = idx[i] + v0;
      v0 += n;
      i0 += idx.length;
    }
    const geo = new THREE.BufferGeometry();
    for (const k of names) geo.setAttribute(k, new THREE.BufferAttribute(out[k], meshes[0].geometry.attributes[k].itemSize));
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    const p = { geo, mat, order: meshes[0].renderOrder, n: 0, cap: 0, im: null };
    this.size(p, 64);
    this.pools.push(p);
    return p;
  }

  size(p, cap) {
    const old = p.im;
    p.geo.setAttribute('instanceTint', new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4));
    const im = new THREE.InstancedMesh(p.geo, p.mat, cap);
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    im.frustumCulled = false;
    im.matrixAutoUpdate = false;
    im.renderOrder = p.order;
    im.count = 0;
    im.visible = false;
    if (old) {
      im.instanceMatrix.array.set(old.instanceMatrix.array);
      this.scene.remove(old);
      old.dispose();
    }
    this.scene.add(im);
    p.im = im;
    p.cap = cap;
  }

  begin() {
    for (const p of this.pools) p.n = 0;
  }

  add(parts, scale, x, y, z, dx, dy, dz) {
    const axes = flightRotation(dx, dy, dz).elements;
    for (const part of parts) {
      if (part.n === part.cap) this.size(part, part.cap * 2);
      const matrices = part.im.instanceMatrix.array;
      const offset = part.n++ * 16;
      for (let i = 0; i < 12; i++) matrices[offset + i] = axes[i] * scale;
      matrices[offset + 12] = x;
      matrices[offset + 13] = y;
      matrices[offset + 14] = z;
      matrices[offset + 15] = 1;
    }
  }

  end() {
    for (const p of this.pools) {
      const im = p.im;
      im.count = p.n;
      im.visible = p.n > 0;
      if (!p.n) continue;
      im.instanceMatrix.clearUpdateRanges();
      im.instanceMatrix.addUpdateRange(0, p.n * 16);
      im.instanceMatrix.needsUpdate = true;
    }
  }
}

// A vertex (point) or direction moved by its weighted bones (palette: 4x4 column-major matrices, one per bone).
function skinVertex(vector, palette, skinIndex, skinWeight, i, point) {
  const x = vector.x,
    y = vector.y,
    z = vector.z;
  let sx = 0,
    sy = 0,
    sz = 0;
  for (let k = 0; k < 4; k++) {
    const weight = skinWeight.getComponent(i, k);
    if (!weight) continue;
    const o = skinIndex.getComponent(i, k) * 16;
    sx += weight * (palette[o] * x + palette[o + 4] * y + palette[o + 8] * z + (point ? palette[o + 12] : 0));
    sy += weight * (palette[o + 1] * x + palette[o + 5] * y + palette[o + 9] * z + (point ? palette[o + 13] : 0));
    sz += weight * (palette[o + 2] * x + palette[o + 6] * y + palette[o + 10] * z + (point ? palette[o + 14] : 0));
  }
  vector.set(sx, sy, sz);
}
