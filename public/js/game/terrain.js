import * as THREE from 'three';
import { skyAtlas } from '../skyreflect.js';
import { ScenePicture } from '../scenepicture.js';
import { lighting, gameEffectMaterial } from '../model.js';
import { loadDDS, loadTexture, textureFound, whiteTexture } from '../dds.js';
import { buildMips, dxt3To5, encodeDXT, halved, mipsFit } from '../ddsmips.js';
import { gfx } from '../gfx.js';
import { DEPTHS_GLSL } from './grounddepths.js';
import { HAZE_LAYERS_GLSL } from './hazelayers.js';
import { DETAILED_LAYER_GLSL } from './grounddetail.js';
import { FINISH_GLSL } from './groundfinish.js';
import { loadModEffect, loadGameEffect, alphaBlendedEffect, CHANGING_VALUES } from '../d3d9/material.js';

export const CELL = 20;
const TILE = 512;
const SLOTS = 64;

const VERT = `
  in vec4 layers; in vec2 corner; in float shade;
  out vec2 vCorner; out vec3 vNormal; out vec3 vWorld; out float vShade; flat out vec4 vLayers;
  void main() {
    vCorner = corner; vLayers = layers; vShade = shade;
    vNormal = normal; vWorld = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

// How one of its pictures is laid and lit. A battle flown over the land can have another one (grounddetail.js).
const LAYER = `
  vec3 layer(float slot) {
    int i = int(slot + 0.5);
    vec3 U = texU[i].xyz, V = texV[i].xyz;
    vec3 at = vec3(dot(U, vWorld), dot(V, vWorld), slot);
    vec2 gx = vec2(dot(U, dPx), dot(V, dPx)), gy = vec2(dot(U, dPy), dot(V, dPy));
    vec4 t = textureGrad(map, at, gx, gy);
    vec3 b = textureGrad(bump, at, gx, gy).xyz * 2.0 - 1.0;
    if (nearK > 0.0) {
      vec3 fine = vec3(at.xy * 7.0, slot);
      vec3 tf = textureGrad(map, fine, gx * 7.0, gy * 7.0).rgb, avg = textureLod(map, at, 9.0).rgb;
      const vec3 Y = vec3(0.299, 0.587, 0.114);
      t.rgb *= mix(1.0, clamp(dot(tf, Y) / max(dot(avg, Y), 0.04), 0.55, 1.6), nearK);
      vec3 bd = textureGrad(bump, fine, gx * 7.0, gy * 7.0).xyz * 2.0 - 1.0;
      b = normalize(b + vec3(bd.xy, 0.0) * nearK * 0.8);
    }
    vec3 T = normalize(vec3(U.xy, -dot(U.xy, n.xy) / n.z)), B = normalize(vec3(V.xy, -dot(V.xy, n.xy) / n.z));
    vec3 L = normalize(vec3(dot(sunDir, T), dot(sunDir, B), dot(sunDir, n)));
    vec3 h = normalize(toEye + sunDir), H = normalize(vec3(dot(h, T), dot(h, B), dot(h, n)));
    float shine = clamp(dot(b, H), 0.0, 1.0); shine *= shine; shine *= shine; shine *= shine; shine *= shine;
    return t.rgb * (sunColor * clamp(dot(b, L), 0.0, 1.0) + soft) * matDiffuse[i] + t.a * shine * 0.5 * sunColor * matSpecular[i];
  }`;

// finish: what a battle flown over the land has laid over it (groundfinish.js), or null
const fragmentWith = (layer, finish = null) => `
  precision highp sampler2DArray;
  uniform sampler2DArray map, bump;
  uniform vec4 texU[${SLOTS}], texV[${SLOTS}];
  uniform vec3 matDiffuse[${SLOTS}], matSpecular[${SLOTS}];
  uniform sampler2D fog, clouds; uniform float side, detail; uniform vec3 cloudAt;
  uniform vec4 glowAt[8], glowTint[8], occAt[16];
  uniform vec3 sunDir, sunColor, fillDir, fillColor, fillDir2, fillColor2, ambient, fogTint; uniform vec2 fogRange;
  ${DEPTHS_GLSL}
  uniform highp sampler2DShadow shadowMap; uniform mat4 shadowMatrix; uniform float shadowOn, shadowTexel, shadowBias; uniform vec3 shadowTint;${finish ? `\n  ${finish.declared}` : ''}
  // (what is in shadow is multiplied by the map's shadow colour, as in the original game)
  float sunlit(vec3 wp) {
    if (shadowOn < 0.5) return 1.0;
    vec3 p = (shadowMatrix * vec4(wp + vec3(0.0, 0.0, 1.5), 1.0)).xyz;
    if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 1.0;
    float d = p.z - shadowBias, o = shadowTexel * 1.3, s = texture(shadowMap, vec3(p.xy, d));
    s += texture(shadowMap, vec3(p.xy + vec2(-o, -o), d)) + texture(shadowMap, vec3(p.xy + vec2(o, -o), d)) + texture(shadowMap, vec3(p.xy + vec2(-o, o), d)) + texture(shadowMap, vec3(p.xy + vec2(o, o), d));
    vec2 e = min(p.xy, 1.0 - p.xy);
    return mix(1.0, s / 5.0, smoothstep(0.0, 0.05, min(e.x, e.y)));
  }
  in vec2 vCorner; in vec3 vNormal; in vec3 vWorld; in float vShade; flat in vec4 vLayers;
  out vec4 outColor;
  vec3 n, toEye, dPx, dPy, soft;
  float nearK;
${layer}
  void main() {
    n = normalize(vNormal); toEye = normalize(cameraPosition - vWorld);
    dPx = dFdx(vWorld); dPy = dFdy(vWorld);
    nearK = detail * (1.0 - smoothstep(25.0, 260.0, distance(cameraPosition, vWorld)));
    float deepShare = shadeShare(vWorld);
    soft = mix(ambient, deepShade.rgb, deepShare) + (fillColor * max(dot(n, fillDir), 0.0) + fillColor2 * max(dot(n, fillDir2), 0.0)) * (1.0 - deepShare);${finish?.read || ''}
    vec3 c;
    if (vLayers.x == vLayers.y && vLayers.x == vLayers.z && vLayers.x == vLayers.w) c = layer(vLayers.x);
    else {
      vec4 w = vec4((1.0 - vCorner.x) * (1.0 - vCorner.y), vCorner.x * (1.0 - vCorner.y), (1.0 - vCorner.x) * vCorner.y, vCorner.x * vCorner.y);
      if (vLayers.y == vLayers.x) { w.x += w.y; w.y = 0.0; }
      if (vLayers.z == vLayers.x) { w.x += w.z; w.z = 0.0; } else if (vLayers.z == vLayers.y) { w.y += w.z; w.z = 0.0; }
      if (vLayers.w == vLayers.x) { w.x += w.w; w.w = 0.0; } else if (vLayers.w == vLayers.y) { w.y += w.w; w.w = 0.0; } else if (vLayers.w == vLayers.z) { w.z += w.w; w.w = 0.0; }
      c = vec3(0.0);
      if (w.x > 0.004) c += layer(vLayers.x) * w.x;
      if (w.y > 0.004) c += layer(vLayers.y) * w.y;
      if (w.z > 0.004) c += layer(vLayers.z) * w.z;
      if (w.w > 0.004) c += layer(vLayers.w) * w.w;
    }
    ${finish ? 'vec3 shade ' : 'c *'}= texture(clouds, (vWorld.xy + cloudAt.xy) / cloudAt.z).rgb * mix(max(shadowTint, vec3(0.0)), vec3(1.0), sunlit(vWorld));${finish ? '\n    c *= shade;' : ''}${finish?.applied || ''}
    vec3 glow = vec3(0.0);
    for (int i = 0; i < 8; i++) {
      vec4 G = glowAt[i];
      if (G.w <= 0.0) continue;
      float d = distance(vWorld, G.xyz) / G.w;
      if (d < 1.0) glow += glowTint[i].rgb * glowTint[i].a * (1.0 - d) * (1.0 - d);
    }
    float occ = 1.0;
    for (int i = 0; i < 16; i++) {
      vec4 O = occAt[i];
      if (O.z <= 0.0) continue;
      float d = distance(vWorld.xy, O.xy) / O.z;
      if (d < 1.0) occ *= 1.0 - O.w * (1.0 - d) * (1.0 - d);
    }
    c = c * occ + glow * (vec3(0.35) + c);
    float seen = texture(fog, vWorld.xy / side).r;
    float clear = fogRange.y > 0.0 ? clamp((fogRange.y - distance(cameraPosition, vWorld)) / max(1.0, fogRange.y - fogRange.x), 0.0, 1.0) : 1.0;
    outColor = vec4(inHaze(c * vShade * mix(0.3, 1.0, seen), vWorld, clear), 1.0);
  }`;

function texturePlanes(L) {
  const k = 1 / (L.tile > 0 ? L.tile : 215),
    s = Math.sin(L.tilt || 0),
    c = Math.cos(L.tilt || 0),
    S = Math.sin(L.turn || 0),
    C = Math.cos(L.turn || 0);
  return [
    [k * C, -k * S, 0, 0],
    [k * c * S, k * c * C, -k * s, 0]
  ];
}

const BLOCK = 16;
const blocksOf = w => Math.max(1, w >> 2) ** 2;
function flatBlocks(w, [r, g, b, a]) {
  const out = new Uint8Array(blocksOf(w) * BLOCK),
    c = ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);
  for (let o = 0; o < out.length; o += BLOCK) {
    out[o] = out[o + 1] = a;
    out[o + 8] = out[o + 10] = c & 255;
    out[o + 9] = out[o + 11] = c >> 8;
  }
  return out;
}
function dxt1To5(src) {
  const n = src.length / 8,
    out = new Uint8Array(n * BLOCK);
  for (let i = 0; i < n; i++) {
    out[i * BLOCK] = out[i * BLOCK + 1] = 255;
    out.set(src.subarray(i * 8, i * 8 + 8), i * BLOCK + 8);
  }
  return out;
}
function doubled(src, w) {
  const ob = Math.max(1, w >> 2),
    W = w * 2,
    nb = Math.max(1, W >> 2),
    out = new Uint8Array(nb * nb * BLOCK);
  const ai = new Uint8Array(16),
    ci = new Uint8Array(16);
  for (let by = 0; by < nb; by++)
    for (let bx = 0; bx < nb; bx++) {
      const from = (Math.min(ob - 1, by >> 1) * ob + Math.min(ob - 1, bx >> 1)) * BLOCK,
        to = (by * nb + bx) * BLOCK;
      let bits = 0,
        have = 0,
        p = from + 2;
      for (let i = 0; i < 16; i++) {
        while (have < 3) {
          bits |= src[p++] << have;
          have += 8;
        }
        ai[i] = bits & 7;
        bits >>= 3;
        have -= 3;
      }
      for (let i = 0; i < 16; i++) ci[i] = (src[from + 12 + (i >> 2)] >> ((i & 3) * 2)) & 3;
      out[to] = src[from];
      out[to + 1] = src[from + 1];
      for (let k = 8; k < 12; k++) out[to + k] = src[from + k];
      const ox = W >= 8 ? (bx & 1) * 2 : 0,
        oy = W >= 8 ? (by & 1) * 2 : 0;
      bits = 0;
      have = 0;
      p = to + 2;
      for (let i = 0; i < 16; i++) {
        const j = (oy + ((i >> 2) >> 1)) * 4 + ox + ((i & 3) >> 1);
        bits |= ai[j] << have;
        have += 3;
        while (have >= 8) {
          out[p++] = bits & 255;
          bits >>= 8;
          have -= 8;
        }
        out[to + 12 + (i >> 2)] |= ci[j] << ((i & 3) * 2);
      }
    }
  return out;
}
// The compressed formats ground textures come in: the kind of DXT, and how its blocks become the DXT5 all layers share.
const GROUND_FORMATS = new Map([
  [THREE.RGBA_S3TC_DXT1_Format, { kind: 1, toDXT5: dxt1To5 }],
  [THREE.RGBA_S3TC_DXT3_Format, { kind: 3, toDXT5: dxt3To5 }],
  [THREE.RGBA_S3TC_DXT5_Format, { kind: 5, toDXT5: blocks => blocks }]
]);
// A compressed picture with all its smaller sizes.
function withSizes(dds) {
  const kind = GROUND_FORMATS.get(dds.format)?.kind;
  if (!kind || !mipsFit(dds.width, dds.height)) return dds;
  return { ...dds, mipmaps: [dds.mipmaps[0], ...buildMips(dds.mipmaps[0].data, dds.width, dds.height, kind)] };
}
const isSquarePowerOfTwo = ({ width, height }) => width === height && (width & (width - 1)) === 0;
// The sizes of a compressed picture from TILE down as DXT5 blocks, or null when its format cannot be converted.
function compressedSizes(dds) {
  // (one without smaller sizes gets them, or the ground would be plain grey a little way off)
  if (dds.mipmaps.length === 1 && dds.width > 4) dds = withSizes(dds);
  const format = GROUND_FORMATS.get(dds.format);
  if (!format) return null;
  // (sizes above TILE go before their blocks are converted)
  const larger = Math.max(0, Math.log2(dds.width / TILE)),
    sizes = dds.mipmaps.slice(Math.min(larger, dds.mipmaps.length - 1));
  return sizes.map(({ data, width }) => ({ data: format.toDXT5(data), width }));
}
// A square picture at twice its size, every pixel four times.
function enlarged({ data, width }) {
  const size = width * 2,
    out = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const from = ((y >> 1) * width + (x >> 1)) * 4,
        to = (y * size + x) * 4;
      for (let i = 0; i < 4; i++) out[to + i] = data[from + i];
    }
  return { data: out, width: size, height: size };
}
// The same for an uncompressed picture: the sizes in its file, and halved ones where it has none.
function uncompressedSizes({ mipmaps }) {
  let size = mipmaps.find(({ width }) => width <= TILE) ?? mipmaps[mipmaps.length - 1];
  while (size.width > TILE) size = halved(size);
  const sizes = [size];
  // (a small one is enlarged before it is compressed: fewer colours to a block, so its bumps lose half as much)
  while (sizes[0].width < TILE) sizes.unshift(enlarged(sizes[0]));
  while (size.width > 1) {
    const next = size.width >> 1;
    size = mipmaps.find(({ width }) => width === next) ?? halved(size);
    sizes.push(size);
  }
  return sizes.map(({ data, width, height }) => ({ data: encodeDXT(data, width, height, 5), width }));
}
// One layer of the ground's texture array, every size from TILE down: the picture `dds`, or plain `flat` without one.
export function layerChain(dds, flat) {
  const levels = Math.log2(TILE) + 1;
  let chain = null;
  const usable = dds && dds.mipmaps.length > 0 && isSquarePowerOfTwo(dds),
    sizes = usable ? (dds.compressed ? compressedSizes(dds) : uncompressedSizes(dds)) : null;
  if (sizes) {
    chain = sizes.map(({ data }) => data);
    let width = sizes[0].width;
    while (width < TILE) {
      chain.unshift(doubled(chain[0], width));
      width *= 2;
    }
    if (width !== TILE) chain = null;
  }
  if (!chain) return Array.from({ length: levels }, (_, k) => flatBlocks(TILE >> k, flat));
  for (let k = chain.length; k < levels; k++) chain.push(flatBlocks(TILE >> k, flat));
  return chain.slice(0, levels).map((d, k) => (d.length === blocksOf(TILE >> k) * BLOCK ? d : flatBlocks(TILE >> k, flat)));
}
export const PLAIN_TEXTURE = [128, 128, 128, 0],
  PLAIN_BUMP = [128, 128, 255, 255],
  MISSING_FILE = [255, 255, 255, 255];
// The picture file `name` as a layer of the ground's texture array, `plain` without a name. A file that does not exist
// is white, for bumps too: the original game puts a white picture with a logo there, of which only the white is ours.
async function layerPicture(name, plain) {
  if (!name) return layerChain(null, plain);
  const dds = await loadDDS(name);
  return layerChain(dds, dds || (await textureFound(name)) ? plain : MISSING_FILE);
}
// The layers one over the other. chains: of each its sizes from `side` down
export function arrayTexture(chains, side = TILE) {
  const depth = Math.max(1, chains.length),
    mips = [];
  for (let k = 0; k <= Math.log2(side); k++) {
    const w = Math.max(1, side >> k),
      each = blocksOf(w) * BLOCK,
      data = new Uint8Array(each * depth);
    chains.forEach((c, i) => data.set(c[k], i * each));
    mips.push({ data, width: w, height: w });
  }
  const tex = new THREE.CompressedArrayTexture(mips, side, side, depth, THREE.RGBA_S3TC_DXT5_Format);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 8;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function heightAt(t, x, y) {
  const n = t.size,
    gx = Math.min(n - 1.001, Math.max(0, x / CELL)),
    gy = Math.min(n - 1.001, Math.max(0, y / CELL));
  const ix = gx | 0,
    iy = gy | 0,
    fx = gx - ix,
    fy = gy - iy,
    h = t.heights;
  const a = h[iy * n + ix],
    b = h[iy * n + ix + 1],
    c = h[(iy + 1) * n + ix],
    d = h[(iy + 1) * n + ix + 1];
  let v = (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
  const L = t.padTop,
    D = t.dig;
  // craters: a finer grid of height changes on top of the map's grid
  if (D) {
    const ex = Math.min(D.m - 1.001, Math.max(0, x / D.cell)),
      ey = Math.min(D.m - 1.001, Math.max(0, y / D.cell)),
      ei = ex | 0,
      ej = ey | 0,
      ux = ex - ei,
      uy = ey - ej,
      k = ej * D.m + ei,
      g = D.a;
    v += (g[k] * (1 - ux) + g[k + 1] * ux) * (1 - uy) + (g[k + D.m] * (1 - ux) + g[k + D.m + 1] * ux) * uy;
  }
  if (L && x >= 0 && y >= 0) {
    const i = (x / L.cell) | 0,
      j = (y / L.cell) | 0;
    if (i < L.w && j < L.w) {
      const top = L.a[j * L.w + i];
      if (top > v) v = top;
    }
  }
  // Battlefront: rock faces that can be walked on (hills and ramps of rock), as ground
  const K = t.rockTop;
  if (K && x >= 0 && y >= 0) {
    const i = (x / K.cell) | 0,
      j = (y / K.cell) | 0;
    if (i < K.w && j < K.w) {
      const top = K.a[j * K.w + i];
      if (top > v) v = top;
    }
  }
  return v;
}

export function fogTexture(t) {
  if (t.fog) return t.fog;
  const m = Math.ceil(t.size / 2),
    data = new Uint8Array(m * m).fill(255);
  const tex = new THREE.DataTexture(data, m, m, THREE.RedFormat);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  t.fog = tex;
  t.fogSeen = new Uint8Array(m * m);
  return tex;
}
// How many fog cells the edge of a sight circle takes to fade from clear to fogged. Our own guess, matched by eye
// to the original game's soft fog edges.
const FOG_FEATHER = 1.5;

// Paints the land fog texture: ground a side sees now is clear, ground it saw before is dimmed (fading back over
// `regrow` seconds) and ground it never saw is dark. Each circle's edge is feathered across FOG_FEATHER cells, so
// the fog follows a moving unit smoothly instead of stepping a whole cell at a time.
export function paintFog(t, eyes, remember = true, dt = 0, regrow = 6) {
  const tex = fogTexture(t),
    d = tex.image.data,
    m = tex.image.width,
    seen = t.fogSeen,
    cell = CELL * 2;
  const light = (t.fogLight ||= new Float32Array(d.length));
  if (!eyes) {
    d.fill(255);
    light.fill(1);
    if (remember) seen.fill(255);
    tex.needsUpdate = true;
    return;
  }
  const fall = regrow > 0 ? dt / regrow : 1;
  if (fall > 0) for (let i = 0; i < light.length; i++) if (light[i] > 0) light[i] = Math.max(0, light[i] - fall);
  const halfFeather = FOG_FEATHER / 2,
    // soldiers of one squad stand within a cell of each other: eyes on the same half cell with the same range
    // paint the same circle, so each is painted once
    painted = (t.fogPainted ||= new Set());
  painted.clear();
  for (const [x, y, r] of eyes) {
    const cx = x / cell,
      cy = y / cell,
      cr = r / cell,
      key = (Math.round(cx * 2) * 4096 + Math.round(cy * 2)) * 4096 + Math.round(cr * 8);
    if (painted.has(key)) continue;
    painted.add(key);
    const outer = cr + halfFeather,
      outer2 = outer * outer,
      inner = cr - halfFeather,
      inner2 = inner > 0 ? inner * inner : -1;
    for (let j = Math.max(0, Math.floor(cy - outer)); j <= Math.min(m - 1, Math.ceil(cy + outer)); j++) {
      const dy2 = (j - cy) ** 2,
        row = j * m;
      for (let i = Math.max(0, Math.floor(cx - outer)); i <= Math.min(m - 1, Math.ceil(cx + outer)); i++) {
        const dd = (i - cx) ** 2 + dy2;
        if (dd >= outer2) continue;
        const k = row + i,
          cover = dd <= inner2 ? 1 : (outer - Math.sqrt(dd)) / FOG_FEATHER;
        if (cover > light[k]) light[k] = cover;
        const seenLevel = Math.round(cover * 255);
        if (seenLevel > seen[k]) seen[k] = seenLevel;
      }
    }
  }
  for (let i = 0; i < d.length; i++) d[i] = Math.round((150 * seen[i]) / 255 + 105 * light[i]);
  tex.needsUpdate = true;
}

// The ground round the map, so its edge is not a cliff into nothing (ours: the battlefield's edge was where the
// scene ended). The map's heights and textures carry on mirrored across each edge, so the ground runs on without a
// seam, on grid lines (in cells past the edge) `near` of them one cell apart, then each `grow` times further than
// the last out to `reach`, and a last line at `horizon`. Heights are averaged over each line's spacing (no
// sparkle far off) and level out to the map's mean height from `flat` of `reach` to `reach`.
const APRON = { near: 6, grow: 1.28, reach: 700, horizon: 2000, flat: 0.55 };

function apronLines() {
  const out = [];
  let d = 0,
    s = 1;
  for (let k = 0; d < APRON.reach; k++) {
    d += Math.max(1, Math.round(s));
    out.push(d);
    if (k >= APRON.near) s *= APRON.grow;
  }
  out.push(APRON.horizon);
  return out;
}

// The ring's grid (cached on the terrain): its lines on each axis (cells), and at each crossing the height,
// shade and the map cell it mirrors.
export function apronGrid(t) {
  if (t.apron) return t.apron;
  const n = t.size,
    N = n - 1,
    H = t.heights,
    L = apronLines(),
    axis = [...L.slice().reverse().map(d => -d), ...Array.from({ length: n }, (_, i) => i), ...L.map(d => N + d)],
    m = axis.length,
    P = 2 * N,
    mir = i => {
      i = ((Math.round(i) % P) + P) % P;
      return i > N ? P - i : i;
    },
    gap = k => Math.max(k > 0 ? axis[k] - axis[k - 1] : 1, k < m - 1 ? axis[k + 1] - axis[k] : 1);
  let mean = 0;
  for (let i = 0; i < H.length; i++) mean += H[i];
  mean /= H.length;
  const h = new Float32Array(m * m),
    shade = new Float32Array(m * m),
    cell = new Int32Array(m * m);
  for (let j = 0; j < m; j++)
    for (let i = 0; i < m; i++) {
      const x = axis[i],
        y = axis[j],
        out = Math.max(0, -x, x - N, -y, y - N),
        k = j * m + i,
        c = mir(y) * n + mir(x);
      cell[k] = c;
      shade[k] = t.shade ? Math.min(1, t.shade[c] / 254) : 1;
      if (!out) {
        h[k] = H[c];
        continue;
      }
      // averaged over the spacing round it (a few samples a side)
      const wx = gap(i),
        wy = gap(j),
        sx = Math.min(5, wx),
        sy = Math.min(5, wy);
      let sum = 0;
      for (let b = 0; b < sy; b++)
        for (let a = 0; a < sx; a++) {
          const px = x + (sx > 1 ? (a / (sx - 1) - 0.5) * wx : 0),
            py = y + (sy > 1 ? (b / (sy - 1) - 0.5) * wy : 0);
          sum += H[mir(py) * n + mir(px)];
        }
      const z = sum / (sx * sy),
        f = Math.min(1, Math.max(0, (out - APRON.flat * APRON.reach) / ((1 - APRON.flat) * APRON.reach))),
        e = f * f * (3 - 2 * f);
      h[k] = z + (mean - z) * e;
    }
  return (t.apron = { axis, m, N, h, shade, cell });
}

// The ring of ground as a mesh, drawn with the map's own ground material (so both renderers draw it alike).
function buildApron(t, slot, material) {
  const { axis, m, N, h, shade, cell } = apronGrid(t);
  const normals = new Float32Array(m * m * 3);
  for (let j = 0; j < m; j++)
    for (let i = 0; i < m; i++) {
      const i0 = Math.max(0, i - 1),
        i1 = Math.min(m - 1, i + 1),
        j0 = Math.max(0, j - 1),
        j1 = Math.min(m - 1, j + 1),
        nx = -(h[j * m + i1] - h[j * m + i0]) / ((axis[i1] - axis[i0]) * CELL),
        ny = -(h[j1 * m + i] - h[j0 * m + i]) / ((axis[j1] - axis[j0]) * CELL),
        len = Math.hypot(nx, ny, 1),
        o = (j * m + i) * 3;
      normals[o] = nx / len;
      normals[o + 1] = ny / len;
      normals[o + 2] = 1 / len;
    }
  const quads = [];
  for (let j = 0; j < m - 1; j++)
    for (let i = 0; i < m - 1; i++) if (!(axis[i] >= 0 && axis[i + 1] <= N && axis[j] >= 0 && axis[j + 1] <= N)) quads.push(j * m + i);
  const tris = quads.length * 2,
    pos = new Float32Array(tris * 9),
    nor = new Float32Array(tris * 9),
    lay = new Float32Array(tris * 12),
    cor = new Float32Array(tris * 6),
    sh = new Float32Array(tris * 3);
  let v = 0;
  for (const a of quads) {
    const b = a + 1,
      c = a + m,
      d = c + 1,
      L = quadLayers(t, slot, [cell[a], cell[b], cell[c], cell[d]]),
      i0 = a % m,
      j0 = (a / m) | 0;
    for (const k of [a, b, d, a, d, c]) {
      const i = k % m,
        j = (k / m) | 0,
        o = v * 3;
      pos[o] = axis[i] * CELL;
      pos[o + 1] = axis[j] * CELL;
      pos[o + 2] = h[k];
      nor[o] = normals[k * 3];
      nor[o + 1] = normals[k * 3 + 1];
      nor[o + 2] = normals[k * 3 + 2];
      lay.set(L, v * 4);
      cor[v * 2] = i - i0;
      cor[v * 2 + 1] = j - j0;
      sh[v] = shade[k];
      v++;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('layers', new THREE.BufferAttribute(lay, 4));
  geo.setAttribute('corner', new THREE.BufferAttribute(cor, 2));
  geo.setAttribute('shade', new THREE.BufferAttribute(sh, 1));
  geo.computeBoundingSphere();
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.name = 'GroundApron';
  return mesh;
}

function quadLayers(t, slot, quad) {
  const any = quad.find(i => slot.has(t.layerIndex[i]));
  return quad.map(i => slot.get(t.layerIndex[slot.has(t.layerIndex[i]) ? i : any]) ?? 0);
}

// The picture files a mod's terrain effect draws a layer with; one without bumps gets the game's flat bump map.
export const effectPictures = ({ texture, bump }) => ({ diffuseTexture: texture, normalTexture: bump || 'Generic_Flat_B.tga' });

// The ground drawn with a mod's own terrain effect, as the original game draws it: a pass per layer in layer order,
// each over the cells that layer touches, blended by the layer's blend texture (opaque at the vertices of that layer,
// and at the cells whose lowest layer it is, so the first layer drawn covers the cell), then the fog of war pass.
// Layer values as the game sets them: its textures, texture axes (diffuseTexU / V), material colours and shininess.
function effectGround(t, normals, effect, fogEffect, used) {
  const n = t.size,
    count = n * n,
    h = t.heights;
  const position = new Float32Array(count * 3),
    normal = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    position[i * 3] = (i % n) * CELL;
    position[i * 3 + 1] = ((i / n) | 0) * CELL;
    position[i * 3 + 2] = h[i];
    normal.set(normals.subarray(i * 3, i * 3 + 3), i * 3);
  }
  // (the vertex streams translated effects take; the terrain effects read only position and normal)
  const attributes = {
    position: new THREE.BufferAttribute(position, 3),
    normal: new THREE.BufferAttribute(normal, 3),
    uv: new THREE.BufferAttribute(new Float32Array(count * 2), 2),
    tangent: new THREE.BufferAttribute(new Float32Array(count * 3), 3),
    binormal: new THREE.BufferAttribute(new Float32Array(count * 3), 3)
  };
  const geometryOf = () => {
    const geometry = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(attributes)) geometry.setAttribute(name, attribute);
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(((n - 1) * CELL) / 2, ((n - 1) * CELL) / 2, 0), n * CELL);
    return geometry;
  };
  const group = new THREE.Group();
  const layers = used.filter(i => !t.layers[i].hole);
  const passIndex = new Map(layers.map((layer, k) => [layer, k]));
  const passes = layers.map((layer, k) => {
    const blend = new THREE.DataTexture(new Uint8Array(count * 4), n, n, THREE.RGBAFormat);
    blend.magFilter = blend.minFilter = THREE.LinearFilter;
    blend.wrapS = blend.wrapT = THREE.ClampToEdgeWrapping;
    blend.colorSpace = THREE.NoColorSpace;
    const L = t.layers[layer],
      [U, V] = texturePlanes(L);
    const material = gameEffectMaterial(alphaBlendedEffect(effect), {
      ...effectPictures(L),
      blendTexture: blend,
      diffuseTexU: U,
      diffuseTexV: V,
      blendTexScale: [1 / (CELL * n), 1 / (CELL * n)],
      blendTexOffset: [0.5 / n, 0.5 / n],
      materialDiffuse: [...(L.diffuse || [1, 1, 1]), 1],
      materialSpecular: [...(L.specular || [1, 1, 1]), 1],
      shininess: L.shininess ?? 32
    });
    // (each layer over the ones before it by its blend alpha)
    // (drawn among the opaque objects, ahead of them: blending set outright, as "normal" blending is off there)
    material.transparent = false;
    material.blending = THREE.CustomBlending;
    material.blendSrc = THREE.SrcAlphaFactor;
    material.blendDst = THREE.OneMinusSrcAlphaFactor;
    material.depthWrite = true;
    material.depthFunc = THREE.LessEqualDepth;
    const geometry = geometryOf();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = -100 + k;
    group.add(mesh);
    return { blend, geometry };
  });
  let fogGeometry = null;
  if (fogEffect) {
    fogGeometry = geometryOf();
    const fog = new THREE.Mesh(fogGeometry, gameEffectMaterial(fogEffect, {}));
    fog.frustumCulled = false;
    fog.renderOrder = -50;
    group.add(fog);
  }
  // The blend textures and each layer's cells, from the layer of every vertex (again after paving).
  const passOf = new Int32Array(count);
  const rebuild = () => {
    for (const pass of passes) pass.blend.image.data.fill(0);
    const opaque = (pass, vertex) => passes[pass].blend.image.data.fill(255, vertex * 4, vertex * 4 + 4);
    for (let i = 0; i < count; i++) {
      const pass = passIndex.get(t.layerIndex[i]);
      passOf[i] = pass === undefined ? -1 : pass;
      if (pass !== undefined) opaque(pass, i);
    }
    const cells = passes.map(() => []),
      all = [];
    const corner = [0, 0, 0, 0];
    const push = (list, a, n1) => list.push(a, a + 1, a + n1 + 1, a, a + n1 + 1, a + n1);
    for (let y = 0; y < n - 1; y++)
      for (let x = 0; x < n - 1; x++) {
        const a = y * n + x;
        corner[0] = passOf[a];
        corner[1] = passOf[a + 1];
        corner[2] = passOf[a + n];
        corner[3] = passOf[a + n + 1];
        let lowest = -1;
        for (let k = 0; k < 4; k++) {
          const pass = corner[k];
          if (pass < 0) continue;
          if (lowest < 0 || pass < lowest) lowest = pass;
          // (each layer once per cell)
          let seen = false;
          for (let j = 0; j < k; j++) if (corner[j] === pass) seen = true;
          if (!seen) push(cells[pass], a, n);
        }
        if (lowest < 0) continue;
        opaque(lowest, a);
        opaque(lowest, a + n);
        push(all, a, n);
      }
    passes.forEach((pass, k) => {
      pass.geometry.setIndex(new THREE.BufferAttribute(Uint32Array.from(cells[k]), 1));
      pass.blend.needsUpdate = true;
    });
    if (fogGeometry) fogGeometry.setIndex(new THREE.BufferAttribute(Uint32Array.from(all), 1));
  };
  rebuild();
  group.userData.repave = rebuild;
  return group;
}

// The material a map's ground is drawn with, for the layers `used` (their places in t.layers; a corner's `layers` count
// from 0 along that list). fog: the fog of war over ground `side` wide.
// detail: a <Ground_Detail>, or null; finish: the values of groundfinish.js, or null; sharper: the pictures of
// groundpictures.js in place of the usual ones, or null
export async function groundMaterial(t, used, fog, side, detail = null, finish = null, sharper = null) {
  const texU = [],
    texV = [],
    matDiffuse = [],
    matSpecular = [];
  for (let k = 0; k < SLOTS; k++) {
    const L = t.layers[used[k]] || {},
      [U, V] = texturePlanes(L);
    texU.push(new THREE.Vector4(...U));
    texV.push(new THREE.Vector4(...V));
    matDiffuse.push(new THREE.Vector3(...(L.diffuse || [1, 1, 1])));
    matSpecular.push(new THREE.Vector3(...(L.specular || [1, 1, 1])));
  }
  const [textures, bumps] = sharper
    ? []
    : await Promise.all([
        Promise.all(used.map(i => layerPicture(t.layers[i].texture, PLAIN_TEXTURE))),
        Promise.all(used.map(i => layerPicture(t.layers[i].bump, PLAIN_BUMP)))
      ]);
  const tex = sharper?.map || arrayTexture(textures),
    bump = sharper?.bump || arrayTexture(bumps);
  const C = t.clouds || {},
    cloudAt = new THREE.Vector3(0, 0, C.tile > 0 ? C.tile : 500);
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: VERT,
    fragmentShader: fragmentWith(detail ? DETAILED_LAYER_GLSL : LAYER, finish && FINISH_GLSL),
    uniforms: {
      ...finish,
      ...(detail && { detailed: { value: new THREE.Vector2(detail.close, detail.contrast) } }),
      map: { value: tex },
      bump: { value: bump },
      texU: { value: texU },
      texV: { value: texV },
      matDiffuse: { value: matDiffuse },
      matSpecular: { value: matSpecular },
      clouds: { value: loadTexture(C.texture || '') },
      cloudAt: { value: cloudAt },
      fog: { value: fog },
      side: { value: side },
      detail: { value: 0 },
      // (w is a glow's radius, 0 for none: a new Vector4 has w = 1, which made every pixel work out eight glows)
      glowAt: { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, 0, 0)) },
      glowTint: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) },
      occAt: { value: Array.from({ length: 16 }, () => new THREE.Vector4()) },
      sunDir: lighting.sunDir,
      sunColor: lighting.sunColor,
      fillDir: lighting.fillDir,
      fillColor: lighting.fillColor,
      fillDir2: lighting.fillDir2,
      fillColor2: lighting.fillColor2,
      ambient: lighting.ambient,
      fogTint: lighting.fogTint,
      fogRange: lighting.fogRange,
      depths: lighting.depths,
      deepHaze: lighting.deepHaze,
      deepShade: lighting.deepShade,
      hazeLayers: lighting.hazeLayers,
      shadowMap: lighting.shadowMap,
      shadowMatrix: lighting.shadowMatrix,
      shadowOn: lighting.shadowOn,
      shadowTint: lighting.shadowTint,
      shadowTexel: lighting.shadowTexel,
      shadowBias: lighting.shadowBias
    }
  });
}

export async function buildTerrain(t) {
  const n = t.size,
    h = t.heights;
  const normals = new Float32Array(n * n * 3);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const l = h[y * n + Math.max(0, x - 1)],
        r = h[y * n + Math.min(n - 1, x + 1)],
        d = h[Math.max(0, y - 1) * n + x],
        u = h[Math.min(n - 1, y + 1) * n + x];
      const nx = (l - r) / (2 * CELL),
        ny = (d - u) / (2 * CELL),
        len = Math.hypot(nx, ny, 1),
        o = (y * n + x) * 3;
      normals[o] = nx / len;
      normals[o + 1] = ny / len;
      normals[o + 2] = 1 / len;
    }
  const used = [...new Set([...t.layerIndex, ...(t.extraLayers || [])])]
    .filter(i => t.layers[i] && t.layers[i].texture)
    .sort((a, b) => a - b);
  const bare = i => !!t.layers[t.layerIndex[i]]?.hole;
  const slot = new Map(used.map((i, k) => [i, k]));
  const tris = (n - 1) * (n - 1) * 2;
  const pos = new Float32Array(tris * 9),
    nor = new Float32Array(tris * 9),
    lay = new Float32Array(tris * 12),
    cor = new Float32Array(tris * 6),
    sh = new Float32Array(tris * 3);
  let v = 0;
  const triAt = new Int32Array(tris).fill(-1);
  const put = (ids, quad) => {
    const L = quadLayers(t, slot, quad),
      x0 = quad[0] % n,
      y0 = (quad[0] / n) | 0;
    ids.forEach(i => {
      const x = i % n,
        y = (i / n) | 0,
        o = v * 3;
      pos[o] = x * CELL;
      pos[o + 1] = y * CELL;
      pos[o + 2] = h[i];
      nor[o] = normals[i * 3];
      nor[o + 1] = normals[i * 3 + 1];
      nor[o + 2] = normals[i * 3 + 2];
      lay.set(L, v * 4);
      cor[v * 2] = x - x0;
      cor[v * 2 + 1] = y - y0;
      sh[v] = Math.min(1, t.shade[i] / 254);
      v++;
    });
  };
  for (let y = 0; y < n - 1; y++)
    for (let x = 0; x < n - 1; x++) {
      const a = y * n + x,
        b = a + 1,
        c = a + n,
        d = c + 1;
      const q = (y * (n - 1) + x) * 2;
      if ([a, b, c, d].every(bare)) continue;
      triAt[q] = v;
      put([a, b, d], [a, b, c, d]);
      triAt[q + 1] = v;
      put([a, d, c], [a, b, c, d]);
    }
  const geo = new THREE.BufferGeometry();
  geo.setDrawRange(0, v);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('layers', new THREE.BufferAttribute(lay, 4));
  geo.setAttribute('corner', new THREE.BufferAttribute(cor, 2));
  geo.setAttribute('shade', new THREE.BufferAttribute(sh, 1));
  geo.computeBoundingSphere();

  const mat = await groundMaterial(t, used, fogTexture(t), (n - 1) * CELL),
    cloudAt = mat.uniforms.cloudAt.value,
    C = t.clouds || {};
  lighting.cloudMap.value = mat.uniforms.clouds.value;
  lighting.cloudAt.value.copy(cloudAt);
  // (a mod's own terrain effect draws the ground; the apron round the map stays ours)
  const detail = gfx.shader | 0;
  const effect = await loadModEffect('Terrain/TerrainRenderBump.fx', detail);
  const ground = effect ? effectGround(t, normals, effect, await loadGameEffect('Terrain/TerrainFogOfWar.fx', detail), used) : null;
  const mesh = ground || new THREE.Mesh(geo, mat);
  if (!ground) mesh.frustumCulled = false;
  mesh.add(buildApron(t, slot, mat));
  const drift = C.drift || [0, 0, 0];
  mesh.userData.tick = dt => {
    cloudAt.x += drift[0] * dt;
    cloudAt.y += drift[1] * dt;
    lighting.cloudAt.value.copy(cloudAt);
  };
  t.paint = { slot, triAt, geo, repave: ground ? ground.userData.repave : null };
  return mesh;
}

export function paveTerrain(t, cells, layer) {
  const P = t.paint;
  if (!P || !P.slot.has(layer)) return;
  const n = t.size,
    lay = P.geo.getAttribute('layers'),
    quads = new Set();
  for (const i of cells) {
    if (!P.slot.has(t.layerIndex[i])) continue;
    t.layerIndex[i] = layer;
    const x = i % n,
      y = (i / n) | 0;
    for (let dy = -1; dy <= 0; dy++)
      for (let dx = -1; dx <= 0; dx++)
        if (x + dx >= 0 && y + dy >= 0 && x + dx < n - 1 && y + dy < n - 1) quads.add((y + dy) * (n - 1) + x + dx);
  }
  for (const q of quads) {
    const x = q % (n - 1),
      y = (q / (n - 1)) | 0,
      a = y * n + x,
      L = quadLayers(t, P.slot, [a, a + 1, a + n, a + n + 1]);
    for (let k = 0; k < 2; k++) {
      const v0 = P.triAt[q * 2 + k];
      if (v0 >= 0) for (let j = 0; j < 3; j++) lay.setXYZW(v0 + j, L[0], L[1], L[2], L[3]);
    }
  }
  lay.needsUpdate = true;
  if (P.repave) P.repave();
}

const WATER_VERT = `
  attribute float depth;
  uniform mat4 mirror;
  varying vec3 vWorld; varying vec4 vMirror; varying float vDepth;
  void main() { vWorld = position; vDepth = depth; vMirror = mirror * vec4(position, 1.0); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const HAZE = `
  uniform vec3 fogTint; uniform vec2 fogRange;
  float haze(vec3 at) { return fogRange.y > 0.0 ? clamp((fogRange.y - distance(cameraPosition, at)) / max(1.0, fogRange.y - fogRange.x), 0.0, 1.0) : 1.0; }`;
const SHORE = `
  uniform vec2 shore;
  float shoreAlpha(float depth) { return clamp(shore.y + (1.0 - shore.y) * clamp(depth * shore.x, 0.0, 1.0), 0.0, 1.0); }`;
// Water is drawn over the marks and shadows on the ground (0.8) and before leaves and grass (1), as in the original game:
// it shows what is under it, so a crown drawn before it would be lost where water lies behind it.
export const WATER_ORDER = 0.9;
const SLIDE = `
  uniform float time;
  vec2 slide(vec4 r, float aside) { return vec2((vWorld.x * cos(r.y) + vWorld.y * sin(r.y)) / r.x + r.z * cos(r.w + aside) * time, vWorld.y * cos(r.y) / r.x + r.z * sin(r.w + aside) * time); }`;

// What it mirrors and what lies under it, both bent by the ripples and coloured by the sky, as in the original game.
const WATER_FRAG = `
  uniform sampler2D bump, reflection, refraction, fog, skyMap; uniform vec3 over, under; uniform vec4 ripple; uniform float bend, bendUnder, side;
  varying vec3 vWorld; varying vec4 vMirror; varying float vDepth;
  ${SHORE} ${SLIDE} ${HAZE}
  vec3 skyToward(vec3 way) {
    vec3 a = abs(way), forward, up = vec3(0.0, 0.0, 1.0);
    float face;
    if (a.x >= a.y && a.x >= a.z) { face = way.x > 0.0 ? 0.0 : 1.0; forward = vec3(sign(way.x), 0.0, 0.0); }
    else if (a.y >= a.z) { face = way.y > 0.0 ? 2.0 : 3.0; forward = vec3(0.0, sign(way.y), 0.0); }
    else { face = way.z > 0.0 ? 4.0 : 5.0; forward = vec3(0.0, 0.0, sign(way.z)); up = vec3(0.0, 1.0, 0.0); }
    vec2 at = clamp(vec2(dot(way, cross(forward, up)), dot(way, up)) / max(dot(way, forward), 1e-4) * 0.5 + 0.5, 0.004, 0.996);
    return texture2D(skyMap, vec2((face + at.x) / 6.0, at.y)).rgb;
  }
  void main() {
    vec3 d = (texture2D(bump, slide(ripple, -0.7853982)).xyz - 0.5) * 2.0 + (texture2D(bump, slide(ripple, 0.7853982)).xyz - 0.5) * 2.0;
    vec2 push = d.xy * 200.0 / vMirror.w;
    vec3 mirrored = texture2D(reflection, clamp(vMirror.xy / vMirror.w + push * bend, 0.002, 0.998)).rgb;
    vec3 below = texture2D(refraction, clamp(gl_FragCoord.xy / vec2(textureSize(refraction, 0)) + push * bendUnder, 0.002, 0.998)).rgb;
    vec3 sky = skyToward(reflect(normalize(vWorld - cameraPosition), normalize(d * vec3(1.0, 1.0, 15.0))));
    float seen = mix(0.3, 1.0, texture2D(fog, vWorld.xy / side).r);
    gl_FragColor = vec4((mirrored * over * seen + below * under) * sky, shoreAlpha(vDepth) * haze(vWorld));
  }`;
const LAVA_FRAG = `
  uniform sampler2D base, crust, bump, fog; uniform vec4 flow, lie; uniform vec3 sunDir, sunColor, ambient, glint; uniform float side;
  varying vec3 vWorld;
  ${SLIDE} ${HAZE}
  void main() {
    vec2 at = slide(lie, 0.0);
    vec4 c = texture2D(crust, at); vec3 n = texture2D(bump, at).xyz * 2.0 - 1.0;
    vec3 h = normalize(normalize(cameraPosition - vWorld) + sunDir);
    float s = clamp(dot(n, h), 0.0, 1.0);
    vec3 lit = c.rgb * (sunColor * clamp(dot(n, sunDir), 0.0, 1.0) + ambient) + glint * sunColor * 0.5 * s * s * s * s * s;
    float seen = mix(0.3, 1.0, texture2D(fog, vWorld.xy / side).r);
    gl_FragColor = vec4(mix(fogTint, mix(texture2D(base, slide(flow, 0.0)).rgb, lit, c.a) * seen, haze(vWorld)), 1.0);
  }`;
const ICE_FRAG = `
  uniform sampler2D base, bump, reflection, fog; uniform vec4 flow, lie; uniform vec3 sunDir, sunColor, ambient, tint; uniform float bend, side;
  varying vec3 vWorld; varying vec4 vMirror;
  ${SLIDE} ${HAZE}
  void main() {
    vec3 n = texture2D(bump, slide(lie, 0.0)).xyz * 2.0 - 1.0;
    vec4 c = texture2D(base, slide(flow, 0.0));
    vec3 lit = c.rgb * (sunColor * tint * clamp(dot(n, sunDir), 0.0, 1.0) + ambient);
    vec3 r = texture2D(reflection, clamp(vMirror.xy / vMirror.w + n.xy * bend, 0.002, 0.998)).rgb;
    float seen = mix(0.3, 1.0, texture2D(fog, vWorld.xy / side).r);
    gl_FragColor = vec4(mix(fogTint, mix(lit, r, c.a) * seen, haze(vWorld)), 1.0);
  }`;

const keptProjection = new THREE.Matrix4(),
  keptInverse = new THREE.Matrix4();
export function drawSky(renderer, sky, eye) {
  const P = eye.userData.plain;
  if (!P) return renderer.render(sky, eye);
  keptProjection.copy(eye.projectionMatrix);
  keptInverse.copy(eye.projectionMatrixInverse);
  eye.projectionMatrix.copy(P);
  eye.projectionMatrixInverse.copy(P).invert();
  renderer.render(sky, eye);
  eye.projectionMatrix.copy(keptProjection);
  eye.projectionMatrixInverse.copy(keptInverse);
}

function mirrorOf(level) {
  const target = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: true });
  target.texture.minFilter = target.texture.magFilter = THREE.LinearFilter;
  target.texture.colorSpace = THREE.NoColorSpace;
  const eye = new THREE.PerspectiveCamera(),
    matrix = new THREE.Matrix4();
  const at = new THREE.Vector3(0, 0, level),
    up = new THREE.Vector3(0, 0, 1),
    camAt = new THREE.Vector3(),
    view = new THREE.Vector3(),
    look = new THREE.Vector3(),
    aim = new THREE.Vector3();
  const turn = new THREE.Matrix4(),
    plane = new THREE.Plane(),
    clip = new THREE.Vector4(),
    q = new THREE.Vector4(),
    size = new THREE.Vector2();
  return {
    target,
    matrix,
    render(renderer, camera, draw) {
      camAt.setFromMatrixPosition(camera.matrixWorld);
      if (camAt.z <= level) return false;
      renderer.getDrawingBufferSize(size);
      const w = Math.max(4, size.x >> 1),
        h = Math.max(4, size.y >> 1);
      if (target.width !== w || target.height !== h) target.setSize(w, h);
      view.subVectors(at, camAt).reflect(up).negate().add(at);
      turn.extractRotation(camera.matrixWorld);
      look.set(0, 0, -1).applyMatrix4(turn).add(camAt);
      aim.subVectors(at, look).reflect(up).negate().add(at);
      eye.position.copy(view);
      eye.up.set(0, 1, 0).applyMatrix4(turn).reflect(up);
      eye.lookAt(aim);
      eye.far = camera.far;
      eye.updateMatrixWorld();
      eye.projectionMatrix.copy(camera.projectionMatrix);
      eye.userData.plain = camera.projectionMatrix;
      matrix
        .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
        .multiply(eye.projectionMatrix)
        .multiply(eye.matrixWorldInverse);
      plane.setFromNormalAndCoplanarPoint(up, at).applyMatrix4(eye.matrixWorldInverse);
      clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
      const p = eye.projectionMatrix.elements;
      q.set((Math.sign(clip.x) + p[8]) / p[0], (Math.sign(clip.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14]);
      clip.multiplyScalar(2 / clip.dot(q));
      p[2] = clip.x;
      p[6] = clip.y;
      p[10] = clip.z + 1 - 0.003;
      p[14] = clip.w;
      eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();
      const was = renderer.getRenderTarget();
      renderer.setRenderTarget(target);
      renderer.state.buffers.depth.setMask(true);
      renderer.clear();
      draw(eye);
      renderer.setRenderTarget(was);
      return true;
    }
  };
}

// The scene under the water as the camera sees it (what a mod water effect bends by its refraction).
function underOf(target = new THREE.WebGLRenderTarget(4, 4)) {
  target.depthBuffer = true;
  target.texture.minFilter = target.texture.magFilter = THREE.LinearFilter;
  target.texture.colorSpace = THREE.NoColorSpace;
  const size = new THREE.Vector2();
  return {
    target,
    render(renderer, camera, draw) {
      renderer.getDrawingBufferSize(size);
      const w = Math.max(4, size.x >> 1),
        h = Math.max(4, size.y >> 1);
      if (target.width !== w || target.height !== h) target.setSize(w, h);
      const was = renderer.getRenderTarget();
      renderer.setRenderTarget(target);
      renderer.state.buffers.depth.setMask(true);
      renderer.clear();
      draw(camera);
      renderer.setRenderTarget(was);
    }
  };
}

// A texture's axes sliding as the game slides them: turned by the ripple's turn, `tile` across, moving at its speed
// toward its heading (plus `aside`). U and V are the two rows the effects take, filled in place.
function slideAxes(ripple, aside, time, U, V) {
  const across = 1 / ripple.tile,
    heading = ripple.heading + aside;
  U[0] = Math.cos(ripple.turn) * across;
  U[1] = Math.sin(ripple.turn) * across;
  U[2] = 0;
  U[3] = ripple.speed * Math.cos(heading) * time;
  V[0] = 0;
  V[1] = Math.cos(ripple.turn) * across;
  V[2] = 0;
  V[3] = ripple.speed * Math.sin(heading) * time;
}

// Water, lava or ice drawn with a mod's own effect, fed as the original game feeds it: the map's textures, colours,
// bends and ripples (the first ripple slides the base texture, the second the crust or bump), the reflection and
// the scene under the water, and a vertex colour whose alpha fades the water toward the shore.
function effectWater(w, geo, effect, ripple, time, images) {
  const count = geo.attributes.position.count,
    depth = geo.attributes.depth.array;
  const fade = w.fade ? 1 / w.fade : 0.1,
    clamp = x => Math.min(1, Math.max(0, x));
  const color = new Float32Array(count * 4),
    normal = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    color.set([1, 1, 1, clamp(w.least + (1 - w.least) * clamp(depth[i] * fade))], i * 4);
    normal[i * 3 + 2] = 1;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(color, 4));
  geo.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  geo.setAttribute('tangent', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.setAttribute('binormal', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  const file = name => (name ? (/\.\w+$/.test(name) ? name : name + '.tga') : '');
  const [first, second, third] = w.textures.map(file);
  const tint = w.tint,
    reflect = w.reflect;
  const params = { [CHANGING_VALUES]: true };
  const slides = [];
  const slide = (name, which, aside = 0) => {
    const U = (params[name + 'TexU'] = [0, 0, 0, 0]),
      V = (params[name + 'TexV'] = [0, 0, 0, 0]);
    slides.push(() => slideAxes(ripple(which), aside, time.value, U, V));
  };
  if (w.mode === 1) {
    Object.assign(params, {
      Bump0Texture: first,
      Bump1Texture: first,
      BaseTexture: second,
      ReflectionDistortionScale: [w.bend * 0.02, w.bend * 0.02],
      RefractionDistortionScale: [w.bendUnder * 0.02, w.bendUnder * 0.02],
      WaterColor: [...tint, w.tintAlpha],
      WaterReflectC: [...tint.map(c => c * reflect), 1],
      WaterRefractC: [...tint.map(c => c * (1 - reflect)), 1],
      reflection: images.reflection,
      refraction: images.refraction
    });
    slide('Base', 0);
    slide('Bump0', 0, Math.PI / 4);
    slide('Bump1', 0, -Math.PI / 4);
  } else if (w.mode === 2) {
    Object.assign(params, { BaseTexture: first, CrustTexture: second, CrustBumpTexture: third, CrustSpecular: [...tint, 1] });
    slide('Base', 0);
    slide('Crust', 1);
  } else {
    Object.assign(params, {
      IceTexture: first,
      BumpTexture: second,
      IceDiffuse: [...tint, 1],
      IceReflectionDistortion: w.bend,
      reflection: images.reflection
    });
    slide('Base', 0);
    slide('Bump', 1);
  }
  const slideAll = () => {
    for (const update of slides) update();
  };
  slideAll();
  const mesh = new THREE.Mesh(geo, gameEffectMaterial(effect, params, 'NU2C'));
  mesh.renderOrder = WATER_ORDER;
  mesh.userData.slide = slideAll;
  mesh.userData.values = params;
  return mesh;
}

const WATER_EFFECTS = { 1: 'Terrain/TerrainWater.fx', 2: 'Terrain/TerrainLava.fx', 3: 'Terrain/TerrainIce.fx' };

// The surface of a map's water: the ground's own triangles wherever a corner lies under it, with how deep it is there.
function waterSurface(t) {
  const n = t.size,
    h = t.heights,
    level = t.water.level;
  const pos = [],
    depth = [];
  for (let y = 0; y < n - 1; y++)
    for (let x = 0; x < n - 1; x++) {
      const a = y * n + x,
        ids = [a, a + 1, a + n + 1, a, a + n + 1, a + n];
      if (!ids.some(i => h[i] < level)) continue;
      for (const i of ids) {
        pos.push((i % n) * CELL, ((i / n) | 0) * CELL, level);
        depth.push(level - h[i]);
      }
    }
  // and over the ground round the map (see apronGrid)
  {
    const { axis, m, N, h: ah } = apronGrid(t);
    for (let j = 0; j < m - 1; j++)
      for (let i = 0; i < m - 1; i++) {
        if (axis[i] >= 0 && axis[i + 1] <= N && axis[j] >= 0 && axis[j + 1] <= N) continue;
        const a = j * m + i,
          ids = [a, a + 1, a + m + 1, a, a + m + 1, a + m];
        if (!ids.some(k => ah[k] < level)) continue;
        for (const k of ids) {
          pos.push(axis[k % m] * CELL, axis[(k / m) | 0] * CELL, level);
          depth.push(level - ah[k]);
        }
      }
  }
  if (!pos.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('depth', new THREE.Float32BufferAttribute(depth, 1));
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

// surface: other triangles for it than those over the map's own ground (positions, and `depth` at each corner)
export async function buildWater(t, surface = null) {
  const w = t.water;
  if (!w || !w.mode) return null;
  const geo = surface || waterSurface(t);
  if (!geo) return null;
  const level = w.level,
    side = (t.size - 1) * CELL;
  const file = name => (name ? (/\.\w+$/.test(name) ? name : name + '.tga') : '');
  const layer = i => {
    const r = w.ripples[i] || { tile: 150, turn: 0, speed: 0.05, heading: 0 };
    return new THREE.Vector4(r.tile > 0 ? r.tile : 150, r.turn, r.speed, r.heading);
  };
  const time = { value: 0 },
    fog = { value: fogTexture(t) },
    sideU = { value: side },
    fogTint = lighting.fogTint,
    fogRange = lighting.fogRange;
  const shore = { value: new THREE.Vector2(w.fade > 0 ? 1 / w.fade : 0.1, w.least) };
  const light = { sunDir: lighting.sunDir, sunColor: lighting.sunColor, ambient: lighting.ambient };
  const group = new THREE.Group();
  let glass = null,
    under = null,
    picture = null,
    skyMap = null,
    sliding = null;
  const effect = await loadModEffect(WATER_EFFECTS[w.mode] || WATER_EFFECTS[3], gfx.shader | 0);
  if (effect) {
    const reads = semantic => [effect, ...effect.extraPasses].some(pass => [...pass.pixel.samplers.values()].some(s => s.semantic === semantic));
    if (reads('REFLECTION')) glass = mirrorOf(level);
    if (reads('REFRACTION')) under = underOf();
    const ripples = [0, 1].map(i => {
      const r = layer(i);
      return { tile: r.x, turn: r.y, speed: r.z, heading: r.w };
    });
    const mesh = effectWater(w, geo, effect, i => ripples[i], time, { reflection: glass?.target.texture, refraction: under?.target.texture });
    sliding = mesh.userData.slide;
    group.add(mesh);
  }
  const add = (fragmentShader, uniforms, more = {}) => {
    const m = new THREE.Mesh(
      geo,
      new THREE.ShaderMaterial({
        vertexShader: WATER_VERT,
        fragmentShader,
        uniforms: { time, fog, side: sideU, shore, fogTint, fogRange, ...uniforms },
        ...more
      })
    );
    m.renderOrder = WATER_ORDER + group.children.length * 0.01;
    group.add(m);
    return m;
  };
  if (effect) {
    // (drawn by the mod's effect above)
  } else if (w.mode === 1) {
    const k = Math.min(1, Math.max(0, w.reflect));
    glass = mirrorOf(level);
    picture = new ScenePicture();
    skyMap = { value: whiteTexture() };
    const sheet = add(
      WATER_FRAG,
      {
        over: { value: new THREE.Vector3(...w.tint).multiplyScalar(k) },
        under: { value: new THREE.Vector3(...w.tint).multiplyScalar(1 - k) },
        bendUnder: { value: w.bendUnder * 0.02 },
        refraction: { value: picture.texture },
        skyMap,
        bump: { value: loadTexture(file(w.textures[0])) },
        ripple: { value: layer(0) },
        bend: { value: w.bend * 0.02 },
        reflection: { value: glass.target.texture },
        mirror: { value: glass.matrix }
      },
      { transparent: true, depthWrite: false }
    );
    sheet.onBeforeRender = renderer => picture.take(renderer);
  } else if (w.mode === 2) {
    add(LAVA_FRAG, {
      ...light,
      base: { value: loadTexture(file(w.textures[0])) },
      crust: { value: loadTexture(file(w.textures[1])) },
      bump: { value: loadTexture(file(w.textures[2])) },
      flow: { value: layer(0) },
      lie: { value: layer(1) },
      glint: { value: new THREE.Vector3(...w.glint) },
      mirror: { value: new THREE.Matrix4() }
    });
  } else {
    glass = mirrorOf(level);
    add(ICE_FRAG, {
      ...light,
      base: { value: loadTexture(file(w.textures[0])) },
      bump: { value: loadTexture(file(w.textures[1])) },
      flow: { value: layer(0) },
      lie: { value: layer(1) },
      tint: { value: new THREE.Vector3(...w.tint) },
      bend: { value: w.bend * 0.02 },
      reflection: { value: glass.target.texture },
      mirror: { value: glass.matrix }
    });
  }
  const frustum = new THREE.Frustum(),
    pv = new THREE.Matrix4();
  let skipped = 0,
    drawnOnce = false;
  group.userData.tick = dt => {
    time.value += dt;
    if (sliding) sliding();
  };
  group.userData.mirror = (renderer, camera, draw, defer = false) => {
    if (!glass && !under) return;
    if (skyMap) skyMap.value = skyAtlas.value.isRenderTargetTexture ? skyAtlas.value : whiteTexture();
    if (picture && !under && !ScenePicture.isTakenBy(renderer)) under = underOf(picture.target);
    frustum.setFromProjectionMatrix(pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    if (!frustum.intersectsBox(geo.boundingBox)) {
      skipped = 0;
      drawnOnce = false;
      return;
    }
    if (drawnOnce && !(skipped >= 2 || (skipped >= 1 && !defer))) {
      skipped++;
      return;
    }
    drawnOnce = true;
    skipped = 0;
    group.visible = false;
    if (glass) glass.render(renderer, camera, draw);
    if (under) under.render(renderer, camera, draw);
    group.visible = true;
  };
  return group;
}

const SKY_VERT = `
  attribute vec4 color;
  varying vec2 vUv; varying vec3 vDir, vNormal; varying vec4 vColor;
  void main() { vUv = uv; vColor = color; vNormal = mat3(modelMatrix) * normal; vDir = (modelMatrix * vec4(position, 1.0)).xyz - cameraPosition; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
// With the map's fog on, the sky goes to the fog's colour toward the horizon (below SKY_HAZE of up, all of it at
// the horizon): the ground far off is all fog, and met the sky in a hard line (ours).
const SKY_HAZE = 0.2;
// The light on it is the map's own, not our land look (see lightSky).
const SKY_FRAG = `
  uniform sampler2D map, clouds; uniform float cloudScale, cloudRate, time; uniform vec4 cover; uniform vec3 fogTint, emissive; uniform vec2 fogRange;${HAZE_LAYERS_GLSL}
  uniform mat4 skyLights; uniform vec3 skyLightsY, skyLightsZ;
  varying vec2 vUv; varying vec3 vDir, vNormal; varying vec4 vColor;
  void main() {
    vec3 base = texture2D(map, vUv).rgb, inward = -normalize(vNormal), light = skyLights[3].rgb;
    vec4 c = texture2D(clouds, vec2(vUv.x + time * cloudRate, vUv.y) * cloudScale);
    for (int i = 0; i < 3; i++) {
      float x = dot(inward, vec3(skyLights[i].w, skyLightsY[i], skyLightsZ[i]));
      light += skyLights[i].rgb * (0.25 + 0.5 * x + 0.3125 * (1.5 * x * x - 0.5));
    }
    light = clamp(light * vColor.rgb + emissive, 0.0, 1.0);
    vec3 col = clamp(mix(base, c.rgb, c.a * vColor.a) * light * 2.0, 0.0, 1.0);
    // a closed cloud over all of it, dark and light where the map's clouds are
    col = mix(col, cover.rgb * (0.78 + 0.34 * dot(c.rgb, vec3(0.333)) * c.a), cover.a);
    if (fogRange.y > 0.0) col = mix(inLayers(col, cameraPosition + normalize(vDir) * fogRange.y), fogTint, 1.0 - smoothstep(-0.02, ${SKY_HAZE}, normalize(vDir).z));
    gl_FragColor = vec4(col, 1.0);
  }`;

// The three lights of the map and its ambient light, a column each: the colour, then the x of the way toward the light.
// The y and z of the three ways are in the other two (all of it has to fit in one small block for WebGPU).
const skyLights = { value: new THREE.Matrix4() },
  skyLightsY = { value: new THREE.Vector3() },
  skyLightsZ = { value: new THREE.Vector3() };

// map: { lights: [{ direction, color }], ambient } as in `lighting.mapLights`; flash: the lightning now, in place of
// the last light
export function lightSky(map, flash = null) {
  const colors = new Float32Array(16).fill(0.5, 12, 15);
  map?.lights.forEach(({ direction, color }, i) => {
    const isFlash = flash && i === 2,
      [x, y, z] = isFlash ? flash.dir : direction;
    colors.set(isFlash ? [flash.strength, flash.strength, flash.strength, x] : [...color, x], i * 4);
    skyLightsY.value.setComponent(i, y);
    skyLightsZ.value.setComponent(i, z);
  });
  if (map) colors.set(map.ambient, 12);
  skyLights.value.fromArray(colors);
}
lightSky(null);

export function skyMaterial(params, geometry) {
  const time = { value: 0 },
    [red = 0, green = 0, blue = 0] = params.Emissive || [];
  if (!geometry.attributes.color) geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(geometry.attributes.position.count * 4).fill(1), 4));
  const m = new THREE.ShaderMaterial({
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      map: { value: loadTexture(params.BaseTexture || '') },
      clouds: { value: loadTexture(params.CloudTexture || params.BaseTexture || '') },
      cloudScale: { value: params.CloudScale ?? 0.0025 },
      cloudRate: { value: params.CloudScrollRate ?? 0.0025 },
      emissive: { value: new THREE.Vector3(red, green, blue) },
      skyLights,
      skyLightsY,
      skyLightsZ,
      cover: { value: new THREE.Vector4(0, 0, 0, 0) }, // (the last number is how much of it; three.js begins with 1)
      fogTint: lighting.fogTint,
      fogRange: lighting.fogRange,
      hazeLayers: lighting.hazeLayers,
      time
    }
  });
  m.userData.tick = dt => {
    time.value += dt;
  };
  return m;
}
