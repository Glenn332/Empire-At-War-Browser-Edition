import { diag } from './diag.js';
import * as THREE from 'three';
import { ChunkReader, fetchBinary } from './vfs.js';
import { loadTexture } from './dds.js';
import { gfx } from './gfx.js';
import { FRAME, PARTICLE_CAP } from './particlesim.js';
import { loadModEffect, STAGE_TEXTURES } from './d3d9/material.js';
import { CLOUD_GLSL, gameEffectMaterial, lighting } from './model.js';

const TAU = Math.PI * 2;
const SAMPLES = 32;
const SHORT_EFFECT_SECONDS = 5;

function parseGroup(r, c) {
  for (const k of r.chunks(c.start, c.end)) {
    if (k.type !== 0x1101) continue;
    const p = k.start,
      f = i => r.f32(p + i * 4);
    return {
      type: r.u32(p),
      min: [f(1), f(2), f(3)],
      max: [f(4), f(5), f(6)],
      cube: f(7),
      sphereR: f(8),
      sphereEdge: r.dv.getUint8(p + 36) !== 0,
      cylR: f(10),
      cylEdge: r.dv.getUint8(p + 44) !== 0,
      cylH: f(12),
      point: [f(13), f(14), f(15)]
    };
  }
  return { type: 0, point: [0, 0, 0] };
}

export function groupSpeed(g) {
  switch (g.type) {
    case 1: {
      const m = i => (Math.abs(g.min[i]) <= Math.abs(g.max[i]) ? Math.abs(g.max[i]) : Math.abs(g.min[i]));
      return Math.hypot(m(0), m(1), m(2));
    }
    case 2:
      return Math.sqrt(3 * g.cube * g.cube);
    case 3:
      return g.sphereR;
    case 4:
    case 5:
      return Math.hypot(g.cylH, g.cylR);
    default:
      return Math.hypot(...g.point);
  }
}

function bakeTrack(start, end, interp, keys) {
  const pts = [[0, start], ...keys.sort((a, b) => a[0] - b[0]), [1, end]];
  const table = new Float32Array(SAMPLES);
  for (let i = 0; i < SAMPLES; i++) {
    const t = i / SAMPLES;
    let k = 0;
    while (k < pts.length - 2 && t >= pts[k + 1][0]) k++;
    const [t0, v0] = pts[k],
      [t1, v1] = pts[k + 1];
    let u = t1 > t0 ? Math.min(1, Math.max(0, (t - t0) / (t1 - t0))) : 0;
    if (interp === 2) u = 0;
    else if (interp === 1) u = (1 - Math.cos(Math.PI * u)) / 2;
    table[i] = v0 + (v1 - v0) * u;
  }
  return table;
}

function parseEmitter(r, c) {
  const e = {
    name: '',
    texture: 'p_particle_master.tga',
    normals: '',
    blend: 1,
    burst: false,
    objectSpace: false,
    radialSpeed: 0,
    accel: [0, 0, 0],
    radialAccel: 0,
    gravity: 0,
    lifetime: 2,
    nTextures: 64,
    randScale: 0,
    randLife: 0,
    index: 0,
    randRot: 0,
    randRotDir: true,
    delay: 0,
    burstDelay: 1,
    perBurst: 10,
    nBursts: 1,
    perSecond: 5,
    randColor: [0, 0, 0, 0],
    greyRand: false,
    worldOriented: false,
    skipTime: 0,
    freezeTime: 0,
    emitMode: 0,
    heat: false,
    weather: false,
    weatherCube: 500,
    weatherFadeStart: 50,
    weatherFadeLength: 100,
    weatherOffset: 0,
    stretch: false,
    stretchFactor: 50,
    wind: false,
    windDisturb: false,
    noDepth: false,
    staticRot: false,
    inherit: false,
    inheritFraction: 1,
    linkDeath: -1,
    linkLife: -1,
    vel: { type: 0, point: [0, 0, 0] },
    pos: { type: 0, point: [0, 0, 0] },
    tracks: [],
    slave: false
  };
  const dv = r.dv;
  const trackDefaults = [255, 255, 255, 255, 5, 2, 0];
  for (const k of r.chunks(c.start, c.end)) {
    if (k.type === 0x03) e.texture = r.str(k.start, k.end).split(/[\\/]/).pop() || e.texture;
    else if (k.type === 0x16) e.name = r.str(k.start, k.end);
    else if (k.type === 0x45) e.normals = r.str(k.start, k.end).split(/[\\/]/).pop();
    else if (k.type === 0x02) {
      for (const m of r.minis(k)) {
        const p = m.start;
        switch (m.type) {
          case 0x04:
            e.blend = r.u32(p);
            break;
          case 0x07:
            e.burst = dv.getUint8(p) !== 0;
            break;
          case 0x08:
            e.objectSpace = dv.getUint8(p) !== 0;
            break;
          case 0x09:
            e.radialSpeed = r.f32(p);
            break;
          case 0x0a:
            e.accel = r.vec(p, 3);
            break;
          case 0x0b:
            e.radialAccel = r.f32(p);
            break;
          case 0x0c:
            e.gravity = r.f32(p);
            break;
          case 0x0f:
            e.lifetime = r.f32(p);
            break;
          case 0x10:
            e.nTextures = r.u32(p);
            break;
          case 0x12:
            e.randScale = r.f32(p);
            break;
          case 0x13:
            e.randLife = r.f32(p);
            break;
          case 0x14:
            e.index = r.u32(p);
            break;
          case 0x17:
            e.randRot = Math.min(1, Math.max(0, r.f32(p)));
            break;
          case 0x23:
            e.randRotDir = dv.getUint8(p) !== 0;
            break;
          case 0x24:
            e.delay = r.f32(p);
            break;
          case 0x25:
            e.burstDelay = r.f32(p);
            break;
          case 0x26:
            e.perBurst = r.u32(p);
            break;
          case 0x27:
            e.nBursts = r.u32(p);
            break;
          case 0x28:
            e.inheritFraction = r.f32(p);
            break;
          case 0x2a:
            e.perSecond = r.u32(p);
            break;
          case 0x2c:
            e.randColor = r.vec(p, 4);
            break;
          case 0x2d:
            e.greyRand = dv.getUint8(p) !== 0;
            break;
          case 0x2e:
            e.worldOriented = dv.getUint8(p) !== 0;
            break;
          case 0x32:
            e.freezeTime = r.f32(p);
            break;
          case 0x33:
            e.skipTime = r.f32(p);
            break;
          case 0x31:
            e.wind = dv.getUint8(p) !== 0;
            break;
          case 0x34:
            e.emitMode = r.u32(p);
            break;
          case 0x3b:
            e.heat = dv.getUint8(p) !== 0;
            break;
          case 0x3d:
            e.weather = dv.getUint8(p) !== 0;
            break;
          case 0x3e:
            e.weatherCube = r.f32(p);
            break;
          case 0x3f:
            e.weatherFadeStart = r.f32(p);
            break;
          case 0x40:
            e.weatherFadeLength = r.f32(p);
            break;
          case 0x41:
            e.stretch = dv.getUint8(p) !== 0;
            break;
          case 0x42:
            e.stretchFactor = r.f32(p);
            break;
          case 0x47:
            e.weatherOffset = r.f32(p);
            break;
          case 0x43:
            e.inherit = dv.getUint8(p) !== 0;
            break;
          case 0x44:
            e.windDisturb = dv.getUint8(p) !== 0;
            break;
          case 0x46:
            e.noDepth = dv.getUint8(p) !== 0;
            break;
          case 0x48:
            e.staticRot = dv.getUint8(p) !== 0;
            break;
        }
      }
    } else if (k.type === 0x29) {
      const groups = [...r.chunks(k.start, k.end)].filter(g => g.type === 0x1100).map(g => parseGroup(r, g));
      if (groups[0]) e.vel = groups[0];
      if (groups[2]) e.pos = groups[2];
    } else if (k.type === 0x01) {
      const parts = [...r.chunks(k.start, k.end)];
      for (let t = 0; t * 2 + 1 < parts.length && t < 7; t++) {
        const isByte = t < 4,
          read = p => (isByte ? dv.getUint8(p) : r.f32(p));
        let start = trackDefaults[t],
          end = trackDefaults[t],
          interp = t === 5 ? 2 : 0;
        for (const m of r.minis(parts[t * 2])) {
          if (m.type === 2) start = read(m.start);
          else if (m.type === 3) end = read(m.start);
          else if (m.type === 4) interp = r.u32(m.start);
        }
        const keys = [];
        for (const m of r.minis(parts[t * 2 + 1])) if (m.type === 5 && m.size === 8) keys.push([r.f32(m.start + 4), read(m.start)]);
        e.tracks[t] = bakeTrack(start, end, interp, keys);
      }
    } else if (k.type === 0x36) {
      for (const m of r.minis(k)) {
        if (m.type === 0x37) e.linkDeath = r.i32(m.start);
        else if (m.type === 0x39) e.linkLife = r.i32(m.start);
      }
    }
  }
  for (let t = 0; t < 7; t++) e.tracks[t] ||= new Float32Array(SAMPLES).fill(trackDefaults[t]);
  if (e.weather) {
    e.pos = { type: 2, min: [0, 0, 0], max: [0, 0, 0], cube: e.weatherCube * 0.5, sphereR: 0, sphereEdge: false, cylR: 0, cylEdge: false, cylH: 0, point: [0, 0, 0] };
    e.accel = [0, 0, 0];
    e.gravity = 0;
    e.radialAccel = 0;
    e.burst = false;
    e.inherit = false;
  }
  e.maxSpeed = e.inherit ? 1000 : Math.hypot(...e.accel) + groupSpeed(e.vel) + e.gravity;
  e.grid = Math.max(1, Math.floor(Math.sqrt(e.nTextures)));
  e.interval = e.burst ? Math.max(0.001, e.burstDelay) : 1 / Math.max(1, e.perSecond);
  e.shortEffect = e.burst && e.nBursts > 0 && e.delay + e.nBursts * e.burstDelay <= SHORT_EFFECT_SECONDS;
  return e;
}

export function parseParticles(buffer) {
  const r = new ChunkReader(buffer);
  const def = { name: '', emitters: [], leave: true };
  for (const c of r.chunks()) {
    if (c.type !== 0x900) continue;
    for (const k of r.chunks(c.start, c.end)) {
      if (k.type === 0) def.name = r.str(k.start, k.end);
      else if (k.type === 2 && k.end > k.start) def.leave = r.dv.getUint8(k.start) !== 0;
      else if (k.type === 0x800) for (const e of r.chunks(k.start, k.end)) if (e.type === 0x700) def.emitters.push(parseEmitter(r, e));
    }
  }
  const byIndex = new Map(def.emitters.map(e => [e.index, e]));
  for (const e of def.emitters) {
    e.trail = e.linkLife >= 0 ? byIndex.get(e.linkLife) || null : null;
    if (e.trail) e.trail.slave = true;
    const d = e.linkDeath >= 0 ? byIndex.get(e.linkDeath) : null;
    if (d) d.slave = true;
  }
  if (!def.emitters.every(e => e.weather)) def.emitters = def.emitters.filter(e => !e.weather);
  return def.emitters.length ? def : null;
}

const defs = new Map();

const groupReach = g => {
  switch (g.type) {
    case 1:
      return Math.hypot(...g.min.map((v, i) => Math.max(Math.abs(v), Math.abs(g.max[i]))));
    case 2:
      return Math.abs(g.cube) * Math.sqrt(3);
    case 3:
      return Math.abs(g.sphereR);
    case 4:
      return Math.hypot(g.cylR, g.cylH);
    default:
      return Math.hypot(...g.point);
  }
};

export function particleReach(name) {
  let key = name.toUpperCase();
  if (!key.endsWith('.ALO')) key += '.ALO';
  const def = defs.get(key);
  if (!def || def instanceof Promise) return 0;
  if (def.reach === undefined) {
    let reach = 0;
    for (const e of def.emitters) {
      const life = e.lifetime * (1 + Math.abs(e.randLife)),
        speed = groupReach(e.vel) + Math.abs(e.radialSpeed),
        push = Math.hypot(...e.accel) + Math.abs(e.radialAccel) + Math.abs(e.gravity),
        size = Math.max(...e.tracks[4]) * (1 + Math.abs(e.randScale)) * 0.5;
      reach = Math.max(reach, groupReach(e.pos) + speed * life + 0.5 * push * life * life + size);
    }
    def.reach = Math.min(reach, 50000);
  }
  return def.reach;
}

export function loadParticles(name) {
  let key = name.toUpperCase();
  if (!key.endsWith('.ALO')) key += '.ALO';
  let d = defs.get(key);
  if (d === undefined) {
    d = fetchBinary('Data/Art/Models/' + key, { keep: false }).then(
      buf => {
        let def = null;
        try {
          def = buf ? diag.task('effect ' + key, () => parseParticles(buf)) : null;
        } catch (e) {
          console.warn('particles', key, e.message);
        }
        defs.set(key, def);
        return def;
      },
      e => {
        defs.delete(key);
        throw e;
      }
    );
    defs.set(key, d);
  }
  return d;
}

const SLOTS = 2048;
let cap = PARTICLE_CAP.def;
try {
  const v = +localStorage.getItem('swr-particle-cap');
  if (v >= PARTICLE_CAP.min && v <= PARTICLE_CAP.max) cap = v;
} catch {}
let depthAlways = false;
const liveBatches = new Set();
export const setParticleDepth = on => {
  depthAlways = !!on;
  for (const b of liveBatches) if (b.mesh && !b.heat) b.mesh.material.depthTest = depthAlways || !b.noDepth;
};
export const particleCap = () => cap;
export const setParticleCap = v => {
  cap = Math.max(PARTICLE_CAP.min, Math.min(PARTICLE_CAP.max, Math.round(v / PARTICLE_CAP.step) * PARTICLE_CAP.step));
  try {
    localStorage.setItem('swr-particle-cap', String(cap));
  } catch {}
  return cap;
};
const _frustum = new THREE.Frustum(),
  _viewProj = new THREE.Matrix4(),
  _nearAt = new THREE.Vector3(),
  _near = new THREE.Sphere();

const BATCH_MIN = 256,
  // sets of a batch (two each worker step) over which its peak use is watched before it may shrink
  BATCH_SHRINK_SETS = 1200;

// What a particle lit by the battle's lights (rocks) takes on top of its picture: a normal map turned with it, on a
// surface that faces the camera. As in the original game the sun falls on the bumps, the other lights on the surface.
const LIT_VERTEX = `
        uniform vec3 sunDir, fillDir, fillColor, fillDir2, fillColor2, ambient;
        varying vec3 vToSun, vHalfway, vAround;
        float reach(vec3 facing, vec3 way) { float x = dot(facing, way); return 0.25 + 0.5 * x + 0.3125 * (1.5 * x * x - 0.5); }
        void light(vec3 at) {
          vec3 facing = vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
          vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          vec3 along = right * cos(cell.w) + up * sin(cell.w), across = cross(facing, along);
          vec3 halfway = normalize(normalize(cameraPosition - at) + sunDir);
          vToSun = vec3(dot(sunDir, along), dot(sunDir, across), dot(sunDir, facing));
          vHalfway = vec3(dot(halfway, along), dot(halfway, across), dot(halfway, facing));
          vAround = fillColor * reach(facing, fillDir) + fillColor2 * reach(facing, fillDir2) + ambient;
        }`,
  LIT_FRAGMENT = `uniform sampler2D map, normals; uniform vec3 sunColor, sunSpecular;
           varying vec2 vUv; varying vec4 vTint; varying vec3 vToSun, vHalfway, vAround;
           void main() {
             vec4 t = texture2D(map, vUv), n = texture2D(normals, vUv);
             vec3 bump = n.xyz * 2.0 - 1.0;
             float shine = clamp(dot(bump, vHalfway), 0.0, 1.0), shine2 = shine * shine;
             vec3 lit = t.rgb * (sunColor * clamp(dot(bump, vToSun), 0.0, 1.0) + vAround) + 0.5 * sunSpecular * n.a * shine * shine2 * shine2;
             gl_FragColor = vec4(lit, t.a * vTint.a); }`,
  LIT_BY = ['sunDir', 'sunColor', 'sunSpecular', 'fillDir', 'fillColor', 'fillDir2', 'fillColor2', 'ambient'];

export class Batch {
  constructor(texture, additive, noDepth, heat, frames, normals = null) {
    this.cap = BATCH_MIN;
    this.count = 0;
    this.peak = 0;
    this.sets = 0;
    this.additive = additive;
    this.noDepth = !!noDepth;
    this.heat = !!heat;
    liveBatches.add(this);
    if (heat) additive = false;
    this.material = new THREE.ShaderMaterial({
      uniforms: { map: { value: texture }, frames, cloudRange: lighting.cloudRange, ...(normals ? { normals: { value: normals }, ...Object.fromEntries(LIT_BY.map(name => [name, lighting[name]])) } : {}) },
      vertexShader: `attribute vec4 center; attribute vec4 tint; attribute vec4 cell; attribute float slot; attribute vec4 dir;
        uniform highp sampler2D frames; ${CLOUD_GLSL}
        varying vec2 vUv; varying vec4 vTint;${normals ? LIT_VERTEX : ''}
        void main() { vTint = tint;
          vUv = (cell.xy + vec2(position.x * 0.5 + 0.5, 0.5 - position.y * 0.5)) * cell.z;
          float c = cos(cell.w), s = sin(cell.w);
          vec2 corner = vec2(position.x * c - position.y * s, position.x * s + position.y * c) * center.w;
          vec3 at = center.xyz;
          if (slot >= 0.0) {
            vec4 fa = texelFetch(frames, ivec2(0, int(slot + 0.5)), 0), fb = texelFetch(frames, ivec2(1, int(slot + 0.5)), 0);
            float cr = cos(fa.w), sr = sin(fa.w), co = cos(fb.x), so = sin(fb.x), cq = cos(fb.y), sq = sin(fb.y);
            float lx = at.x * co + at.z * so, rz = at.z * co - at.x * so;
            float ly = at.y * cq + rz * sq, lz = rz * cq - at.y * sq;
            at = vec3(fa.x + cr * lx - sr * ly, fa.y + sr * lx + cr * ly, fa.z + lz);
          }
          ${normals ? 'light(at);' : ''}
          vTint${additive ? '' : '.a'} *= throughCloud(at);
          vec4 mv = viewMatrix * vec4(at, 1.0);
          if (dir.w > 0.0) {
            vec3 v = mat3(viewMatrix) * dir.xyz;
            float sp = length(v.xy);
            if (sp > 0.0) {
              vec4 c0 = projectionMatrix * mv, c1 = projectionMatrix * vec4(mv.xyz + normalize(v) * 100.0, 1.0);
              vec2 d = (c1.xy / c1.w - c0.xy / c0.w) / vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
              float dl = length(d);
              if (dl > 0.0) {
                vec2 u = d / dl, w = vec2(u.y, -u.x);
                float a = 0.5 * (position.x + position.y), b = 0.5 * (position.y - position.x);
                corner = (-a * w - b * (b > 0.0 ? 1.0 + dir.w * sp / max(sp, 1.0) : 1.0) * u) * center.w;
              }
            }
          }
          mv.xy += corner;
          gl_Position = projectionMatrix * mv; }`,
      fragmentShader: heat
        ? `uniform sampler2D map; varying vec2 vUv; varying vec4 vTint;
           void main() { vec4 t = texture2D(map, vUv); gl_FragColor = vec4(t.rg, 0.0, t.a * vTint.a); }`
        : additive
          ? `uniform sampler2D map; varying vec2 vUv; varying vec4 vTint;
           void main() { gl_FragColor = vec4(texture2D(map, vUv).rgb * vTint.rgb, 1.0); }`
          : normals ? LIT_FRAGMENT : `uniform sampler2D map; varying vec2 vUv; varying vec4 vTint;
           void main() { gl_FragColor = texture2D(map, vUv) * vTint; }`,
      transparent: true,
      depthWrite: false,
      depthTest: (!noDepth || depthAlways) && !heat,
      blending: additive ? THREE.CustomBlending : THREE.NormalBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor
    });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = additive ? 5 : 3;
    this.alloc();
  }
  alloc() {
    const n = this.cap,
      old = this.mesh.geometry;
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    const mk = (name, per) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(n * per), per).setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(name, a);
      return a;
    };
    this.center = mk('center', 4);
    this.tint = mk('tint', 4);
    this.cell = mk('cell', 4);
    this.slot = mk('slot', 1);
    this.dir = mk('dir', 4);
    geo.instanceCount = 0;
    this.mesh.geometry = geo;
    old.dispose();
  }
  set(count, center, tint, cell, slot, dir) {
    this.peak = Math.max(this.peak, count);
    // a batch grown by a big fight shrinks back once a while has passed using a quarter of it or less, so its buffers
    // do not hold that fight's size on the card (and in the page) for the rest of the game
    if (++this.sets >= BATCH_SHRINK_SETS) {
      if (this.cap > BATCH_MIN && this.peak * 4 <= this.cap) {
        let c = BATCH_MIN;
        while (c < this.peak * 2) c *= 2;
        this.cap = c;
        this.alloc();
      }
      this.sets = 0;
      this.peak = count;
    }
    if (count > this.cap) {
      while (this.cap < count) this.cap *= 2;
      this.alloc();
    }
    this.count = count;
    this.mesh.geometry.instanceCount = count;
    this.mesh.visible = count > 0;
    if (!count) return;
    fill(this.center, center, count * 4);
    fill(this.tint, tint, count * 4);
    fill(this.cell, cell, count * 4);
    fill(this.slot, slot, count);
    fill(this.dir, dir, count * 4);
  }
  // the texture is shared through the texture cache and stays; the rest belongs to this batch alone
  dispose() {
    liveBatches.delete(this);
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

function fill(a, src, n) {
  if (!src) return;
  a.array.set(src);
  a.clearUpdateRanges();
  a.addUpdateRange(0, n);
  a.needsUpdate = true;
}

// The game draws each blend mode's particles with an effect of its own. A mod that brings its own version of one has
// it translated, and that mode's particles are drawn with it (the stencil-darken and heat modes keep ours).
const MODE_EFFECTS = [
  'PrimOpaque',
  'PrimAdditive',
  'PrimAlpha',
  'PrimModulate',
  'PrimDepthSpriteAdditive',
  'PrimDepthSpriteAlpha',
  'PrimDepthSpriteModulate',
  'PrimDiffuseAlpha',
  null,
  null,
  null,
  'PrimParticleBumpAlpha',
  'PrimDecalBumpAlpha',
  'PrimAlphaScanlines'
];
const modeEffects = new Map();
let modeEffectsAsked = false;
function ownModes() {
  if (!modeEffectsAsked) {
    modeEffectsAsked = true;
    MODE_EFFECTS.forEach((name, mode) => {
      if (name)
        loadModEffect(name + '.fx', gfx.shader | 0).then(effect => {
          if (effect) modeEffects.set(mode, effect);
        });
    });
  }
  return [...modeEffects.keys()];
}

const _right = new THREE.Vector3(),
  _up = new THREE.Vector3(),
  CORNERS = [-1, -1, 1, -1, 1, 1, -1, 1];

// Particles drawn with a mod's own effect. The game hands its particle effects flat quads facing the camera, with a
// colour and one texture coordinate and no normal, and sets the particle's texture on the first stage itself: the
// quads are laid out here on the CPU each frame as our own batch lays them out in its shader.
class EffectBatch {
  constructor(effect, texture, noDepth, frameData) {
    this.cap = 0;
    this.count = 0;
    this.noDepth = !!noDepth;
    this.heat = false;
    this.frameData = frameData;
    this.additive = effect.blend.kind === 'additive';
    liveBatches.add(this);
    this.material = gameEffectMaterial(effect, { [STAGE_TEXTURES]: [texture] }, 'NU2C');
    if (this.noDepth && !depthAlways) this.material.depthTest = false;
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = this.additive ? 5 : 3;
    this.mesh.visible = false;
    this.grow(BATCH_MIN);
  }
  grow(n) {
    const old = this.mesh.geometry,
      v = n * 4;
    const geo = new THREE.BufferGeometry();
    const mk = (name, per) => {
      const a = new THREE.BufferAttribute(new Float32Array(v * per), per).setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(name, a);
      return a;
    };
    this.position = mk('position', 3);
    this.color = mk('color', 4);
    this.uv = mk('uv', 2);
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(v * 3), 3));
    geo.setAttribute('tangent', new THREE.BufferAttribute(new Float32Array(v * 3), 3));
    geo.setAttribute('binormal', new THREE.BufferAttribute(new Float32Array(v * 3), 3));
    const index = v > 65535 ? new Uint32Array(n * 6) : new Uint16Array(n * 6);
    for (let i = 0; i < n; i++) index.set([0, 1, 2, 0, 2, 3].map(k => i * 4 + k), i * 6);
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    geo.setDrawRange(0, 0);
    this.mesh.geometry = geo;
    old.dispose();
    const keep = (a, per) => {
      const b = new Float32Array(n * per);
      if (a) b.set(a.subarray(0, Math.min(a.length, b.length)));
      return b;
    };
    this.center = keep(this.center, 4);
    this.tint = keep(this.tint, 4);
    this.cell = keep(this.cell, 4);
    this.slot = keep(this.slot, 1);
    this.dir = keep(this.dir, 4);
    this.cap = n;
  }
  set(count, center, tint, cell, slot, dir) {
    if (count > this.cap) {
      let n = this.cap;
      while (n < count) n *= 2;
      this.grow(n);
    }
    this.count = count;
    if (!count) return;
    this.center.set(center.subarray(0, count * 4));
    this.tint.set(tint.subarray(0, count * 4));
    this.cell.set(cell.subarray(0, count * 4));
    this.slot.set(slot.subarray(0, count));
    if (dir) this.dir.set(dir.subarray(0, count * 4));
    else this.dir.fill(0, 0, count * 4);
  }
  // the quads as `camera` sees them: each at its centre (carried along by its system's frame when it has a slot),
  // turned by its spin, or stretched along its motion on screen
  place(camera) {
    const n = this.count;
    this.mesh.visible = n > 0;
    if (!n) return;
    camera.updateMatrixWorld();
    const cw = camera.matrixWorld.elements,
      V = camera.matrixWorldInverse.elements,
      P = camera.projectionMatrix.elements;
    _right.set(cw[0], cw[1], cw[2]);
    _up.set(cw[4], cw[5], cw[6]);
    const F = this.frameData,
      pos = this.position.array,
      col = this.color.array,
      uv = this.uv.array;
    const C = this.center,
      T = this.tint,
      L = this.cell,
      S = this.slot,
      D = this.dir;
    for (let i = 0; i < n; i++) {
      const i4 = i * 4;
      let x = C[i4],
        y = C[i4 + 1],
        z = C[i4 + 2];
      const size = C[i4 + 3],
        slot = S[i];
      if (slot >= 0) {
        const f = (slot + 0.5) | 0,
          o = f * 8;
        const cr = Math.cos(F[o + 3]),
          sr = Math.sin(F[o + 3]),
          co = Math.cos(F[o + 4]),
          so = Math.sin(F[o + 4]),
          cq = Math.cos(F[o + 5]),
          sq = Math.sin(F[o + 5]);
        const lx = x * co + z * so,
          rz = z * co - x * so;
        const ly = y * cq + rz * sq,
          lz = rz * cq - y * sq;
        x = F[o] + cr * lx - sr * ly;
        y = F[o + 1] + sr * lx + cr * ly;
        z = F[o + 2] + lz;
      }
      const c = Math.cos(L[i4 + 3]),
        s = Math.sin(L[i4 + 3]);
      // the stretch, when the particle moves across the screen: its direction there, and how far it lengthens
      let ux = 0,
        uy = 0,
        long = 1;
      const stretch = D[i4 + 3];
      if (stretch > 0) {
        const dx = D[i4],
          dy = D[i4 + 1],
          dz = D[i4 + 2];
        const vx = V[0] * dx + V[4] * dy + V[8] * dz,
          vy = V[1] * dx + V[5] * dy + V[9] * dz,
          vz = V[2] * dx + V[6] * dy + V[10] * dz;
        const sp = Math.hypot(vx, vy);
        if (sp > 0) {
          const mx = V[0] * x + V[4] * y + V[8] * z + V[12],
            my = V[1] * x + V[5] * y + V[9] * z + V[13],
            mz = V[2] * x + V[6] * y + V[10] * z + V[14];
          const k = 100 / Math.hypot(vx, vy, vz),
            nx = mx + vx * k,
            ny = my + vy * k,
            nz = mz + vz * k;
          const w0 = P[3] * mx + P[7] * my + P[11] * mz + P[15],
            w1 = P[3] * nx + P[7] * ny + P[11] * nz + P[15];
          const ex = ((P[0] * nx + P[4] * ny + P[8] * nz + P[12]) / w1 - (P[0] * mx + P[4] * my + P[8] * mz + P[12]) / w0) / P[0],
            ey = ((P[1] * nx + P[5] * ny + P[9] * nz + P[13]) / w1 - (P[1] * mx + P[5] * my + P[9] * mz + P[13]) / w0) / P[5],
            el = Math.hypot(ex, ey);
          if (el > 0) {
            ux = ex / el;
            uy = ey / el;
            long = 1 + (stretch * sp) / Math.max(sp, 1);
          }
        }
      }
      for (let q = 0; q < 4; q++) {
        const px = CORNERS[q * 2],
          py = CORNERS[q * 2 + 1];
        let ox, oy;
        if (ux || uy) {
          const a = 0.5 * (px + py),
            b = 0.5 * (py - px),
            m = b > 0 ? long : 1;
          ox = (-a * uy - b * m * ux) * size;
          oy = (a * ux - b * m * uy) * size;
        } else {
          ox = (px * c - py * s) * size;
          oy = (px * s + py * c) * size;
        }
        const v = i4 + q;
        pos[v * 3] = x + _right.x * ox + _up.x * oy;
        pos[v * 3 + 1] = y + _right.y * ox + _up.y * oy;
        pos[v * 3 + 2] = z + _right.z * ox + _up.z * oy;
        col[v * 4] = T[i4];
        col[v * 4 + 1] = T[i4 + 1];
        col[v * 4 + 2] = T[i4 + 2];
        col[v * 4 + 3] = T[i4 + 3];
        uv[v * 2] = (L[i4] + px * 0.5 + 0.5) * L[i4 + 2];
        uv[v * 2 + 1] = (L[i4 + 1] + 0.5 - py * 0.5) * L[i4 + 2];
      }
    }
    for (const [a, per] of [
      [this.position, 3],
      [this.color, 4],
      [this.uv, 2]
    ]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * 4 * per);
      a.needsUpdate = true;
    }
    this.mesh.geometry.setDrawRange(0, n * 6);
  }
  dispose() {
    liveBatches.delete(this);
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

const FIRST_ROUNDS = 3; // one may be under way when an effect is made, and its first particles start out small

class Handle {
  constructor(id, frame, slot, leave) {
    this.id = id;
    this.leave = leave;
    this.frame = frame;
    this.slot = slot;
    this.density = 1;
    this.emitting = true;
    this.released = false;
    this.dead = false;
    this.gone = false;
    this.visible = true;
    this.f = { x: 0, y: 0, z: 0, rot: 0, roll: 0, scale: 1, vx: 0, vy: 0, bright: 1, dx: 0, dy: 0, dz: 0, lr: 0, ll: 0, lt: 0 };
  }
  stop() {
    this.emitting = false;
  }
  release() {
    this.emitting = false;
    this.released = true;
    if (!this.leave) this.dead = true;
  }
}

export class ParticleManager {
  // (`camera`: the one the scene is seen with, which particles drawn with a mod's own effect are turned to face)
  constructor(scene, camera = null) {
    this.scene = scene;
    this.camera = camera;
    this.systems = [];
    this.batches = new Map();
    this.total = 0;
    this.heatScene = null;
    this.heatOn = false;
    this.nextId = 1;
    this.byId = new Map();
    this.sent = new Set();
    this.busy = false;
    this.owedDt = 0;
    this.wind = null;
    this.frameData = new Float32Array(SLOTS * 8);
    const tex = (this.frameTex = new THREE.DataTexture(this.frameData, 2, SLOTS, THREE.RGBAFormat, THREE.FloatType));
    tex.minFilter = tex.magFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    this.frames = { value: tex };
    this.freeSlots = [];
    for (let i = SLOTS - 1; i >= 0; i--) this.freeSlots.push(i);
    this.worker = new Worker(new URL('./particleworker.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = ev => this.drawn(ev.data);
    this.worker.onerror = e => console.warn('particles: the thread failed', e.message || e);
  }

  // a battle or galaxy that ends hands its particles back: the thread stops, and nothing kept at module level
  // (the depth list of batches) still reaches this scene, so the old scene can be collected
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.worker.onmessage = this.worker.onerror = null;
    this.worker.terminate();
    this.kept?.[0]?.material.uniforms.map.value.dispose();
    for (const b of [...this.batches.values(), ...(this.kept || [])]) b.dispose();
    this.batches.clear();
    this.kept = null;
    this.systems.length = 0;
    this.byId.clear();
    this.sent.clear();
    this.frameTex.dispose();
    this.spare = this.framesSpare = null;
  }

  prepare(renderer, camera) {
    if (this.kept || this.disposed) return;
    const tex = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    tex.needsUpdate = true;
    this.kept = [
      [false, false],
      [true, false],
      [false, true],
      [false, false, tex]
    ].map(([additive, heat, normals]) => new Batch(tex, additive, false, heat, this.frames, normals));
    const g = new THREE.Group();
    for (const b of this.kept) {
      b.mesh.visible = true;
      g.add(b.mesh);
    }
    renderer.compile(g, camera);
  }

  drawn(m) {
    if (this.disposed) return;
    this.busy = false;
    this.rounds = (this.rounds || 0) + 1;
    this.total = m.total;
    if (m.framesBuf) this.framesSpare = m.framesBuf;
    const spare = (this.spare ||= []);
    for (const o of m.batches) {
      spare.push(o.center.buffer, o.tint.buffer, o.cell.buffer, o.slot.buffer);
      if (o.dir) spare.push(o.dir.buffer);
    }
    for (const b of this.batches.values()) if (b.count) b.set(0);
    for (const o of m.batches) {
      let b = this.batches.get(o.key);
      if (!b) {
        if (!o.desc) continue;
        const d = o.desc;
        const texture = loadTexture(d.texture, { repeat: false }),
          effect = d.mode != null ? modeEffects.get(d.mode) : null;
        b = effect
          ? new EffectBatch(effect, texture, d.noDepth, this.frameData)
          : new Batch(texture, d.additive, d.noDepth, d.heat, this.frames, d.normals ? loadTexture(d.normals, { repeat: false }) : null);
        this.batches.set(o.key, b);
        (d.heat && this.heatScene ? this.heatScene : this.scene).add(b.mesh);
      }
      b.set(o.count, o.center, o.tint, o.cell, o.slot, o.dir);
    }
    for (const id of m.dead) {
      const h = this.byId.get(id);
      if (!h) continue;
      h.dead = true;
      h.gone = true;
      this.byId.delete(id);
      if (h.slot >= 0) this.freeSlots.push(h.slot);
    }
  }

  // Whether an effect has had time to put out its first particles (they are worked out in a thread of their own).
  hasStarted(system) {
    return system.gone || (this.rounds || 0) - system.madeAt >= FIRST_ROUNDS;
  }

  state(name) {
    let key = name.toUpperCase();
    if (!key.endsWith('.ALO')) key += '.ALO';
    const d = defs.get(key);
    if (d === undefined) {
      loadParticles(name);
      return 'loading';
    }
    if (d instanceof Promise) return 'loading';
    return d ? 'ready' : 'missing';
  }

  ready(name) {
    let key = name.toUpperCase();
    if (!key.endsWith('.ALO')) key += '.ALO';
    const d = defs.get(key);
    if (d === undefined) loadParticles(name);
    return !!d && !(d instanceof Promise);
  }

  spawn(name, frame, opts = {}) {
    if (!name) return null;
    let key = name.toUpperCase();
    if (!key.endsWith('.ALO')) key += '.ALO';
    const d = defs.get(key);
    if (d === undefined) {
      loadParticles(name);
      return null;
    }
    if (!d || d instanceof Promise) return null;
    if (!this.sent.has(key)) {
      this.sent.add(key);
      this.worker.postMessage({ type: 'def', key, def: d });
    }
    const h = new Handle(this.nextId++, frame, this.freeSlots.length ? this.freeSlots.pop() : -1, d.leave !== false);
    frame(h.f);
    this.writeFrame(h);
    this.worker.postMessage({
      type: 'create',
      id: h.id,
      key,
      f: h.f,
      heatOn: this.heatOn,
      opts: {
        points: opts.points || null,
        basis: opts.basis || null,
        scale: opts.scale || 1,
        maxEmit: opts.maxEmit ?? Infinity,
        slot: h.slot
      }
    });
    h.madeAt = this.rounds || 0;
    this.byId.set(h.id, h);
    this.systems.push(h);
    // a new effect is drawn on the next update even with no time passing, so one that starts pre-run (an emitter's
    // skip time) shows at once in a paused game, frozen, as the engine shows it
    this.fresh = true;
    return h;
  }

  writeFrame(h) {
    if (h.slot < 0) return;
    const d = this.frameData,
      i = h.slot * 8,
      f = h.f;
    d[i] = f.x;
    d[i + 1] = f.y;
    d[i + 2] = f.z;
    d[i + 3] = f.rot;
    d[i + 4] = f.roll || 0;
    d[i + 5] = f.pitch || 0;
  }

  burst(name, x, y, z, scale = 1, maxEmit = 2.5) {
    return this.spawn(
      name,
      f => {
        f.x = x;
        f.y = y;
        f.z = z;
        f.rot = 0;
        f.scale = 1;
        f.vx = f.vy = 0;
      },
      { scale, maxEmit }
    );
  }

  update(dt, camera = null) {
    if (this.disposed) return;
    const list = this.systems;
    if (camera) _frustum.setFromProjectionMatrix(_viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const send = !this.busy && (dt > 0 || this.owedDt > 0 || this.fresh);
    const need = list.length * FRAME;
    let frames = null;
    if (send) {
      const fb = this.framesSpare;
      frames =
        fb && fb.byteLength >= need * 4
          ? new Float32Array(fb, 0, need)
          : new Float32Array(new ArrayBuffer(Math.max(64, 2 ** Math.ceil(Math.log2(Math.max(1, need * 4))))), 0, need);
      this.framesSpare = null;
    }
    let n = 0,
      k = 0;
    for (const h of list) {
      if (h.gone) continue;
      if (!h.dead && !h.released) h.visible = h.frame(h.f) !== false;
      if (h.dead && !h.killed) {
        if (!send) {
          list[n++] = h;
          continue;
        }
        h.killed = true;
      }
      const f = h.f;
      this.writeFrame(h);
      if (send) {
        frames[k] = h.id;
        frames[k + 1] = f.x;
        frames[k + 2] = f.y;
        frames[k + 3] = f.z;
        frames[k + 4] = f.rot;
        frames[k + 5] = f.roll || 0;
        frames[k + 6] = f.scale;
        frames[k + 7] = f.vx;
        frames[k + 8] = f.vy;
        frames[k + 9] = h.visible ? 1 : 0;
        frames[k + 10] = h.density;
        frames[k + 11] = h.emitting ? 1 : 0;
        frames[k + 12] = h.killed ? 1 : 0;
        frames[k + 13] = f.bright ?? 1;
        frames[k + 14] = f.dx || 0;
        frames[k + 15] = f.dy || 0;
        frames[k + 16] = f.dz || 0;
        frames[k + 17] = f.lr || 0;
        frames[k + 18] = f.ll || 0;
        frames[k + 19] = f.lt || 0;
        frames[k + 20] = f.vz || 0;
        frames[k + 21] = !camera || _frustum.intersectsSphere(_near.set(_nearAt.set(f.x, f.y, f.z), 400)) ? 1 : 0;
        frames[k + 22] = f.energy ?? 1;
        frames[k + 23] = f.pitch || 0;
        k += FRAME;
      }
      list[n++] = h;
    }
    list.length = n;
    this.frameTex.needsUpdate = true;
    const view = camera || this.camera;
    if (view) for (const b of this.batches.values()) if (b.place && (b.count || b.mesh.visible)) b.place(view);
    this.owedDt = Math.min(0.25, this.owedDt + dt);
    if (send) {
      this.busy = true;
      const free = this.spare || [];
      this.spare = [];
      this.worker.postMessage(
        {
          type: 'step',
          dt: this.owedDt,
          frames: frames.subarray(0, k),
          detail: Math.max(0.1, Math.min(1, +gfx.particle)),
          cap,
          wind: this.wind && this.wind.length ? Float32Array.from(this.wind) : null,
          heatOn: this.heatOn,
          heatScene: !!this.heatScene,
          own: ownModes(),
          free
        },
        [frames.buffer, ...free]
      );
      this.owedDt = 0;
      this.fresh = false;
    }
  }
}
