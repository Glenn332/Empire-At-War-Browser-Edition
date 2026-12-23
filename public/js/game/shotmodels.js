import * as THREE from 'three';
import { loadModel } from '../model.js';
import { loadALO } from '../alo.js';
import { AnimState, animName, loadALA } from '../ala.js';
import { loadParticles } from '../particles.js';
import { basisOf } from '../particlesim.js';
import { db, particleFile } from '../gamedata.js';
import { loadTexture } from '../dds.js';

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

// Ordinary shots start at a random idle frame. Timed bombs always start at the beginning.
export function startShotIdle(shot, type, look) {
  if (!look.frames || shot.fuse > 0) return;
  shot.idleStart = Math.floor(Math.random() * look.frames.length);
  shot.idleRate = type.num('Idle_Anim_00_Rate_Mod', 1);
  shot.loopIdle = type.bool('Loop_Idle_Anim_00');
}

function animationFrame(look, shot) {
  const age = Math.max(0, shot.age || 0);
  const count = look.frames.length;
  if (shot.fuse > 0) return Math.min(count - 1, (age / shot.fuse) * count);
  const frame = Math.max(0, (shot.idleStart ?? 0) + age * look.fps * (shot.idleRate ?? 1));
  return shot.loopIdle === false ? Math.min(count - 1, frame) : frame % count;
}

export function shotEffectFrame(frame, shot, proxy, look, scale = shot.def._shotModel.scale) {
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
    frame.rot = shot.vx || shot.vy || shot.vz ? Math.atan2(shot.vy, shot.vx) + Math.PI / 2 : 0;
    frame.pitch = Math.asin(Math.max(-1, Math.min(1, shot.vz * inverseSpeed)));
    frame.roll = 0;
  }
  attachmentPosition.multiplyScalar(scale).applyMatrix4(rotation);
  frame.x = shot.x + attachmentPosition.x;
  frame.y = shot.y + attachmentPosition.y;
  frame.z = shot.z + attachmentPosition.z;
  frame.scale = 1;
  frame.vx = shot.vx;
  frame.vy = shot.vy;
  frame.vz = shot.vz;
  return !shot.hidden;
}

// Seen from the cockpit it is fired from, a bolt's glow is drawn once the bolt is this many times the glow's half
// width from the view. Nearer, it would fill the middle of it.
const GLOW_CLEAR = 16;

export class ShotModels {
  constructor(scene) {
    this.scene = scene;
    this.byFile = new Map();
    this.pending = new Map();
    this.prepared = new WeakSet();
    this.pools = [];
  }

  // Prepare the same geometry and attachments used by the first visible frame of a salvo.
  prepare(file) {
    const key = file.toUpperCase();
    if (this.pending.has(key)) return this.pending.get(key);
    if (this.byFile.has(key)) return Promise.resolve(this.byFile.get(key));
    this.byFile.set(key, null);
    const ready = this.load(key)
      .then(() => this.byFile.get(key))
      .catch(error => {
        console.warn('Projectile model', key, error);
        return null;
      })
      .finally(() => this.pending.delete(key));
    this.pending.set(key, ready);
    return ready;
  }

  async prepareSpace(types) {
    const files = new Set();
    const effects = new Set();
    const collect = type => {
      if (!type || this.prepared.has(type) || type.tag?.toLowerCase() !== 'projectile') return;
      this.prepared.add(type);
      if (!type.num('Projectile_Custom_Render', 0)) {
        const file = type.str('Space_Model_Name');
        if (file) files.add(file.toUpperCase());
      }
      for (const tag of [
        'Death_Explosions',
        'Projectile_Object_Creation_Particle',
        'Projectile_Object_Detonation_Particle',
        'Projectile_Object_Armor_Reduced_Detonation_Particle',
        'Projectile_Absorbed_By_Shields_Particle',
        'Projectile_Lifetime_Detonation_Particle'
      ]) {
        for (const name of type.list(tag)) {
          const effect = particleFile(name);
          if (effect) effects.add(effect);
        }
      }
    };
    for (const type of types) {
      if (this.prepared.has(type)) continue;
      collect(type);
      this.prepared.add(type);
      for (const block of type.sub('Abilities')) {
        for (const ability of block.children) collect(db.type(ability.val('Bomb_Type')));
      }
      for (const block of type.sub('Unit_Abilities_Data')) {
        for (const ability of block.all('Unit_Ability')) {
          collect(db.type(ability.val('Spawned_Object_Type')));
          collect(db.type(ability.val('Projectile_Types_Override')));
        }
      }
    }
    await Promise.all([...Array.from(files, file => this.prepare(file)), ...Array.from(effects, prepareParticles)]);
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
    if (!this.byFile.has(f)) this.prepare(f);
    const got = this.byFile.get(f) ?? null;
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
      const inst = await loadModel(file);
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
        const rigidParts = inst.skins.length ? null : new Map();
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
          frames.push(this.layOut(inst, rigidParts));
        }
        parts = frames[0];
      } else parts = this.layOut(inst);
    }
    const files = await Promise.all(proxies.map(proxy => prepareParticles(proxy.name)));
    const live = proxies.filter((px, i) => files[i]);
    // (reach: how far its parts reach from the shot's place, at a scale of 1, in any frame)
    const reach = Math.max(0, ...(frames ? frames.flat() : parts).map(p => p.reach));
    // (core: its parts without the glow, as far ship bolts are drawn: render.js; of one that stretches out, at its longest)
    const longest = frames ? frames.reduce((a, f) => (Math.max(0, ...f.map(p => p.reach)) > Math.max(0, ...a.map(p => p.reach)) ? f : a)) : parts;
    this.byFile.set(file, parts.length || live.length ? { parts, frames, fps, core: longest.filter(p => !p.glow), proxies: live, reach } : null);
  }

  // The parts of a shot model to draw at this age of the shot (its idle animation's frame).
  partsAt(look, shot) {
    if (!look.frames) return look.parts;
    return look.frames[Math.floor(animationFrame(look, shot))];
  }

  // The model's visible meshes in its current pose, one instanced pool per material.
  layOut(inst, rigidParts = null) {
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
    for (const [material, meshes] of byMat) {
      // Some long animations only blink a light. Reuse identical rigid geometry across all those frames.
      if (!rigidParts) {
        parts.push(this.pool(material, meshes, skinOf));
        continue;
      }
      const key = meshes.map(mesh => mesh.id + ':' + mesh.matrixWorld.elements.join(',')).join('|');
      if (!rigidParts.has(key)) rigidParts.set(key, this.pool(material, meshes));
      parts.push(rigidParts.get(key));
    }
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

async function prepareParticles(file) {
  const effect = await Promise.resolve(loadParticles(file)).catch(() => null);
  if (effect) {
    for (const emitter of effect.emitters) loadTexture(emitter.texture, { repeat: false });
  }
  return effect;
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
