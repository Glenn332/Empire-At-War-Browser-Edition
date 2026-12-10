import * as THREE from 'three';
import { buildModel } from '../model.js';
import { loadALO } from '../alo.js';
import { AnimState, animName, loadALA } from '../ala.js';
import { loadParticles } from '../particles.js';
import { basisOf } from '../particlesim.js';

// Seen from the cockpit it is fired from, a bolt's glow is drawn once the bolt is this many times the glow's half
// width from the view. Nearer, it would fill the middle of it.
const GLOW_CLEAR = 16;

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
      look = P._shotModel = file ? { file: file.toUpperCase(), scale: P.num('Scale_Factor', 1), ready: undefined, owner: null } : null;
    }
    if (!look) return null;
    if (look.owner === this && look.ready !== undefined) return look.ready;
    const f = look.file;
    if (!this.byFile.has(f)) {
      this.byFile.set(f, null);
      this.load(f);
      return null;
    }
    const got = this.byFile.get(f);
    if (got !== null) {
      look.owner = this;
      look.ready = got;
    }
    return got;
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
      for (const px of inst.proxies) {
        if (px.hidden) continue;
        const e = px.bone.matrixWorld.elements;
        proxies.push({ name: px.name, x: e[12], y: e[13], z: e[14], basis: basisOf(e) });
      }
      // A shot model plays its idle animation while it flies, as in the original game: a laser bolt whose bones
      // stretch it out (a skinned bolt) is short only at the muzzle. Each frame of the loop is laid out once.
      const idle = await Promise.resolve(loadALA(animName(file, 'IDLE', 0))).catch(() => null);
      if (idle && idle.frames > 1) {
        const state = new AnimState(inst, idle, { loop: true });
        frames = [];
        fps = idle.fps;
        for (let frame = 0, count = Math.max(1, idle.frames - 1); frame < count; frame++) {
          state.time = frame / fps;
          state.pose();
          frames.push(this.layOut(inst));
        }
        parts = frames[0];
      } else parts = this.layOut(inst);
    }
    const files = await Promise.all(proxies.map(px => Promise.resolve(loadParticles(px.name)).catch(() => null)));
    const live = proxies.filter((px, i) => files[i]);
    // (reach: how far its parts reach from the shot's place, at a scale of 1, in any frame)
    const reach = Math.max(0, ...(frames ? frames.flat() : parts).map(p => p.reach));
    // (core: its parts without the glow, as far ship bolts are drawn: render.js; of one that stretches out, at its longest)
    const longest = frames ? frames.reduce((a, f) => (Math.max(0, ...f.map(p => p.reach)) > Math.max(0, ...a.map(p => p.reach)) ? f : a)) : parts;
    this.byFile.set(file, parts.length || live.length ? { parts, frames, fps, core: longest.filter(p => !p.glow), proxies: live, reach } : null);
  }

  // The parts of a shot model to draw at this age of the shot (its idle animation's frame).
  partsAt(look, age) {
    if (!look.frames) return look.parts;
    return look.frames[Math.floor(Math.max(0, age) * look.fps) % look.frames.length];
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
    // (the parts round a bolt's bright centre, its narrowest, are its glow)
    const core = Math.min(...parts.map(p => p.half));
    for (const p of parts) p.glow = p.half > core * 1.5;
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
    // how far it reaches to the side of the shot's path
    let half = 0;
    for (let i = 0; i < nv; i++) half = Math.max(half, Math.hypot(out.position[i * 3], out.position[i * 3 + 2]));
    geo.computeBoundingSphere();
    const bs = geo.boundingSphere,
      p = { geo, mat, order: meshes[0].renderOrder, n: 0, cap: 0, im: null, half, glow: false, reach: bs.center.length() + bs.radius };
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

  // `view` is how far the shot is from the cockpit it was fired from, when seen from there.
  add(parts, scale, x, y, z, dx, dy, dz, view = Infinity) {
    let ux = -dz * dx,
      uy = -dz * dy,
      uz = 1 - dz * dz;
    const ul = Math.sqrt(ux * ux + uy * uy + uz * uz);
    if (ul < 1e-4) {
      ux = 1;
      uy = 0;
      uz = 0;
    } else {
      ux /= ul;
      uy /= ul;
      uz /= ul;
    }
    const a0 = -(dy * uz - dz * uy) * scale,
      a1 = -(dz * ux - dx * uz) * scale,
      a2 = -(dx * uy - dy * ux) * scale;
    const b0 = -dx * scale,
      b1 = -dy * scale,
      b2 = -dz * scale;
    const c0 = ux * scale,
      c1 = uy * scale,
      c2 = uz * scale;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (p.glow && view < p.half * scale * GLOW_CLEAR) continue;
      if (p.n === p.cap) this.size(p, p.cap * 2);
      const o = p.im.instanceMatrix.array,
        k = p.n++ * 16;
      o[k] = a0;
      o[k + 1] = a1;
      o[k + 2] = a2;
      o[k + 3] = 0;
      o[k + 4] = b0;
      o[k + 5] = b1;
      o[k + 6] = b2;
      o[k + 7] = 0;
      o[k + 8] = c0;
      o[k + 9] = c1;
      o[k + 10] = c2;
      o[k + 11] = 0;
      o[k + 12] = x;
      o[k + 13] = y;
      o[k + 14] = z;
      o[k + 15] = 1;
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
