import { diag } from './diag.js';
import * as THREE from '../vendor/three/build/three.module.js';
import { forgetOldModels, hasShadowVolume, loadALO } from './alo.js';
import { loadTexture, whiteTexture, blackTexture, capCopy, capClone } from './dds.js';
import { gfx, SHADOW_BIAS } from './gfx.js';
import { planetVertex, planetFragment } from './planetshader.js';
import { effectInfo, effectLOD, selectEffectTechnique } from './fxo.js';
import { fetchBinary } from './vfs.js';
import { planetEnvironment } from './planetlighting.js';
import { env as gpuEnv } from './gpu/env.js';
import { skyAtlas } from './skyreflect.js';
import { DEPTHS_GLSL } from './game/grounddepths.js';
import { HAZE_LAYER_ROWS } from './game/hazelayers.js';
import { SHOT_LIGHT_GLSL } from './shotlight.js';
import { CHANGING_VALUES, loadModEffect, modEffectNow, effectUniforms } from './d3d9/material.js';

const noShadow = new THREE.DepthTexture(1, 1);
noShadow.compareFunction = THREE.LessEqualCompare;
noShadow.magFilter = noShadow.minFilter = THREE.LinearFilter;
noShadow.needsUpdate = true;

export const lighting = {
  sunDir: { value: new THREE.Vector3(0.4, -0.5, 0.75).normalize() },
  sunColor: { value: new THREE.Color(1.0, 0.98, 0.94) },
  sunSpecular: { value: new THREE.Color(2, 1.96, 1.88) },
  fillDir: { value: new THREE.Vector3(-0.6, 0.5, 0.3).normalize() },
  fillColor: { value: new THREE.Color(0.25, 0.28, 0.36) },
  fillDir2: { value: new THREE.Vector3(0, 0, 1) },
  fillColor2: { value: new THREE.Color(0, 0, 0) },
  fillWrap: { value: 0 },
  ambient: { value: new THREE.Color(0.32, 0.32, 0.36) },
  shadowMap: { value: noShadow },
  shadowMatrix: { value: new THREE.Matrix4() },
  shadowOn: { value: 0 },
  shadowTexel: { value: 1 / 2048 },
  shadowBias: { value: SHADOW_BIAS },
  shadowTint: { value: new THREE.Color(-1, -1, -1) },
  fogTint: { value: new THREE.Color(0.8, 0.8, 0.8) },
  fogRange: { value: new THREE.Vector2(0, 0) },
  // where cloud round the eye takes from sight what the map's own fog leaves, such as particles, bolts and shields
  // (from, to): 0, 0 without any
  cloudRange: { value: new THREE.Vector2(0, 0) },
  // a second haze and shade further down (game/grounddepths.js): where it begins and one over how far below that it is
  // full, then its colours with 1 for one that is used
  depths: { value: new THREE.Vector2(0, 0) },
  deepHaze: { value: new THREE.Vector4(0, 0, 0, 0) },
  deepShade: { value: new THREE.Vector4(0, 0, 0, 0) },
  hazeLayers: { value: new Float32Array(HAZE_LAYER_ROWS * 4) }, // (game/hazelayers.js)
  fowMap: {
    value: (() => {
      const t = new THREE.DataTexture(new Uint8Array([255]), 1, 1, THREE.RedFormat);
      t.needsUpdate = true;
      return t;
    })()
  },
  fowSide: { value: 0 },
  // the land map's cloud shadow texture and where it lies: (drift x, drift y, tile size), tile 0 for none
  cloudMap: { value: null },
  cloudAt: { value: new THREE.Vector3(0, 0, 0) },
  // the map's wind: the way it blows, as long as it is strong
  wind: { value: new THREE.Vector2() },
  // the map's own lights as the original game hands them to its effects, when the colours above are our own look
  // rather than the map's (land): { lights: [{ direction, color, specular }] (sun, fill, fill), ambient }, or null
  mapLights: { value: null },
  // how bright each group of lamps on a land map is, for effects that ask for them (MAP_LAMPS), or null
  lamps: { value: null },
  // the wind of the weather of a battle over land, for effects that ask for it (WIND_BEND_VECTOR): { x, y, strength,
  // blown } (battleweather.js), or null
  weatherWind: { value: null },
  // how wet the land is in the weather of a battle over it, 0 to 1, for effects that ask for it (MAP_WETNESS), or null
  wetness: { value: null }
};
// WebGL would send these numbers with every change of material. Nothing reads them before a map has layers, and setHazeLayers
// turns it on then. (kept out of copies of the uniforms, or those would never send theirs)
Object.defineProperty(lighting.hazeLayers, 'needsUpdate', { value: false, writable: true });
export const boltLights = {
  boltAt: { value: Array.from({ length: 16 }, () => new THREE.Vector4()) },
  boltTint: { value: Array.from({ length: 16 }, () => new THREE.Vector4()) },
  boltN: { value: 0 }
};
gpuEnv.bolts = boltLights;

export function setWind({ heading, speed } = { heading: 0, speed: 0 }) {
  const angle = THREE.MathUtils.degToRad(heading);
  lighting.wind.value.set(Math.cos(angle) * speed, Math.sin(angle) * speed);
}
const lightingAtStart = Object.fromEntries(
  Object.entries(lighting).map(([k, u]) => [
    k,
    u.value === null || u.value?.isTexture || typeof u.value !== 'object' ? u.value : (u.value.clone?.() ?? u.value.slice())
  ])
);
// The share of a place's look that comes through that cloud: in shaders, and for what is worked out here.
export const CLOUD_GLSL = `uniform vec2 cloudRange;
float throughCloud(vec3 at) { return cloudRange.y > 0.0 ? clamp((cloudRange.y - distance(cameraPosition, at)) / max(1.0, cloudRange.y - cloudRange.x), 0.0, 1.0) : 1.0; }`;
export function throughCloud(distance) {
  const { x: from, y: to } = lighting.cloudRange.value;
  return to > 0 ? Math.min(1, Math.max(0, (to - distance) / Math.max(1, to - from))) : 1;
}
export function resetLighting() {
  for (const [k, v] of Object.entries(lightingAtStart)) {
    const u = lighting[k];
    if (v === null || v?.isTexture || typeof v !== 'object') u.value = v;
    else if (v instanceof Float32Array) u.value.set(v);
    else if (u.value?.constructor === v.constructor) u.value.copy(v);
    else u.value = v.clone();
  }
}

export const planetLighting = {
  sunDir: { value: new THREE.Vector3(0, 0, 1) },
  sunColor: { value: new THREE.Color(0.5, 0.5, 0.5) },
  sunSpecular: { value: new THREE.Color(1, 1, 1) },
  fillDir: { value: new THREE.Vector3(0, 0, 1) },
  fillColor: { value: new THREE.Color(0, 0, 0) },
  fillDir2: { value: new THREE.Vector3(0, 0, 1) },
  fillColor2: { value: new THREE.Color(0, 0, 0) },
  ambient: { value: new THREE.Color(0.05, 0.05, 0.05) }
};
export function setPlanetEnvironment(env) {
  if (!env) return;
  for (const [key, value] of Object.entries(planetEnvironment(env))) planetLighting[key].value.fromArray(value);
}

const BENDS_IN_WIND = { 'tree.fx': 'WIND_TREE', 'grass.fx': 'WIND_GRASS' };
const SKIP = /collision|shadowvolume|lightvisualize|meshheat/;
const ADDITIVE = /additive|nebula|meshshield/;
const SPEC_GLOW = /^(mesh|rskin)bumpspecglowcolorize\.fx$/;
const FOW_DIMMED =/^(terrainmeshgloss|terrainmeshbump|batchmeshgloss|batchmeshalpha|grass)\.fx$/;
const ALPHA = /alpha|tree\.fx|grass/;
const UNLIT = /skydome|nebula/;

// Skydome.fx as the original game draws it: the vertex colour times the map's spherical-harmonic light on the
// inward normal, plus the material's Emissive, lights the base texture blended toward CloudTexture by the cloud alpha
// times the vertex alpha, doubled. Sky models keep the sky dark or bright with these vertex colours and alphas.
const SKYDOME_GLSL = `
float skyHarmonic(vec3 n, vec3 d) {
  float x = dot(n, d);
  return 0.25 + 0.5 * x + 0.3125 * (1.5 * x * x - 0.5);
}
vec3 skyIrradiance(vec3 n) {
  return 0.5 * (sunColor * skyHarmonic(n, sunDir) + fillColor * skyHarmonic(n, fillDir) + fillColor2 * skyHarmonic(n, fillDir2) + ambient);
}
vec3 skydomeColour(vec3 base, vec4 cloud, vec4 vertexColor, vec3 normal) {
  vec3 light = clamp(skyIrradiance(-normal) * vertexColor.rgb + emissive, 0.0, 1.0);
  return clamp(mix(base, cloud.rgb, cloud.a * vertexColor.a) * light * 2.0, 0.0, 1.0);
}`;

// Trees and grass in the wind, as in the original game. A tree leans and rights itself every three seconds, each one at
// its own moment by where it stands. Over grass a slower wave runs along the blades. windBend is how far a vertex gives
// way (addWindBend).
const WIND_GLSL = `
attribute float windBend;
uniform vec2 wind;
uniform float bendScale;
vec2 windPush(vec3 local, vec2 root) {
#ifdef WIND_TREE
  vec2 place = sin(root * 0.0062831853);
  return wind * windBend * bendScale * 0.5 * (sin(time * 2.0943951 + place.x * 6.2831853 * place.y) + 1.0);
#else
  float speed = length(wind), bend = speed * bendScale;
  if (speed <= 0.0) return vec2(0.0);
  float wave = 0.5 + 0.5 * sin(6.2831853 * fract(0.05 * (local.x + local.y) + (0.125 + 0.0875 * bend) * time));
  return wind / speed * windBend * (bend + (10.0 + 1.05 * bend) * wave);
#endif
}
#ifdef WIND_GRASS
// A blade turns about its middle until it faces the camera. (a geometry whose blades stay as they are has no bladeRoot,
// which then reads as 0, 0, 0, 1)
attribute vec4 bladeRoot;
vec3 turnBlade(vec3 local, mat3 toWorld) {
  vec2 facing = (vec3(viewMatrix[0].z, viewMatrix[1].z, viewMatrix[2].z) * toWorld).xy;
  float size = length(facing);
  if (bladeRoot.w > 0.0 || size < 1e-5) return local;
  facing /= size;
  vec2 arm = local.xy - bladeRoot.xy;
  return vec3(bladeRoot.x - arm.x * facing.y - arm.y * facing.x, bladeRoot.y - arm.y * facing.y + arm.x * facing.x, local.z);
}
#endif`;

const VERT = `
attribute vec3 tangent;
attribute vec3 binormal;
#ifdef USE_VCOLOR
attribute vec4 color;
varying vec4 vColor;
#endif
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vTangent;
varying vec3 vBinormal;
varying vec3 vWorldPos;
#ifdef DETAIL
varying vec3 vObjPos;
#endif
varying vec4 vTint;
#ifdef USE_INSTANCING
attribute vec4 instanceTint;
#endif
uniform vec2 uvScroll;
#ifdef UV_SCROLL_RATE
uniform vec2 uvScrollRate;
#endif
#if defined(UV_SCROLL_RATE) || defined(SKYDOME) || defined(WIND_TREE) || defined(WIND_GRASS)
uniform float time;
#endif
#if defined(WIND_TREE) || defined(WIND_GRASS)
${WIND_GLSL}
#endif
#ifdef SKYDOME
// x: the material's CloudScrollRate, y: its CloudScale
uniform vec2 skyCloudScroll;
varying vec2 vCloudUv;
#endif
#ifdef NEBULA
uniform vec3 nebulaWave;
varying vec3 vShade;
#endif
#ifdef SKINNED
attribute vec4 skinIndex;
attribute vec4 skinWeight;
#ifdef INSTSKIN
uniform highp sampler2D boneTex;
mat4 boneAt(float b) { int x = int(b) * 4, y = gl_InstanceID; return mat4(texelFetch(boneTex, ivec2(x, y), 0), texelFetch(boneTex, ivec2(x + 1, y), 0), texelFetch(boneTex, ivec2(x + 2, y), 0), texelFetch(boneTex, ivec2(x + 3, y), 0)); }
#else
uniform mat4 boneMatrices[24];
mat4 boneAt(float b) { return boneMatrices[int(b)]; }
#endif
#endif
void main() {
  vUv = uv + uvScroll;
#ifdef UV_SCROLL_RATE
  vUv += time * uvScrollRate;
#endif
#ifdef SKYDOME
  vCloudUv = vec2(uv.x + time * skyCloudScroll.x, uv.y) * skyCloudScroll.y;
#endif
#ifdef SKINNED
  mat4 skin = boneAt(skinIndex.x) * skinWeight.x + boneAt(skinIndex.y) * skinWeight.y
            + boneAt(skinIndex.z) * skinWeight.z + boneAt(skinIndex.w) * skinWeight.w;
  mat4 mm = modelMatrix * skin;
#else
  mat4 mm = modelMatrix;
#endif
#ifdef USE_INSTANCING
  mm = modelMatrix * instanceMatrix;
#ifdef SKINNED
  mm = mm * skin;
#endif
  vTint = instanceTint;
#else
  vTint = vec4(0.0);
#endif
#ifdef NEBULA
  vec3 wave = sin(6.2831853 * (nebulaWave.y * (mm * vec4(position, 1.0)).xyz + time * nebulaWave.z));
  vec4 wp = mm * vec4(position + nebulaWave.x * wave, 1.0);
  vec3 vn = normalize(mat3(viewMatrix) * (mat3(mm) * normal));
  float facing = vn.z * vn.z; facing *= facing; facing *= facing;
  #ifdef USE_VCOLOR
  vShade = clamp(color.rgb * (2.0 * facing + 0.1), 0.0, 1.0);
  #else
  vShade = vec3(clamp(2.0 * facing + 0.1, 0.0, 1.0));
  #endif
#elif defined(WIND_GRASS)
  vec4 wp = mm * vec4(turnBlade(position, mat3(mm)), 1.0);
#else
  vec4 wp = mm * vec4(position, 1.0);
#endif
#if defined(WIND_TREE) || defined(WIND_GRASS)
  wp.xy += windPush(position, mm[3].xy);
#endif
  vWorldPos = wp.xyz;
#ifdef DETAIL
  vObjPos = position;
#endif
  mat3 nm = mat3(mm);
#ifdef WIND_GRASS
  // grass is lit as the ground it stands on
  vNormal = nm[2];
#else
  vNormal = nm * normal;
#endif
  vTangent = nm * tangent;
  vBinormal = nm * binormal;
#ifdef USE_VCOLOR
  vColor = color;
#endif
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const FRAG = `
uniform sampler2D map;
uniform sampler2D normalMap;
#if defined(GLOSSMAP) || defined(SPECGLOW)
uniform sampler2D glossMap;
#endif
#ifdef SKYDOME
uniform sampler2D skyCloudMap;
varying vec2 vCloudUv;
#endif
uniform vec3 sunDir, sunColor, sunSpecular, fillDir, fillColor, fillDir2, fillColor2, ambient;
uniform float fillWrap;
uniform vec4 boltAt[16], boltTint[16];
uniform float boltN;
float fillTerm(vec3 n, vec3 d) {
  float x = dot(n, d);
  return fillWrap > 0.5 ? max(0.0, 0.25 + 0.5 * x + 0.3125 * (1.5 * x * x - 0.5)) : max(x, 0.0);
}
#ifndef UNLIT
uniform highp sampler2DShadow shadowMap;
uniform mat4 shadowMatrix;
uniform float shadowOn, shadowTexel, shadowBias;
uniform vec3 shadowTint;
${SHOT_LIGHT_GLSL}
float sunlit(vec3 wp, vec3 n) {
  if (shadowOn < 0.5) return 1.0;
  vec3 p = (shadowMatrix * vec4(wp + n * 3.0, 1.0)).xyz;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 1.0;
  float d = p.z - shadowBias, o = shadowTexel * 1.4;
  float s = texture(shadowMap, vec3(p.xy, d)) * 2.0;
  s += texture(shadowMap, vec3(p.xy + vec2(-o, -o), d));
  s += texture(shadowMap, vec3(p.xy + vec2(o, -o), d));
  s += texture(shadowMap, vec3(p.xy + vec2(-o, o), d));
  s += texture(shadowMap, vec3(p.xy + vec2(o, o), d));
  s /= 6.0;
  vec2 e = min(p.xy, 1.0 - p.xy);
  return mix(1.0, s, smoothstep(0.0, 0.06, min(e.x, e.y)));
}
#endif
uniform vec3 fogTint; uniform vec2 fogRange;
${CLOUD_GLSL}
${DEPTHS_GLSL}
#ifdef FOW_DIM
uniform sampler2D fowMap; uniform float fowSide;
#endif
uniform float ghost;
uniform float dissolve;
uniform float alphaRef;
float bayer2(vec2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
#ifdef REFLECT
uniform sampler2D skyAtlas;
vec3 skyAt(vec3 r) {
  vec3 a = abs(r), F, U;
  float i;
  if (a.x >= a.y && a.x >= a.z) { i = r.x > 0.0 ? 0.0 : 1.0; F = vec3(sign(r.x), 0.0, 0.0); U = vec3(0.0, 0.0, 1.0); }
  else if (a.y >= a.z) { i = r.y > 0.0 ? 2.0 : 3.0; F = vec3(0.0, sign(r.y), 0.0); U = vec3(0.0, 0.0, 1.0); }
  else { i = r.z > 0.0 ? 4.0 : 5.0; F = vec3(0.0, 0.0, sign(r.z)); U = vec3(0.0, 1.0, 0.0); }
  float d = max(dot(r, F), 1e-4);
  vec2 f = clamp(vec2(dot(r, cross(F, U)), dot(r, U)) / d * 0.5 + 0.5, 0.004, 0.996);
  return texture2D(skyAtlas, vec2((i + f.x) / 6.0, f.y)).rgb;
}
#endif
float haze(vec3 at) { return fogRange.y > 0.0 ? clamp((fogRange.y - distance(cameraPosition, at)) / max(1.0, fogRange.y - fogRange.x), 0.0, 1.0) : 1.0; }
uniform vec4 colorization;
uniform vec3 emissive, diffuse, specular;
uniform float shininess, opacity, glow;
uniform vec4 tint;
#ifdef SKYDOME
${SKYDOME_GLSL}
#endif
varying vec4 vTint;
vec3 tinted(vec3 c, vec4 t) { return t.a < 0.0 ? c : mix(c, t.rgb, t.a); }
vec4 objectTint(vec4 t) { return t.a < 0.0 && t.a > -2.5 ? vec4(t.rgb, t.a + 2.0) : vec4(1.0); }
// (alpha -3: a craft over a land map, where it is: how much of the sun, of the sky and of the highlight it gets, game/craftshade.js)
// (in full sun the light on it levels off toward white so a white hull is not burnt flat)
vec3 hullLight(vec3 c, float own) { float p = max(max(c.r, c.g), max(c.b, 0.001)); return own > 0.5 && p > 0.7 ? c * ((0.7 + 0.35 * (1.0 - exp((0.7 - p) * 2.0))) / p) : c; }
vec4 placeShade(vec4 t, vec4 s) { return t.a < -2.5 && t.a > -3.5 ? vec4(t.rgb, 1.0) : s.a < -2.5 && s.a > -3.5 ? vec4(s.rgb, 1.0) : vec4(1.0, 1.0, 1.0, 0.0); }
varying vec2 vUv;
varying vec3 vNormal, vTangent, vBinormal, vWorldPos;
// (a tint below -4 is the plane a ship is cut at as it comes through a portal: game/portalview.js)
bool cutAway(vec4 t) { return t.a < -4.0 && dot(vWorldPos.xy, t.xy) < t.z; }
#ifdef USE_VCOLOR
varying vec4 vColor;
#endif
#ifdef NEBULA
varying vec3 vShade;
#endif
#ifdef DETAIL
varying vec3 vObjPos;
uniform float detailScale;
float dHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float dNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(dHash(i), dHash(i + vec3(1, 0, 0)), f.x), mix(dHash(i + vec3(0, 1, 0)), dHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(dHash(i + vec3(0, 0, 1)), dHash(i + vec3(1, 0, 1)), f.x), mix(dHash(i + vec3(0, 1, 1)), dHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float dFbm(vec3 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 4; i++) { s += a * dNoise(p); p = p * 2.07 + 7.3; a *= 0.5; }
  return s;
}
float rock(vec3 p) {
  float ridges = 1.0 - abs(dFbm(p * 0.6) * 2.0 - 1.0);
  return dFbm(p) * 0.6 + ridges * ridges * 0.3 + dNoise(p * 6.0) * 0.1;
}
#endif
void main() {
  if (cutAway(tint)) discard;
  vec4 base = texture2D(map, vUv);
  vec3 albedo = base.rgb;
#ifdef COLORIZE
  albedo = mix(albedo, albedo * colorization.rgb, base.a);
#endif
#ifdef UNLIT
  #ifdef REFLECT
  albedo = skyAt(reflect(normalize(vWorldPos - cameraPosition), normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0)));
  base.a = 1.0;
  #endif
  #ifdef SKYDOME
  #ifdef USE_VCOLOR
  vec4 skyVertexColor = vColor;
  #else
  vec4 skyVertexColor = vec4(1.0);
  #endif
  albedo = skydomeColour(albedo, texture2D(skyCloudMap, vCloudUv), skyVertexColor, normalize(vNormal));
  base.a = skyVertexColor.a;
  #endif
  vec3 col = albedo * diffuse;
  float a = base.a;
  #if defined(USE_VCOLOR) && !defined(SKYDOME)
  col *= vColor.rgb; a *= vColor.a;
  #endif
  vec4 oc = objectTint(tint) * objectTint(vTint);
  col *= oc.rgb;
  a *= oc.a;
  #ifdef NEBULA
  gl_FragColor = vec4(albedo * vShade * opacity * glow * haze(vWorldPos) * layersClear(vWorldPos), 1.0);
  #elif defined(NATIVE_MESH_ADDITIVE)
  gl_FragColor = vec4(col * oc.a * opacity * glow * haze(vWorldPos) * layersClear(vWorldPos), 1.0);
  #elif defined(ADDITIVE)
  gl_FragColor = vec4(col * a * opacity * glow * haze(vWorldPos) * layersClear(vWorldPos), 1.0);
  #else
  gl_FragColor = vec4(inHaze(col, vWorldPos, haze(vWorldPos)), a * opacity);
  #endif
#else
  vec3 n = normalize(vNormal);
  float gloss = 0.25;
  #if defined(BUMP) || defined(SPECGLOW) || defined(REFLECT)
  vec4 nt = texture2D(normalMap, vUv);
  #endif
  // (the sun and its highlight take the normal map's vector at the length it is stored, as in the original game)
  vec3 storedNormal = n;
  #ifdef BUMP
  vec3 tn = nt.xyz * 2.0 - 1.0;
  storedNormal = tn.x * normalize(vTangent) + tn.y * normalize(vBinormal) + tn.z * n;
  n = normalize(storedNormal);
  gloss = nt.a;
  #endif
  #ifdef GLOSS
  gloss = base.a;
  #endif
  #ifdef GLOSSMAP
  gloss = texture2D(glossMap, vUv).r;
  #endif
  #ifdef DETAIL
  {
    vec3 q = vObjPos * detailScale;
    vec3 tu = normalize(vTangent), bv = normalize(vBinormal);
    vec3 ou = normalize(cross(n, vec3(0.31, 0.57, 0.76))), ov = cross(n, ou);
    float h = rock(q), hu = rock(q + ou * 0.35), hv = rock(q + ov * 0.35);
    n = normalize(n + (ou * (h - hu) + ov * (h - hv)) * 2.6);
    albedo *= 0.62 + 0.76 * h;
    albedo *= mix(vec3(1.0, 0.96, 0.9), vec3(0.9, 0.96, 1.04), dNoise(q * 0.35));
    storedNormal = n;
  }
  #endif
  if (!gl_FrontFacing) {
    n = -n;
    storedNormal = -storedNormal;
  }
  vec3 gn = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
  #ifdef DETAIL
  gn = n;
  #endif
  float shadowLit = sunlit(vWorldPos, normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0));
  #ifdef SELF_SHADOW
  if (shadowOn > 0.5) shadowLit = min(shadowLit, smoothstep(-0.05, 0.0, dot(normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0), sunDir)));
  #endif
  bool mapShadow = shadowTint.x >= 0.0;
  vec4 own = placeShade(vTint, tint);
  float sun = (mapShadow && own.w < 0.5 ? 1.0 : mix(mix(0.38, 0.12, own.w), 1.0, shadowLit)) * own.x;
  #ifdef BUMP
  float sunTerm = clamp(dot(storedNormal, sunDir), 0.0, 1.0);
  #else
  float sunTerm = fillTerm(gn, sunDir);
  #endif
  float deepShare = shadeShare(vWorldPos);
  vec3 light = (mix(ambient, deepShade.rgb, deepShare) + (fillColor * fillTerm(gn, fillDir) + fillColor2 * fillTerm(gn, fillDir2)) * (1.0 - deepShare)) * own.y + sunColor * sunTerm * sun;
  vec3 boltSum = vec3(0.0);
  for (int i = 0; i < 16; i++) {
    if (float(i) >= boltN) break;
    vec3 bd = boltAt[i].xyz - vWorldPos;
    float bl = length(bd), br = bl / boltAt[i].w;
    if (br < 1.0) boltSum += boltTint[i].rgb * boltTint[i].a * (1.0 - br) * (1.0 - br) * (0.3 + 0.7 * max(dot(gn, bd / max(bl, 0.001)), 0.0));
  }
  light += limitShotLight(min(boltSum, vec3(1.4)), light);
  vec3 v = normalize(cameraPosition - vWorldPos);
  float highlight = clamp(dot(storedNormal, normalize(sunDir + v)), 0.0, 1.0);
  float sp = pow(highlight, 16.0) * sun * own.z;
  vec4 ls = objectTint(tint) * objectTint(vTint);
  #ifdef NATIVE_MESH_GLOSS_EMISSIVE
  vec3 col = albedo * emissive * 2.0;
  #elif defined(SPECGLOW)
  vec4 st = texture2D(glossMap, vUv);
  float sh = pow(max(highlight, 1e-4), st.a * 32.0) * sun * own.z;
  vec3 col = albedo * hullLight(diffuse * light * ls.rgb, own.w) + sunSpecular * st.rgb * sh + emissive * nt.a;
  #else
  vec3 col = albedo * (2.0 * emissive + hullLight(diffuse * light * ls.rgb, own.w)) + specular * sunSpecular * sp * gloss;
  #endif
  #ifdef REFLECT
  col += skyAt(reflect(-v, n)) * specular * nt.a * own.y;
  #endif
  col = tinted(col, tint);
  col = tinted(col, vTint);
  if (ghost > 0.5 && mod(floor(gl_FragCoord.x) + floor(gl_FragCoord.y), 2.0) < 1.0) discard;
  if (dissolve > 0.0 && bayer4(gl_FragCoord.xy) < dissolve) discard;
  #ifdef FOW_DIM
  if (fowSide > 0.0) col *= mix(0.3, 1.0, texture2D(fowMap, vWorldPos.xy / fowSide).r);
  #endif
  bool layered = hazeLayers[0].z > 0.5; // (layers of haze lie before the shadow on a thing)
  if (!layered) col = inHaze(col, vWorldPos, haze(vWorldPos));
  if (mapShadow && own.w < 0.5) col *= mix(vec3(1.0), mix(shadowTint, vec3(1.0), shadowLit), throughCloud(vWorldPos));
  if (layered) col = inHaze(col, vWorldPos, haze(vWorldPos));
  #ifdef ALPHA
  if (base.a * opacity <= alphaRef) discard;
  gl_FragColor = vec4(col, base.a * opacity * ls.a);
  #else
  gl_FragColor = vec4(col, opacity * ls.a);
  #endif
#endif
}`;

export const planetClock = { value: 0 };
let planetEffect = null;
function planetEffectInfo() {
  return (planetEffect ||= Promise.all(['Data/Art/Shaders/Planet.fxo', 'Data/Art/Shaders/Engine/Global.fxo'].map(fetchBinary)).then(
    ([bytes, global]) => {
      const effect = bytes ? effectInfo(bytes) : { samplers: new Map(), techniques: [] };
      const defaults = global ? effectInfo(global) : null;
      effect.globalSampler = defaults?.samplers.get('DefaultSampler') || new Map();
      effect.globalStates = defaults?.techniques.find(t => t.name === 't0')?.passes.flatMap(p => p.states) || [];
      return effect;
    }
  ));
}

// The largest planet texture, in texels, that planet materials made from now on keep (0 = the whole file). The galaxy
// map loads its planets with PLANET_TEXTURE_CAP and lifts it per planet on zoom (capTexture).
export const PLANET_TEXTURE_CAP = 1024;
let planetCap = 0;
export function setPlanetTextureCap(cap) {
  const before = planetCap;
  planetCap = cap | 0;
  return before;
}

function makePlanetMaterial(p) {
  const cap = planetCap;
  const c3 = (v, d) => (Array.isArray(v) ? new THREE.Color(v[0], v[1], v[2]) : new THREE.Color(d, d, d));
  const detail = gfx.shader | 0,
    requests = [];
  const definesFor = lod => (lod === 0 ? { PLANET_FIXED: 1 } : lod === 2 ? { PLANET_DX8: 1 } : {});
  const selected = planetEffectInfo().then(effect => {
    const technique = selectEffectTechnique(effect, detail, { validate: t => [0, 2, 3].includes(effectLOD(t.annotations.LOD)) });
    const lod = technique ? effectLOD(technique.annotations.LOD) : detail >= 3 ? 3 : detail >= 2 ? 2 : 0;
    // (a planet drawn with a mod's own effect keeps that effect's program)
    if (!m.userData.modEffect) {
      m.defines = definesFor(lod);
      m.needsUpdate = true;
    }
    m.userData.planetTechnique = technique?.name || '';
    return { effect, technique, lod };
  });
  const tex = (name, sampler, stage) => {
    const source = name ? loadTexture(name) : whiteTexture(),
      texture = name ? capClone(source, cap) : source.clone();
    texture.userData = { ...source.userData, cap };
    const ready = Promise.all([source.userData.ready, selected]).then(([, { effect, technique, lod }]) => {
      texture.copy(source);
      texture.isCompressedTexture = source.isCompressedTexture === true;
      texture.isDataTexture = source.isDataTexture === true;
      if (name) capCopy(texture, cap);
      const fixedStates = [
        ...effect.globalStates,
        ...(technique?.passes.filter(p => !p.annotations.AlamoCleanup).flatMap(p => p.states) || [])
      ];
      const states =
        lod === 0
          ? new Map([
              ...effect.globalSampler,
              ...fixedStates.filter(s => s.index === stage && s.value !== undefined).map(s => [s.id, s.value])
            ])
          : effect.samplers.get(sampler);
      const min = states?.get(0xaa) ?? 2,
        mag = states?.get(0xa9) ?? 2,
        mip = states?.get(0xab) ?? 2;
      texture.anisotropy = min === 3 || mag === 3 ? (states?.get(0xae) ?? 1) : 1;
      texture.magFilter = mag === 1 ? THREE.NearestFilter : THREE.LinearFilter;
      texture.minFilter =
        mip === 0 || !texture.mipmaps?.length
          ? min === 1
            ? THREE.NearestFilter
            : THREE.LinearFilter
          : min === 1
            ? mip === 1
              ? THREE.NearestMipmapNearestFilter
              : THREE.NearestMipmapLinearFilter
            : mip === 1
              ? THREE.LinearMipmapNearestFilter
              : THREE.LinearMipmapLinearFilter;
      const wrap = value => (value === 2 ? THREE.MirroredRepeatWrapping : value === 3 ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping);
      texture.wrapS = wrap(states?.get(0xa5));
      texture.wrapT = wrap(states?.get(0xa6));
      texture.needsUpdate = true;
      texture.userData.ready = ready;
    });
    texture.userData.ready = ready;
    requests.push(ready);
    return texture;
  };
  const m = new THREE.ShaderMaterial({
    vertexShader: planetVertex,
    fragmentShader: planetFragment,
    defines: definesFor(detail >= 3 ? 3 : detail >= 2 ? 2 : 0),
    uniforms: {
      ...planetLighting,
      map: { value: tex(p.BaseTexture, 'BaseSampler', 0) },
      normalMap: { value: tex(p.NormalTexture, 'NormalSampler') },
      cloudMap: { value: tex(p.CloudTexture, 'CloudSampler', 1) },
      cloudNormalMap: { value: tex(p.CloudNormalTexture, 'CloudNormalSampler') },
      emissive: { value: c3(p.Emissive, 0) },
      diffuse: { value: c3(p.Diffuse, 1) },
      specular: { value: c3(p.Specular, 1) },
      atmosphere: { value: new THREE.Vector4(...(p.Atmosphere || [0, 0, 0, 1])) },
      cityColor: { value: c3(p.CityColor, 1) },
      atmospherePower: { value: p.AtmospherePower ?? 4.5 },
      cloudScroll: { value: p.CloudScrollRate ?? 0.0025 },
      lightScale: { value: new THREE.Vector4(...(p.LightScale || [1, 1, 1, 1])) },
      time: planetClock,
      opacity: { value: 1 }
    },
    blending: (p.LightScale?.[3] ?? 1) < 1 ? THREE.CustomBlending : THREE.NormalBlending,
    blendSrc: THREE.SrcAlphaFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor
  });
  m.userData.planet = true;
  m.userData.ready = Promise.all(requests);
  return m;
}

const SHIELD_VERT = `
${CLOUD_GLSL}
varying float vThrough;
#ifdef USE_VCOLOR
attribute vec4 color;
varying vec4 vColor;
#endif
varying vec2 vUv;
varying float vNz;
void main() {
  vUv = uv;
  vNz = normal.z;
#ifdef USE_VCOLOR
  vColor = color;
#endif
  vec4 place = modelMatrix * vec4(position, 1.0);
  vThrough = throughCloud(place.xyz);
  gl_Position = projectionMatrix * viewMatrix * place;
}`;
const SHIELD_FRAG = `
varying float vThrough;
uniform sampler2D map, waveMap, distortMap;
uniform vec3 shieldColor;
uniform float edgeBrightness, baseScale, waveScale, distortScale, baseScroll, waveScroll, distortScroll, time, opacity;
varying vec2 vUv;
varying float vNz;
#ifdef USE_VCOLOR
varying vec4 vColor;
#endif
void main() {
  vec4 d = texture2D(distortMap, vec2(vUv.x * waveScale, vUv.y * waveScale + time * waveScroll));
  vec4 b = texture2D(map, vec2(vUv.x * baseScale, vUv.y * baseScale + time * baseScroll) + d.xy * 0.25);
  vec4 wv = texture2D(waveMap, vec2(vUv.x * distortScale, vUv.y * distortScale + time * distortScroll));
  vec3 c = b.rgb * wv.rgb * shieldColor * clamp(vNz + edgeBrightness, 0.0, 1.0);
#ifdef USE_VCOLOR
  c *= vColor.rgb;
#endif
  gl_FragColor = vec4(c * opacity * vThrough, 1.0);
}`;

// The picture of an additive material that names none: black, so it adds nothing, as in the original game, where a
// shader reads black from a texture that is not set. (At the lowest shader detail the material's colour is drawn.) Mods
// put meshshield.fx without any picture round their planets as an atmosphere, which would be a white disc otherwise.
export const unsetAdditiveTexture = detail => (detail > 0 ? blackTexture() : whiteTexture());

function makeShieldMaterial(p, format) {
  const tex = name => (name ? loadTexture(name) : unsetAdditiveTexture(gfx.shader | 0));
  const defines = {};
  if (format.endsWith('C')) defines.USE_VCOLOR = 1;
  const c = p.Color || [1, 1, 1];
  const m = new THREE.ShaderMaterial({
    vertexShader: SHIELD_VERT,
    fragmentShader: SHIELD_FRAG,
    defines,
    uniforms: {
      map: { value: tex(p.BaseTexture, 'BaseSampler') },
      waveMap: { value: tex(p.WaveTexture) },
      distortMap: { value: tex(p.DistortionTexture) },
      shieldColor: { value: new THREE.Color(c[0], c[1], c[2]) },
      edgeBrightness: { value: p.EdgeBrightness ?? 0.5 },
      baseScale: { value: p.BaseUVScale ?? 20 },
      waveScale: { value: p.WaveUVScale ?? 1 },
      distortScale: { value: p.DistortUVScale ?? 1 },
      baseScroll: { value: p.BaseUVScrollRate ?? 1 },
      waveScroll: { value: p.WaveUVScrollRate ?? 1 },
      distortScroll: { value: p.DistortUVScrollRate ?? 1 },
      time: planetClock,
      cloudRange: lighting.cloudRange,
      opacity: { value: 1 }
    },
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor
  });
  m.userData.additive = true;
  m.userData.alpha = false;
  m.userData.shield = true;
  return m;
}

const materialCache = new Map();
export const instanceable = new WeakSet();
export const alphaInstanceable = new WeakSet();
export const skinBatchable = new WeakSet();
const MAX_BONES = 24;
const DEPTH_FRAG = `
uniform float ghost;
uniform float dissolve;
#ifdef ALPHA
uniform sampler2D map;
uniform float opacity;
uniform float alphaRef;
varying vec2 vUv;
#endif
float bayer2(vec2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
void main() {
#ifdef ALPHA
  if (texture2D(map, vUv).a * opacity <= alphaRef) discard;
#endif
#ifndef UNLIT
  if (ghost > 0.5 && mod(floor(gl_FragCoord.x) + floor(gl_FragCoord.y), 2.0) < 1.0) discard;
  if (dissolve > 0.0 && bayer4(gl_FragCoord.xy) < dissolve) discard;
#endif
  gl_FragColor = vec4(0.0);
}`;
export const programSources = { VERT, FRAG, DEPTH_FRAG };
const depthTwins = new WeakMap();
export function depthMaterial(material) {
  const m = depthSources.get(material) || material;
  if (!m || !m.isShaderMaterial || !m.userData || !m.userData.depthOk || m.depthWrite === false || m.vertexShader !== VERT) return null;
  let d = depthTwins.get(m);
  if (d && (d.uniforms !== m.uniforms || d.defines !== m.defines)) d = null;
  if (!d) {
    d = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: DEPTH_FRAG, defines: m.defines, uniforms: m.uniforms });
    d.uniforms = m.uniforms;
    depthTwins.set(m, d);
  }
  d.side = m.side;
  d.depthTest = m.depthTest;
  d.depthWrite = true;
  d.depthFunc = m.depthFunc;
  d.colorWrite = false;
  d.polygonOffset = m.polygonOffset;
  d.polygonOffsetFactor = m.polygonOffsetFactor;
  d.polygonOffsetUnits = m.polygonOffsetUnits;
  d.clipping = m.clipping;
  d.clippingPlanes = m.clippingPlanes;
  d.wireframe = m.wireframe;
  return d;
}

const IDENTITY_BONES = new Float32Array(MAX_BONES * 16);
for (let i = 0; i < MAX_BONES; i++) for (let k = 0; k < 4; k++) IDENTITY_BONES[i * 16 + k * 5] = 1;

function keepSkyAtlas() {
  const u = this.uniforms.skyAtlas;
  delete this.uniforms.skyAtlas;
  const c = THREE.ShaderMaterial.prototype.clone.call(this);
  this.uniforms.skyAtlas = u;
  c.uniforms.skyAtlas = u;
  c.clone = keepSkyAtlas;
  return c;
}

function emissiveAdditiveColor(emissive) {
  const level = Math.min(1, Math.max(0, 1 + (Number(emissive) || 0)));
  return new THREE.Color(level, level, level);
}

function makeMaterial(mat, format, teamColor, selfShadow = false) {
  const shader = mat.shader;
  const p = mat.params;
  const nebula = shader === 'nebula.fx';
  const emissiveAdditive = shader === 'meshadditiveemissive.fx';
  const nativeAdditive = /^(mesh|rskin)additive(vcolor|2x)?\.fx$/.test(shader) || emissiveAdditive || nebula;
  const scrollsTexture = nativeAdditive || shader === 'meshalphascroll.fx';
  const uvScrollRate = scrollsTexture ? (p.UVScrollRate || [0, 0]).map(v => v * (nebula ? 3 : 1)) : null;
  const skinned = /RSkin|B4I4/.test(format);
  const key =
    shader === 'planet.fx'
      ? shader +
        '|' +
        (gfx.shader | 0) +
        '|' +
        planetCap +
        '|' +
        JSON.stringify(
          Object.keys(p)
            .sort()
            .map(k => [k, p[k]])
        )
      : [
          shader,
          p.BaseTexture,
          p.NormalTexture,
          p.GlossTexture,
          p.SpecularTexture,
          format.replace(/RSkin|B4I4/, 'S').endsWith('C'),
          skinned,
          teamColor ? teamColor.getHexString() : '-',
          String(p.Emissive ?? ''),
          String(p.Diffuse ?? ''),
          String(p.Specular ?? ''),
          p.Shininess ?? '',
          String(p.Color ?? ''),
          p.FowDimAllowed ?? '',
          uvScrollRate?.slice(0, 2).join() || '',
          gfx.shader | 0,
          selfShadow ? 'shadowed' : ''
        ].join('|');
  let m = materialCache.get(key);
  if (m) return m;
  if (shader === 'meshshield.fx') {
    m = makeShieldMaterial(p, format);
    materialCache.set(key, m);
    useModEffect(m, shader, p, format, teamColor, skinned);
    return m;
  }
  if (shader === 'planet.fx') {
    m = makePlanetMaterial(p);
    m.userData.additive = false;
    m.userData.alpha = false;
    materialCache.set(key, m);
    useModEffect(m, shader, p, format, teamColor, skinned, true);
    return m;
  }
  const additive = ADDITIVE.test(shader),
    alpha = !additive && ALPHA.test(shader);
  const unlit = additive || UNLIT.test(shader) || shader === 'batchmeshalpha.fx';
  const defines = {};
  if (additive) defines.ADDITIVE = 1;
  if (nativeAdditive) defines.NATIVE_MESH_ADDITIVE = 1;
  if (scrollsTexture) defines.UV_SCROLL_RATE = 1;
  if (nebula) defines.NEBULA = 1;
  const zeroRGB = value => value?.length >= 3 && value[0] === 0 && value[1] === 0 && value[2] === 0;
  if (shader === 'meshgloss.fx' && zeroRGB(p.Diffuse) && zeroRGB(p.Specular)) defines.NATIVE_MESH_GLOSS_EMISSIVE = 1;
  if (alpha) defines.ALPHA = 1;
  if (unlit) defines.UNLIT = 1;
  if (shader.includes('colorize') && teamColor) defines.COLORIZE = 1;
  const detail = gfx.shader | 0;
  if (shader.includes('bump') && p.NormalTexture && detail >= 2) defines.BUMP = 1;
  if (shader.includes('reflect') && detail >= 1) defines.REFLECT = 1;
  const specGlow = SPEC_GLOW.test(shader) && !unlit;
  if (detail < 1) {
  } else if (specGlow) defines.SPECGLOW = 1;
  else if (p.GlossTexture && !unlit) defines.GLOSSMAP = 1;
  else if (shader.includes('gloss')) defines.GLOSS = 1;
  if (format.endsWith('C')) defines.USE_VCOLOR = 1;
  const skydome = shader === 'skydome.fx';
  if (skydome) defines.SKYDOME = 1;
  if (FOW_DIMMED.test(shader) && p.FowDimAllowed !== 0 && p.FowDimAllowed !== false) defines.FOW_DIM = 1;
  const rocky = !unlit && /asteroid/i.test(p.BaseTexture || '');
  if (rocky) defines.DETAIL = 1;
  if (skinned) defines.SKINNED = 1;
  const bends = !skinned && BENDS_IN_WIND[shader];
  if (bends) defines[bends] = 1;
  if (selfShadow && !unlit) defines.SELF_SHADOW = 1;
  const c3 = (v, d) => (Array.isArray(v) ? new THREE.Color(v[0], v[1], v[2]) : new THREE.Color(d, d, d));
  const diffuse = emissiveAdditive
    ? emissiveAdditiveColor(p.Emissive)
    : c3(nativeAdditive ? p.Color : p.Diffuse || p.Color, 1);
  if (shader === 'meshadditive2x.fx') diffuse.multiplyScalar(2);
  m = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    defines,
    uniforms: {
      ...lighting,
      ...boltLights,
      map: { value: p.BaseTexture ? loadTexture(p.BaseTexture) : additive ? unsetAdditiveTexture(detail) : whiteTexture() },
      normalMap: {
        value:
          (defines.BUMP || defines.SPECGLOW || defines.REFLECT) && p.NormalTexture
            ? loadTexture(p.NormalTexture)
            : defines.SPECGLOW
              ? blackTexture()
              : whiteTexture()
      },
      ...(defines.GLOSSMAP ? { glossMap: { value: loadTexture(p.GlossTexture) } } : {}),
      ...(defines.SPECGLOW ? { glossMap: { value: p.SpecularTexture ? loadTexture(p.SpecularTexture) : blackTexture() } } : {}),
      colorization: { value: new THREE.Vector4(teamColor?.r ?? 1, teamColor?.g ?? 1, teamColor?.b ?? 1, 1) },
      emissive: { value: specGlow && !defines.SPECGLOW ? new THREE.Color(0, 0, 0) : c3(p.Emissive, 0) },
      diffuse: { value: diffuse },
      specular: { value: c3(p.Specular, bends === 'WIND_GRASS' ? 0 : 1) },
      shininess: { value: p.Shininess ?? 32 },
      opacity: { value: 1 },
      tint: { value: new THREE.Vector4(1, 1, 1, 0) },
      alphaRef: { value: -1 },
      glow: { value: 1 },
      ghost: { value: 0 },
      dissolve: { value: 0 },
      uvScroll: { value: new THREE.Vector2() },
      ...(scrollsTexture
        ? { uvScrollRate: { value: new THREE.Vector2(uvScrollRate[0] || 0, uvScrollRate[1] || 0) }, time: planetClock }
        : {}),
      ...(nebula ? { nebulaWave: { value: new THREE.Vector3(p.DistortionScale ?? 0, p.SFreq ?? 0, p.TFreq ?? 0) } } : {}),
      ...(rocky ? { detailScale: { value: 0.09 } } : {}),
      ...(skydome ? skydomeUniforms(p) : {}),
      ...(bends ? { bendScale: { value: p.BendScale ?? 1 }, time: planetClock } : {}),
      ...(defines.REFLECT ? { skyAtlas } : {}),
      ...(skinned ? { boneMatrices: { value: IDENTITY_BONES } } : {})
    },
    side: (additive || alpha) && !/nebula/.test(shader) ? THREE.FrontSide : THREE.DoubleSide,
    transparent: additive || alpha,
    depthWrite: !(additive || alpha),
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending
  });
  if (defines.REFLECT) m.clone = keepSkyAtlas;
  if (additive) {
    m.blendSrc = THREE.OneFactor;
    m.blendDst = THREE.OneFactor;
    m.blending = THREE.CustomBlending;
  }
  m.userData.additive = additive;
  m.userData.alpha = alpha;
  if (shader === 'skydome.fx') m.userData.ignoresLightScale = true;
  if (emissiveAdditive) m.userData.lightScaleGain = Math.max(1, 1 + (Number(p.Emissive) || 0));
  const base = m.uniforms.map.value;
  if (additive && base?.userData?.ready)
    base.userData.ready.then(t => {
      if (t.userData.missing && m.uniforms.map.value === base) m.uniforms.map.value = blackTexture();
    });
  if (alpha) shaderStates(shader, m);
  m.userData.depthOk = !(additive || alpha);
  if (!skinned && !alpha) instanceable.add(m);
  if (!skinned && alpha) alphaInstanceable.add(m);
  if (skinned && !alpha) skinBatchable.add(m);
  materialCache.set(key, m);
  hideWithoutShader(shader, m);
  useModEffect(m, shader, p, format, teamColor, skinned);
  return m;
}

// The cloud layer of Skydome.fx (the shader's defaults where the material leaves CloudScrollRate or CloudScale out).
function skydomeUniforms(params) {
  const cloudTexture = params.CloudTexture || params.BaseTexture;
  return {
    skyCloudMap: { value: cloudTexture ? loadTexture(cloudTexture) : whiteTexture() },
    skyCloudScroll: { value: new THREE.Vector2(params.CloudScrollRate ?? 0.0025, params.CloudScale ?? 0.0025) },
    time: planetClock
  };
}

// A mod's changed copy of this shader draws the material as the mod made it (d3d9/material.js); our own program
// until the effect has loaded, or when it is one the translation does not run.
function useModEffect(m, shader, params, format, teamColor, skinned, planet = false) {
  const detail = gfx.shader | 0;
  // (an effect with a bone palette needs a skinned mesh, and one without it an unskinned one)
  const fits = compiled => compiled && compiled.skinned === skinned;
  const compiled = modEffectNow(shader, detail);
  if (fits(compiled)) applyModEffect(m, compiled, params, format, teamColor, planet);
  else if (compiled === undefined)
    loadModEffect(shader, detail).then(loaded => {
      if (fits(loaded)) applyModEffect(m, loaded, params, format, teamColor, planet);
    });
}

// The lights a planet is drawn with: the planets' own (the map's values as they are; the galaxy screens set them), the
// fog and the rest as our model lighting has them.
const planetLightSource = {
  ...planetLighting,
  mapColourScale: 1,
  fogRange: lighting.fogRange,
  fowSide: lighting.fowSide,
  cloudMap: { value: null },
  cloudAt: { value: new THREE.Vector3(0, 0, 0) }
};

// A planet texture at most `cap` texels across, as our planet program loads them (the galaxy map lifts the cap on
// zoom).
function cappedTexture(name) {
  const source = loadTexture(name),
    cap = planetCap;
  if (!cap) return source;
  const texture = capClone(source, cap);
  texture.userData = { ...source.userData, cap };
  const ready = Promise.resolve(source.userData.ready).then(() => {
    texture.copy(source);
    capCopy(texture, cap);
    texture.needsUpdate = true;
    texture.userData.ready = ready;
  });
  texture.userData.ready = ready;
  return texture;
}

// What our own programs read that a material made for another (a planet) may lack.
const effectDefaults = () => ({
  tint: { value: new THREE.Vector4(1, 1, 1, 0) },
  opacity: { value: 1 },
  glow: { value: 1 },
  ghost: { value: 0 },
  dissolve: { value: 0 },
  alphaRef: { value: -1 }
});

// D3DBLEND numbers as three.js factors.
const BLEND_FACTORS = [
  null,
  THREE.ZeroFactor,
  THREE.OneFactor,
  THREE.SrcColorFactor,
  THREE.OneMinusSrcColorFactor,
  THREE.SrcAlphaFactor,
  THREE.OneMinusSrcAlphaFactor,
  THREE.DstAlphaFactor,
  THREE.OneMinusDstAlphaFactor,
  THREE.DstColorFactor,
  THREE.OneMinusDstColorFactor
];

// D3DCMPFUNC (1 never .. 8 always) and D3DSTENCILOP (1 keep .. 8 decrement) as three.js values.
const DEPTH_FUNCTIONS = [null, THREE.NeverDepth, THREE.LessDepth, THREE.EqualDepth, THREE.LessEqualDepth, THREE.GreaterDepth, THREE.NotEqualDepth, THREE.GreaterEqualDepth, THREE.AlwaysDepth];
const STENCIL_FUNCTIONS = [null, THREE.NeverStencilFunc, THREE.LessStencilFunc, THREE.EqualStencilFunc, THREE.LessEqualStencilFunc, THREE.GreaterStencilFunc, THREE.NotEqualStencilFunc, THREE.GreaterEqualStencilFunc, THREE.AlwaysStencilFunc];
const STENCIL_OPERATIONS = [null, THREE.KeepStencilOp, THREE.ZeroStencilOp, THREE.ReplaceStencilOp, THREE.IncrementStencilOp, THREE.DecrementStencilOp, THREE.InvertStencilOp, THREE.IncrementWrapStencilOp, THREE.DecrementWrapStencilOp];
// D3DRENDERSTATETYPE
const RS = {
  zEnable: 7,
  cullMode: 22,
  zFunc: 23,
  stencilEnable: 52,
  stencilFail: 53,
  stencilZFail: 54,
  stencilPass: 55,
  stencilFunc: 56,
  stencilRef: 57,
  stencilMask: 58,
  stencilWriteMask: 59,
  colorWriteEnable: 168
};

// The depth, colour write and stencil states a pass sets as plain values.
export function applyEffectStates(m, compiled) {
  const states = compiled.renderStates;
  const has = number => states.has(number);
  // (3 culls the back, which is what a pass that sets nothing gets)
  if (has(RS.cullMode)) m.userData.bothSides = states.get(RS.cullMode) !== 3;
  if (has(RS.zEnable)) m.depthTest = !!states.get(RS.zEnable);
  if (has(RS.zFunc)) m.depthFunc = DEPTH_FUNCTIONS[states.get(RS.zFunc)] ?? m.depthFunc;
  if (has(RS.colorWriteEnable)) m.colorWrite = (states.get(RS.colorWriteEnable) & 7) !== 0;
  if (states.get(RS.stencilEnable)) {
    m.stencilWrite = true;
    m.stencilFunc = STENCIL_FUNCTIONS[states.get(RS.stencilFunc) ?? 8] ?? THREE.AlwaysStencilFunc;
    m.stencilRef = states.get(RS.stencilRef) ?? 0;
    m.stencilFuncMask = states.get(RS.stencilMask) ?? 0xff;
    m.stencilWriteMask = states.get(RS.stencilWriteMask) ?? 0xff;
    m.stencilFail = STENCIL_OPERATIONS[states.get(RS.stencilFail) ?? 1] ?? THREE.KeepStencilOp;
    m.stencilZFail = STENCIL_OPERATIONS[states.get(RS.stencilZFail) ?? 1] ?? THREE.KeepStencilOp;
    m.stencilZPass = STENCIL_OPERATIONS[states.get(RS.stencilPass) ?? 1] ?? THREE.KeepStencilOp;
  }
}

// How a translated material blends and writes depth: by its pass states (the shader adds our fades for additive
// and alpha blending, so those keep our usual factors).
function applyEffectBlend(m, compiled) {
  const { kind, source, target } = compiled.blend;
  m.transparent = kind !== 'opaque';
  m.depthWrite = compiled.depthWrite ?? kind === 'opaque';
  m.userData.additive = kind === 'additive';
  m.userData.alpha = kind === 'alpha' || kind === 'custom';
  if (kind === 'opaque') m.blending = THREE.NoBlending;
  else if (kind === 'alpha') m.blending = THREE.NormalBlending;
  else {
    m.blending = THREE.CustomBlending;
    m.blendSrc = kind === 'additive' ? THREE.OneFactor : BLEND_FACTORS[source] ?? THREE.OneFactor;
    m.blendDst = kind === 'additive' ? THREE.OneFactor : BLEND_FACTORS[target] ?? THREE.ZeroFactor;
  }
}

// The materials a translated one draws its shadow with: our own program as it was before (much cheaper than the
// effect, and its depth is the same).
const depthSources = new WeakMap();
// What throws the shadow of a material from here on, before an effect takes its place. It has the scene's own light: a clone
// has copies of it, and a thing with a light of its own is never drawn from what the renderer keeps (gpu/renderer.js).
export function depthSourceOf(m) {
  const source = THREE.ShaderMaterial.prototype.clone.call(m),
    { ghost, dissolve } = m.uniforms;
  source.uniforms = { ...source.uniforms, ghost, dissolve };
  for (const name in lighting) if (m.uniforms[name] === lighting[name]) source.uniforms[name] = lighting[name];
  return source;
}
// The materials of an effect's further passes, drawn after the material's own (buildModel adds them as meshes).
const extraPassMaterials = new WeakMap();

function applyModEffect(m, compiled, params, format, teamColor, planet = false) {
  const vertexColor = format.endsWith('C');
  const lights = planet ? planetLightSource : lighting;
  const loaded = [];
  const sources = {
    white: whiteTexture,
    black: blackTexture,
    load: name => {
      const texture = planet ? cappedTexture(name) : loadTexture(name);
      loaded.push(texture);
      return texture;
    },
    sky: () => skyAtlas.value,
    fow: () => lighting.fowMap.value,
    clouds: () => lighting.cloudMap.value
  };
  const ours = m.uniforms;
  if (compiled.extraPasses?.length && !extraPassMaterials.has(m))
    extraPassMaterials.set(
      m,
      compiled.extraPasses.map(pass => {
        const copy = THREE.ShaderMaterial.prototype.clone.call(m);
        applyModEffect(copy, pass, params, format, teamColor, planet);
        return copy;
      })
    );
  if (m.vertexShader === VERT && !m.defines.SKINNED && !depthSources.has(m)) depthSources.set(m, depthSourceOf(m));
  const defaults = effectDefaults();
  m.uniforms = {
    ...defaults,
    ...effectUniforms(compiled, params, teamColor, vertexColor, lights, planetClock, sources),
    ...boltLights,
    shadowMap: lighting.shadowMap,
    shadowMatrix: lighting.shadowMatrix,
    shadowOn: lighting.shadowOn,
    shadowTexel: lighting.shadowTexel,
    shadowBias: lighting.shadowBias,
    shadowTint: lighting.shadowTint,
    ...(ours.boneMatrices ? { boneMatrices: ours.boneMatrices } : {}),
    ...(ours.boneTex ? { boneTex: ours.boneTex } : {}),
    tint: ours.tint || defaults.tint,
    opacity: ours.opacity || defaults.opacity,
    glow: ours.glow || defaults.glow,
    ghost: ours.ghost || defaults.ghost,
    dissolve: ours.dissolve || defaults.dissolve,
    alphaRef: ours.alphaRef || defaults.alphaRef,
    // (the object's fade, as the galaxy map sets it: times the effect's LIGHT_SCALE)
    lightScale: { value: new THREE.Vector4(1, 1, 1, 1) },
    ...(ours.uvScroll ? { uvScroll: ours.uvScroll } : {}),
    ...(ours.colorization ? { colorization: ours.colorization } : {}),
    ...(ours.diffuse ? { diffuse: ours.diffuse } : {}),
    ...(ours.map ? { map: ours.map } : {}),
    fogTint: lighting.fogTint,
    fogRange: lighting.fogRange,
    depths: lighting.depths,
    deepHaze: lighting.deepHaze,
    deepShade: lighting.deepShade,
    hazeLayers: lighting.hazeLayers,
    ambient: lighting.ambient,
    sunDir: lights.sunDir,
    sunColor: lights.sunColor,
    fillDir: lights.fillDir,
    fillDir2: lights.fillDir2
  };
  if (planet) m.userData.ready = Promise.all(loaded.map(texture => texture.userData.ready));
  m.vertexShader = compiled.glsl.vertexShader;
  m.fragmentShader = compiled.glsl.fragmentShader;
  m.defines = {
    D3D9_EFFECT: compiled.id * 2 + (vertexColor ? 1 : 0),
    ...(vertexColor ? { USE_VCOLOR: 1 } : {}),
    ...(compiled.particles ? { D3D9_PARTICLES: 1 } : {}),
    ...(m.defines.SKINNED ? { SKINNED: 1 } : {}),
    ...(m.defines.INSTSKIN ? { INSTSKIN: 1 } : {})
  };
  applyEffectBlend(m, compiled);
  applyEffectStates(m, compiled);
  m.userData.depthOk = false;
  m.userData.modEffect = compiled.shader;
  m.clone = function () {
    const copy = THREE.ShaderMaterial.prototype.clone.call(this);
    applyModEffect(copy, compiled, params, format, teamColor, planet);
    return copy;
  };
  m.needsUpdate = true;
}

// A material drawn with a game effect outside a model (the ground's layers, water, lava and ice): `params` are its material values, by
// parameter name (a texture by its file name or as a texture); `format` 'NU2C' for a mesh with vertex colours.
export function gameEffectMaterial(compiled, params, format = 'NU2') {
  const m = new THREE.ShaderMaterial({ vertexShader: '', fragmentShader: '', uniforms: effectDefaults(), defines: {} });
  applyModEffect(m, compiled, params, format, null);
  return m;
}

// A material and those of its effect's further passes, in the order they are drawn.
export const passMaterials = material => [material, ...(extraPassMaterials.get(material) || [])];

// What draws one surface of a model that stands by itself (a cockpit's): a material for each pass, and the values its
// shader reads. These can change while it is drawn when the shader is a mod's own. Load its effect first (loadEffectsOf).
export function surfaceMaterials({ shader, params }, format) {
  const compiled = modEffectNow(shader, gfx.shader | 0);
  if (!compiled || compiled.skinned) return { materials: passMaterials(makeMaterial({ shader, params }, format, null)), values: null };
  const values = { ...params, [CHANGING_VALUES]: true },
    materials = passMaterials(gameEffectMaterial(compiled, values, format));
  for (const material of materials)
    material.side = (compiled.renderStates.get(RS.cullMode) ?? 1) === 1 ? THREE.DoubleSide : THREE.FrontSide;
  return { materials, values };
}

const shaderFound = new Map();
function hideWithoutShader(shader, m) {
  if (!shader || SKIP.test(shader)) return;
  let found = shaderFound.get(shader);
  if (!found) {
    const file = shader.replace(/\.fx$/i, '.fxo'),
      look = path => fetchBinary(path).then(b => !!b, () => false);
    found = look('Data/Art/Shaders/' + file).then(ok => ok || look('Data/Art/Shaders/Engine/' + file));
    shaderFound.set(shader, found);
  }
  found.then(ok => {
    if (!ok) m.visible = false;
  });
}

const effectStates = new Map();
function shaderStates(shader, m) {
  let e = effectStates.get(shader);
  if (!e) {
    effectStates.set(shader, (e = { st: undefined, mats: new Set() }));
    fetchBinary('Data/Art/Shaders/' + shader.replace(/\.fx$/i, '.fxo'))
      .then(bytes => {
        const info = bytes ? effectInfo(bytes) : null;
        const tech =
          info && (selectEffectTechnique(info, Math.max(1, gfx.shader | 0)) || info.techniques.find(t => t.name !== 'max_viewport'));
        const s = new Map();
        for (const x of tech?.passes[0]?.states || []) if (x.value !== undefined) s.set(x.id, x.value);
        e.st = tech
          ? {
              zwrite: s.has(3) ? !!s.get(3) : null,
              ref: s.get(4) === 1 && (s.get(11) === 5 || s.get(11) === 7) ? (s.get(10) ?? 0) / 255 - (s.get(11) === 7 ? 1 / 512 : 0) : -1
            }
          : null;
      })
      .catch(() => {
        e.st = null;
      })
      .finally(() => {
        for (const x of e.mats) applyStates(x, e.st);
        e.mats.clear();
      });
  }
  if (e.st !== undefined) applyStates(m, e.st);
  else e.mats.add(m);
}
function applyStates(m, st) {
  if (!st) return;
  if (st.zwrite !== null) m.depthWrite = st.zwrite;
  m.uniforms.alphaRef.value = st.ref;
}

const geometryCache = new WeakMap();
const geometryByContent = new Map();
const VERTEX_PARTS = ['pos', 'nrm', 'uv', 'tan', 'bin', 'col', 'skinIndex', 'skinWeight'];
const bytesOf = a => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
// vertices whose tangents came as zeros and were worked out here: another copy of them still has the zeros
const madeTangents = new WeakSet();
const noTangents = v => !!v.tan && !v.tan.some(t => t !== 0);
const samePart = (a, b, k) => (!a[k] || !b[k] ? a[k] === b[k] : sameBytes(bytesOf(a[k]), bytesOf(b[k])));
const sameVertices = (a, b) =>
  VERTEX_PARTS.every(k => (madeTangents.has(a) && (k === 'tan' || k === 'bin') ? noTangents(b) : samePart(a, b, k)));
const sameBytes = (a, b) => {
  if (a.byteLength !== b.byteLength) return false;
  let i = 0;
  if (((a.byteOffset | b.byteOffset) & 3) === 0) {
    const n4 = a.byteLength >> 2,
      a4 = new Uint32Array(a.buffer, a.byteOffset, n4),
      b4 = new Uint32Array(b.buffer, b.byteOffset, n4);
    for (; i < n4; i++) if (a4[i] !== b4[i]) return false;
    i <<= 2;
  }
  for (; i < a.byteLength; i++) if (a[i] !== b[i]) return false;
  return true;
};

function makeGeometry(model, g) {
  let perModel = geometryCache.get(model);
  if (!perModel) geometryCache.set(model, (perModel = new Map()));
  let geo = perModel.get(g);
  if (geo) return geo;
  const shape = g.nVerts + '|' + g.nPrims + '|' + g.stride + '|' + g.format;
  const verts = g.vertices;
  const idx = new Uint8Array(g.indices.buffer, g.indices.byteOffset, g.indices.byteLength);
  let alike = geometryByContent.get(shape);
  if (!alike) geometryByContent.set(shape, (alike = []));
  for (const c of alike)
    if (sameVertices(c.verts, verts) && sameBytes(c.idx, idx)) {
      // the copy's arrays go too: nothing writes to them once the geometry is built, so it can read the first one's
      g.vertices = c.verts;
      g.indices = c.indices;
      perModel.set(g, c.geo);
      return c.geo;
    }
  geo = buildGeometry(model, g);
  alike.push({ verts, indices: g.indices, idx, geo });
  perModel.set(g, geo);
  return geo;
}

function deriveTangents(pos, nrm, uv, idx, n) {
  const T = new Float32Array(n * 3),
    B = new Float32Array(n * 3);
  for (let i = 0; i + 2 < idx.length; i += 3) {
    const a = idx[i],
      b = idx[i + 1],
      c = idx[i + 2],
      e1x = pos[b * 3] - pos[a * 3],
      e1y = pos[b * 3 + 1] - pos[a * 3 + 1],
      e1z = pos[b * 3 + 2] - pos[a * 3 + 2],
      e2x = pos[c * 3] - pos[a * 3],
      e2y = pos[c * 3 + 1] - pos[a * 3 + 1],
      e2z = pos[c * 3 + 2] - pos[a * 3 + 2],
      du1 = uv[b * 2] - uv[a * 2],
      dv1 = uv[b * 2 + 1] - uv[a * 2 + 1],
      du2 = uv[c * 2] - uv[a * 2],
      dv2 = uv[c * 2 + 1] - uv[a * 2 + 1],
      det = du1 * dv2 - du2 * dv1;
    if (Math.abs(det) < 1e-12) continue;
    const r = 1 / det,
      tx = (e1x * dv2 - e2x * dv1) * r,
      ty = (e1y * dv2 - e2y * dv1) * r,
      tz = (e1z * dv2 - e2z * dv1) * r,
      bx = (e2x * du1 - e1x * du2) * r,
      by = (e2y * du1 - e1y * du2) * r,
      bz = (e2z * du1 - e1z * du2) * r;
    for (const v of [a, b, c]) {
      T[v * 3] += tx;
      T[v * 3 + 1] += ty;
      T[v * 3 + 2] += tz;
      B[v * 3] += bx;
      B[v * 3 + 1] += by;
      B[v * 3 + 2] += bz;
    }
  }
  for (let v = 0; v < n; v++) {
    const k = v * 3,
      nx = nrm[k],
      ny = nrm[k + 1],
      nz = nrm[k + 2];
    let tx = T[k],
      ty = T[k + 1],
      tz = T[k + 2];
    const d = nx * tx + ny * ty + nz * tz;
    tx -= nx * d;
    ty -= ny * d;
    tz -= nz * d;
    let l = Math.hypot(tx, ty, tz);
    if (l < 1e-8) {
      if (Math.abs(nx) < 0.9) [tx, ty, tz] = [0, -nz, ny];
      else [tx, ty, tz] = [nz, 0, -nx];
      l = Math.hypot(tx, ty, tz) || 1;
    }
    tx /= l;
    ty /= l;
    tz /= l;
    const cx = ny * tz - nz * ty,
      cy = nz * tx - nx * tz,
      cz = nx * ty - ny * tx,
      s = cx * B[k] + cy * B[k + 1] + cz * B[k + 2] < 0 ? -1 : 1;
    T[k] = tx;
    T[k + 1] = ty;
    T[k + 2] = tz;
    B[k] = cx * s;
    B[k + 1] = cy * s;
    B[k + 2] = cz * s;
  }
  return { tan: T, bin: B };
}

function buildGeometry(model, g) {
  let geo;
  const n = g.nVerts;
  let { pos, nrm, uv, tan, bin, col, skinIndex, skinWeight } = g.vertices;
  const skinned = !!skinIndex;
  if (skinned) for (let i = 0; i < skinIndex.length; i++) if (skinIndex[i] > MAX_BONES - 1) skinIndex[i] = MAX_BONES - 1;
  let indices = g.indices,
    bad = null;
  for (let i = 0; i < n * 3; i++) if (!Number.isFinite(pos[i])) (bad ??= new Uint8Array(n))[(i / 3) | 0] = 1;
  if (bad) {
    const keep = [];
    for (let i = 0; i + 2 < indices.length; i += 3)
      if (!bad[indices[i]] && !bad[indices[i + 1]] && !bad[indices[i + 2]]) keep.push(indices[i], indices[i + 1], indices[i + 2]);
    indices = new Uint16Array(keep);
    const at = bad.indexOf(0) * 3;
    pos = pos.slice();
    for (let i = 0; i < n; i++) if (bad[i]) for (let k = 0; k < 3; k++) pos[i * 3 + k] = at >= 0 ? pos[at + k] : 0;
  }
  if (bin && nrm && uv && noTangents(g.vertices)) {
    // written over the zeros, which nothing else reads: a second pair of arrays would stay as long as the model
    const made = deriveTangents(pos, nrm, uv, indices, n);
    tan.set(made.tan);
    bin.set(made.bin);
    madeTangents.add(g.vertices);
  }
  geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  // a positions-only parse (battle worker) has no other streams
  if (nrm) geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  if (uv) geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (tan) geo.setAttribute('tangent', new THREE.BufferAttribute(tan, 3));
  if (bin) geo.setAttribute('binormal', new THREE.BufferAttribute(bin, 3));
  if (col) geo.setAttribute('color', new THREE.BufferAttribute(col, 4));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  if (skinned) {
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndex, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));
  }
  return geo;
}

// How far each vertex gives way to the wind: a tree more the higher it is, next to its size, and grass at the top of its
// picture, with its foot held.
function addWindBend(geometry, shader, roots) {
  if (!BENDS_IN_WIND[shader] || geometry.attributes.windBend || !geometry.attributes.uv) return;
  const { position, uv } = geometry.attributes,
    radius = geometry.boundingSphere.radius || 1,
    bend = new Float32Array(position.count);
  for (let i = 0; i < bend.length; i++) bend[i] = shader === 'tree.fx' ? (position.getZ(i) / radius) ** 2 : 1 - uv.getY(i);
  geometry.setAttribute('windBend', new THREE.BufferAttribute(bend, 1));
  if (!roots) return;
  const bladeRoot = new Float32Array(position.count * 4);
  for (let i = 0; i < position.count; i++) bladeRoot.set([roots[i * 3], roots[i * 3 + 1], roots[i * 3 + 2], -1], i * 4);
  geometry.setAttribute('bladeRoot', new THREE.BufferAttribute(bladeRoot, 4));
}

const RIG_PARTS = {
  CLAV: 'CLAV',
  CLAVICLE: 'CLAV',
  SHOULDER: 'CLAV',
  BICEP: 'BICEP',
  UPPERARM: 'BICEP',
  ARM: 'BICEP',
  FARM: 'FARM',
  FOREARM: 'FARM',
  HAND: 'HAND',
  THIGH: 'THIGH',
  UPLEG: 'THIGH',
  CALF: 'CALF',
  LEG: 'CALF',
  SHIN: 'CALF',
  FOOT: 'FOOT',
  PELVIS: 'PELVIS',
  HIPS: 'PELVIS',
  NECK: 'NECK',
  HEAD: 'HEAD',
  CHEST: 'CHEST',
  TORSO: 'TORSO'
};

function rigKey(name) {
  let part = String(name)
      .toUpperCase()
      .replace(/^MIXAMORIG:/, '')
      .replace(/^BIP0?1(?=[ _]|$)[ _]?/, '')
      .replace(/^B_/, ''),
    side = '',
    match;
  if ((match = part.match(/^(LEFT|RIGHT)(.+)$/))) [side, part] = [match[1][0], match[2]];
  else if ((match = part.match(/^([LR])[ _.](.+)$/))) [side, part] = [match[1], match[2]];
  else if ((match = part.match(/^(.+)[ _.]([LR])$/))) [side, part] = [match[2], match[1]];
  part = part.replace(/[ _.]/g, '');
  const spine = !side && part.match(/^SPINE(\d*)$/);
  if (spine) return 'SPINE' + (spine[1] || '0');
  const role = RIG_PARTS[part];
  return role ? role + (side ? '_' + side : '') : null;
}

function rigIndex(bones) {
  const index = new Map(),
    spines = [];
  for (const bone of bones) {
    const key = rigKey(bone.name);
    if (!key) continue;
    if (key.startsWith('SPINE')) spines.push([Number(key.slice(5)), bone]);
    else if (!index.has(key)) index.set(key, bone);
  }
  const head = index.get('HEAD'),
    aboveHead = new Set();
  for (let bone = head?.parent; bone; bone = bone.parent) aboveHead.add(bone);
  const headSpines = spines.filter(([, bone]) => aboveHead.has(bone));
  if (headSpines.length) spines.splice(0, spines.length, ...headSpines);
  spines.sort((a, b) => a[0] - b[0]);
  if (spines.length) {
    if (!index.has('SPINE')) index.set('SPINE', spines[0][1]);
    if (!index.has('CHEST') && spines.length > 1) index.set('CHEST', spines[spines.length - 1][1]);
    if (!index.has('TORSO') && spines.length > 1) index.set('TORSO', spines[1][1]);
  }
  return index;
}

// The nodes of a model report when they hide or show, and its meshes when they get another material or geometry, to
// the unit that draws them in batches (ours). A unit none of whose parts changed is then drawn from the list it made
// last time, instead of being checked part by part every frame: with thousands of fighters on screen those checks
// were most of the cost of collecting the batches. See Instances.collect.
function dropDrawPlan(part) {
  if (part.drawnBy) part.drawnBy.instPlan = null;
}
function reportVisibility(prototype) {
  Object.defineProperty(prototype, 'visible', {
    configurable: true,
    enumerable: true,
    get() {
      return this.partVisible;
    },
    set(visible) {
      if (visible === this.partVisible) return;
      this.partVisible = visible;
      dropDrawPlan(this);
    }
  });
  prototype.drawnBy = null;
  prototype.reportsChanges = true;
}
export class PartNode extends THREE.Object3D {}
export class PartGroup extends THREE.Group {}
export class PartMesh extends THREE.Mesh {
  get material() {
    return this.partMaterial;
  }
  set material(material) {
    if (material === this.partMaterial) return;
    this.partMaterial = material;
    dropDrawPlan(this);
  }
  get geometry() {
    return this.partGeometry;
  }
  set geometry(geometry) {
    if (geometry === this.partGeometry) return;
    this.partGeometry = geometry;
    dropDrawPlan(this);
  }
}
for (const partClass of [PartNode, PartGroup, PartMesh]) reportVisibility(partClass.prototype);

export class ModelInstance {
  constructor() {
    this.root = new PartGroup();
    this.bones = [];
    this.boneByName = new Map();
    this.meshByName = new Map();
    this.proxies = [];
    this.billboards = [];
    this.skins = [];
    this.flat = null;
    this.radius = 1;
    this.box = new THREE.Box3();
    this.drawBox = new THREE.Box3();
    this.drawRadius = 0;
    this.model = null;
    this.poseVersion = 0;
    this.lazy = false;
    this.dirty = false;
    this.skinMask = null;
    this.skinPin = null;
    this.rigIndex = null;
  }
  bone(name) {
    if (!name) return undefined;
    const exact = this.boneByName.get(name.toUpperCase());
    if (exact) return exact;
    const key = rigKey(name);
    if (!key) return undefined;
    this.rigIndex ||= rigIndex(this.bones);
    return this.rigIndex.get(key);
  }

  syncFromBones() {
    this.poseVersion++;
    if (this.lazy) {
      this.dirty = true;
      return;
    }
    this.root.updateMatrixWorld(true);
    this.syncSkins();
  }

  syncSkins() {
    const root = this.root;
    if (!this.flat && !this.offSplit) {
      this.offSplit = true;
      const bones = new Set(this.bones);
      for (const bn of this.bones) {
        if (bn.visible || bn === root || !bn.children.some(c => bones.has(c))) continue;
        bn.visible = true;
        for (const c of bn.children) if (!bones.has(c)) c.visible = false;
      }
    }
    const rel = root.parent ? _rel.copy(root.matrixWorld).invert() : null;
    if (this.flat) {
      for (const g of this.flat.children) {
        const b = g.userData.bone;
        if (!b) continue;
        if (b !== root) g.matrix.copy(b.matrixWorld);
        g.matrixWorldNeedsUpdate = true;
        let on = b.visible && !(this.skinMask && this.skinMask.has(b));
        for (let p = b.parent; on && p && p !== root; p = p.parent) if (!p.visible && p.userData.animHid) on = false;
        if (!on && g.visible) {
          g.visible = false;
          g.userData.hidByBone = true;
        } else if (on && g.userData.hidByBone) {
          g.visible = true;
          g.userData.hidByBone = false;
        }
      }
    }
    let off = null;
    if (this.skins.length) for (const b of this.bones) if (b.userData.animHid || (off && off.has(b.parent))) (off ||= new Set()).add(b);
    const mask = this.skins.length ? this.skinMask : null;
    if (mask) {
      _pin.setFromMatrixPosition((this.skinPin || root).matrixWorld);
      if (rel) _pin.applyMatrix4(rel);
    }
    for (const s of this.skins) {
      s.mats ||= new Float32Array(IDENTITY_BONES);
      const n = Math.min(MAX_BONES, s.boneMap.length);
      for (let i = 0; i < n; i++) {
        const bone = this.bones[s.boneMap[i]];
        if (!bone) continue;
        if (off && off.has(bone)) {
          s.mats.fill(0, i * 16, i * 16 + 16);
          s.mats[i * 16 + 15] = 1;
          continue;
        }
        if (mask && mask.has(bone)) {
          s.mats.fill(0, i * 16, i * 16 + 16);
          s.mats[i * 16 + 12] = _pin.x;
          s.mats[i * 16 + 13] = _pin.y;
          s.mats[i * 16 + 14] = _pin.z;
          s.mats[i * 16 + 15] = 1;
          continue;
        }
        if (rel) _m.multiplyMatrices(rel, bone.matrixWorld).multiply(bone.userData.restInv);
        else _m.multiplyMatrices(bone.matrixWorld, bone.userData.restInv);
        _m.toArray(s.mats, i * 16);
      }
    }
  }
  mesh(name) {
    return name ? this.meshByName.get(name.toUpperCase()) : undefined;
  }
}

// The rest pose of a bone is the same in every copy of a model and nothing writes to it, so each
// model keeps one set and every copy points at it. Bones never use lookAt or carry animations, so
// they share one up vector and one empty list as well. Big fleets build hundreds of bones per ship.
const restPoses = new WeakMap();
const BONE_UP = new THREE.Vector3(0, 1, 0);
const NO_ANIMATIONS = Object.freeze([]);
const BONE_LAYERS = new THREE.Layers();
const BONE_ROTATION = new THREE.Euler();
const BONE_VIEW_MATRIX = new THREE.Matrix4();
const BONE_NORMAL_MATRIX = new THREE.Matrix3();
let nextBoneId = -1;

// A bone is a plain scene node that is never drawn, never raycast on its own and only turned
// through its quaternion. The full Object3D constructor gives every node its own rotation with
// two change closures, a view and a normal matrix, layers, an up vector and a uuid; a ship with
// its turrets carries hundreds of bones, so bones share those parts. Only the pose (position,
// quaternion, scale, matrix, matrixWorld), the children and the user data are their own.
function makeBoneNode(name) {
  const bone = Object.create(PartNode.prototype);
  Object.defineProperty(bone, 'id', { value: nextBoneId-- });
  bone.isObject3D = true;
  bone.uuid = '';
  bone.name = name;
  bone.type = 'Object3D';
  bone.parent = null;
  bone.children = [];
  bone.up = BONE_UP;
  Object.defineProperties(bone, {
    position: { configurable: true, enumerable: true, value: new THREE.Vector3() },
    rotation: { configurable: true, enumerable: true, value: BONE_ROTATION },
    quaternion: { configurable: true, enumerable: true, value: new THREE.Quaternion() },
    scale: { configurable: true, enumerable: true, value: new THREE.Vector3(1, 1, 1) },
    modelViewMatrix: { value: BONE_VIEW_MATRIX },
    normalMatrix: { value: BONE_NORMAL_MATRIX }
  });
  bone.matrix = new THREE.Matrix4();
  bone.matrixWorld = new THREE.Matrix4();
  bone.matrixAutoUpdate = THREE.Object3D.DEFAULT_MATRIX_AUTO_UPDATE;
  bone.matrixWorldAutoUpdate = THREE.Object3D.DEFAULT_MATRIX_WORLD_AUTO_UPDATE;
  bone.matrixWorldNeedsUpdate = false;
  bone.layers = BONE_LAYERS;
  bone.visible = true;
  bone.castShadow = false;
  bone.receiveShadow = false;
  bone.frustumCulled = true;
  bone.renderOrder = 0;
  bone.animations = NO_ANIMATIONS;
  bone.userData = {};
  return bone;
}
function shareRestPose(model, bones, sharedRest) {
  if (sharedRest) {
    bones.forEach((bone, i) => {
      bone.userData.restInv = sharedRest[i].restInv;
      bone.userData.restAt = sharedRest[i].restAt;
    });
    return;
  }
  restPoses.set(
    model,
    bones.map(bone => ({
      rest: bone.userData.rest,
      restInv: (bone.userData.restInv = new THREE.Matrix4().copy(bone.matrixWorld).invert()),
      restAt: (bone.userData.restAt = new THREE.Vector3().setFromMatrixPosition(bone.matrixWorld))
    }))
  );
}
const prebuilt = new Map();
export function prebuildModel(model, teamColor, n) {
  let list = prebuilt.get(model);
  if (!list) prebuilt.set(model, (list = []));
  for (let i = 0; i < n; i++) list.push({ teamColor, inst: buildModel(model, { teamColor, fresh: true }) });
}
export function dropPrebuilt() {
  prebuilt.clear();
}

const HEADLESS = new THREE.MeshBasicMaterial(),
  HEADLESS_SEE_THROUGH = new THREE.MeshBasicMaterial({ transparent: true });
// mesh -> { bones, boneMap }, for the meshes whose corners are moved by bones of their own
export const skinOfMesh = new WeakMap();
const seeThrough = shader => shader === 'meshshield.fx' || (shader !== 'planet.fx' && (ADDITIVE.test(shader) || ALPHA.test(shader)));

// The detail level a mesh is made for, from the digit after _LOD in its name (more is finer); null for a mesh without one.
export function detailLevelOf(meshName) {
  const level = /_LOD(\d?)/i.exec(meshName);
  return level ? Number(level[1]) : null;
}

// A model is shown at one level as a whole, as in the original game: every mesh of that level, whatever it is called, and
// the meshes without a level. We always show the finest one there is; null when no mesh has a level.
export function highestDetailLevel(meshes) {
  const levels = meshes.map(mesh => detailLevelOf(mesh.name)).filter(level => level !== null);
  return levels.length ? Math.max(...levels) : null;
}

export function buildModel(model, { teamColor = null, showHidden = false, alt = 0, alts = false, fresh = false, headless = false } = {}) {
  if (!fresh && !headless && !showHidden && !alt && !alts) {
    const list = prebuilt.get(model),
      i = list ? list.findIndex(e => e.teamColor === teamColor) : -1;
    if (i >= 0) return list.splice(i, 1)[0].inst;
  }
  diag.note('model');
  const inst = new ModelInstance();
  inst.model = model;
  const m4 = new THREE.Matrix4();
  const sharedRest = restPoses.get(model);
  model.bones.forEach((b, i) => {
    const o = makeBoneNode(b.name);
    const m = b.matrix;
    m4.set(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8], m[9], m[10], m[11], 0, 0, 0, 1);
    m4.decompose(o.position, o.quaternion, o.scale);
    o.userData.rest = sharedRest ? sharedRest[i].rest : { p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone() };
    o.visible = b.visible;
    inst.bones.push(o);
    // of bones with the same name the first counts, as in the original game
    const key = b.name.toUpperCase();
    if (!inst.boneByName.has(key)) inst.boneByName.set(key, o);
    if (b.billboard) inst.billboards.push({ bone: o, mode: b.billboard });
  });
  model.bones.forEach((b, i) => (b.parent >= 0 ? inst.bones[b.parent] : inst.root).add(inst.bones[i]));
  inst.root.updateMatrixWorld(true);
  shareRestPose(model, inst.bones, sharedRest);

  const drawnLevel = highestDetailLevel(model.meshes);
  const tmpBox = new THREE.Box3();
  const selfShadow = hasShadowVolume(model);
  const hasAlt = new Set(
    alt
      ? model.meshes
          .filter(m => new RegExp('_ALT' + alt + '(?![0-9])', 'i').test(m.name))
          .map(m =>
            m.name
              .replace(/_ALT\d+/gi, '')
              .replace(/_LOD\d/gi, '')
              .toUpperCase()
          )
      : []
  );
  for (const mesh of model.meshes) {
    const level = detailLevelOf(mesh.name);
    if (level !== null && level !== drawnLevel) continue;
    const altOf = /_ALT(\d+)/i.exec(mesh.name);
    if (altOf && Array.isArray(alts) && !alts.includes(+altOf[1])) continue;
    if (alt) {
      if (altOf ? +altOf[1] !== alt : hasAlt.has(mesh.name.replace(/_LOD\d/gi, '').toUpperCase())) continue;
    } else if (altOf && altOf[1] !== '0' && !showHidden && !alts) continue;
    const group = new PartGroup();
    group.name = mesh.name;
    group.visible = !mesh.hidden || showHidden;
    if (alts && altOf && !alt) {
      ((inst.alts ||= [])[+altOf[1]] ||= []).push(group);
      if (altOf[1] !== '0') group.visible = false;
    }
    group.userData.hiddenByDefault = mesh.hidden;
    const skinnedMesh = mesh.subs.some(sub => sub.geometry && sub.geometry.boneMap && /RSkin|B4I4/.test(sub.geometry.format || ''));
    const parent = skinnedMesh ? inst.root : inst.bones[mesh.bone] || inst.root;
    let any = false;
    for (const sub of mesh.subs) {
      if (!sub.material || !sub.geometry.indices || !sub.geometry.stride) continue;
      if (SKIP.test(sub.material.shader)) continue;
      const geo = makeGeometry(model, sub.geometry);
      if (headless) {
        const obj = new PartMesh(geo, seeThrough(sub.material.shader) ? HEADLESS_SEE_THROUGH : HEADLESS);
        if (skinnedMesh && sub.geometry.boneMap) skinOfMesh.set(obj, { bones: inst.bones, boneMap: sub.geometry.boneMap });
        group.add(obj);
        any = true;
        if (!mesh.hidden && !seeThrough(sub.material.shader)) {
          tmpBox.copy(geo.boundingBox).applyMatrix4(parent.matrixWorld);
          inst.box.union(tmpBox);
        }
        continue;
      }
      addWindBend(geo, sub.material.shader, sub.geometry.vertices?.bladeRoot);
      const obj = new PartMesh(geo, makeMaterial(sub.material, sub.geometry.format, teamColor, selfShadow));
      if (obj.material.defines.SKINNED && sub.geometry.boneMap) {
        const skin = { mesh: obj, boneMap: sub.geometry.boneMap, mats: null };
        inst.skins.push(skin);
        skinOfMesh.set(obj, { bones: inst.bones, boneMap: sub.geometry.boneMap });
        obj.onBeforeRender = () => {
          obj.material.uniforms.boneMatrices.value = skin.mats || IDENTITY_BONES;
          obj.material.uniformsNeedUpdate = true;
        };
      }
      if (obj.material.userData.additive) obj.renderOrder = 2;
      else if (obj.material.userData.alpha) obj.renderOrder = 1;
      (extraPassMaterials.get(obj.material) || []).forEach((material, pass) => {
        const next = new PartMesh(geo, material);
        next.renderOrder = obj.renderOrder + pass + 1;
        obj.add(next);
      });
      group.add(obj);
      any = true;
      if (!mesh.hidden) {
        tmpBox.copy(geo.boundingBox).applyMatrix4(parent.matrixWorld);
        inst.drawBox.union(tmpBox);
        if (!obj.material.transparent) inst.box.union(tmpBox);
      }
    }
    let key = mesh.name.toUpperCase();
    for (let n = 2; inst.meshByName.has(key); n++) key = mesh.name.toUpperCase() + '#' + n;
    inst.meshByName.set(key, group);
    if (level !== null) {
      const nameWithoutLevel = mesh.name.replace(/_LOD\d?/gi, '').toUpperCase();
      if (!inst.meshByName.has(nameWithoutLevel)) inst.meshByName.set(nameWithoutLevel, group);
    }
    if (any) parent.add(group);
  }
  for (const px of model.proxies) {
    inst.proxies.push({ name: px.name, bone: inst.bones[px.bone] || inst.root, hidden: px.hidden });
  }
  if (inst.box.isEmpty()) inst.box.set(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1));
  const size = inst.box.getSize(new THREE.Vector3());
  inst.radius = Math.max(size.x, size.y) / 2;
  if (!inst.drawBox.isEmpty()) {
    const { min, max } = inst.drawBox;
    inst.drawRadius = Math.hypot(Math.max(-min.x, max.x), Math.max(-min.y, max.y), Math.max(-min.z, max.z));
  }
  return inst;
}

export async function loadModel(name, opts) {
  const data = await loadALO(name);
  if (!data) return null;
  if (!data.isParticle) await loadEffectsOf(data);
  return buildModel(data, opts);
}

const ready = new Map();

// Parsed models stay between scenes, so the next battle has the ships and map objects of the last ones at once. Without
// a limit every new faction and map added to them for the whole session. This holds about five battles of a large mod.
const MODEL_BUDGET = 160 << 20;
export function releaseOldModels(budget = MODEL_BUDGET) {
  dropPrebuilt();
  const rest = forgetOldModels(budget),
    used = new Set();
  for (const model of rest) for (const geometry of geometryCache.get(model)?.values() || []) used.add(geometry);
  for (const [name, model] of ready) if (model && !rest.has(model)) ready.delete(name);
  for (const [shape, alike] of geometryByContent) {
    const left = alike.filter(c => used.has(c.geo));
    if (left.length) geometryByContent.set(shape, left);
    else geometryByContent.delete(shape);
  }
}

export async function preloadModels(names, onProgress = () => {}) {
  const all = [...new Set([...names].filter(Boolean).map(n => n.toUpperCase()))],
    list = all.filter(n => !ready.has(n));
  for (const n of all) if (ready.get(n)) loadALO(n); // in use again
  let done = 0;
  await Promise.all(
    list.map(async n => {
      const data = await loadALO(n).catch(() => null);
      ready.set(n, data && !data.isParticle ? data : null);
      if (data && !data.isParticle) await loadEffectsOf(data);
      onProgress(++done, list.length);
    })
  );
}

// A mod's changed shaders a model draws with, loaded before its materials are made.
export function loadEffectsOf(model) {
  // (the battle thread builds its models without materials)
  if (typeof document === 'undefined') return null;
  const shaders = new Set();
  for (const mesh of model.meshes || []) for (const sub of mesh.subs || []) if (sub.material?.shader) shaders.add(sub.material.shader);
  return Promise.all([...shaders].map(shader => loadModEffect(shader, gfx.shader | 0)));
}

export function getModelData(name) {
  return name ? ready.get(name.toUpperCase()) || null : null;
}

// A model whose load has finished, whether it gave a mesh, a particle effect or nothing.
export function modelSettled(name) {
  return !!name && ready.has(name.toUpperCase());
}

export function flattenModel(inst) {
  if (inst.billboards.length) return null;
  inst.root.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(inst.root.matrixWorld).invert();
  const container = new PartGroup();
  container.matrixAutoUpdate = false;
  for (const group of new Set(inst.meshByName.values())) {
    if (!group.parent) continue;
    let hidden = false;
    for (let b = group.parent; b && b !== inst.root; b = b.parent) if (!b.visible) hidden = true;
    const m = new THREE.Matrix4().multiplyMatrices(inv, group.matrixWorld);
    group.userData.bone = group.parent;
    group.removeFromParent();
    group.matrix.copy(m);
    group.matrixAutoUpdate = false;
    for (const mesh of group.children) mesh.matrixAutoUpdate = false;
    if (hidden) group.visible = false;
    container.add(group);
  }
  inst.flat = container;
  return container;
}

const _q = new THREE.Quaternion(),
  _pq = new THREE.Quaternion();
const _rel = new THREE.Matrix4(),
  _m = new THREE.Matrix4(),
  _pin = new THREE.Vector3();
const _bx = new THREE.Vector3(),
  _by = new THREE.Vector3(),
  _bz = new THREE.Vector3();
export function updateBillboards(inst, camera) {
  if (inst.billboards.length) inst.poseVersion++;
  for (const { bone, mode } of inst.billboards) {
    bone.parent.getWorldQuaternion(_pq).invert();
    if (mode === 6) {
      // Sun glow, as the engine does it: the quad faces the camera (its Y axis toward the viewer) and sits on the
      // parent bone, pushed toward the sun by the bone's length times the sun direction with its view-axis part
      // removed. That vector is not normalized: seen from above with the sun ahead, the push is small and the glow
      // rings the planet; normalizing it put the glow a full bone length aside, a crescent mostly behind the planet.
      // The engine's basis is Y toward the camera position, X = camera up x Y and Z = Y x X: a mirror. The glow quad is
      // flat in its XZ plane with its front on -Y, and D3D does not swap culling for a mirrored matrix, so that front
      // ends up facing the viewer. Three swaps culling for mirrors, so the same basis would show the back and cull the
      // glow. Turning Y around instead (a plain rotation with Z still Y x X) puts every vertex of the flat quad in
      // the same place with its front toward the camera.
      bone.parent.getWorldPosition(_pin);
      camera.getWorldPosition(_by).sub(_pin).normalize();
      _bz.set(0, 1, 0).applyQuaternion(camera.quaternion);
      _bx.crossVectors(_bz, _by).normalize();
      _bz.crossVectors(_by, _bx);
      _by.negate();
      _q.setFromRotationMatrix(_m.makeBasis(_bx, _by, _bz));
      bone.quaternion.copy(_pq).multiply(_q);
      _by.negate();
      _bx.copy(lighting.sunDir.value).normalize();
      _bx.addScaledVector(_by, -_bx.dot(_by));
      bone.position.copy(_bx).applyQuaternion(_pq).multiplyScalar(bone.userData.rest.p.length());
      continue;
    }
    _q.copy(camera.quaternion);
    bone.quaternion.copy(_pq.multiply(_q));
  }
}
