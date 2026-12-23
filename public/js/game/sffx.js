// The shapes the Starfighter modes draw fire, smoke and blasts with. One soft round dot for everything reads as lamps
// stuck on a hull; these are ragged flames, billowing smoke, fireballs with dark folds, scorches, sparks and shards, all
// painted at load (no picture files) on one sheet of 4 by 4 cells, and drawn as one batch for smoke and one for fire.
//
// The sheet's red is how hot (or how lit) a point of the shape is, its green how thick it is there.
import * as THREE from 'three';
import { ShipBolts } from './sfbolts.js';
import { CELL } from './sffxcells.js';

const SIDE = 192, // a cell's side, in texture pixels
  SHEET = SIDE * 4;

// A number from 0 to 1, always the same for the same three whole numbers.
const grain = (x, y, s) => {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
function noise(x, y, s) {
  const i = Math.floor(x),
    j = Math.floor(y),
    u = x - i,
    v = y - j,
    a = u * u * (3 - 2 * u),
    b = v * v * (3 - 2 * v),
    p = grain(i, j, s) * (1 - a) + grain(i + 1, j, s) * a,
    q = grain(i, j + 1, s) * (1 - a) + grain(i + 1, j + 1, s) * a;
  return p * (1 - b) + q * b;
}
function cloud(x, y, s, n = 4) {
  let sum = 0,
    k = 0.5;
  for (let o = 0; o < n; o++, x *= 2.03, y *= 2.03, k *= 0.5) sum += noise(x, y, s + o) * k;
  return sum / (1 - 0.5 ** n);
}
const unit = v => Math.max(0, Math.min(1, v)),
  step = (a, b, v) => {
    const k = unit((v - a) / (b - a));
    return k * k * (3 - 2 * k);
  };

// How hot and how thick cell `c` is at (x, y), both from -1 to 1 with y up.
export function paint(c, x, y, out = [0, 0]) {
  const r = Math.hypot(x, y),
    s = c * 37 + 5;
  if (c < 4) {
    // smoke: heaped billows, lit from above
    const bx = x + (cloud(x * 2 + 9, y * 2, s) - 0.5) * 0.7,
      by = y + (cloud(x * 2, y * 2 + 9, s) - 0.5) * 0.7,
      lump = cloud(bx * 2.6 + 20, by * 2.6 + 20, s + 9);
    out[1] = step(0, 0.55, 1 - r - (1 - lump) * 0.55) * (0.55 + 0.45 * lump) * step(1, 0.75, r);
    out[0] = unit(0.25 + 0.55 * lump + 0.25 * y);
  } else if (c < 8) {
    // a tongue of flame: broad at its foot, torn and thin at its tip
    const up = (y + 1) / 2,
      sway = (cloud(up * 2.2 + 3, 7, s) - 0.5) * 0.9 * up,
      wide = 0.52 * Math.min(1, up * 5 + 0.35) * (1 - up) ** 0.75 + 0.02,
      torn = cloud(x * 3.2 + 11, y * 2.4 - 5, s + 3),
      in1 = 1 - Math.abs(x - sway) / wide;
    out[1] = step(0, 0.7, in1 + (torn - 0.55) * (0.5 + 1.5 * up)) * step(0, 0.3, up - 0.35 * Math.abs(x - sway)) * step(1, 0.8, up);
    out[0] = unit(out[1] * (1.15 - 0.9 * up) * (0.6 + 0.6 * torn));
  } else if (c < 12) {
    // a fireball: bright folds with darker, cooler ones between them, and a torn edge
    const bx = x + (cloud(x * 2.4 + 5, y * 2.4, s) - 0.5) * 0.8,
      by = y + (cloud(x * 2.4, y * 2.4 + 5, s) - 0.5) * 0.8,
      fold = 1 - Math.abs(2 * cloud(bx * 2.4 + 30, by * 2.4 + 30, s + 7) - 1);
    out[1] = step(0, 0.4, 1 - r - 0.5 * cloud(x * 3 + 40, y * 3, s + 2)) * step(1, 0.8, r);
    out[0] = unit((fold ** 3 * 1.25 + 0.12) * (1.1 - 0.7 * r));
  } else if (c === CELL.spark) {
    out[1] = step(1, 0, Math.abs(x) * 5) * step(1, 0.2, Math.abs(y));
    out[0] = out[1];
  } else if (c === CELL.shard) {
    // a torn plate
    let far = -1;
    for (const [nx, ny, d] of [[1, 0.2, 0.45], [0.5, 1, 0.6], [-0.7, 0.8, 0.5], [-1, -0.15, 0.4], [-0.35, -1, 0.75], [0.8, -0.7, 0.55]]) far = Math.max(far, (x * nx + y * ny) / Math.hypot(nx, ny) - d);
    out[1] = step(0, -0.05, far + 0.12 * (noise(x * 5 + 9, y * 5 + 9, s + 1) - 0.5));
    out[0] = 0.25 + 0.5 * noise(x * 4 + 9, y * 4 + 9, s);
  } else if (c === CELL.scorch) {
    out[1] = step(0, 0.6, 1 - r - 0.55 * cloud(x * 3 + 3, y * 3 + 3, s)) * step(1, 0.8, r);
    out[0] = 0.15;
  } else {
    // a blast's thin front
    const w = Math.abs(r - 0.82);
    out[1] = step(0.13, 0, w) * (0.55 + 0.45 * cloud(x * 4 + 5, y * 4 + 5, s));
    out[0] = out[1];
  }
  return out;
}

let sheetMade = null;
// (one picture for every batch)
const sheet = () => (sheetMade ||= paintSheet());
function paintSheet() {
  const data = new Uint8Array(SHEET * SHEET * 4),
    p = [0, 0];
  for (let c = 0; c < 16; c++)
    for (let j = 0; j < SIDE; j++)
      for (let i = 0; i < SIDE; i++) {
        paint(c, ((i + 0.5) / SIDE) * 2 - 1, ((j + 0.5) / SIDE) * 2 - 1, p);
        const o = ((Math.floor(c / 4) * SIDE + j) * SHEET + (c % 4) * SIDE + i) * 4;
        data[o] = p[0] * 255;
        data[o + 1] = p[1] * 255;
        data[o + 3] = 255;
      }
  const t = new THREE.DataTexture(data, SHEET, SHEET, THREE.RGBAFormat);
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

// (its WebGPU twin is sfFx in gpu/programs-sf.js: change both together)
const VERT = `attribute vec4 fxAt; attribute vec4 fxTint; attribute vec4 fxShape; attribute vec4 fxAxis;
  varying vec2 vUv; varying vec4 vTint; varying float vSolid;
  void main() {
    vUv = (vec2(mod(fxShape.y, 4.0), floor(fxShape.y / 4.0)) + position.xy * 0.49 + 0.5) * 0.25;
    vTint = fxTint; vSolid = fxShape.w;
    vec2 q = position.xy * fxAt.w * vec2(1.0, fxShape.z);
    float c = cos(fxShape.x), s = sin(fxShape.x);
    vec4 mv = viewMatrix * vec4(fxAt.xyz, 1.0);
    if (fxAxis.w > 1.5) {
      vec3 n = fxAxis.xyz, e = normalize(abs(n.z) > 0.98 ? vec3(1.0, 0.0, 0.0) : vec3(-n.y, n.x, 0.0)), f = cross(n, e);
      mv = viewMatrix * vec4(fxAt.xyz + e * (q.x * c - q.y * s) + f * (q.x * s + q.y * c), 1.0);
    } else {
      vec2 up = vec2(-s, c); float tall = 1.0;
      if (fxAxis.w > 0.5) { vec2 a = (viewMatrix * vec4(fxAxis.xyz, 0.0)).xy; float l = length(a); if (l > 0.05) up = a / l; tall = max(l, 0.4); }
      mv.xy += vec2(up.y, -up.x) * q.x + up * q.y * tall;
    }
    gl_Position = projectionMatrix * mv; }`;
const FRAG = `uniform sampler2D map; varying vec2 vUv; varying vec4 vTint; varying float vSolid;
  void main() {
    vec4 t = texture2D(map, vUv);
    float a = clamp(t.g * vTint.a, 0.0, 1.0), hot = clamp((0.88 - vSolid) * 20.0, 0.0, 1.0) * step(0.0, vSolid) * t.r * t.r * t.r;
    vec3 c = vTint.rgb * (0.3 + 0.9 * t.r) + vec3(1.0, 0.72, 0.36) * hot;
    gl_FragColor = vec4(c * a, a * max(0.0, vSolid)); }`;

const ATTRS = ['fxAt', 'fxTint', 'fxShape', 'fxAxis'];
export class FxBatch {
  constructor(max, texture, order) {
    this.max = max;
    this.count = 0;
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.arrays = ATTRS.map(() => new Float32Array(max * 4));
    this.attrs = ATTRS.map((name, k) => {
      const a = new THREE.InstancedBufferAttribute(this.arrays[k], 4).setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(name, a);
      return a;
    });
    const mat = new THREE.ShaderMaterial({
      name: 'sfFx',
      uniforms: { map: { value: texture } },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      // (the picture's own alpha is left as it was)
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
    this.mesh.visible = false;
  }
  begin() {
    this.count = 0;
  }
  // Shape `cell` at (x, y, z), `size` its half width, `tall` times as long as wide, turned `spin`. `solid` 0 only adds
  // light, 1 hides what is behind it (from 0.88 up it has no white heat of its own; below 0 it only adds light, and has none either). (ax, ay, az): with `how` 1 its long side lies along that way, with 2 it lies flat on
  // a surface that faces that way.
  add(x, y, z, size, r, g, b, a, cell, spin = 0, tall = 1, solid = 0, how = 0, ax = 0, ay = 0, az = 0) {
    if (this.count >= this.max) return;
    const i = this.count++ * 4,
      [P, T, S, A] = this.arrays;
    P[i] = x;
    P[i + 1] = y;
    P[i + 2] = z;
    P[i + 3] = size;
    T[i] = r;
    T[i + 1] = g;
    T[i + 2] = b;
    T[i + 3] = a;
    S[i] = spin;
    S[i + 1] = cell;
    S[i + 2] = tall;
    S[i + 3] = solid;
    A[i] = ax;
    A[i + 1] = ay;
    A[i + 2] = az;
    A[i + 3] = how;
  }
  end() {
    this.mesh.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    if (!this.count) return;
    for (const a of this.attrs) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.count * 4);
      a.needsUpdate = true;
    }
  }
}

const TAU = Math.PI * 2,
  PX = 0.00075, // a pixel, about this many units per unit of distance
  BLASTS = 40, // the most blasts drawn at once
  STRIKES = 160; // and the most strikes
const STRIKE = { hull: 13, shield: 10 }; // how large a strike is (units, for a shot drawn at the game's own size)
const mix = (a, b, k) => a + (b - a) * k;

// The fire and smoke of the explosions in the battle beyond (sfbackdrop.js `booms`), which is drawn on a layer of its own.
export class FarBlasts {
  constructor(scene, layer) {
    const map = sheet();
    this.smoke = new FxBatch(1200, map, 4.6);
    this.fire = new FxBatch(1200, map, 5.1);
    this.meshes = [this.smoke.mesh, this.fire.mesh];
    for (const m of this.meshes) {
      m.layers.set(layer);
      scene.add(m);
    }
  }
  draw(booms, eye) {
    this.smoke.begin();
    this.fire.begin();
    for (const b of booms) {
      const px = b.size / Math.max(1, Math.hypot(b.x - eye.x, b.y - eye.y, b.z - eye.z) * PX);
      if (px > 0.7) SfFx.prototype.drawBlast.call(this, b, px);
    }
    this.smoke.end();
    this.fire.end();
  }
  dispose(scene) {
    for (const m of this.meshes) {
      scene.remove(m);
      m.geometry.dispose();
      m.material.dispose();
    }
  }
}

// The smoke and the fire of the frame, and the blasts under way.
export class SfFx {
  constructor(scene, glow) {
    this.glow = glow; // (the engine's round glows, for the light about a large fire)
    this.on = false; // whether a Starfighter battle is on show
    const map = sheet();
    // (smoke under fire: a flame shows through the smoke of the one before it)
    this.smoke = new FxBatch(5000, map, 4.6);
    this.fire = new FxBatch(6000, map, 5.1);
    this.bolts = new ShipBolts(4000);
    scene.add(this.smoke.mesh, this.fire.mesh, this.bolts.mesh);
    this.blasts = [];
    this.strikes = [];
  }
  begin() {
    this.on = true;
    this.clear();
  }
  clear() {
    this.smoke.begin();
    this.fire.begin();
    this.bolts.begin();
  }
  // A blast `size` across at (x, y, z): a flash, a ball of fire that swells fast, slows and cools to smoke, sparks, and
  // for a `big` one plates thrown clear and a thin front running out ahead.
  blast(x, y, z, size, big = false) {
    if (this.blasts.length >= BLASTS) this.blasts.shift();
    this.blasts.push({ x, y, z, size, big, age: 0, seed: (Math.random() * 1e6) | 0, life: (big ? 3.4 : 1.7) * (0.85 + Math.random() * 0.3) * Math.min(1.5, 0.7 + size / 300) });
  }
  drawBlasts(dt, eye) {
    let n = 0;
    for (const b of this.blasts) {
      b.age += dt;
      if (b.age >= b.life) continue;
      this.blasts[n++] = b;
      const px = b.size / Math.max(1, Math.hypot(b.x - eye.x, b.y - eye.y, b.z - eye.z) * PX);
      if (px > 1) this.drawBlast(b, px);
    }
    this.blasts.length = n;
    n = 0;
    for (const b of this.strikes) {
      b.age += dt;
      if (b.age >= b.life) continue;
      this.strikes[n++] = b;
      const px = b.size / Math.max(1, Math.hypot(b.x - eye.x, b.y - eye.y, b.z - eye.z) * PX);
      if (px > 1) this.drawStrike(b, px, eye);
    }
    this.strikes.length = n;
  }
  // A big ship's shot landing at (x, y, z), `heavy` times the game's own size: on the hull a flash, a burst of fire and
  // sparks; on the shield a flat blue splash that spreads over it.
  strike(x, y, z, heavy, shield) {
    if (this.strikes.length >= STRIKES) this.strikes.shift();
    this.strikes.push({ x, y, z, shield, size: heavy * (shield ? STRIKE.shield : STRIKE.hull), age: 0, seed: (Math.random() * 1e6) | 0, life: shield ? 0.45 : 0.9 });
  }
  drawStrike(b, px, eye) {
    // (a little toward the eye, or the hull it lies on would hide half of it)
    const { size, seed, age, life } = b,
      near = (size * 0.8) / Math.max(size, Math.hypot(eye.x - b.x, eye.y - b.y, eye.z - b.z)),
      x = b.x + (eye.x - b.x) * near,
      y = b.y + (eye.y - b.y) * near,
      z = b.z + (eye.z - b.z) * near,
      { fire, smoke } = this,
      t = age / life,
      spin = grain(1, 1, seed) * TAU;
    if (b.shield) {
      const out = 1 - (1 - t) ** 3;
      if (age < 0.1) fire.add(x, y, z, size * 0.5, 0.8, 0.95, 1.2, 1 - age / 0.1, CELL.ball + (seed & 3), spin);
      fire.add(x, y, z, size * (0.4 + 0.8 * out), 0.22, 0.5, 1, 0.65 * (1 - t) ** 1.5, CELL.ball + ((seed + 1) & 3), spin, 1, -1);
      if (px > 5) fire.add(x, y, z, size * (0.4 + 1.1 * out), 0.2, 0.5, 1, 0.45 * (1 - t), CELL.ring, spin, 1, -1);
      return;
    }
    if (age < 0.09) fire.add(x, y, z, size * 0.9, 1.5, 1.25, 0.9, 1 - age / 0.09, CELL.ball + (seed & 3), spin);
    const puffs = px > 8 ? 5 : 2;
    for (let i = 0; i < puffs; i++) {
      const a = grain(i, 2, seed) * TAU,
        u = grain(i, 3, seed) * 2 - 1,
        w = Math.sqrt(1 - u * u),
        far = size * (0.15 + 0.6 * grain(i, 4, seed)) * (1 - Math.exp(-age * 7)),
        s = size * (0.3 + 0.25 * grain(i, 5, seed)) * (0.6 + 0.7 * t),
        burn = (1 - step(0.15, 0.55, t)) * Math.min(1, age * 25),
        px1 = x + Math.cos(a) * w * far,
        py1 = y + Math.sin(a) * w * far,
        pz1 = z + u * far;
      const thick = 0.7 * step(0.1, 0.35, t) * (1 - step(0.4, 1, t));
      if (thick > 0.01 && px > 4) smoke.add(px1, py1, pz1, s * 1.3, 0.3, 0.25, 0.21, thick, CELL.smoke + (i & 3), spin + i, 1, 0.9);
      if (burn > 0.01) fire.add(px1, py1, pz1, s, 0.95, mix(0.5, 0.2, t * 1.6), mix(0.17, 0.04, t * 1.6), burn, CELL.ball + ((i + seed) & 3), spin + i * 2, 1, 0.8);
    }
    if (px < 8) return;
    for (let i = 0; i < 7; i++) {
      const q = age / (life * (0.4 + 0.5 * grain(i, 6, seed)));
      if (q >= 1) continue;
      const a = grain(i, 7, seed) * TAU,
        u = grain(i, 8, seed) * 2 - 1,
        w = Math.sqrt(1 - u * u),
        dx = Math.cos(a) * w,
        dy = Math.sin(a) * w,
        far = size * (0.8 + 1.6 * grain(i, 9, seed)) * (1 - Math.exp(-age * 5));
      fire.add(x + dx * far, y + dy * far, z + u * far, size * 0.03, 1, 0.6, 0.25, 1.4 * (1 - q), CELL.spark, 0, 2 + 5 * (1 - q), 0, 1, dx, dy, u);
    }
  }
  drawBlast(b, px) {
    const { x, y, z, size, seed, age, life, big } = b,
      { fire, smoke } = this,
      t = age / life,
      swell = 1 - Math.exp(-age * 4.5),
      near = px > 14,
      // (a great blast is many small balls of fire, not a few stretched ones)
      great = near && size > 220,
      fine = great ? 0.62 : 1,
      puffs = great ? 32 : near ? (big ? 14 : 9) : 4;
    // the flash
    if (age < 0.16) {
      const k = 1 - age / 0.16;
      fire.add(x, y, z, size * (0.9 + 0.7 * (1 - k)), 1, 0.85, 0.6, 1.2 * k, CELL.ball + (seed & 3), seed);
      fire.add(x, y, z, size * 0.5, 2, 1.8, 1.5, k, CELL.ball + ((seed + 1) & 3), seed + 2);
    }
    for (let i = 0; i < puffs; i++) {
      const a = grain(i, 1, seed) * TAU,
        u = grain(i, 2, seed) * 2 - 1,
        w = Math.sqrt(1 - u * u),
        far = size * (0.25 + (great ? 1 : 0.85) * grain(i, 3, seed)) * swell,
        px1 = x + Math.cos(a) * w * far,
        py1 = y + Math.sin(a) * w * far,
        pz1 = z + u * far,
        // (each folds over at its own pace, and some burn out sooner)
        q = Math.min(1, t * (0.8 + 0.9 * grain(i, 4, seed))),
        s = size * fine * (0.3 + 0.3 * grain(i, 5, seed)) * (0.45 + 0.75 * swell + 0.35 * t),
        spin = grain(i, 6, seed) * TAU + (grain(i, 7, seed) - 0.5) * 1.2 * age,
        burn = (1 - step(0.18, 0.62, q)) * Math.min(1, age * 14);
      // smoke: comes up as the fire dies, brown at first, then grey
      const thick = step(0.08, 0.35, q) * (1 - step(0.5, 1, q));
      if (thick > 0.01) smoke.add(px1, py1, pz1, s * 1.25, mix(0.42, 0.26, q), mix(0.24, 0.24, q), mix(0.13, 0.23, q), thick, CELL.smoke + (i & 3), spin, 1, 0.9);
      if (burn > 0.01) fire.add(px1, py1, pz1, s, 0.95, mix(0.5, 0.17, q * 1.5), mix(0.16, 0.03, q * 1.5), burn, CELL.ball + ((i + seed) & 3), spin, 1, 0.8);
    }
    if (!near) return;
    // sparks, long while they are fast
    const sparks = big ? 22 : 10;
    for (let i = 0; i < sparks; i++) {
      const q = age / (life * (0.25 + 0.45 * grain(i, 11, seed)));
      if (q >= 1) continue;
      const a = grain(i, 12, seed) * TAU,
        u = grain(i, 13, seed) * 2 - 1,
        w = Math.sqrt(1 - u * u),
        dx = Math.cos(a) * w,
        dy = Math.sin(a) * w,
        far = size * (1 + 1.8 * grain(i, 14, seed)) * (1 - Math.exp(-age * 2.4));
      fire.add(x + dx * far, y + dy * far, z + u * far, size * 0.02, 1, 0.6, 0.25, 1.4 * (1 - q), CELL.spark, 0, 2 + 7 * (1 - q), 0, 1, dx, dy, u);
    }
    if (!big) return;
    // plates, tumbling, that catch the fire's light
    for (let i = 0; i < 12; i++) {
      const a = grain(i, 21, seed) * TAU,
        u = grain(i, 22, seed) * 1.6 - 0.8,
        w = Math.sqrt(1 - u * u),
        far = size * (0.5 + 1.7 * grain(i, 23, seed)) * (1 - Math.exp(-age * 1.1)),
        lit = 0.14 + 0.5 * Math.exp(-age * 2.5);
      smoke.add(x + Math.cos(a) * w * far, y + Math.sin(a) * w * far, z + u * far, size * (0.02 + 0.045 * grain(i, 24, seed)), lit, lit * 0.8, lit * 0.65, 1 - step(0.75, 1, t), CELL.shard, a + age * (grain(i, 25, seed) - 0.5) * 7, 0.35 + 0.65 * Math.abs(Math.cos(age * 3 + i)), 1);
    }
    if (age < 0.7 && size > 150) fire.add(x, y, z, size * (0.5 + 3 * (1 - (1 - age / 0.7) ** 2)), 0.6, 0.5, 0.42, 0.13 * (1 - age / 0.7) ** 2, CELL.ring, seed);
  }
  end() {
    this.smoke.end();
    this.fire.end();
    this.bolts.end();
  }
}
