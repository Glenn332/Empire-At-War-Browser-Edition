import * as THREE from '../../vendor/three/build/three.module.js';
import { env } from './env.js';
import { DEPTHS_WGSL } from '../game/grounddepths.js';
import { HAZE_LAYER_ROWS } from '../game/hazelayers.js';
import { DETAILED_LAYER_WGSL } from '../game/grounddetail.js';
import { MAX_TEXTURES } from '../d3d9/limits.js';
import { SHOT_LIGHT_WGSL } from '../shotlight.js';

export const PASS_WGSL = `
struct Pass {
  view: mat4x4f, proj: mat4x4f, shadowMatrix: mat4x4f,
  cameraPosition: vec3f, shadowOn: f32,
  sunDir: vec3f, shadowTexel: f32,
  sunColor: vec3f, fowSide: f32,
  fillDir: vec3f, height: f32,
  fillColor: vec3f, soft: f32,
  ambient: vec3f, shadowBias: f32,
  fogTint: vec3f, _c: f32,
  fogRange: vec2f, cloudRange: vec2f,
  fillDir2: vec3f, fillWrap: f32,
  fillColor2: vec3f, _e: f32,
  sunSpecular: vec3f, boltN: f32,
  boltAt: array<vec4f, 16>,
  boltTint: array<vec4f, 16>,
  shadowTint: vec3f, _f: f32,
  depths: vec4f, deepHaze: vec4f, deepShade: vec4f,
  hazeLayers: array<vec4f, ${HAZE_LAYER_ROWS}>,
}
@group(0) @binding(0) var<uniform> P: Pass;
// (the share of a place's look that comes through cloud round the eye: throughCloud in model.js)
fn throughCloud(at: vec3f) -> f32 { return select(1.0, clamp((P.cloudRange.y - distance(P.cameraPosition, at)) / max(1.0, P.cloudRange.y - P.cloudRange.x), 0.0, 1.0), P.cloudRange.y > 0.0); }
@group(0) @binding(1) var shadowMap: texture_depth_2d;
@group(0) @binding(2) var shadowS: sampler_comparison;
@group(0) @binding(3) var fowMap: texture_2d<f32>;
@group(0) @binding(4) var fowS: sampler;
fn glDepth(p: vec4f) -> vec4f { return vec4f(p.x, -p.y, (p.z + p.w) * 0.5, p.w); }
${DEPTHS_WGSL}
fn glMod(x: f32, y: f32) -> f32 { return x - y * floor(x / y); }
fn fillTerm(n: vec3f, d: vec3f) -> f32 {
  let x = dot(n, d);
  return select(max(x, 0.0), max(0.0, 0.25 + 0.5 * x + 0.3125 * (1.5 * x * x - 0.5)), P.fillWrap > 0.5);
}
`;

export const PARAMS = 32;
export const SOFT_WGSL = `
fn softFade(pos: vec4f, view: vec2f) -> f32 {
  if (P.soft < 0.5) { return 1.0; }
  let d = textureLoad(sceneD, min(vec2i(pos.xy * 0.5), vec2i(textureDimensions(sceneD)) - 1), 0).r;
  if (d <= 0.0 || d >= 1.0) { return 1.0; }
  let n = d * 2.0 - 1.0;
  let a = P.proj[2][2]; let b = P.proj[3][2];
  let solid = select(b / (n + a), (b - n) / a, P.proj[3][3] > 0.5);
  let k = clamp((solid - view.x) / clamp(view.y * 0.6, 1e-4, 45.0), 0.0, 1.0);
  return k * k * (3.0 - 2.0 * k);
}
`;

const MODEL_DEFINES = [
  'ADDITIVE',
  'NATIVE_MESH_ADDITIVE',
  'UV_SCROLL_RATE',
  'NEBULA',
  'NATIVE_MESH_GLOSS_EMISSIVE',
  'ALPHA',
  'UNLIT',
  'COLORIZE',
  'BUMP',
  'GLOSSMAP',
  'SPECGLOW',
  'GLOSS',
  'USE_VCOLOR',
  'FOW_DIM',
  'DETAIL',
  'SKINNED',
  'INSTSKIN',
  'REFLECT',
  'SELF_SHADOW',
  'SKYDOME',
  'WIND_TREE',
  'WIND_GRASS'
];
const LIGHTING_KEYS = [
  'sunDir',
  'sunColor',
  'fillDir',
  'fillColor',
  'fillDir2',
  'fillColor2',
  'fillWrap',
  'ambient',
  'shadowMap',
  'shadowMatrix',
  'shadowOn',
  'shadowTexel',
  'shadowBias',
  'shadowTint',
  'fogTint',
  'fogRange',
  'depths',
  'deepHaze',
  'deepShade',
  'hazeLayers',
  'fowMap',
  'fowSide'
];

export const MODEL_DRAW_WGSL = `
struct Draw {
  model: mat4x4f, modelView: mat4x4f,
  colorization: vec4f, tint: vec4f,
  emissive: vec3f, shininess: f32,
  diffuse: vec3f, opacity: f32,
  specular: vec3f, glow: f32,
  uvScroll: vec2f, uvScrollRate: vec2f,
  ghost: f32, dissolve: f32, time: f32, detailScale: f32,
  instBase: u32, tintBase: u32, boneBase: u32, alphaRef: f32,
}
@group(2) @binding(0) var<uniform> D: Draw;
`;

// The rock noise's random values (dHash in model.js) at whole coordinates, worked out once and repeating every ROCK_CELLS.
// A pixel of an asteroid needs 28 of these blends of eight corners: each is one texture read, not eight hashes.
export const ROCK_CELLS = 64;
let rockCells = null;
export function rockNoise() {
  if (rockCells) return rockCells;
  const n = ROCK_CELLS,
    f = Math.fround,
    fract = x => f(x - Math.floor(x)),
    axis = Array.from({ length: n }, (_, i) => f(fract(f((i < n * 0.75 ? i : i - n) * f(0.3183099) + f(0.1))) * 17)),
    data = new Uint8Array(n * n * n);
  let at = 0;
  for (const z of axis)
    for (const y of axis) for (const x of axis) data[at++] = Math.round(fract(f(f(f(x * y) * z) * f(f(x + y) + z))) * 255);
  rockCells = new THREE.Data3DTexture(data, n, n, n);
  rockCells.format = THREE.RedFormat;
  rockCells.minFilter = rockCells.magFilter = THREE.LinearFilter;
  rockCells.wrapS = rockCells.wrapT = rockCells.wrapR = THREE.RepeatWrapping;
  rockCells.needsUpdate = true;
  return rockCells;
}

// Skydome.fx as the original game draws it (SKYDOME_GLSL in model.js); the cloud texture takes the gloss slot and
// CloudScrollRate and CloudScale the uvScrollRate one.
const SKYDOME_WGSL = `
fn skyHarmonic(n: vec3f, d: vec3f) -> f32 {
  let x = dot(n, d);
  return 0.25 + 0.5 * x + 0.3125 * (1.5 * x * x - 0.5);
}
fn skyIrradiance(n: vec3f) -> vec3f {
  return 0.5 * (P.sunColor * skyHarmonic(n, P.sunDir) + P.fillColor * skyHarmonic(n, P.fillDir) + P.fillColor2 * skyHarmonic(n, P.fillDir2) + P.ambient);
}
fn skydomeColour(base: vec3f, cloud: vec4f, vertexColor: vec4f, normal: vec3f) -> vec3f {
  let light = clamp(skyIrradiance(-normal) * vertexColor.rgb + D.emissive, vec3f(0.0), vec3f(1.0));
  return clamp(mix(base, cloud.rgb, cloud.a * vertexColor.a) * light * 2.0, vec3f(0.0), vec3f(1.0));
}`;

// Trees and grass in the wind (WIND_GLSL in model.js); the wind takes the uvScrollRate slot, BendScale the detailScale one.
const WIND_TREE_WGSL = `
fn windPush(local: vec3f, root: vec2f, windBend: f32) -> vec2f {
  let place = sin(root * 0.0062831853);
  return D.uvScrollRate * windBend * D.detailScale * 0.5 * (sin(D.time * 2.0943951 + place.x * 6.2831853 * place.y) + 1.0);
}`;
const WIND_GRASS_WGSL = `
fn windPush(local: vec3f, root: vec2f, windBend: f32) -> vec2f {
  let speed = length(D.uvScrollRate); let bend = speed * D.detailScale;
  if (speed <= 0.0) { return vec2f(0.0); }
  let wave = 0.5 + 0.5 * sin(6.2831853 * fract(0.05 * (local.x + local.y) + (0.125 + 0.0875 * bend) * D.time));
  return D.uvScrollRate / speed * windBend * (bend + (10.0 + 1.05 * bend) * wave);
}
fn turnBlade(local: vec3f, bladeRoot: vec4f, toWorld: mat3x3f) -> vec3f {
  var facing = (vec3f(P.view[0].z, P.view[1].z, P.view[2].z) * toWorld).xy;
  let size = length(facing);
  if (bladeRoot.w >= 0.0 || size < 1e-5) { return local; }
  facing /= size;
  let arm = local.xy - bladeRoot.xy;
  return vec3f(bladeRoot.x - arm.x * facing.y - arm.y * facing.x, bladeRoot.y - arm.y * facing.y + arm.x * facing.x, local.z);
}`;

function modelCode(D, instanced, depth, turned = false, fades = true, depthOnly = false) {
  const L = [];
  const on = k => !!D[k];
  const windy = on('WIND_TREE') || on('WIND_GRASS');
  L.push(
    PASS_WGSL,
    MODEL_DRAW_WGSL,
    `
@group(1) @binding(0) var mapT: texture_2d<f32>;
@group(1) @binding(1) var mapS: sampler;
@group(1) @binding(2) var normalT: texture_2d<f32>;
@group(1) @binding(3) var normalS: sampler;
@group(1) @binding(4) var glossT: texture_2d<f32>;
@group(1) @binding(5) var glossS: sampler;
`
  );
  if (on('REFLECT'))
    L.push(`
@group(1) @binding(6) var skyT: texture_2d<f32>;
@group(1) @binding(7) var skyS: sampler;
fn skyAt(r: vec3f) -> vec3f {
  let a = abs(r);
  var i = 0.0; var F = vec3f(0.0); var U = vec3f(0.0, 0.0, 1.0);
  if (a.x >= a.y && a.x >= a.z) { i = select(1.0, 0.0, r.x > 0.0); F = vec3f(sign(r.x), 0.0, 0.0); }
  else if (a.y >= a.z) { i = select(3.0, 2.0, r.y > 0.0); F = vec3f(0.0, sign(r.y), 0.0); }
  else { i = select(5.0, 4.0, r.z > 0.0); F = vec3f(0.0, 0.0, sign(r.z)); U = vec3f(0.0, 1.0, 0.0); }
  let d = max(dot(r, F), 1e-4);
  let f = clamp(vec2f(dot(r, cross(F, U)), dot(r, U)) / d * 0.5 + 0.5, vec2f(0.004), vec2f(0.996));
  return textureSample(skyT, skyS, vec2f((i + f.x) / 6.0, f.y)).rgb;
}
`
  );
  L.push(`
@group(3) @binding(0) var<storage, read> arena: array<vec4f>;
fn arenaAt(at: u32, n: u32) -> u32 { return min(at, arrayLength(&arena) - n); }
fn boneAt(b: f32, inst: u32) -> mat4x4f { let at = arenaAt(D.boneBase + inst * 96u + u32(clamp(i32(b), 0, 23)) * 4u, 4u); return mat4x4f(arena[at], arena[at + 1u], arena[at + 2u], arena[at + 3u]); }
`);
  if (windy) L.push(on('WIND_TREE') ? WIND_TREE_WGSL : WIND_GRASS_WGSL);
  L.push(`
struct VIn {
  @location(0) position: vec3f, @location(1) normal: vec3f, @location(2) uv: vec2f,
  @location(3) tangent: vec3f, @location(4) binormal: vec3f,
  ${windy ? '@location(8) windBend: f32,' : ''}
  ${on('WIND_GRASS') ? '@location(9) bladeRoot: vec4f,' : ''}
  ${on('USE_VCOLOR') ? '@location(5) color: vec4f,' : ''}
  ${on('SKINNED') ? '@location(6) skinIndex: vec4f, @location(7) skinWeight: vec4f,' : ''}
  @builtin(instance_index) ii: u32,
}
struct VOut {
  @builtin(position) pos: vec4f,
  @location(0) vUv: vec2f, @location(1) vNormal: vec3f, @location(2) vTangent: vec3f, @location(3) vBinormal: vec3f,
  @location(4) vWorldPos: vec3f, @location(5) vTint: vec4f,
  ${on('USE_VCOLOR') ? '@location(6) vColor: vec4f,' : ''}
  ${on('DETAIL') ? '@location(7) vObjPos: vec3f,' : ''}
  ${on('NEBULA') ? '@location(8) vShade: vec3f,' : ''}
  ${on('SKYDOME') ? '@location(9) vCloudUv: vec2f,' : ''}
}
@vertex fn vs(i: VIn) -> VOut {
  var o: VOut;
  o.vUv = i.uv + D.uvScroll;
  ${on('UV_SCROLL_RATE') ? 'o.vUv += D.time * D.uvScrollRate;' : ''}
  ${on('SKYDOME') ? 'o.vCloudUv = vec2f(i.uv.x + D.time * D.uvScrollRate.x, i.uv.y) * D.uvScrollRate.y;' : ''}
  ${
    on('SKINNED')
      ? `let bi = ${on('INSTSKIN') ? 'i.ii' : '0u'};
  let skin = boneAt(i.skinIndex.x, bi) * i.skinWeight.x + boneAt(i.skinIndex.y, bi) * i.skinWeight.y
           + boneAt(i.skinIndex.z, bi) * i.skinWeight.z + boneAt(i.skinIndex.w, bi) * i.skinWeight.w;
  var mm = D.model * skin;`
      : 'var mm = D.model;'
  }
  ${
    instanced
      ? `let ib = arenaAt(D.instBase + i.ii * 4u, 4u);
  mm = D.model * mat4x4f(arena[ib], arena[ib + 1u], arena[ib + 2u], arena[ib + 3u]);
  ${on('SKINNED') ? 'mm = mm * skin;' : ''}
  o.vTint = arena[arenaAt(D.tintBase + i.ii, 1u)];`
      : 'o.vTint = vec4f(0.0);'
  }
  ${
    on('NEBULA')
      ? `let wave = sin(6.2831853 * (D.specular.y * (mm * vec4f(i.position, 1.0)).xyz + D.time * D.specular.z));
  let wp = mm * vec4f(i.position + D.specular.x * wave, 1.0);
  let vn = normalize(mat3x3f(P.view[0].xyz, P.view[1].xyz, P.view[2].xyz) * (mat3x3f(mm[0].xyz, mm[1].xyz, mm[2].xyz) * i.normal));
  var facing = vn.z * vn.z; facing *= facing; facing *= facing;
  o.vShade = clamp(${on('USE_VCOLOR') ? 'i.color.rgb' : 'vec3f(1.0)'} * (2.0 * facing + 0.1), vec3f(0.0), vec3f(1.0));`
      : `var wp = mm * vec4f(${on('WIND_GRASS') ? 'turnBlade(i.position, i.bladeRoot, mat3x3f(mm[0].xyz, mm[1].xyz, mm[2].xyz))' : 'i.position'}, 1.0);`
  }
  ${windy ? 'wp = vec4f(wp.xy + windPush(i.position, mm[3].xy, i.windBend), wp.zw);' : ''}
  o.vWorldPos = wp.xyz;
  ${on('DETAIL') ? 'o.vObjPos = i.position;' : ''}
  let nm = mat3x3f(mm[0].xyz, mm[1].xyz, mm[2].xyz);
  o.vNormal = ${on('WIND_GRASS') ? 'nm[2]' : 'nm * i.normal'};
  o.vTangent = nm * i.tangent;
  o.vBinormal = nm * i.binormal;
  ${on('USE_VCOLOR') ? 'o.vColor = i.color;' : ''}
  o.pos = glDepth(P.proj * P.view * wp);
  return o;
}
fn bayer2(a0: vec2f) -> f32 { let a = floor(a0); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
fn bayer4(a: vec2f) -> f32 { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
fn tinted(c: vec3f, t: vec4f) -> vec3f { return select(mix(c, t.rgb, t.a), c, t.a < 0.0); }
fn objectTint(t: vec4f) -> vec4f { return select(vec4f(1.0), vec4f(t.rgb, t.a + 2.0), t.a < 0.0 && t.a > -2.5); }
// (alpha -3: a craft over a land map, where it is: how much of the sun, of the sky and of the highlight it gets, game/craftshade.js)
fn hullLight(c: vec3f, own: f32) -> vec3f { let p = max(max(c.r, c.g), max(c.b, 0.001)); return c * select(1.0, (0.7 + 0.35 * (1.0 - exp((0.7 - p) * 2.0))) / p, own > 0.5 && p > 0.7); }
fn placeShade(t: vec4f, s: vec4f) -> vec4f { return select(select(vec4f(1.0, 1.0, 1.0, 0.0), vec4f(s.rgb, 1.0), s.a < -2.5 && s.a > -3.5), vec4f(t.rgb, 1.0), t.a < -2.5 && t.a > -3.5); }
fn cutAway(t: vec4f, at: vec3f) -> bool { return t.a < -4.0 && dot(at.xy, t.xy) < t.z; }
fn haze(at: vec3f) -> f32 { return select(1.0, clamp((P.fogRange.y - distance(P.cameraPosition, at)) / max(1.0, P.fogRange.y - P.fogRange.x), 0.0, 1.0), P.fogRange.y > 0.0); }
`);
  // (a depth twin of what is cut out of its picture, as leaves are, is cut out too)
  if (depthOnly) {
    if (!on('UNLIT') || (depth && on('ALPHA'))) {
      L.push(`
@fragment fn fs(v: VOut) {
  ${on('ALPHA') ? 'let base = textureSample(mapT, mapS, v.vUv);' : ''}
  ${
    fades && !on('UNLIT')
      ? `let fc = v.pos.xy;
  if (D.ghost > 0.5 && glMod(floor(fc.x) + floor(fc.y), 2.0) < 1.0) { discard; }
  if (D.dissolve > 0.0 && bayer4(fc) < D.dissolve) { discard; }`
      : ''
  }
  ${on('ALPHA') ? 'if (base.a * D.opacity <= D.alphaRef) { discard; }' : ''}
}`);
    }
    return L.join('');
  }
  if (depth) {
    L.push(`
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  ${on('ALPHA') ? 'if (textureSample(mapT, mapS, v.vUv).a * D.opacity <= D.alphaRef) { discard; }' : ''}
  ${
    on('UNLIT') || !fades
      ? ''
      : `let fc = v.pos.xy;
  if (D.ghost > 0.5 && glMod(floor(fc.x) + floor(fc.y), 2.0) < 1.0) { discard; }
  if (D.dissolve > 0.0 && bayer4(fc) < D.dissolve) { discard; }`
  }
  return vec4f(0.0);
}`);
    return L.join('');
  }
  if (!on('UNLIT'))
    L.push(`${SHOT_LIGHT_WGSL}
fn sunlit(wp: vec3f, n: vec3f) -> f32 {
  if (P.shadowOn < 0.5) { return 1.0; }
  let p = (P.shadowMatrix * vec4f(wp + n * 3.0, 1.0)).xyz;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) { return 1.0; }
  let d = p.z - P.shadowBias;
  ${
    on('ALPHA')
      ? 'let s = textureSampleCompareLevel(shadowMap, shadowS, p.xy, d);'
      : `let o = P.shadowTexel * 1.4;
  var s = textureSampleCompareLevel(shadowMap, shadowS, p.xy, d) * 2.0;
  s += textureSampleCompareLevel(shadowMap, shadowS, p.xy + vec2f(-o, -o), d);
  s += textureSampleCompareLevel(shadowMap, shadowS, p.xy + vec2f(o, -o), d);
  s += textureSampleCompareLevel(shadowMap, shadowS, p.xy + vec2f(-o, o), d);
  s += textureSampleCompareLevel(shadowMap, shadowS, p.xy + vec2f(o, o), d);
  s /= 6.0;`
  }
  let e = min(p.xy, 1.0 - p.xy);
  return mix(1.0, s, smoothstep(0.0, 0.06, min(e.x, e.y)));
}`);
  if (on('SKYDOME')) L.push(SKYDOME_WGSL);
  if (on('DETAIL'))
    L.push(`
@group(1) @binding(8) var rockT: texture_3d<f32>;
@group(1) @binding(9) var rockS: sampler;
fn dNoise(x: vec3f) -> f32 {
  let i = floor(x); let f = x - i;
  return textureSampleLevel(rockT, rockS, (i + 0.5 + f * f * (3.0 - 2.0 * f)) / ${ROCK_CELLS}.0, 0.0).r;
}
fn dFbm(p0: vec3f) -> f32 {
  var a = 0.5; var s = 0.0; var p = p0;
  for (var i = 0; i < 4; i++) { s += a * dNoise(p); p = p * 2.07 + 7.3; a *= 0.5; }
  return s;
}
fn rock(p: vec3f) -> f32 {
  let ridges = 1.0 - abs(dFbm(p * 0.6) * 2.0 - 1.0);
  return dFbm(p) * 0.6 + ridges * ridges * 0.3 + dNoise(p * 6.0) * 0.1;
}`);
  L.push(`
@fragment fn fs(v: VOut, @builtin(front_facing) facing: bool) -> @location(0) vec4f {
  let front = ${turned ? '!facing' : 'facing'};
  ${fades ? 'let fc = v.pos.xy;\n  if (cutAway(D.tint, v.vWorldPos)) { discard; }' : ''}
  var base = textureSample(mapT, mapS, v.vUv);
  ${on('REFLECT') && on('UNLIT') ? 'let skyR = skyAt(reflect(normalize(v.vWorldPos - P.cameraPosition), normalize(v.vNormal) * select(-1.0, 1.0, front)));' : ''}
  ${on('REFLECT') && on('UNLIT') ? 'base = vec4f(skyR, 1.0);' : ''}
  var albedo = base.rgb;
  ${on('COLORIZE') ? 'albedo = mix(albedo, albedo * D.colorization.rgb, base.a);' : ''}
`);
  if (on('UNLIT')) {
    const skyVertexColor = on('USE_VCOLOR') ? 'v.vColor' : 'vec4f(1.0)';
    L.push(`
  var col = albedo * D.diffuse;
  var a = base.a;
  ${on('SKYDOME') ? `col = skydomeColour(albedo, textureSample(glossT, glossS, v.vCloudUv), ${skyVertexColor}, normalize(v.vNormal)) * D.diffuse; a = ${skyVertexColor}.a;` : ''}
  ${on('USE_VCOLOR') && !on('SKYDOME') ? 'col *= v.vColor.rgb; a *= v.vColor.a;' : ''}
  let oc = objectTint(D.tint) * objectTint(v.vTint);
  col *= oc.rgb;
  a *= oc.a;
  ${
    on('NEBULA')
      ? 'return vec4f(albedo * v.vShade * D.opacity * D.glow * haze(v.vWorldPos) * layersClear(v.vWorldPos), 1.0);'
      : on('NATIVE_MESH_ADDITIVE')
        ? 'return vec4f(col * oc.a * D.opacity * D.glow * haze(v.vWorldPos) * layersClear(v.vWorldPos), 1.0);'
        : on('ADDITIVE')
          ? 'return vec4f(col * a * D.opacity * D.glow * haze(v.vWorldPos) * layersClear(v.vWorldPos), 1.0);'
          : 'return vec4f(inHaze(col, v.vWorldPos, haze(v.vWorldPos)), a * D.opacity);'
  }
}`);
    return L.join('');
  }
  // A cut-out pixel leaves before the shadows and lights: discard alone still runs the rest of the shader. WGSL allows no
  // textureSample after the return, so every texture is read above it; a reflection's lookup needs the lit normal.
  const cut = 'if (base.a * D.opacity <= D.alphaRef) { discard; return vec4f(0.0); }',
    cutEarly = on('ALPHA') && !on('REFLECT');
  L.push(`
  var n = normalize(v.vNormal);
  var gloss = 0.25;
  ${
    on('BUMP') || on('SPECGLOW') || on('REFLECT') ? 'let nt = textureSample(normalT, normalS, v.vUv);' : ''
  }
  ${on('SPECGLOW') || on('GLOSSMAP') ? 'let st = textureSample(glossT, glossS, v.vUv);' : ''}
  ${on('FOW_DIM') ? 'var seen = 1.0;\n  if (P.fowSide > 0.0) { seen = mix(0.3, 1.0, textureSample(fowMap, fowS, v.vWorldPos.xy / P.fowSide).r); }' : ''}
  ${cutEarly ? cut : ''}
  // (the sun and its highlight take the normal map's vector at the length it is stored, as in the original game)
  var storedNormal = n;
  ${
    on('BUMP')
      ? `let tn = nt.xyz * 2.0 - 1.0;
  storedNormal = tn.x * normalize(v.vTangent) + tn.y * normalize(v.vBinormal) + tn.z * n;
  n = normalize(storedNormal);
  gloss = nt.a;`
      : ''
  }
  ${on('GLOSS') ? 'gloss = base.a;' : ''}
  ${on('GLOSSMAP') ? 'gloss = st.r;' : ''}
  ${
    on('DETAIL')
      ? `{
    let q = v.vObjPos * D.detailScale;
    let tu = normalize(v.vTangent); let bv = normalize(v.vBinormal);
    let ou = normalize(cross(n, vec3f(0.31, 0.57, 0.76))); let ov = cross(n, ou);
    let h = rock(q); let hu = rock(q + ou * 0.35); let hv = rock(q + ov * 0.35);
    n = normalize(n + (ou * (h - hu) + ov * (h - hv)) * 2.6);
    albedo *= 0.62 + 0.76 * h;
    albedo *= mix(vec3f(1.0, 0.96, 0.9), vec3f(0.9, 0.96, 1.04), dNoise(q * 0.35));
    storedNormal = n;
  }`
      : ''
  }
  if (!front) { n = -n; storedNormal = -storedNormal; }
  let gn = ${on('DETAIL') ? 'n' : 'normalize(v.vNormal) * select(-1.0, 1.0, front)'};
  var shadowLit = sunlit(v.vWorldPos, normalize(v.vNormal) * select(-1.0, 1.0, front));
  ${on('SELF_SHADOW') ? 'if (P.shadowOn > 0.5) { shadowLit = min(shadowLit, smoothstep(-0.05, 0.0, dot(normalize(v.vNormal) * select(-1.0, 1.0, front), P.sunDir))); }' : ''}
  let mapShadow = P.shadowTint.x >= 0.0;
  let own = placeShade(v.vTint, D.tint);
  let sun = select(mix(mix(0.38, 0.12, own.w), 1.0, shadowLit), 1.0, mapShadow && own.w < 0.5) * own.x;
  let sunTerm = ${on('BUMP') ? 'clamp(dot(storedNormal, P.sunDir), 0.0, 1.0)' : 'fillTerm(gn, P.sunDir)'};
  let deepShare = shadeShare(v.vWorldPos);
  var light = (mix(P.ambient, P.deepShade.rgb, deepShare) + (P.fillColor * fillTerm(gn, P.fillDir) + P.fillColor2 * fillTerm(gn, P.fillDir2)) * (1.0 - deepShare)) * own.y + P.sunColor * sunTerm * sun;
  var boltSum = vec3f(0.0);
  for (var bi = 0; bi < 16; bi++) {
    if (f32(bi) >= P.boltN) { break; }
    let bd = P.boltAt[bi].xyz - v.vWorldPos;
    let bl = length(bd);
    let br = bl / P.boltAt[bi].w;
    if (br < 1.0) { boltSum += P.boltTint[bi].rgb * P.boltTint[bi].a * (1.0 - br) * (1.0 - br) * (0.3 + 0.7 * max(dot(gn, bd / max(bl, 0.001)), 0.0)); }
  }
  light += limitShotLight(min(boltSum, vec3f(1.4)), light);
  let vv = normalize(P.cameraPosition - v.vWorldPos);
  let highlight = clamp(dot(storedNormal, normalize(P.sunDir + vv)), 0.0, 1.0);
  let sp = pow(highlight, 16.0) * sun * own.z;
  let ls = objectTint(D.tint) * objectTint(v.vTint);
  ${
    on('NATIVE_MESH_GLOSS_EMISSIVE')
      ? 'var col = albedo * D.emissive * 2.0;'
      : on('SPECGLOW')
        ? `let sh = pow(max(highlight, 1e-4), st.a * 32.0) * sun * own.z;
  var col = albedo * hullLight(D.diffuse * light * ls.rgb, own.w) + P.sunSpecular * st.rgb * sh + D.emissive * nt.a;`
        : 'var col = albedo * (2.0 * D.emissive + hullLight(D.diffuse * light * ls.rgb, own.w)) + D.specular * P.sunSpecular * sp * gloss;'
  }
  ${on('REFLECT') ? 'col += skyAt(reflect(-vv, n)) * D.specular * nt.a * own.y;' : ''}
  col = tinted(col, D.tint);
  col = tinted(col, v.vTint);
  ${
    fades
      ? `if (D.ghost > 0.5 && glMod(floor(fc.x) + floor(fc.y), 2.0) < 1.0) { discard; }
  if (D.dissolve > 0.0 && bayer4(fc) < D.dissolve) { discard; }`
      : ''
  }
  ${on('FOW_DIM') ? 'col *= seen;' : ''}
  let layered = P.hazeLayers[0].z > 0.5; // (layers of haze lie before the shadow on a thing)
  if (!layered) { col = inHaze(col, v.vWorldPos, haze(v.vWorldPos)); }
  if (mapShadow && own.w < 0.5) { col *= mix(vec3f(1.0), mix(P.shadowTint, vec3f(1.0), shadowLit), throughCloud(v.vWorldPos)); }
  if (layered) { col = inHaze(col, v.vWorldPos, haze(v.vWorldPos)); }
  ${on('ALPHA') && !cutEarly ? cut : ''}
  return vec4f(col, ${on('ALPHA') ? 'base.a * ' : ''}D.opacity * ls.a);
}`);
  return L.join('');
}

export const texBinding = (b, kind = 'float', dim = '2d') => [
  { binding: b, visibility: 3, texture: { sampleType: kind, viewDimension: dim } },
  { binding: b + 1, visibility: 3, sampler: { type: kind === 'unfilterable-float' ? 'non-filtering' : 'filtering' } }
];

export const col3 = (f, o, c, d = 0) => {
  if (c) {
    f[o] = c.r ?? c.x;
    f[o + 1] = c.g ?? c.y;
    f[o + 2] = c.b ?? c.z;
  } else f[o] = f[o + 1] = f[o + 2] = d;
};
export const vec4 = (f, o, v) => {
  if (v) {
    f[o] = v.x;
    f[o + 1] = v.y;
    f[o + 2] = v.z;
    f[o + 3] = v.w;
  } else f[o] = f[o + 1] = f[o + 2] = f[o + 3] = 0;
};
export const num = u => (u ? +u.value || 0 : 0);
// (a portal cuts what glows as well: portalview.js)
const hasFades = m =>
  !!m.uniforms &&
  (m.uniforms.tint?.value?.w < -4 || (!(m.defines && m.defines.UNLIT) && (num(m.uniforms.ghost) > 0.5 || num(m.uniforms.dissolve) > 0)));
// What a material's code is asked for: { fades, depthOnly }, or true for depth alone. Left out, the material's own state says
// whether it fades.
const codeOptions = (m, opts) => ({ fades: opts?.fades ?? hasFades(m), depthOnly: opts === true || !!opts?.depthOnly });
const D3D9_FADE_LINES =
  /[ \t]*if \(D\.ghost > 0\.5 && glMod\(floor\(v\.pos\.xy\.x\) \+ floor\(v\.pos\.xy\.y\), 2\.0\) < 1\.0\) \{ discard; \}\s*if \(D\.dissolve > 0\.0 && bayer4\(v\.pos\.xy\) < D\.dissolve\) \{ discard; \}\n?/;

const D3D9_CUT_LINE = /[ \t]*if \(cutAway\(D\.tint, v\.worldPos\)\) \{ discard; \}\n?/;

let turnedSrc = null;
const turnedFrag = () => (turnedSrc ||= env.programSources.FRAG.replace(/\bgl_FrontFacing\b/g, '(!gl_FrontFacing)'));

const model = {
  name: 'model',
  match(m) {
    const P = env.programSources;
    if (!m.isShaderMaterial || m.vertexShader !== P.VERT || (m.defines && (m.defines.REFLECT || m.defines.DETAIL))) return false;
    return m.fragmentShader === P.FRAG || m.fragmentShader === P.DEPTH_FRAG || m.fragmentShader === turnedFrag();
  },
  light: m => (LIGHTING_KEYS.every(k => !m.uniforms[k] || m.uniforms[k] === env.lighting[k]) ? null : m.uniforms),
  fades: hasFades,
  depthFragment(m) {
    const D = m.defines || {};
    return !D.UNLIT || (!!D.ALPHA && m.fragmentShader === env.programSources.DEPTH_FRAG);
  },
  key(m, instanced, opts) {
    const D = m.defines || {},
      { fades, depthOnly } = codeOptions(m, opts);
    return (
      'model|' +
      MODEL_DEFINES.filter(k => D[k]).join(',') +
      (instanced ? '|I' : '') +
      (m.fragmentShader === env.programSources.DEPTH_FRAG ? '|Z' : '') +
      (m.fragmentShader === turnedFrag() ? '|T' : '') +
      (fades ? '|F' : '') +
      (depthOnly ? '|DO' : '')
    );
  },
  code(m, instanced, opts) {
    const { fades, depthOnly } = codeOptions(m, opts);
    return modelCode(
      m.defines || {},
      instanced,
      m.fragmentShader === env.programSources.DEPTH_FRAG,
      m.fragmentShader === turnedFrag(),
      fades,
      depthOnly
    );
  },
  attributes(m, instanced) {
    const D = m.defines || {},
      a = [
        ['position', 3, 0],
        ['normal', 3, 1],
        ['uv', 2, 2],
        ['tangent', 3, 3],
        ['binormal', 3, 4]
      ];
    if (D.USE_VCOLOR) a.push(['color', 4, 5]);
    if (D.SKINNED) a.push(['skinIndex', 4, 6], ['skinWeight', 4, 7]);
    if (D.WIND_TREE || D.WIND_GRASS) a.push(['windBend', 1, 8]);
    if (D.WIND_GRASS) a.push(['bladeRoot', 4, 9]);
    return { vertex: a, instance: [] };
  },
  storage: true,
  modelView: false,
  bones: m => !!(m.defines && m.defines.SKINNED),
  layout: [...texBinding(0), ...texBinding(2), ...texBinding(4)],
  textures(m) {
    const U = m.uniforms;
    const glossSlot = U.glossMap || U.skyCloudMap;
    return [U.map && U.map.value, U.normalMap && U.normalMap.value, glossSlot && glossSlot.value];
  },
  params(m, f, o) {
    const U = m.uniforms;
    vec4(f, o, U.colorization && U.colorization.value);
    vec4(f, o + 4, U.tint && U.tint.value);
    col3(f, o + 8, U.emissive && U.emissive.value);
    f[o + 11] = num(U.shininess);
    col3(f, o + 12, U.diffuse && U.diffuse.value);
    f[o + 15] = num(U.opacity);
    col3(f, o + 16, U.nebulaWave ? U.nebulaWave.value : U.specular && U.specular.value);
    f[o + 19] = num(U.glow);
    const s = U.uvScroll && U.uvScroll.value,
      scrollRate = U.uvScrollRate || U.skyCloudScroll || (U.bendScale && U.wind),
      r = scrollRate && scrollRate.value;
    f[o + 20] = s ? s.x : 0;
    f[o + 21] = s ? s.y : 0;
    f[o + 22] = r ? r.x : 0;
    f[o + 23] = r ? r.y : 0;
    f[o + 24] = num(U.ghost);
    f[o + 25] = num(U.dissolve);
    f[o + 26] = num(U.time);
    f[o + 27] = num(U.detailScale || U.bendScale);
    f[o + 31] = U.alphaRef ? U.alphaRef.value : -1;
  },
  boneSource(m) {
    const U = m.uniforms;
    if (m.defines.INSTSKIN) return U.boneTex && U.boneTex.value ? U.boneTex.value.image.data : null;
    return U.boneMatrices && U.boneMatrices.value;
  }
};

function depthOnlyWgsl(src) {
  const m = /@fragment\s+fn\s+fs\(/.exec(src);
  if (!m) return src;
  let paren = 1,
    p = m.index + m[0].length;
  while (p < src.length && paren > 0) {
    if (src[p] === '(') paren++;
    else if (src[p] === ')') paren--;
    p++;
  }
  const ret = /^\s*->\s*@location\(0\)\s+vec4f\s*\{/.exec(src.slice(p));
  if (!ret) return src;
  const openBrace = p + ret[0].length;
  let depth = 1,
    i = openBrace;
  while (i < src.length && depth > 0) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') depth--;
    i++;
  }
  const body = src.slice(openBrace, i).replace(/\breturn\s+[^;]+;/g, 'return;');
  return src.slice(0, p) + ' {' + body + src.slice(i);
}

// A mod's own compiled effect, translated (d3d9/material.js). The material carries all of it (its WGSL, constant
// registers and textures as uniforms), so a renderer in a worker draws it as well: the model's draw block and
// instances, the registers in a block of their own.
const d3d9Effect = {
  name: 'd3d9Effect',
  match: m => !!(m.isShaderMaterial && m.defines && m.defines.D3D9_EFFECT && m.uniforms && m.uniforms.sw_wgsl),
  // (the pass lighting: the material's own light directions are in its block)
  light: () => null,
  fades: hasFades,
  depthFragment: (m, instanced = false) =>
    /\bdiscard\b/.test(((instanced ? m.uniforms.sw_wgslInstanced : m.uniforms.sw_wgsl) || {}).value || ''),
  key: (m, instanced, opts) => {
    const { fades, depthOnly } = codeOptions(m, opts);
    return 'd3d9|' + m.defines.D3D9_EFFECT + (instanced ? '|I' : '') + (fades ? '|F' : '') + (depthOnly ? '|DO' : '');
  },
  code: (m, instanced, opts) => {
    const { fades, depthOnly } = codeOptions(m, opts),
      whole = (instanced ? m.uniforms.sw_wgslInstanced : m.uniforms.sw_wgsl).value,
      src = fades ? whole : whole.replace(D3D9_FADE_LINES, '').replace(D3D9_CUT_LINE, '');
    return depthOnly ? depthOnlyWgsl(src) : src;
  },
  attributes(m) {
    const vertex = [
      ['position', 3, 0],
      ['normal', 3, 1],
      ['uv', 2, 2],
      ['tangent', 3, 3],
      ['binormal', 3, 4]
    ];
    if (m.defines.USE_VCOLOR) vertex.push(['color', 4, 5]);
    if (m.defines.SKINNED) vertex.push(['skinIndex', 4, 6], ['skinWeight', 4, 7]);
    return { vertex, instance: [] };
  },
  storage: true,
  modelView: false,
  bones: m => !!(m.defines && m.defines.SKINNED),
  boneSource: m => model.boneSource(m),
  layout: [
    ...Array.from({ length: MAX_TEXTURES }, (_, slot) => texBinding(slot * 2)).flat(),
    { binding: MAX_TEXTURES * 2, visibility: 3, buffer: { type: 'uniform' } }
  ],
  textures: m => Array.from({ length: MAX_TEXTURES }, (_, slot) => m.uniforms['sw_tex' + slot]?.value || null),
  block: {
    // (the vertex registers, the pixel registers, then the light scale and three light directions)
    size: m => (m.uniforms.sw_vc.value.length / 4 + m.uniforms.sw_pc.value.length / 4 + 4) * 16,
    fill(m, f32) {
      const vc = m.uniforms.sw_vc.value,
        pc = m.uniforms.sw_pc.value,
        lights = vc.length + pc.length;
      f32.set(vc, 0);
      f32.set(pc, vc.length);
      const scale = m.uniforms.lightScale?.value;
      f32.set(scale ? [scale.x, scale.y, scale.z, scale.w] : [1, 1, 1, 1], lights);
      ['sunDir', 'fillDir', 'fillDir2'].forEach((key, i) => {
        const d = m.uniforms[key]?.value;
        if (d) f32.set([d.x, d.y, d.z, 0], lights + 4 + i * 4);
      });
    }
  },
  params: model.params
};

// The same drawn on particles (particleEffect in d3d9/material.js): quads laid out in the vertex shader from the
// values per particle the batches of particles.js have, and the systems' frames they read for them.
const d3d9Particle = {
  ...d3d9Effect,
  name: 'd3d9Particle',
  dims: null,
  match: m => d3d9Effect.match(m) && !!m.defines.D3D9_PARTICLES && !!m.uniforms.sw_frames,
  key: m => 'd3d9p|' + m.defines.D3D9_EFFECT,
  code: m => m.uniforms.sw_wgsl.value,
  attributes: () => particles.attributes(),
  bones: () => false,
  layout: [...d3d9Effect.layout, { binding: MAX_TEXTURES * 2 + 1, visibility: 1, texture: { sampleType: 'unfilterable-float' } }],
  textures: m => [...d3d9Effect.textures(m), m.uniforms.sw_frames.value]
};

const TERRAIN_SLOTS = 64;
const TERRAIN_LAYER = `fn layer(slot: f32) -> vec3f {
  let i = clamp(i32(slot + 0.5), 0, ${TERRAIN_SLOTS - 1});
  let U = T.texU[i].xyz; let V = T.texV[i].xyz;
  let at = vec2f(dot(U, vWorld), dot(V, vWorld));
  let gx = vec2f(dot(U, dPx), dot(V, dPx)); let gy = vec2f(dot(U, dPy), dot(V, dPy));
  var t = textureSampleGrad(mapT, mapS, at, i, gx, gy);
  var b = textureSampleGrad(bumpT, bumpS, at, i, gx, gy).xyz * 2.0 - 1.0;
  if (nearK > 0.0) {
    let Y = vec3f(0.299, 0.587, 0.114);
    let tf = textureSampleGrad(mapT, mapS, at * 7.0, i, gx * 7.0, gy * 7.0).rgb;
    let avg = textureSampleLevel(mapT, mapS, at, i, 9.0).rgb;
    t = vec4f(t.rgb * mix(1.0, clamp(dot(tf, Y) / max(dot(avg, Y), 0.04), 0.55, 1.6), nearK), t.a);
    let bd = textureSampleGrad(bumpT, bumpS, at * 7.0, i, gx * 7.0, gy * 7.0).xyz * 2.0 - 1.0;
    b = normalize(b + vec3f(bd.xy, 0.0) * nearK * 0.8);
  }
  let Tv = normalize(vec3f(U.xy, -dot(U.xy, n.xy) / n.z)); let Bv = normalize(vec3f(V.xy, -dot(V.xy, n.xy) / n.z));
  let L = normalize(vec3f(dot(P.sunDir, Tv), dot(P.sunDir, Bv), dot(P.sunDir, n)));
  let h = normalize(toEye + P.sunDir); let H = normalize(vec3f(dot(h, Tv), dot(h, Bv), dot(h, n)));
  var shine = clamp(dot(b, H), 0.0, 1.0); shine *= shine; shine *= shine; shine *= shine; shine *= shine;
  return t.rgb * (P.sunColor * clamp(dot(b, L), 0.0, 1.0) + soft) * T.matDiffuse[i].xyz + t.a * shine * 0.5 * P.sunColor * T.matSpecular[i].xyz;
}`;
// finish: what a battle flown over the land has laid over its ground (programs-ground.js), or null
const terrainCode = (isDetailed, finish = null) =>
  PASS_WGSL +
  `
struct Draw { model: mat4x4f, modelView: mat4x4f }
struct Terrain { texU: array<vec4f, ${TERRAIN_SLOTS}>, texV: array<vec4f, ${TERRAIN_SLOTS}>, matDiffuse: array<vec4f, ${TERRAIN_SLOTS}>, matSpecular: array<vec4f, ${TERRAIN_SLOTS}>, cloudAt: vec4f, side: vec4f, glowAt: array<vec4f, 8>, glowTint: array<vec4f, 8>, occAt: array<vec4f, 16>, lit: vec4f${finish ? ', finish: vec4f, strata: vec4f, rocky: vec4f, lampAt: vec4f' : ''} }
@group(1) @binding(0) var mapT: texture_2d_array<f32>;
@group(1) @binding(1) var mapS: sampler;
@group(1) @binding(2) var bumpT: texture_2d_array<f32>;
@group(1) @binding(3) var bumpS: sampler;
@group(1) @binding(4) var cloudsT: texture_2d<f32>;
@group(1) @binding(5) var cloudsS: sampler;
@group(1) @binding(6) var fogT: texture_2d<f32>;
@group(1) @binding(7) var fogS: sampler;
@group(1) @binding(8) var<uniform> T: Terrain;${finish ? `\n${finish.declared}` : ''}
@group(2) @binding(0) var<uniform> D: Draw;
struct VIn { @location(0) position: vec3f, @location(1) normal: vec3f, @location(2) layers: vec4f, @location(3) corner: vec2f, @location(4) shade: f32 }
struct VOut { @builtin(position) pos: vec4f, @location(0) vCorner: vec2f, @location(1) vNormal: vec3f, @location(2) vWorld: vec3f, @location(3) vShade: f32, @location(4) @interpolate(flat) vLayers: vec4f }
@vertex fn vs(i: VIn) -> VOut {
  var o: VOut;
  o.vCorner = i.corner; o.vLayers = i.layers; o.vShade = i.shade;
  o.vNormal = i.normal; o.vWorld = i.position;
  o.pos = glDepth(P.proj * D.modelView * vec4f(i.position, 1.0));
  return o;
}
fn sunlit(wp: vec3f) -> f32 {
  if (P.shadowOn < 0.5) { return 1.0; }
  let p = (P.shadowMatrix * vec4f(wp + vec3f(0.0, 0.0, 1.5), 1.0)).xyz;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) { return 1.0; }
  let d = p.z - P.shadowBias; let o = P.shadowTexel * 1.3;
  var s = textureSampleCompareLevel(shadowMap, shadowS, p.xy, d);
  s += textureSampleCompareLevel(shadowMap, shadowS, p.xy + vec2f(-o, -o), d) + textureSampleCompareLevel(shadowMap, shadowS, p.xy + vec2f(o, -o), d) + textureSampleCompareLevel(shadowMap, shadowS, p.xy + vec2f(-o, o), d) + textureSampleCompareLevel(shadowMap, shadowS, p.xy + vec2f(o, o), d);
  let e = min(p.xy, 1.0 - p.xy);
  return mix(1.0, s / 5.0, smoothstep(0.0, 0.05, min(e.x, e.y)));
}
var<private> n: vec3f;
var<private> toEye: vec3f;
var<private> dPx: vec3f;
var<private> dPy: vec3f;
var<private> soft: vec3f;
var<private> vWorld: vec3f;
var<private> nearK: f32;
${isDetailed ? DETAILED_LAYER_WGSL : TERRAIN_LAYER}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  vWorld = v.vWorld;
  n = normalize(v.vNormal); toEye = normalize(P.cameraPosition - vWorld);
  dPx = dpdx(vWorld); dPy = dpdy(vWorld);
  nearK = T.side.y * (1.0 - smoothstep(25.0, 260.0, distance(P.cameraPosition, vWorld)));
  let deepShare = shadeShare(vWorld);
  soft = mix(P.ambient, P.deepShade.rgb, deepShare) + (P.fillColor * max(dot(n, P.fillDir), 0.0) + P.fillColor2 * max(dot(n, P.fillDir2), 0.0)) * (1.0 - deepShare);
  let cl = textureSample(cloudsT, cloudsS, (vWorld.xy + T.cloudAt.xy) / T.cloudAt.z).rgb;
  let seen = textureSample(fogT, fogS, vWorld.xy / T.side.x).r;
  let Ly = v.vLayers;${finish ? `\n  ${finish.read}` : ''}
  var c: vec3f;
  if (Ly.x == Ly.y && Ly.x == Ly.z && Ly.x == Ly.w) { c = layer(Ly.x); }
  else {
    var w = vec4f((1.0 - v.vCorner.x) * (1.0 - v.vCorner.y), v.vCorner.x * (1.0 - v.vCorner.y), (1.0 - v.vCorner.x) * v.vCorner.y, v.vCorner.x * v.vCorner.y);
    if (Ly.y == Ly.x) { w.x += w.y; w.y = 0.0; }
    if (Ly.z == Ly.x) { w.x += w.z; w.z = 0.0; } else if (Ly.z == Ly.y) { w.y += w.z; w.z = 0.0; }
    if (Ly.w == Ly.x) { w.x += w.w; w.w = 0.0; } else if (Ly.w == Ly.y) { w.y += w.w; w.w = 0.0; } else if (Ly.w == Ly.z) { w.z += w.w; w.w = 0.0; }
    c = vec3f(0.0);
    if (w.x > 0.004) { c += layer(Ly.x) * w.x; }
    if (w.y > 0.004) { c += layer(Ly.y) * w.y; }
    if (w.z > 0.004) { c += layer(Ly.z) * w.z; }
    if (w.w > 0.004) { c += layer(Ly.w) * w.w; }
  }
  ${finish ? 'let shade ' : 'c *'}= cl * mix(max(P.shadowTint, vec3f(0.0)), vec3f(1.0), sunlit(vWorld));${finish ? '\n  c *= shade;' : ''}${finish?.applied || ''}
  var glow = vec3f(0.0);
  let glowN = i32(T.lit.x);
  if (glowN > 0) {
    for (var i = 0; i < glowN; i++) {
      let G = T.glowAt[i];
      if (G.w > 0.0) { let d = distance(vWorld, G.xyz) / G.w; if (d < 1.0) { glow += T.glowTint[i].rgb * T.glowTint[i].a * (1.0 - d) * (1.0 - d); } }
    }
  }
  var occ = 1.0;
  let occN = i32(T.lit.y);
  if (occN > 0) {
    for (var i = 0; i < occN; i++) {
      let O = T.occAt[i];
      if (O.z > 0.0) { let d = distance(vWorld.xy, O.xy) / O.z; if (d < 1.0) { occ *= 1.0 - O.w * (1.0 - d) * (1.0 - d); } }
    }
  }
  c = c * occ + glow * (vec3f(0.35) + c);
  let clear = select(1.0, clamp((P.fogRange.y - distance(P.cameraPosition, vWorld)) / max(1.0, P.fogRange.y - P.fogRange.x), 0.0, 1.0), P.fogRange.y > 0.0);
  return vec4f(inHaze(c * v.vShade * mix(0.3, 1.0, seen), vWorld, clear), 1.0);
}`;

const isGround = m => m.isShaderMaterial && !!m.uniforms && !!m.uniforms.texU && !!m.uniforms.bump && !!m.uniforms.cloudAt;
const terrain = {
  name: 'terrain',
  match: m => isGround(m) && !m.uniforms.finish,
  key: m => (m.uniforms.detailed ? 'terrain|detailed' : 'terrain'),
  code: m => terrainCode(!!m.uniforms.detailed),
  attributes: () => ({
    vertex: [
      ['position', 3, 0],
      ['normal', 3, 1],
      ['layers', 4, 2],
      ['corner', 2, 3],
      ['shade', 1, 4]
    ],
    instance: []
  }),
  layout: [
    ...texBinding(0, 'float', '2d-array'),
    ...texBinding(2, 'float', '2d-array'),
    ...texBinding(4),
    ...texBinding(6),
    { binding: 8, visibility: 3, buffer: { type: 'uniform' } }
  ],
  textures: m => [m.uniforms.map.value, m.uniforms.bump.value, m.uniforms.clouds.value, m.uniforms.fog.value],
  block: {
    size: (TERRAIN_SLOTS * 4 + 2 + 32 + 1) * 16,
    fill(m, f) {
      const U = m.uniforms,
        S = TERRAIN_SLOTS * 4;
      for (let k = 0; k < TERRAIN_SLOTS; k++) {
        const u = U.texU.value[k],
          v = U.texV.value[k],
          d = U.matDiffuse.value[k],
          s = U.matSpecular.value[k];
        vec4(f, k * 4, u);
        vec4(f, S + k * 4, v);
        col3(f, 2 * S + k * 4, d);
        col3(f, 3 * S + k * 4, s);
      }
      const c = U.cloudAt.value;
      f[4 * S] = c.x;
      f[4 * S + 1] = c.y;
      f[4 * S + 2] = c.z;
      f[4 * S + 4] = num(U.side);
      f[4 * S + 5] = num(U.detail);
      f[4 * S + 6] = U.detailed ? U.detailed.value.x : 0;
      f[4 * S + 7] = U.detailed ? U.detailed.value.y : 0;
      const lights = (list, at, n, gate) => {
        let last = 0;
        for (let k = 0; k < n; k++) {
          const v = list && list[k];
          f[at + k * 4] = v ? v.x : 0;
          f[at + k * 4 + 1] = v ? v.y : 0;
          f[at + k * 4 + 2] = v ? v.z : 0;
          f[at + k * 4 + 3] = v ? v.w : 0;
          if (gate && v && v[gate] > 0) last = k + 1;
        }
        return last;
      };
      f[4 * S + 136] = lights(U.glowAt && U.glowAt.value, 4 * S + 8, 8, 'w');
      lights(U.glowTint && U.glowTint.value, 4 * S + 40, 8, null);
      f[4 * S + 137] = lights(U.occAt && U.occAt.value, 4 * S + 72, 16, 'z');
    }
  },
  params() {}
};

// The ground with a finish: { declared, read, applied } in WGSL, two more textures and sixteen more numbers.
export const finishedTerrain = finish => ({
  ...terrain,
  name: 'finished terrain',
  match: m => isGround(m) && !!m.uniforms.finish,
  key: m => (m.uniforms.detailed ? 'terrain|finished|detailed' : 'terrain|finished'),
  code: m => terrainCode(!!m.uniforms.detailed, finish),
  layout: [...terrain.layout.slice(0, 8), ...texBinding(9), ...texBinding(11), terrain.layout[8]],
  textures: m => [...terrain.textures(m), m.uniforms.foot.value, m.uniforms.lampLight.value],
  block: {
    size: terrain.block.size + 64,
    fill(m, f) {
      terrain.block.fill(m, f);
      ['finish', 'strata', 'rocky', 'lampAt'].forEach((name, i) => vec4(f, terrain.block.size / 4 + 4 * i, m.uniforms[name].value));
    }
  }
});

const particleCode = kind =>
  PASS_WGSL +
  `
struct Draw { model: mat4x4f, modelView: mat4x4f }
@group(1) @binding(0) var mapT: texture_2d<f32>;
@group(1) @binding(1) var mapS: sampler;
@group(1) @binding(2) var framesT: texture_2d<f32>;
@group(1) @binding(3) var sceneD: texture_2d<f32>;
${kind === 'lit' ? '@group(1) @binding(4) var normalsT: texture_2d<f32>;\n@group(1) @binding(5) var normalsS: sampler;' : ''}
@group(2) @binding(0) var<uniform> D: Draw;
struct VIn { @location(0) position: vec3f, @location(1) center: vec4f, @location(2) tint: vec4f, @location(3) cell: vec4f, @location(4) slot: f32, @location(5) dir: vec4f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f, @location(1) vTint: vec4f, @location(2) vView: vec2f${kind === 'lit' ? ', @location(3) vToSun: vec3f, @location(4) vHalfway: vec3f, @location(5) vAround: vec3f' : ''} }
${SOFT_WGSL}
fn reach(facing: vec3f, way: vec3f) -> f32 { let x = dot(facing, way); return 0.25 + 0.5 * x + 0.3125 * (1.5 * x * x - 0.5); }
@vertex fn vs(i: VIn) -> VOut {
  var o: VOut;

  o.vUv = (i.cell.xy + vec2f(i.position.x * 0.5 + 0.5, 0.5 - i.position.y * 0.5)) * i.cell.z;
  let c = cos(i.cell.w); let s = sin(i.cell.w);
  var corner = vec2f(i.position.x * c - i.position.y * s, i.position.x * s + i.position.y * c) * i.center.w;
  var at = i.center.xyz;
  if (i.slot >= 0.0) {
    let row = clamp(i32(i.slot + 0.5), 0, i32(textureDimensions(framesT).y) - 1);
    let fa = textureLoad(framesT, vec2i(0, row), 0); let fb = textureLoad(framesT, vec2i(1, row), 0);
    let cr = cos(fa.w); let sr = sin(fa.w); let co = cos(fb.x); let so = sin(fb.x); let cq = cos(fb.y); let sq = sin(fb.y);
    let lx = at.x * co + at.z * so; let rz = at.z * co - at.x * so;
    let ly = at.y * cq + rz * sq; let lz = rz * cq - at.y * sq;
    at = vec3f(fa.x + cr * lx - sr * ly, fa.y + sr * lx + cr * ly, fa.z + lz);
  }
  ${
    kind === 'lit'
      ? `let axes = transpose(mat3x3f(P.view[0].xyz, P.view[1].xyz, P.view[2].xyz));
  let facing = axes[2];
  let along = axes[0] * cos(i.cell.w) + axes[1] * sin(i.cell.w); let across = cross(facing, along);
  let halfway = normalize(normalize(P.cameraPosition - at) + P.sunDir);
  o.vToSun = vec3f(dot(P.sunDir, along), dot(P.sunDir, across), dot(P.sunDir, facing));
  o.vHalfway = vec3f(dot(halfway, along), dot(halfway, across), dot(halfway, facing));
  o.vAround = P.fillColor * reach(facing, P.fillDir) + P.fillColor2 * reach(facing, P.fillDir2) + P.ambient;`
      : ''
  }
  o.vTint = i.tint * ${kind === 'add' ? 'throughCloud(at)' : 'vec4f(1.0, 1.0, 1.0, throughCloud(at))'};
  var mv = P.view * vec4f(at, 1.0);
  if (i.dir.w > 0.0) {
    let v = (P.view * vec4f(i.dir.xyz, 0.0)).xyz;
    let sp = length(v.xy);
    if (sp > 0.0) {
      let c0 = P.proj * mv; let c1 = P.proj * vec4f(mv.xyz + normalize(v) * 100.0, 1.0);
      let d = (c1.xy / c1.w - c0.xy / c0.w) / vec2f(P.proj[0][0], P.proj[1][1]);
      let dl = length(d);
      if (dl > 0.0) {
        let u = d / dl; let w = vec2f(u.y, -u.x);
        let a = 0.5 * (i.position.x + i.position.y); let b = 0.5 * (i.position.y - i.position.x);
        let k = select(1.0, 1.0 + i.dir.w * sp / max(sp, 1.0), b > 0.0);
        corner = (-a * w - b * k * u) * i.center.w;
      }
    }
  }
  o.vView = vec2f(-mv.z, i.center.w);
  mv = vec4f(mv.xy + corner, mv.zw);
  o.pos = glDepth(P.proj * mv);
  return o;
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  ${
    kind === 'heat'
      ? 'let t = textureSample(mapT, mapS, v.vUv); return vec4f(t.rg, 0.0, t.a * v.vTint.a);'
      : kind === 'add'
        ? 'let t = textureSample(mapT, mapS, v.vUv); return vec4f(t.rgb * v.vTint.rgb * softFade(v.pos, v.vView), 1.0);'
        : kind === 'lit'
          ? `let t = textureSample(mapT, mapS, v.vUv); let n = textureSample(normalsT, normalsS, v.vUv);
  let bump = n.xyz * 2.0 - 1.0;
  let shine = clamp(dot(bump, v.vHalfway), 0.0, 1.0); let shine2 = shine * shine;
  let lit = t.rgb * (P.sunColor * clamp(dot(bump, v.vToSun), 0.0, 1.0) + v.vAround) + 0.5 * P.sunSpecular * n.a * shine * shine2 * shine2;
  return vec4f(lit, t.a * v.vTint.a * softFade(v.pos, v.vView));`
          : 'let t = textureSample(mapT, mapS, v.vUv) * v.vTint; return vec4f(t.rgb, t.a * softFade(v.pos, v.vView));'
  }
}`;
const particleKind = m =>
  m.fragmentShader.includes('t.rg, 0.0') ? 'heat' : m.fragmentShader.includes('.rgb * vTint.rgb, 1.0') ? 'add' : 'normal';
const particles = {
  name: 'particles',
  match: m =>
    m.isShaderMaterial &&
    !!m.uniforms &&
    !!m.uniforms.frames &&
    !m.uniforms.normals &&
    m.vertexShader.startsWith('attribute vec4 center; attribute vec4 tint; attribute vec4 cell; attribute float slot;'),
  key: m => 'particles|' + particleKind(m),
  code: m => particleCode(particleKind(m)),
  attributes: () => ({
    vertex: [['position', 3, 0]],
    instance: [
      ['center', 4, 1],
      ['tint', 4, 2],
      ['cell', 4, 3],
      ['slot', 1, 4],
      ['dir', 4, 5]
    ]
  }),
  layout: [
    ...texBinding(0),
    { binding: 2, visibility: 3, texture: { sampleType: 'unfilterable-float' } },
    { binding: 3, visibility: 3, texture: { sampleType: 'unfilterable-float' } }
  ],
  textures: m => [m.uniforms.map.value, m.uniforms.frames.value, particleKind(m) === 'heat' ? null : env.softDepth],
  soft: m => particleKind(m) !== 'heat',
  params() {}
};

// Particles with a normal map, lit by the sun (LIT_FRAGMENT in particles.js).
const litParticles = {
  ...particles,
  name: 'litParticles',
  match: m => m.isShaderMaterial && !!m.uniforms && !!m.uniforms.frames && !!m.uniforms.normals,
  key: () => 'litParticles',
  code: () => particleCode('lit'),
  layout: [...particles.layout, ...texBinding(4)],
  textures: m => [m.uniforms.map.value, m.uniforms.frames.value, env.softDepth, m.uniforms.normals.value],
  soft: () => true
};

const basicCode = (map, instanced, opaque, colors) =>
  PASS_WGSL +
  `
struct Draw { model: mat4x4f, modelView: mat4x4f, diffuse: vec4f, uv0: vec4f, uv1: vec4f, uv2: vec4f }
@group(1) @binding(0) var mapT: texture_2d<f32>;
@group(1) @binding(1) var mapS: sampler;
@group(2) @binding(0) var<uniform> D: Draw;
struct VIn { @location(0) position: vec3f, ${map ? '@location(1) uv: vec2f,' : ''} ${colors ? '@location(2) color: vec4f,' : ''} ${instanced ? '@location(8) im0: vec4f, @location(9) im1: vec4f, @location(10) im2: vec4f, @location(11) im3: vec4f,' : ''} }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f ${colors ? ', @location(1) color: vec4f' : ''} }
@vertex fn vs(i: VIn) -> VOut {
  var o: VOut;
  ${colors ? 'o.color = i.color;' : ''}
  ${map ? 'o.vUv = (mat3x3f(D.uv0.xyz, D.uv1.xyz, D.uv2.xyz) * vec3f(i.uv, 1.0)).xy;' : 'o.vUv = vec2f(0.0);'}
  var mv = vec4f(i.position, 1.0);
  ${instanced ? 'mv = mat4x4f(i.im0, i.im1, i.im2, i.im3) * mv;' : ''}
  mv = D.modelView * mv;
  o.pos = glDepth(P.proj * mv);
  return o;
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  var c = D.diffuse;
  ${map ? 'c *= textureSample(mapT, mapS, v.vUv);' : ''}
  ${colors ? 'c *= v.color;' : ''}
  ${opaque ? 'c.a = 1.0;' : ''}
  return c;
}`;
const basicOpaque = m => !m.transparent && m.blending === THREE.NormalBlending;
const basic = {
  name: 'basic',
  match: m =>
    m.isMeshBasicMaterial &&
    // (the rooms inside ships have a program of their own, programs-space.js)
    !m.userData.compartment &&
    !m.alphaMap &&
    !m.envMap &&
    !m.lightMap &&
    !m.aoMap &&
    !m.specularMap &&
    !m.alphaTest &&
    !m.wireframe,
  key: (m, instanced) => 'basic|' + (m.map ? 'M' : '') + (instanced ? 'I' : '') + (basicOpaque(m) ? 'O' : '') + (m.vertexColors ? 'C' : ''),
  code: (m, instanced) => basicCode(!!m.map, instanced, basicOpaque(m), m.vertexColors),
  attributes: (m, instanced) => ({
    vertex: [['position', 3, 0], ...(m.map ? [['uv', 2, 1]] : []), ...(m.vertexColors ? [['color', 4, 2]] : [])],
    instance: instanced ? [['instanceMatrix', 16, 8]] : []
  }),
  layout: texBinding(0),
  textures: m => [m.map],
  params(m, f, o) {
    col3(f, o, m.color);
    f[o + 3] = m.opacity;
    const t = m.map;
    if (t) {
      if (t.matrixAutoUpdate) t.updateMatrix();
      const e = t.matrix.elements;
      f[o + 4] = e[0];
      f[o + 5] = e[1];
      f[o + 6] = e[2];
      f[o + 8] = e[3];
      f[o + 9] = e[4];
      f[o + 10] = e[5];
      f[o + 12] = e[6];
      f[o + 13] = e[7];
      f[o + 14] = e[8];
    }
  }
};

const SIZE = { f: [4, 4], v2: [8, 8], c3: [12, 16], v4: [16, 16], m4: [64, 16] };
export function simple(spec) {
  const fields = [],
    at = [];
  let o = 128;
  for (const [name, kind] of spec.params || []) {
    const [sz, al] = SIZE[kind];
    o = Math.ceil(o / al) * al;
    at.push([name, kind, o / 4 - PARAMS]);
    fields.push(`${name}: ${{ f: 'f32', v2: 'vec2f', c3: 'vec3f', v4: 'vec4f', m4: 'mat4x4f' }[kind]}`);
    o += sz;
  }
  if (o > 256) throw new Error(spec.name + ': block too large');
  const nt = (spec.textures || []).length;
  const tex =
    (spec.textures || [])
      .map((t, i) => `@group(1) @binding(${i * 2}) var ${t}T: texture_2d<f32>;\n@group(1) @binding(${i * 2 + 1}) var ${t}S: sampler;`)
      .join('\n') + (spec.soft ? `\n@group(1) @binding(${nt * 2}) var sceneD: texture_2d<f32>;\n${SOFT_WGSL}` : '');
  const head =
    PASS_WGSL +
    `struct Draw { model: mat4x4f, modelView: mat4x4f, ${fields.join(', ')}${fields.length ? ',' : ''} }\n${tex}\n@group(2) @binding(0) var<uniform> D: Draw;\n`;
  return {
    name: spec.name,
    match: spec.match,
    key: (m, instanced) => spec.name + (instanced ? '|I' : '') + (spec.variant ? '|' + spec.variant(m) : ''),
    code: (m, instanced) => head + spec.code(m, instanced),
    attributes: (m, instanced) => ({
      vertex: spec.vertex(m),
      instance: spec.perInstance || (instanced ? spec.instance || [['instanceMatrix', 16, 8]] : [])
    }),
    layout: [
      ...(spec.textures || []).flatMap((t, i) => texBinding(i * 2)),
      ...(spec.soft ? [{ binding: nt * 2, visibility: 3, texture: { sampleType: 'unfilterable-float' } }] : [])
    ],
    textures: m => [...(spec.textures || []).map(t => m.uniforms[t] && m.uniforms[t].value), ...(spec.soft ? [env.softDepth] : [])],
    soft: spec.soft ? () => true : undefined,
    copiesScene: spec.copiesScene, // (scenepicture.js)
    // (false: it has no use for a thing's place before the camera, which is another in every frame)
    modelView: spec.modelView,
    params(m, f, base) {
      const U = m.uniforms;
      for (const [name, kind, k] of at) {
        const v = U[name] && U[name].value;
        if (kind === 'f') f[base + k] = +v || 0;
        else if (kind === 'c3') col3(f, base + k, v);
        else if (kind === 'v2') {
          f[base + k] = v ? v.x : 0;
          f[base + k + 1] = v ? v.y : 0;
        } else if (kind === 'm4') {
          if (v) v.toArray(f, base + k);
        } else vec4(f, base + k, v);
      }
    }
  };
}

const decalAttributes = {
  vertex: () => [
    ['position', 3, 0],
    ['uv', 2, 1]
  ],
  instance: [
    ['instanceMatrix', 16, 8],
    ['uvRect', 4, 2],
    ['look', 3, 3]
  ]
};
const decalVertex = `
struct VIn { @location(0) position: vec3f, @location(1) uv: vec2f, @location(2) uvRect: vec4f, @location(3) look: vec3f,
  @location(8) im0: vec4f, @location(9) im1: vec4f, @location(10) im2: vec4f, @location(11) im3: vec4f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f, @location(1) vLook: vec3f, @location(2) vT: vec3f, @location(3) vB: vec3f, @location(4) vN: vec3f, @location(5) vFlip: f32 }
@vertex fn vs(i: VIn) -> VOut {
  var o: VOut;
  let place = D.model * mat4x4f(i.im0, i.im1, i.im2, i.im3) * vec4f(i.position, 1.0);
  o.vUv = i.uvRect.xy + i.uv * i.uvRect.zw; o.vLook = vec3f(i.look.x * throughCloud(place.xyz), i.look.yz); o.vFlip = sign(i.uvRect.w);
  let im = mat4x4f(i.im0, i.im1, i.im2, i.im3);
  let m = mat3x3f(im[0].xyz, im[1].xyz, im[2].xyz);
  o.vT = normalize(m[0]); o.vB = normalize(m[1]); o.vN = normalize(cross(m[0], m[1]));
  o.pos = glDepth(P.proj * P.view * place);
  return o;
}`;

const coloredDecals = simple({
  ...decalAttributes,
  name: 'coloredDecals',
  match: material => material.isShaderMaterial && !!material.uniforms?.sheet && !!material.uniforms.ambient,
  textures: ['sheet'],
  code: () => decalVertex + `
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let texel = textureSample(sheetT, sheetS, v.vUv);
  let intensity = floor(clamp(v.vLook.x, 0.0, 1.0) * 255.0) / 255.0;
  if (v.vLook.z > 0.5) { return vec4f(texel.rgb * intensity, 0.0); }
  var color = texel.rgb;
  if (v.vLook.y > 0.5) {
    let light = P.ambient + P.sunColor * max(0.0, dot(v.vN, P.sunDir))
      + P.fillColor * max(0.0, dot(v.vN, P.fillDir)) + P.fillColor2 * max(0.0, dot(v.vN, P.fillDir2));
    color = min(vec3f(1.0), color * 2.0 * clamp(light, vec3f(0.0), vec3f(1.0)));
  }
  let alpha = texel.a * intensity;
  return vec4f(color * alpha, alpha);
}`
});

const decals = simple({
  ...decalAttributes,
  name: 'decals',
  match: m => m.isShaderMaterial && !!m.uniforms && !!m.uniforms.sheet && !!m.uniforms.strip0,
  params: [['sunDir', 'c3']],
  textures: ['sheet', 'strip0', 'strip1', 'strip2', 'strip3', 'strip4'],
  code: () => decalVertex + `
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let t0 = textureSample(sheetT, sheetS, v.vUv);
  let t1 = textureSample(strip0T, strip0S, v.vUv.yx); let t2 = textureSample(strip1T, strip1S, v.vUv.yx);
  let t3 = textureSample(strip2T, strip2S, v.vUv.yx); let t4 = textureSample(strip3T, strip3S, v.vUv.yx);
  let t5 = textureSample(strip4T, strip4S, v.vUv.yx);
  let strip = v.vLook.z > 0.5;
  var t: vec4f;
  if (!strip) { t = t0; } else if (v.vLook.z < 1.5) { t = t1; } else if (v.vLook.z < 2.5) { t = t2; } else if (v.vLook.z < 3.5) { t = t3; } else if (v.vLook.z < 4.5) { t = t4; } else { t = t5; }
  var a = t.a * v.vLook.x;
  var f: f32;
  if (v.vLook.y > 0.5) {
    var n = t.xyz * 2.0 - 1.0;
    if (strip) { n = vec3f(n.y, n.x, n.z); } else { n = vec3f(n.xy * vec2f(-1.0, -v.vFlip), n.z); }
    let dent = clamp(length(n.xy) * 2.5, 0.0, 1.0);
    let N = normalize(v.vT * n.x + v.vB * n.y + v.vN * n.z);
    f = clamp(dot(N, D.sunDir) / max(0.25, dot(v.vN, D.sunDir)), 0.0, 2.0);
    a *= select(1.0, dent, strip);
    f = mix(1.0, f * 0.92, a);
  } else { f = mix(1.0, 0.1, a); }
  if (abs(f - 1.0) < 0.004) { discard; }
  return vec4f(vec3f(f * 0.5), 1.0);
}`
});

const shield = simple({
  name: 'shield',
  match: m => m.isShaderMaterial && !!m.uniforms && !!m.uniforms.waveMap && !!m.uniforms.distortMap && !!m.uniforms.shieldColor,
  variant: m => (m.defines && m.defines.USE_VCOLOR ? 'C' : ''),
  params: [
    ['shieldColor', 'c3'],
    ['edgeBrightness', 'f'],
    ['baseScale', 'f'],
    ['waveScale', 'f'],
    ['distortScale', 'f'],
    ['baseScroll', 'f'],
    ['waveScroll', 'f'],
    ['distortScroll', 'f'],
    ['time', 'f'],
    ['opacity', 'f']
  ],
  textures: ['map', 'waveMap', 'distortMap'],
  vertex: m => [['position', 3, 0], ['normal', 3, 1], ['uv', 2, 2], ...(m.defines && m.defines.USE_VCOLOR ? [['color', 4, 3]] : [])],
  code: m => {
    const C = !!(m.defines && m.defines.USE_VCOLOR);
    return `
struct VIn { @location(0) position: vec3f, @location(1) normal: vec3f, @location(2) uv: vec2f, ${C ? '@location(3) color: vec4f,' : ''} }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f, @location(4) vNz: f32, @location(5) vThrough: f32, ${C ? '@location(3) vColor: vec4f,' : ''} }
@vertex fn vs(i: VIn) -> VOut {
  var o: VOut;
  o.vUv = i.uv;
  o.vNz = i.normal.z;
  let wp = D.model * vec4f(i.position, 1.0);
  o.vThrough = throughCloud(wp.xyz);
  ${C ? 'o.vColor = i.color;' : ''}
  o.pos = glDepth(P.proj * P.view * wp);
  return o;
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let sd = textureSample(distortMapT, distortMapS, vec2f(v.vUv.x * D.waveScale, v.vUv.y * D.waveScale + D.time * D.waveScroll));
  let sb = textureSample(mapT, mapS, vec2f(v.vUv.x * D.baseScale, v.vUv.y * D.baseScale + D.time * D.baseScroll) + sd.xy * 0.25);
  let sw = textureSample(waveMapT, waveMapS, vec2f(v.vUv.x * D.distortScale, v.vUv.y * D.distortScale + D.time * D.distortScroll));
  var sc = sb.rgb * sw.rgb * D.shieldColor * clamp(v.vNz + D.edgeBrightness, 0.0, 1.0);
  ${C ? 'sc *= v.vColor.rgb;' : ''}
  return vec4f(sc * D.opacity * v.vThrough, 1.0);
}`;
  }
});

const skydome = simple({
  name: 'skydome',
  match: m => m.isShaderMaterial && !!m.uniforms && !!m.uniforms.clouds && !!m.uniforms.cloudScale && !!m.uniforms.cloudRate,
  params: [
    ['skyLights', 'm4'],
    ['skyLightsY', 'c3'],
    ['cloudScale', 'f'],
    ['skyLightsZ', 'c3'],
    ['cloudRate', 'f'],
    ['emissive', 'c3'],
    ['time', 'f'],
    ['cover', 'v4']
  ],
  textures: ['map', 'clouds'],
  vertex: () => [
    ['position', 3, 0],
    ['uv', 2, 1],
    ['normal', 3, 2],
    ['color', 4, 3]
  ],
  code: () => `
struct VIn { @location(0) position: vec3f, @location(1) uv: vec2f, @location(2) normal: vec3f, @location(3) color: vec4f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f, @location(1) vDir: vec3f, @location(2) vNormal: vec3f, @location(3) vColor: vec4f }
@vertex fn vs(i: VIn) -> VOut { var o: VOut; o.vUv = i.uv; o.vColor = i.color; o.vNormal = (D.model * vec4f(i.normal, 0.0)).xyz; o.vDir = (D.model * vec4f(i.position, 1.0)).xyz - P.cameraPosition; o.pos = glDepth(P.proj * D.modelView * vec4f(i.position, 1.0)); return o; }
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let base = textureSample(mapT, mapS, v.vUv).rgb;
  let c = textureSample(cloudsT, cloudsS, vec2f(v.vUv.x + D.time * D.cloudRate, v.vUv.y) * D.cloudScale);
  let inward = -normalize(v.vNormal);
  let ways = transpose(mat3x3f(vec3f(D.skyLights[0].w, D.skyLights[1].w, D.skyLights[2].w), D.skyLightsY, D.skyLightsZ));
  let x = inward * ways;
  let reach = 0.25 + 0.5 * x + 0.3125 * (1.5 * x * x - 0.5);
  let summed = D.skyLights[0].rgb * reach.x + D.skyLights[1].rgb * reach.y + D.skyLights[2].rgb * reach.z + D.skyLights[3].rgb;
  let light = clamp(summed * v.vColor.rgb + D.emissive, vec3f(0.0), vec3f(1.0));
  var col = clamp(mix(base, c.rgb, c.a * v.vColor.a) * light * 2.0, vec3f(0.0), vec3f(1.0));
  // a closed cloud over all of it, as in terrain.js
  col = mix(col, D.cover.rgb * (0.78 + 0.34 * dot(c.rgb, vec3f(0.333)) * c.a), D.cover.a);
  // the map's fog toward the horizon (see SKY_HAZE in terrain.js)
  if (P.fogRange.y > 0.0) { col = mix(inLayers(col, P.cameraPosition + normalize(v.vDir) * P.fogRange.y), P.fogTint, 1.0 - smoothstep(-0.02, 0.2, normalize(v.vDir).z)); }
  return vec4f(col, 1.0);
}`
});

const glowLines = (name, n, test) =>
  simple({
    name,
    textures: ['map'],
    match: m =>
      m.isShaderMaterial && !!m.uniforms && !!m.uniforms.map && Object.keys(m.uniforms).length === 1 && m.vertexShader.startsWith(test),
    vertex: () => [
      ['position', 3, 0],
      ['uv', 2, 1],
      ['color', n, 2]
    ],
    code: () => `
struct VIn { @location(0) position: vec3f, @location(1) uv: vec2f, @location(2) color: ${n === 3 ? 'vec3f' : 'vec4f'} }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f, @location(1) vColor: ${n === 3 ? 'vec3f' : 'vec4f'} }
@vertex fn vs(i: VIn) -> VOut { var o: VOut; o.vColor = i.color; o.vUv = i.uv; o.pos = glDepth(P.proj * D.modelView * vec4f(i.position, 1.0)); return o; }
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let t = textureSample(mapT, mapS, v.vUv);
  return ${n === 3 ? 'vec4f(t.rgb * v.vColor * t.a, 1.0)' : 'vec4f(t.rgb * v.vColor.rgb * v.vColor.a, 1.0)'};
}`
  });
const pills = glowLines('pills', 3, 'attribute vec3 color; varying vec3 vColor; varying vec2 vUv;');
const bolts = glowLines('bolts', 4, 'attribute vec4 color; varying vec4 vColor; varying vec2 vUv;');

const ghost = simple({
  name: 'ghost',
  params: [['tint', 'c3']],
  match: m => m.isShaderMaterial && m.vertexShader.startsWith('varying vec3 vN, vP; void main() { vec4 wp = modelMatrix'),
  vertex: () => [
    ['position', 3, 0],
    ['normal', 3, 1]
  ],
  code: () => `
struct VIn { @location(0) position: vec3f, @location(1) normal: vec3f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vN: vec3f, @location(1) vP: vec3f }
@vertex fn vs(i: VIn) -> VOut {
  var o: VOut;
  let wp = D.model * vec4f(i.position, 1.0); o.vP = wp.xyz; o.vN = mat3x3f(D.model[0].xyz, D.model[1].xyz, D.model[2].xyz) * i.normal;
  o.pos = glDepth(P.proj * P.view * wp);
  return o;
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let f = abs(dot(normalize(v.vN), normalize(P.cameraPosition - v.vP)));
  return vec4f(D.tint * (0.55 + 0.75 * (1.0 - f)), 0.3 + 0.4 * (1.0 - f));
}`
});

const SHEET_WGSL = `

struct VIn { @location(0) position: vec3f, @location(1) depth: f32 }

struct VOut { @builtin(position) pos: vec4f, @location(0) vWorld: vec3f, @location(1) vMirror: vec4f, @location(2) vDepth: f32 }

fn sheetHaze(at: vec3f) -> f32 { return select(1.0, clamp((P.fogRange.y - distance(P.cameraPosition, at)) / max(1.0, P.fogRange.y - P.fogRange.x), 0.0, 1.0), P.fogRange.y > 0.0); }

fn slide(vWorld: vec3f, r: vec4f, aside: f32) -> vec2f {

  return vec2f((vWorld.x * cos(r.y) + vWorld.y * sin(r.y)) / r.x + r.z * cos(r.w + aside) * D.time, vWorld.y * cos(r.y) / r.x + r.z * sin(r.w + aside) * D.time);

}

`;

const sheetVS = mirror => `

@vertex fn vs(i: VIn) -> VOut {

  var o: VOut;

  o.vWorld = i.position; o.vDepth = i.depth; o.vMirror = ${mirror ? 'D.mirror * vec4f(i.position, 1.0)' : 'vec4f(0.0)'};

  o.pos = glDepth(P.proj * D.modelView * vec4f(i.position, 1.0));

  return o;

}`;

const SHORE_WGSL = `fn shoreAlpha(depth: f32) -> f32 { return clamp(D.shore.y + (1.0 - D.shore.y) * clamp(depth * D.shore.x, 0.0, 1.0), 0.0, 1.0); }`;

const sheetVertex = () => [
  ['position', 3, 0],
  ['depth', 1, 1]
];

const water = simple({
  name: 'water',
  copiesScene: true,
  match: m => m.isShaderMaterial && !!m.uniforms && !!m.uniforms.refraction && !!m.uniforms.under && !!m.uniforms.ripple,
  params: [
    ['mirror', 'm4'],
    ['over', 'c3'],
    ['bend', 'f'],
    ['under', 'c3'],
    ['bendUnder', 'f'],
    ['ripple', 'v4'],
    ['shore', 'v2'],
    ['side', 'f'],
    ['time', 'f']
  ],
  textures: ['bump', 'reflection', 'refraction', 'fog', 'skyMap'],
  vertex: sheetVertex,
  code: () =>
    SHEET_WGSL +
    SHORE_WGSL +
    sheetVS(true) +
    `
fn skyToward(way: vec3f) -> vec3f {
  let a = abs(way);
  var face = 0.0; var forward = vec3f(0.0); var up = vec3f(0.0, 0.0, 1.0);
  if (a.x >= a.y && a.x >= a.z) { face = select(1.0, 0.0, way.x > 0.0); forward = vec3f(sign(way.x), 0.0, 0.0); }
  else if (a.y >= a.z) { face = select(3.0, 2.0, way.y > 0.0); forward = vec3f(0.0, sign(way.y), 0.0); }
  else { face = select(5.0, 4.0, way.z > 0.0); forward = vec3f(0.0, 0.0, sign(way.z)); up = vec3f(0.0, 1.0, 0.0); }
  let at = clamp(vec2f(dot(way, cross(forward, up)), dot(way, up)) / max(dot(way, forward), 1e-4) * 0.5 + 0.5, vec2f(0.004), vec2f(0.996));
  return textureSampleLevel(skyMapT, skyMapS, vec2f((face + at.x) / 6.0, at.y), 0.0).rgb;
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let d = (textureSample(bumpT, bumpS, slide(v.vWorld, D.ripple, -0.7853982)).xyz - 0.5) * 2.0 + (textureSample(bumpT, bumpS, slide(v.vWorld, D.ripple, 0.7853982)).xyz - 0.5) * 2.0;
  let push = d.xy * 200.0 / v.vMirror.w;
  let mirrored = textureSample(reflectionT, reflectionS, clamp(v.vMirror.xy / v.vMirror.w + push * D.bend, vec2f(0.002), vec2f(0.998))).rgb;
  let below = textureSampleLevel(refractionT, refractionS, clamp(v.pos.xy / vec2f(textureDimensions(refractionT)) + push * D.bendUnder, vec2f(0.002), vec2f(0.998)), 0.0).rgb;
  let sky = skyToward(reflect(normalize(v.vWorld - P.cameraPosition), normalize(d * vec3f(1.0, 1.0, 15.0))));
  let seen = mix(0.3, 1.0, textureSample(fogT, fogS, v.vWorld.xy / D.side).r);
  return vec4f((mirrored * D.over * seen + below * D.under) * sky, shoreAlpha(v.vDepth) * sheetHaze(v.vWorld));
}`
});

const lava = simple({
  name: 'lava',

  match: m => m.isShaderMaterial && !!m.uniforms && !!m.uniforms.crust && !!m.uniforms.flow,

  params: [
    ['flow', 'v4'],
    ['lie', 'v4'],
    ['glint', 'c3'],
    ['side', 'f'],
    ['time', 'f']
  ],

  textures: ['base', 'crust', 'bump', 'fog'],

  vertex: sheetVertex,

  code: () =>
    SHEET_WGSL +
    sheetVS(false) +
    `

@fragment fn fs(v: VOut) -> @location(0) vec4f {

  let at = slide(v.vWorld, D.lie, 0.0);

  let c = textureSample(crustT, crustS, at); let n = textureSample(bumpT, bumpS, at).xyz * 2.0 - 1.0;

  let h = normalize(normalize(P.cameraPosition - v.vWorld) + P.sunDir);

  let s = clamp(dot(n, h), 0.0, 1.0);

  let lit = c.rgb * (P.sunColor * clamp(dot(n, P.sunDir), 0.0, 1.0) + P.ambient) + D.glint * P.sunColor * 0.5 * s * s * s * s * s;

  let seen = mix(0.3, 1.0, textureSample(fogT, fogS, v.vWorld.xy / D.side).r);

  let flowed = textureSample(baseT, baseS, slide(v.vWorld, D.flow, 0.0)).rgb;

  return vec4f(mix(P.fogTint, mix(flowed, lit, c.a) * seen, sheetHaze(v.vWorld)), 1.0);

}`
});

const ice = simple({
  name: 'ice',

  match: m => m.isShaderMaterial && !!m.uniforms && !!m.uniforms.lie && !!m.uniforms.reflection && !m.uniforms.crust,

  params: [
    ['mirror', 'm4'],
    ['flow', 'v4'],
    ['lie', 'v4'],
    ['tint', 'c3'],
    ['bend', 'f'],
    ['side', 'f'],
    ['time', 'f']
  ],

  textures: ['base', 'bump', 'reflection', 'fog'],

  vertex: sheetVertex,

  code: () =>
    SHEET_WGSL +
    sheetVS(true) +
    `

@fragment fn fs(v: VOut) -> @location(0) vec4f {

  let n = textureSample(bumpT, bumpS, slide(v.vWorld, D.lie, 0.0)).xyz * 2.0 - 1.0;

  let c = textureSample(baseT, baseS, slide(v.vWorld, D.flow, 0.0));

  let lit = c.rgb * (P.sunColor * D.tint * clamp(dot(n, P.sunDir), 0.0, 1.0) + P.ambient);

  let r = textureSample(reflectionT, reflectionS, clamp(v.vMirror.xy / v.vMirror.w + n.xy * D.bend, vec2f(0.002), vec2f(0.998))).rgb;

  let seen = mix(0.3, 1.0, textureSample(fogT, fogS, v.vWorld.xy / D.side).r);

  return vec4f(mix(P.fogTint, mix(lit, r, c.a) * seen, sheetHaze(v.vWorld)), 1.0);

}`
});

const onlyLaser = m =>
  !!m.uniforms && Object.keys(m.uniforms).length === 4 && 'cloudRange' in m.uniforms && 'map' in m.uniforms && 'zScale' in m.uniforms && 'depthSpan' in m.uniforms;
const LASER_HEAD =
  'attribute vec4 center; attribute vec4 dir; attribute vec4 cell; attribute vec3 tint; uniform float zScale; uniform vec2 depthSpan;';
const laserIn = `
struct VIn { @location(0) position: vec3f, @location(1) center: vec4f, @location(2) dir: vec4f, @location(3) cell: vec4f, @location(4) tint: vec3f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f, @location(1) vTint: vec3f }`;
const laserOut = `
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  return vec4f(textureSample(mapT, mapS, v.vUv).rgb * v.vTint, 1.0);
}`;
const laserOverOut = `
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let t = textureSample(mapT, mapS, v.vUv);
  let c = t.rgb * v.vTint * t.a; let m = max(c.r, max(c.g, c.b));
  let a = clamp(m * 1.6, 0.0, 1.0);
  return vec4f(c / max(m, 1e-3) * a, a);
}`;
const beamSpec = {
  name: 'laserBeam',
  textures: ['map'],
  params: [
    ['zScale', 'f'],
    ['depthSpan', 'v2']
  ],
  match: m => m.isShaderMaterial && onlyLaser(m) && m.name === 'laserBeam' && m.vertexShader.startsWith(LASER_HEAD),
  vertex: () => [['position', 3, 0]],
  perInstance: [
    ['center', 4, 1],
    ['dir', 4, 2],
    ['cell', 4, 3],
    ['tint', 3, 4]
  ],
  code: () =>
    laserIn +
    `
@vertex fn vs(i: VIn) -> VOut {
  var o: VOut;
  o.vTint = i.tint * throughCloud(i.center.xyz);
  let h = P.view * vec4f(i.center.xyz, 1.0); let f = normalize((P.view * vec4f(i.dir.xyz, 0.0)).xyz);
  let s = i.dir.w * max(0.0, 1.0 + (max(0.0, -h.z) * D.depthSpan.x - D.depthSpan.y) * D.zScale);
  let A = h.xyz + f * i.center.w * 0.5; let B = h.xyz - f * i.center.w * 0.5;
  // the width runs across the bolt as seen on screen (the two ends projected), or a bolt flying toward or away from
  // the eye is drawn as a slanted band
  var sd = B.xy / max(-B.z, 1e-3) - A.xy / max(-A.z, 1e-3); var sl = length(sd);
  if (sl < 1e-6) { sd = B.xy - A.xy; sl = length(sd); }
  let p = vec3f(select(vec2f(1.0, 0.0), vec2f(-sd.y, sd.x) / sl, sl > 1e-6), 0.0);
  // the rounded ends reach out along the bolt as seen on screen, so a climbing or diving bolt keeps full ends
  let cap = select(f, vec3f(-sd / sl, 0.0), sl > 1e-6);
  let c = i32(i.position.x + 0.5);
  var P3 = B - cap * s; var uv = vec2f(0.0, 1.0);
  if (c == 0) { P3 = A + cap * s; uv = vec2f(1.0, 0.0); } else if (c == 1) { P3 = A + p * s; uv = vec2f(0.5, 0.0); } else if (c == 2) { P3 = A - p * s; uv = vec2f(1.0, 0.5); }
  else if (c == 3) { P3 = B + p * s; uv = vec2f(0.0, 0.5); } else if (c == 4) { P3 = B - p * s; uv = vec2f(0.5, 1.0); }
  o.vUv = i.cell.xy + uv * i.cell.z;
  o.pos = glDepth(P.proj * vec4f(P3, 1.0));
  return o;
}` +
    laserOut
};
const laserBeam = simple(beamSpec);
// the same bolts painted over the scene (LaserBatch over): for a daytime sky
const laserBeamOver = simple({
  ...beamSpec,
  name: 'laserBeamOver',
  match: m => m.isShaderMaterial && onlyLaser(m) && m.name === 'laserBeamOver' && m.vertexShader.startsWith(LASER_HEAD),
  code: () => beamSpec.code().replace(laserOut, laserOverOut)
});
const kiteSpec = {
  name: 'laserKite',
  textures: ['map'],
  params: [
    ['zScale', 'f'],
    ['depthSpan', 'v2']
  ],
  match: m => m.isShaderMaterial && onlyLaser(m) && m.name === 'laserKite' && m.vertexShader.startsWith(LASER_HEAD),
  vertex: () => [['position', 3, 0]],
  perInstance: [
    ['center', 4, 1],
    ['dir', 4, 2],
    ['cell', 4, 3],
    ['tint', 3, 4]
  ],
  code: () =>
    laserIn +
    `
@vertex fn vs(i: VIn) -> VOut {
  var o: VOut;
  o.vTint = i.tint * throughCloud(i.center.xyz);
  let h = P.view * vec4f(i.center.xyz, 1.0); let f = (P.view * vec4f(i.dir.xyz, 0.0)).xyz;
  let s = i.dir.w * max(0.0, 1.0 + (max(0.0, -h.z) * D.depthSpan.x - D.depthSpan.y) * D.zScale);
  let fl = length(f.xy);
  // the bolt's direction on screen, with perspective (f.xy alone skews a bolt moving toward or away from the eye)
  let sd = f.xy * -h.z + h.xy * f.z; let sl = length(sd);
  let back = select(select(vec2f(0.0, -1.0), -f.xy / fl, fl > 1e-5), -sd / sl, sl > 1e-5); let side = vec2f(-back.y, back.x);
  let k = max(1.0, i.center.w * fl);
  let c = i32(i.position.x + 0.5);
  var off = -back * s; var uv = vec2f(1.0, 1.0);
  if (c == 0) { off = side * s; uv = vec2f(0.0, 1.0); } else if (c == 1) { off = back * s * k; uv = vec2f(0.0, 0.0); } else if (c == 2) { off = -side * s; uv = vec2f(1.0, 0.0); }
  o.vUv = i.cell.xy + uv * i.cell.z;
  o.pos = glDepth(P.proj * vec4f(h.xy + off, h.z, 1.0));
  return o;
}` +
    laserOut
};
const laserKite = simple(kiteSpec);
// the same bolts painted over the scene (LaserBatch over): for a daytime sky
const laserKiteOver = simple({
  ...kiteSpec,
  name: 'laserKiteOver',
  match: m => m.isShaderMaterial && onlyLaser(m) && m.name === 'laserKiteOver' && m.vertexShader.startsWith(LASER_HEAD),
  code: () => kiteSpec.code().replace(laserOut, laserOverOut)
});

const modelReflect = {
  ...model,
  name: 'modelReflect',
  dims: null,
  match(m) {
    const P = env.programSources;
    return !!(m.isShaderMaterial && m.defines && m.defines.REFLECT && m.vertexShader === P.VERT && (m.fragmentShader === P.FRAG || m.fragmentShader === P.DEPTH_FRAG || m.fragmentShader === turnedFrag()));
  },
  layout: [...texBinding(0), ...texBinding(2), ...texBinding(4), ...texBinding(6)],
  textures(m) {
    const U = m.uniforms;
    return [U.map && U.map.value, U.normalMap && U.normalMap.value, U.glossMap && U.glossMap.value, U.skyAtlas && U.skyAtlas.value];
  }
};

// Asteroids: any of the model's programs with the rock noise on top
const modelRock = {
  ...modelReflect,
  name: 'modelRock',
  match: m => !!(m.isShaderMaterial && m.defines && m.defines.DETAIL && m.vertexShader === env.programSources.VERT),
  layout: [...modelReflect.layout, ...texBinding(8, 'float', '3d')],
  textures: m => [...modelReflect.textures(m), rockNoise()]
};

const baySurface = simple({
  name: 'baySurface',
  textures: ['map'],
  params: [
    ['tint', 'c3'],
    ['bayShade', 'f']
  ],
  match: m => m.isShaderMaterial && !!m.uniforms && !!m.uniforms.bayShade && !!m.uniforms.map,
  vertex: () => [
    ['position', 3, 0],
    ['normal', 3, 1],
    ['uv', 2, 2]
  ],
  code: () => `
struct VIn { @location(0) position: vec3f, @location(1) normal: vec3f, @location(2) uv: vec2f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f, @location(1) wp: vec3f, @location(2) n: vec3f }
@vertex fn vs(i: VIn) -> VOut {
  var o: VOut;
  let wp = D.model * vec4f(i.position, 1.0);
  o.wp = wp.xyz;
  o.n = (D.model * vec4f(i.normal, 0.0)).xyz;
  o.vUv = i.uv;
  o.pos = glDepth(P.proj * P.view * wp);
  return o;
}
fn bayLit(wp: vec3f, n: vec3f) -> f32 {
  if (P.shadowOn < 0.5) { return 1.0; }
  let p = (P.shadowMatrix * vec4f(wp + n * 0.35, 1.0)).xyz;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) { return 1.0; }
  let d = p.z - 0.0006; let o = P.shadowTexel * 1.6;
  var s = 0.0;
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) { s += textureSampleCompareLevel(shadowMap, shadowS, p.xy + vec2f(f32(x), f32(y)) * o, d); }
  }
  s /= 9.0;
  return mix(D.bayShade, 1.0, s);
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let t = textureSample(mapT, mapS, v.vUv);
  return vec4f(mix(P.fogTint, t.rgb * D.tint * bayLit(v.wp, normalize(v.n)), throughCloud(v.wp)), 1.0);
}`
});

export const families = [
  d3d9Particle,
  d3d9Effect,
  model,
  modelRock,
  modelReflect,
  terrain,
  particles,
  litParticles,
  basic,
  baySurface,
  decals,
  coloredDecals,
  shield,
  skydome,
  pills,
  bolts,
  ghost,
  water,
  lava,
  ice,
  laserBeam,
  laserBeamOver,
  laserKite,
  laserKiteOver
];
