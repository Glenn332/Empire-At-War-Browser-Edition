// The lines a jumping ship is smeared into (sfhyperfx.js): what is drawn of it while it moves too fast to be seen whole.
// A camera's shutter turns each bright place on a hull into a line as long as the hull moved while it was open, so the
// lines start from places spread over the ship's own hull, lit as the hull is, and from its engines.
import * as THREE from 'three';
import { engineNozzlesForUnit, starfighterProfileForType } from './sfdefs.js';
import { craftLook } from './sfcraftlook.js';
import { craftEngines } from './sfengines.js';
import { getModelData } from '../model.js';

// How many places are kept of a model. A ship is drawn with as many of them as its size on screen needs, from the first.
export const PLACES = 128;
const FLOATS = 6; // each: where (x forward, y left, z up, before the ship's scale) and which way its hull faces there

const hash = k => {
  const s = Math.sin(k * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

// A bone's rest matrix in the model's space (3x4, by rows).
function restOf(model, i, made) {
  if (made[i]) return made[i];
  const b = model.bones?.[i],
    m = b?.matrix || [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
  if (!b || b.parent < 0 || b.parent === i) return (made[i] = m);
  const p = restOf(model, b.parent, made),
    r = new Array(12);
  for (let y = 0; y < 3; y++) {
    for (let x = 0; x < 3; x++) r[y * 4 + x] = p[y * 4] * m[x] + p[y * 4 + 1] * m[4 + x] + p[y * 4 + 2] * m[8 + x];
    r[y * 4 + 3] = p[y * 4] * m[3] + p[y * 4 + 1] * m[7] + p[y * 4 + 2] * m[11] + p[y * 4 + 3];
  }
  return (made[i] = r);
}

const NOT_PAINT = /additive|alpha|shadow|shield|heat|collision/i;
const NOT_HULL = /(^|[\s_-])(SHADOW|LIGHTS?|BLAST|SHIELD|STEALTH|GLOW)($|[\s_-\d])|COLLISION|_ALT[1-9]/i;

// Places spread evenly over a model's hull, in an order where the first few already cover all of it.
function placesOf(model) {
  const tris = [],
    sums = [],
    made = [];
  let area = 0;
  for (const mesh of model.meshes || []) {
    // (its `collision` mark is on many a hull that is drawn, as well as on what only stops shots)
    if (mesh.hidden || NOT_HULL.test(mesh.name || '')) continue;
    const bone = restOf(model, mesh.bone, made);
    for (const sub of mesh.subs || []) {
      const g = sub.geometry,
        I = g?.indices,
        P = g?.vertices?.pos;
      if (!I || !P || NOT_PAINT.test(sub.material?.shader || '')) continue;
      const m = /RSkin|B4I4/.test(g.format || '') ? null : bone;
      // (a very fine model: every so many of its triangles is plenty)
      const step = 3 * Math.max(1, Math.floor(I.length / 3 / 4000));
      for (let i = 0; i + 2 < I.length; i += step) {
        const v = [];
        for (let k = 0; k < 3; k++) {
          const j = I[i + k] * 3,
            x = P[j],
            y = P[j + 1],
            z = P[j + 2];
          // (forward is the model's -y and left its x, as Unit.localOf)
          if (m) v.push(-(m[4] * x + m[5] * y + m[6] * z + m[7]), m[0] * x + m[1] * y + m[2] * z + m[3], m[8] * x + m[9] * y + m[10] * z + m[11]);
          else v.push(-y, x, z);
        }
        const ax = v[3] - v[0],
          ay = v[4] - v[1],
          az = v[5] - v[2],
          bx = v[6] - v[0],
          by = v[7] - v[1],
          bz = v[8] - v[2],
          nx = ay * bz - az * by,
          ny = az * bx - ax * bz,
          nz = ax * by - ay * bx,
          a = Math.hypot(nx, ny, nz);
        if (!(a > 0)) continue;
        area += a * step;
        tris.push([(v[0] + v[3] + v[6]) / 3, (v[1] + v[4] + v[7]) / 3, (v[2] + v[5] + v[8]) / 3, nx / a, ny / a, nz / a]);
        sums.push(area);
      }
    }
  }
  if (!tris.length) return null;
  // (some models are wound the other way round: a hull faces away from its middle more than toward it)
  const mid = [0, 1, 2].map(k => tris.reduce((s, t) => s + t[k], 0) / tris.length);
  let away = 0;
  tris.forEach((t, i) => (away += (sums[i] - (sums[i - 1] || 0)) * ((t[0] - mid[0]) * t[3] + (t[1] - mid[1]) * t[4] + (t[2] - mid[2]) * t[5])));
  const out = new Float32Array(PLACES * FLOATS);
  for (let i = 0; i < PLACES; i++) {
    // (steps of the golden ratio: however many are taken, they are spread out)
    const want = ((i * 0.6180339887 + 0.37) % 1) * area;
    let lo = 0,
      hi = sums.length - 1;
    while (lo < hi) {
      const at = (lo + hi) >> 1;
      if (sums[at] < want) lo = at + 1;
      else hi = at;
    }
    out.set(tris[lo], i * FLOATS);
    if (away < 0) for (let k = 3; k < 6; k++) out[i * FLOATS + k] *= -1;
  }
  return out;
}

// With no model to read (a test, a ship whose model is still coming): places over a box the ship's size.
function boxPlaces(L, W, H) {
  const out = new Float32Array(PLACES * FLOATS);
  for (let i = 0; i < PLACES; i++) {
    const a = hash(i) * Math.PI * 2;
    out.set([(hash(i + 200) * 2 - 1) * L, Math.cos(a) * W * 0.8, Math.sin(a) * H * 0.8, 0, Math.cos(a), Math.sin(a)], i * FLOATS);
  }
  return out;
}

const kept = new WeakMap();
// The places on ship u's hull, { at, scale }: multiply by its scale.
export function hullPlaces(u, L, W, H) {
  const name = u.rawModel ? null : u.type?.str?.('Space_Model_Name'),
    model = u.rawModel || (name ? getModelData(name) : null);
  if (model?.meshes) {
    let p = kept.get(model);
    if (p === undefined) kept.set(model, (p = placesOf(model)));
    if (p) return { at: p, scale: u.scale || 1 };
  }
  return { at: boxPlaces(L, W, H), scale: 1 };
}

const MOST_ENGINES = 14;
// Where its engines are, in units from its middle, how wide each glows, and their colour.
export function enginePlaces(u, L, W) {
  let list = [],
    tint = [0.5, 0.72, 1];
  if (u.isFighter && u.type?.str) {
    list = engineNozzlesForUnit(u) || [];
    tint = craftLook(u.type)?.engine || starfighterProfileForType(u.type)?.engColor || tint;
  } else {
    const s = u.scale || 1;
    list = (u.rawModel && craftEngines(u.rawModel)?.sets?.[0]?.open.map(p => ({ x: p.x * s, y: p.y * s, z: p.z * s }))) || (u.engineGlows || []).map(g => g.local);
  }
  // (those at the back only: a hull has other lights, and side thrusters)
  const back = Math.min(0, ...list.map(p => p.x)) * 0.5;
  list = list.filter(p => p.x < 0 && p.x <= back);
  if (!list.length) list = [{ x: -L * 0.95, y: W * 0.22, z: 0 }, { x: -L * 0.95, y: -W * 0.22, z: 0 }];
  if (list.length > MOST_ENGINES) list = list.filter((_, i) => i % Math.ceil(list.length / MOST_ENGINES) === 0);
  return { list, tint, size: Math.max(0.6, (W * 0.34) / Math.sqrt(list.length)) };
}

// (its WebGPU twin is sfStreak in gpu/programs-sf.js: change both together)
// A soft line from `lineAt` along `lineWay`, never narrower than a pixel or two (`lineLook.y` of its distance): one that
// would be is drawn that wide and fainter. Seen end on it is a round dot. Its light fades to both ends, and toward the
// first by `lineLook.x` more; `lineLook.z` is how much it hides what is behind it.
const VERT = `attribute vec4 lineAt; attribute vec4 lineWay; attribute vec4 lineTint; attribute vec4 lineLook;
  varying vec3 vP; varying vec4 vTint; varying vec2 vLook;
  void main() {
    vec3 A = (viewMatrix * vec4(lineAt.xyz, 1.0)).xyz, B = A + (viewMatrix * vec4(lineWay.xyz, 0.0)).xyz;
    float near = -4.0;
    if (A.z > near && B.z < near) A = mix(A, B, (A.z - near) / (A.z - B.z));
    else if (B.z > near && A.z < near) B = mix(B, A, (B.z - near) / (B.z - A.z));
    vec3 w = B - A, eye = normalize(mix(A, B, 0.5)), side = cross(w, eye);
    float sl = length(side);
    side = sl > 1e-4 ? side / sl : vec3(1.0, 0.0, 0.0);
    vec3 up = cross(eye, side); if (dot(up, w) < 0.0) up = -up;
    float sa = max(lineAt.w, -A.z * lineLook.y), sb = max(lineAt.w, -B.z * lineLook.y), s = mix(sa, sb, position.y);
    float dim = mix(0.4 + 0.6 * lineAt.w / sa, 0.4 + 0.6 * lineAt.w / sb, position.y);
    vP = vec3(position.x, position.y, abs(dot(w, up)) / max(max(sa, sb), 1e-4));
    vTint = vec4(lineTint.rgb, lineTint.a * dim); vLook = lineLook.xz;
    vec3 at = mix(A - up * sa, B + up * sb, position.y) + side * position.x * s;
    gl_Position = projectionMatrix * vec4(at, 1.0); }`;
const FRAG = `varying vec3 vP; varying vec4 vTint; varying vec2 vLook;
  void main() {
    float n = vP.z + 2.0, y = vP.y * n, cap = min(1.0, n * 0.5), soft = max(1.0, n * 0.22);
    float ends = clamp(y / soft, 0.0, 1.0) * clamp((n - y) / soft, 0.0, 1.0);
    float q = 1.0 - vP.x * vP.x;
    float a = vTint.a * q * q * ends * (2.0 - ends) * mix(1.0, vP.y, vLook.x) * cap;
    gl_FragColor = vec4(vTint.rgb * a, clamp(a * vLook.y, 0.0, 1.0)); }`;

const ATTRS = ['lineAt', 'lineWay', 'lineTint', 'lineLook'];
// Every line of every jumping ship, in one draw.
export class Streaks {
  constructor(max = 6000) {
    this.max = max;
    this.count = 0;
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.arrays = ATTRS.map(() => new Float32Array(max * 4));
    this.attrs = ATTRS.map((name, k) => {
      const a = new THREE.InstancedBufferAttribute(this.arrays[k], 4).setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(name, a);
      return a;
    });
    geo.instanceCount = 0;
    this.mesh = new THREE.Mesh(
      geo,
      new THREE.ShaderMaterial({
        name: 'sfStreak',
        vertexShader: VERT,
        fragmentShader: FRAG,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
        blendSrcAlpha: THREE.ZeroFactor,
        blendDstAlpha: THREE.OneFactor
      })
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5.5;
    this.mesh.visible = false;
  }
  begin() {
    this.count = 0;
  }
  // A line from (x, y, z), (wx, wy, wz) long, `size` half its width, at least `least` of its distance (0.00075 is a pixel
  // across). `solid` 0 only adds light, 1 hides what is behind it. `tail` 1 fades it all the way to its first end.
  add(x, y, z, wx, wy, wz, size, r, g, b, a, solid = 0, tail = 0, least = 0.0006) {
    if (this.count >= this.max || !(a > 0.003)) return;
    const i = this.count++ * 4,
      [A, W, T, K] = this.arrays;
    A[i] = x;
    A[i + 1] = y;
    A[i + 2] = z;
    A[i + 3] = size;
    W[i] = wx;
    W[i + 1] = wy;
    W[i + 2] = wz;
    T[i] = r;
    T[i + 1] = g;
    T[i + 2] = b;
    T[i + 3] = a;
    K[i] = tail;
    K[i + 1] = least;
    K[i + 2] = solid;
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
