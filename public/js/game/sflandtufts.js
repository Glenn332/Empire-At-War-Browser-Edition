// The grass and low bushes of a land map, for eyes that go past them. The game's own stand all one way and are drawn from
// one side only, for a camera that always looks down from the south: flown past, they were dark slivers seen edge-on, and
// gone from behind. Here each card of grass turns to the eye where it stands (`cardsOf`, `grassOf`), lit as the ground
// under it is and of its brightness, and grows out of it with no line at its foot. Bushes, whose leaves are bent sheets,
// have each of those turned a way of its own and drawn from both sides (`tuftsOf`).
import * as THREE from 'three';
import { loadTextureCanvas } from '../dds.js';
import { lighting } from '../model.js';

// How much one way a plant's cards may face before they are turned (a share: 1 is all the same way).
const ONE_WAY = 0.5,
  TURN = 2.399963; // (the golden angle: no two near each other look the same way)

// How much one way the leaves of `geo` face.
function oneWay(geo) {
  const P = geo.attributes.position.array,
    I = geo.index?.array;
  if (!I) return 0;
  let x = 0,
    y = 0,
    all = 0;
  for (let i = 0; i + 2 < I.length; i += 3) {
    const [a, b, c] = [I[i] * 3, I[i + 1] * 3, I[i + 2] * 3],
      ux = P[b] - P[a],
      uy = P[b + 1] - P[a + 1],
      uz = P[b + 2] - P[a + 2],
      vx = P[c] - P[a],
      vy = P[c + 1] - P[a + 1],
      vz = P[c + 2] - P[a + 2],
      nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz;
    x += nx;
    y += ny;
    all += Math.hypot(nx, ny);
  }
  return all ? Math.hypot(x, y) / all : 0;
}

// Its leaves: the corners of each lot of triangles that share some.
function leavesOf(geo) {
  const I = geo.index.array,
    n = geo.attributes.position.count,
    up = Int32Array.from({ length: n }, (_, i) => i),
    top = i => {
      while (up[i] !== i) i = up[i] = up[up[i]];
      return i;
    };
  for (let i = 0; i + 2 < I.length; i += 3) up[top(I[i + 1])] = up[top(I[i + 2])] = top(I[i]);
  const cards = new Map();
  for (let i = 0; i < n; i++) {
    const k = top(i);
    if (!cards.has(k)) cards.set(k, []);
    cards.get(k).push(i);
  }
  return [...cards.values()];
}

// `geo` with its leaves turned, or null where they face all ways already.
export function tuftsOf(geo) {
  if (oneWay(geo) < ONE_WAY) return null;
  const P = geo.attributes.position.array,
    I = geo.index.array;
  const pos = new Float32Array(P),
    nrm = new Float32Array(P.length);
  let k = 0;
  for (const card of leavesOf(geo)) {
    // (about the middle of its foot, so it stands where it stood)
    const low = Math.min(...card.map(i => P[i * 3 + 2])),
      high = Math.max(...card.map(i => P[i * 3 + 2])),
      foot = card.filter(i => P[i * 3 + 2] <= low + (high - low) * 0.3),
      cx = foot.reduce((s, i) => s + P[i * 3], 0) / foot.length,
      cy = foot.reduce((s, i) => s + P[i * 3 + 1], 0) / foot.length,
      cos = Math.cos(k * TURN),
      sin = Math.sin(k++ * TURN);
    for (const i of card) {
      const dx = P[i * 3] - cx,
        dy = P[i * 3 + 1] - cy;
      pos[i * 3] = cx + dx * cos - dy * sin;
      pos[i * 3 + 1] = cy + dx * sin + dy * cos;
      nrm[i * 3 + 2] = 1;
    }
  }
  // (its other side is drawn as triangles of its own: one drawn from both sides is lit from below behind)
  const idx = new I.constructor(I.length * 2);
  idx.set(I);
  for (let i = 0; i + 2 < I.length; i += 3) {
    idx[I.length + i] = I[i];
    idx[I.length + i + 1] = I[i + 2];
    idx[I.length + i + 2] = I[i + 1];
  }
  const g = new THREE.BufferGeometry();
  for (const name in geo.attributes) g.setAttribute(name, geo.attributes[name]);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingBox();
  return g;
}

// The grass of `geo` as cards for the shader below, or null where it is not made of plain upright cards all facing one way:
// `position` the middle of a card's foot, `leaf` how far along it and how high over its foot a corner is, and how it is
// turned from the eye.
export function cardsOf(geo) {
  if (oneWay(geo) < 0.9) return null;
  const P = geo.attributes.position.array,
    U = geo.attributes.uv?.array,
    leaves = leavesOf(geo);
  if (!U || leaves.some(l => l.length !== 4)) return null;
  const at = [],
    leaf = [],
    uv = [],
    idx = [];
  leaves.forEach((card, k) => {
    const [a, b, c, d] = card.slice().sort((p, q) => P[p * 3 + 2] - P[q * 3 + 2]),
      mid = [0, 1, 2].map(i => (P[a * 3 + i] + P[b * 3 + i]) / 2),
      // (along its foot, from the left of its picture to the right)
      way = U[a * 2] < U[b * 2] ? 1 : -1,
      x = (P[b * 3] - P[a * 3]) * way,
      y = (P[b * 3 + 1] - P[a * 3 + 1]) * way,
      long = Math.hypot(x, y) || 1,
      twist = Math.sin((k + 1) * TURN) * 0.7;
    for (const i of [a, b, c, d]) {
      const dx = P[i * 3] - mid[0],
        dy = P[i * 3 + 1] - mid[1],
        dz = P[i * 3 + 2] - mid[2],
        along = (dx * x + dy * y) / long;
      at.push(...mid);
      leaf.push(along, i === a || i === b ? 0 : Math.hypot(dz, dx - (along * x) / long, dy - (along * y) / long), twist);
      uv.push(U[i * 2], U[i * 2 + 1]);
    }
    // (its corners in turn: foot, foot, and over each the head on its side)
    const o = k * 4,
      side = q => leaf[(o + q) * 3],
      over = Math.abs(side(2) - side(1)) < Math.abs(side(3) - side(1)) ? [2, 3] : [3, 2];
    idx.push(o, o + 1, o + over[0], o, o + over[0], o + over[1]);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(at), 3));
  g.setAttribute('leaf', new THREE.BufferAttribute(new Float32Array(leaf), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(idx);
  // (as far as it reaches whichever way it is turned)
  g.boundingBox = geo.boundingBox.clone().expandByScalar(20);
  return g;
}

// (gpu/programs-sf.js has its twin for WebGPU: change both together)
const VERT = `
  attribute vec3 leaf; attribute vec4 ground;
  varying vec2 vUv; varying vec3 vWorld; varying float vUp; varying vec4 vGround;
  void main() {
    vec3 at = (instanceMatrix * vec4(position, 1.0)).xyz, to = cameraPosition - at;
    float size = length(instanceMatrix[0].xyz), steep = clamp(to.z / max(length(to), 0.01), 0.0, 1.0);
    vec2 d = to.xy / max(length(to.xy), 0.01);
    float c = cos(leaf.z), s = sin(leaf.z);
    d = vec2(d.x * c - d.y * s, d.x * s + d.y * c);
    // (seen from above it leans away, so there is still a tuft to see)
    vec3 up = normalize(vec3(-d * steep * 1.2, 1.0 - 0.4 * steep));
    vWorld = at + (vec3(-d.y, d.x, 0.0) * leaf.x + up * leaf.y) * size;
    vUp = clamp(leaf.y / 10.0, 0.0, 1.0); vUv = uv; vGround = ground;
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
  }`;
const FRAG = `
  uniform sampler2D map; uniform float bright;
  uniform vec3 sunDir, sunColor, fillDir, fillColor, fillDir2, fillColor2, ambient, fogTint; uniform vec2 fogRange;
  uniform highp sampler2DShadow shadowMap; uniform mat4 shadowMatrix; uniform float shadowOn, shadowTexel;
  varying vec2 vUv; varying vec3 vWorld; varying float vUp; varying vec4 vGround;
  float sunlit(vec3 wp) {
    if (shadowOn < 0.5) return 1.0;
    vec3 p = (shadowMatrix * vec4(wp + vec3(0.0, 0.0, 3.0), 1.0)).xyz;
    if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 1.0;
    vec2 e = min(p.xy, 1.0 - p.xy);
    return mix(1.0, mix(0.5, 1.0, texture(shadowMap, vec3(p.xy, p.z - 0.0015))), smoothstep(0.0, 0.05, min(e.x, e.y)));
  }
  void main() {
    vec4 t = texture2D(map, vUv);
    float a = t.a * smoothstep(0.0, 0.25, vUp);
    if (a < 0.2) discard;
    float far = distance(cameraPosition, vWorld);
    // (no brighter on snow, 0.9 and up: flowers there glowed)
    vec3 own = t.rgb * bright * min(dot(vGround.rgb, vec3(0.299, 0.587, 0.114)), 0.62);
    vec3 c = mix(vGround.rgb, own, (0.3 + 0.55 * vUp) * (1.0 - 0.6 * smoothstep(700.0, 3200.0, far))) * (0.78 + 0.34 * vUp);
    vec3 light = ambient + fillColor * max(fillDir.z, 0.0) + fillColor2 * max(fillDir2.z, 0.0) + sunColor * max(sunDir.z, 0.0);
    c *= light * sunlit(vWorld) * vGround.a;
    float haze = fogRange.y > 0.0 ? clamp((fogRange.y - far) / max(1.0, fogRange.y - fogRange.x), 0.0, 1.0) : 1.0;
    gl_FragColor = vec4(mix(fogTint, c, haze), a);
  }`;

// The mean colour of a picture (0 to 1 each) where it can be seen, or null.
const means = new Map();
function meanOf(name) {
  if (!means.has(name))
    means.set(
      name,
      loadTextureCanvas(name)
        .then(cv => {
          const small = document.createElement('canvas');
          small.width = small.height = 16;
          const g = small.getContext('2d', { willReadFrequently: true });
          g.imageSmoothingQuality = 'high';
          g.drawImage(cv, 0, 0, 16, 16);
          const d = g.getImageData(0, 0, 16, 16).data,
            sum = [0, 0, 0, 0];
          for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 4; k++) sum[k] += (k < 3 ? d[i + k] / 255 : 1) * d[i + 3];
          return sum[3] ? sum.slice(0, 3).map(v => v / sum[3]) : null;
        })
        .catch(() => null)
    );
  return means.get(name);
}

// Whether a picture is of a plant in flower: heads of another colour over green, or bright red ones all over. Twigs, dry
// grass and reeds are of their colour from the foot up, or have little green.
const blooms = new Map();
export function bloomsOf(name) {
  if (!blooms.has(name))
    blooms.set(
      name,
      loadTextureCanvas(name)
        .then(cv => {
          const N = 64,
            small = document.createElement('canvas');
          small.width = small.height = N;
          const g = small.getContext('2d', { willReadFrequently: true });
          g.imageSmoothingQuality = 'high';
          g.drawImage(cv, 0, 0, N, N);
          return inFlower(g.getImageData(0, 0, N, N).data, N);
        })
        .catch(() => false)
    );
  return blooms.get(name);
}
function inFlower(d, N) {
  const seen = [];
  for (let i = 0; i < N * N; i++) if (d[i * 4 + 3] > 90) seen.push(i);
  if (!seen.length) return false;
  const y0 = Math.floor(seen[0] / N),
    tall = Math.floor(seen[seen.length - 1] / N) + 1 - y0,
    head = { all: 0, petal: 0 },
    foot = { all: 0, petal: 0, green: 0 };
  let red = 0;
  for (const i of seen) {
    const [r, g, b] = [d[i * 4], d[i * 4 + 1], d[i * 4 + 2]],
      most = Math.max(r, g, b),
      vivid = most > 90 && most - Math.min(r, g, b) > 0.3 * most,
      petal = vivid && (r > 1.25 * g || b > 1.12 * g || (r > 1.05 * g && r > 130 && b < 0.45 * r)),
      y = Math.floor(i / N) - y0,
      part = y < 0.4 * tall ? head : y >= 0.6 * tall ? foot : null;
    if (vivid && r > 2 * g) red++;
    if (!part) continue;
    part.all++;
    if (petal) part.petal++;
    if (part === foot && g >= r && g > b) foot.green++;
  }
  return red > 0.2 * seen.length || (head.petal > 0.15 * head.all && foot.petal < 0.1 * foot.all && foot.green > 0.6 * foot.all);
}

// `at(x, y)`: whether a map's ground lies in snow or ice there, or is a bare patch with that all round it.
export function snowOf(land) {
  const t = land.source.terrain,
    white = t.layers.map(L => /snow|frost|(^|_)ice/i.test(L?.texture || '')),
    on = (x, y) => white[t.layerIndex[land.grid.cellAt(x, y)]];
  if (!white.some(Boolean)) return () => false;
  return (x, y) => {
    if (on(x, y)) return true;
    let n = 0;
    for (let k = 0; k < 8; k++) if (on(x + Math.cos((k * Math.PI) / 4) * 120, y + Math.sin((k * Math.PI) / 4) * 120)) n++;
    return n > 4;
  };
}

// What the ground looks like under each of a map's plants: `at(x, y)` its mean colour and how light it lies there.
export async function groundUnder(land) {
  const t = land.source.terrain,
    colour = await Promise.all(
      t.layers.map(async (L, i) => {
        const c = L?.texture && t.layerIndex.includes(i) ? await meanOf(L.texture) : null;
        return (c || [0.4, 0.38, 0.32]).map((v, k) => v * (L?.diffuse?.[k] ?? 1));
      })
    );
  return (x, y) => {
    const c = land.grid.cellAt(x, y);
    return [...colour[t.layerIndex[c]], Math.min(1, t.shade[c] / 254)];
  };
}

// What `cardsOf` cards are drawn with, their picture being `name` (`map` once loaded).
export async function grassOf(name, map) {
  const c = (await meanOf(name)) || [0.4, 0.4, 0.3],
    { sunDir, sunColor, fillDir, fillColor, fillDir2, fillColor2, ambient, fogTint, fogRange, shadowMap, shadowMatrix, shadowOn, shadowTexel } = lighting;
  return new THREE.ShaderMaterial({
    name: 'sfTuft',
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      map: { value: map },
      bright: { value: 1 / Math.max(0.05, c[0] * 0.299 + c[1] * 0.587 + c[2] * 0.114) },
      ...{ sunDir, sunColor, fillDir, fillColor, fillDir2, fillColor2, ambient, fogTint, fogRange, shadowMap, shadowMatrix, shadowOn, shadowTexel }
    },
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: true
  });
}
