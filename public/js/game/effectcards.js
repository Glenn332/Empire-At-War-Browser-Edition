// Fire, smoke, sparks and scorches as cards, for the effects a mode asks for in <Battle_Effects> (flighteffects.js). Their
// pictures are painted here when a battle first needs them, so a mod brings no files for them. All of one kind are drawn in one
// go: smoke hides what is behind it, fire is light. The WebGPU twin is effectCard in gpu/programs-space.js.
import * as THREE from 'three';
import { clamp, easedBetween } from './groundshape.js';

const CELL = 192, // dots along each side of a picture
  COLUMNS = 4,
  ROWS = 3;
// Where each picture is on the sheet. (There are four of smoke and four of fire, no two alike.)
export const PICTURE = { smoke: 0, fire: 4, spark: 8, scorch: 9, ring: 10 };
const MOST = { smoke: 2400, fire: 2400 };

// ---- the pictures: how hot (or how lit) and how thick each is at a place, -1 to 1 each way and y up ----

// A number from 0 to 1, the same each time for the same three.
function grain(x, y, seed) {
  let value = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 2147483647)) | 0;
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  return ((value ^ (value >>> 16)) >>> 0) / 4294967296;
}
function noise(x, y, seed) {
  const column = Math.floor(x),
    row = Math.floor(y),
    across = easedBetween(0, 1, x - column),
    up = easedBetween(0, 1, y - row),
    low = grain(column, row, seed) * (1 - across) + grain(column + 1, row, seed) * across,
    high = grain(column, row + 1, seed) * (1 - across) + grain(column + 1, row + 1, seed) * across;
  return low * (1 - up) + high * up;
}
function cloud(x, y, seed) {
  let sum = 0;
  for (let layer = 0, share = 0.5, fine = 1; layer < 4; layer++, share *= 0.5, fine *= 2.03)
    sum += noise(x * fine, y * fine, seed + layer) * share;
  return sum / 0.9375;
}

// heaped billows, lit from above
function smokeAt(x, y, seed) {
  const bentX = x + (cloud(x * 2 + 9, y * 2, seed) - 0.5) * 0.7,
    bentY = y + (cloud(x * 2, y * 2 + 9, seed) - 0.5) * 0.7,
    lump = cloud(bentX * 2.6 + 20, bentY * 2.6 + 20, seed + 9),
    away = Math.hypot(x, y);
  return [
    clamp(0.25 + 0.55 * lump + 0.25 * y),
    easedBetween(0, 0.55, 1 - away - (1 - lump) * 0.55) * (0.55 + 0.45 * lump) * easedBetween(1, 0.75, away)
  ];
}
// bright folds with darker ones between them, and a torn edge
function fireAt(x, y, seed) {
  const bentX = x + (cloud(x * 2.4 + 5, y * 2.4, seed) - 0.5) * 0.8,
    bentY = y + (cloud(x * 2.4, y * 2.4 + 5, seed) - 0.5) * 0.8,
    fold = 1 - Math.abs(2 * cloud(bentX * 2.4 + 30, bentY * 2.4 + 30, seed + 7) - 1),
    away = Math.hypot(x, y);
  return [
    clamp((fold ** 3 * 1.25 + 0.12) * (1.1 - 0.7 * away)),
    easedBetween(0, 0.4, 1 - away - 0.5 * cloud(x * 3 + 40, y * 3, seed + 2)) * easedBetween(1, 0.8, away)
  ];
}
function sparkAt(x, y) {
  const thick = easedBetween(1, 0, Math.abs(x) * 5) * easedBetween(1, 0.2, Math.abs(y));
  return [thick, thick];
}
function scorchAt(x, y, seed) {
  const away = Math.hypot(x, y);
  return [0.15, easedBetween(0, 0.6, 1 - away - 0.55 * cloud(x * 3 + 3, y * 3 + 3, seed)) * easedBetween(1, 0.8, away)];
}
// (torn, as a perfect circle looks like a mark on the glass)
function ringAt(x, y, seed) {
  const away = Math.hypot(x, y),
    off = Math.abs(away - 0.6 - 0.3 * cloud(x * 1.6 + 7, y * 1.6 + 7, seed + 4)),
    thick = easedBetween(0.16, 0, off) * easedBetween(0.3, 0.72, cloud(x * 2.6 + 5, y * 2.6 + 5, seed)) * easedBetween(1, 0.9, away);
  return [thick, thick];
}
const PAINTERS = [smokeAt, smokeAt, smokeAt, smokeAt, fireAt, fireAt, fireAt, fireAt, sparkAt, scorchAt, ringAt];

let sheet = null;
function paintSheet() {
  const wide = CELL * COLUMNS,
    dots = new Uint8Array(wide * CELL * ROWS * 4);
  PAINTERS.forEach((paint, picture) => {
    for (let row = 0; row < CELL; row++)
      for (let column = 0; column < CELL; column++) {
        const x = ((column + 0.5) / CELL) * 2 - 1,
          y = ((row + 0.5) / CELL) * 2 - 1,
          [hot, thick] = paint(x, y, picture * 37 + 5),
          at = ((((picture / COLUMNS) | 0) * CELL + row) * wide + (picture % COLUMNS) * CELL + column) * 4;
        dots[at] = hot * 255;
        // (nothing at its edge: drawn small, a picture shows a little of the ones beside it)
        dots[at + 1] = thick * easedBetween(1, 0.9, Math.max(Math.abs(x), Math.abs(y))) * 255;
        dots[at + 3] = 255;
      }
  });
  const texture = new THREE.DataTexture(dots, wide, CELL * ROWS, THREE.RGBAFormat);
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

// ---- the cards ----

const FIELDS = ['center', 'tint', 'shape', 'way'];
// center: its middle and half its width. tint: its colour and how thick it is. shape: its turn, its picture, how tall it is for
// its width, and how much it hides. way: the way it runs or faces, and which: 0 neither, 1 it runs along it, 2 it lies flat on it.
const VERTEX = `attribute vec4 center; attribute vec4 tint; attribute vec4 shape; attribute vec4 way;
  varying vec2 vUv; varying vec4 vTint; varying float vHides;
  void main() {
    vUv = (vec2(mod(shape.y, ${COLUMNS}.0), floor(shape.y / ${COLUMNS}.0)) + position.xy * 0.49 + 0.5) / vec2(${COLUMNS}.0, ${ROWS}.0);
    vTint = tint; vHides = shape.w;
    vec2 q = position.xy * center.w * vec2(1.0, shape.z);
    float c = cos(shape.x), s = sin(shape.x);
    vec4 at = viewMatrix * vec4(center.xyz, 1.0);
    if (way.w > 1.5) {
      vec3 n = way.xyz, e = normalize(sqrt(n.z * n.z) > 0.98 ? vec3(1.0, 0.0, 0.0) : vec3(-n.y, n.x, 0.0)), f = cross(n, e);
      at = viewMatrix * vec4(center.xyz + e * (q.x * c - q.y * s) + f * (q.x * s + q.y * c), 1.0);
    } else {
      vec2 up = vec2(-s, c); float tall = 1.0;
      if (way.w > 0.5) { vec2 run = (viewMatrix * vec4(way.xyz, 0.0)).xy; float l = length(run); if (l > 0.05) up = run / l; tall = max(l, 0.4); }
      at.xy += vec2(up.y, -up.x) * q.x + up * q.y * tall;
    }
    gl_Position = projectionMatrix * at; }`;
const FRAGMENT = `uniform sampler2D map; varying vec2 vUv; varying vec4 vTint; varying float vHides;
  void main() {
    vec4 t = texture2D(map, vUv);
    float a = clamp(t.g * vTint.a, 0.0, 1.0), hot = clamp((0.88 - vHides) * 20.0, 0.0, 1.0) * t.r * t.r * t.r;
    gl_FragColor = vec4((vTint.rgb * (0.3 + 0.9 * t.r) + vec3(1.0, 0.72, 0.36) * hot) * a, a * vHides); }`;

const NO_WAY = { x: 0, y: 0, z: 1 };

class CardBatch {
  constructor(most, order) {
    this.most = most;
    this.count = 0;
    const geometry = (this.geometry = new THREE.InstancedBufferGeometry());
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.fields = FIELDS.map(name => {
      const field = new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4).setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(name, field);
      return field;
    });
    geometry.instanceCount = 0;
    const material = new THREE.ShaderMaterial({
      name: 'effectCard',
      uniforms: { map: { value: (sheet ||= paintSheet()) } },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
  }

  // size: half its width. hides: how much of what is behind it, 0 for light alone. along: the way it runs; on: the way the
  // hull or ground faces that it lies on.
  add(x, y, z, size, [red, green, blue], thick, picture, { turn = 0, tall = 1, hides = 0, along = null, on = null } = {}) {
    if (this.count >= this.most || !(thick > 0.004)) return;
    const i = this.count++,
      [centers, tints, shapes, ways] = this.fields,
      way = along || on || NO_WAY;
    centers.setXYZW(i, x, y, z, size);
    tints.setXYZW(i, red, green, blue, thick);
    shapes.setXYZW(i, turn, picture, tall, hides);
    ways.setXYZW(i, way.x, way.y, way.z, along ? 1 : on ? 2 : 0);
  }

  end() {
    this.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    for (const field of this.count ? this.fields : []) {
      field.clearUpdateRanges();
      field.addUpdateRange(0, this.count * 4);
      field.needsUpdate = true;
    }
    this.count = 0;
  }
}

export class EffectCards {
  constructor(scene) {
    this.scene = scene;
    this.smoke = new CardBatch(MOST.smoke, 4.6);
    this.fire = new CardBatch(MOST.fire, 5.1);
    scene.add(this.smoke.mesh, this.fire.mesh);
  }

  end() {
    this.smoke.end();
    this.fire.end();
  }

  dispose() {
    for (const { mesh, geometry } of [this.smoke, this.fire]) {
      this.scene.remove(mesh);
      geometry.dispose();
      mesh.material.dispose();
    }
  }
}
