// The materials of the finer sky over a battle in space for WebGPU: the same as in game/spaceskymaterials.js, found by their
// names, and explained there. Loaded only by a battle that has such a sky (game/spacesky.js).
import { FACE_EDGE } from '../game/spaceskymaterials.js';
import { families, simple } from './programs.js';

const FACES = `
fn faceAt(r: vec3f) -> vec2f {
  let a = abs(r);
  var i = 0.0; var F = vec3f(0.0); var U = vec3f(0.0, 0.0, 1.0);
  if (a.x >= a.y && a.x >= a.z) { i = select(1.0, 0.0, r.x > 0.0); F = vec3f(sign(r.x), 0.0, 0.0); }
  else if (a.y >= a.z) { i = select(3.0, 2.0, r.y > 0.0); F = vec3f(0.0, sign(r.y), 0.0); }
  else { i = select(5.0, 4.0, r.z > 0.0); F = vec3f(0.0, 0.0, sign(r.z)); U = vec3f(0.0, 1.0, 0.0); }
  let f = vec2f(dot(r, cross(F, U)), dot(r, U)) / max(dot(r, F), 1e-4) * ${(0.5 / FACE_EDGE).toFixed(6)} + 0.5;
  return vec2f((glMod(i, 3.0) + f.x) / 3.0, (floor(i / 3.0) + f.y) / 2.0);
}`;
const spaceSkyBake = simple({
  name: 'spaceSkyBake',
  match: m => m.isShaderMaterial && m.name === 'spaceSkyBake',
  textures: ['guide', 'deep', 'ground', 'clouds'],
  params: [
    ['ahead', 'c3'],
    ['above', 'c3'],
    ['look', 'v4'],
    ['band', 'v4'],
    ['globe', 'v4'],
    ['globeSun', 'c3'],
    ['air', 'c3'],
    ['city', 'c3']
  ],
  vertex: () => [
    ['position', 3, 0],
    ['uv', 2, 1]
  ],
  code: () => `${FACES}
struct VIn { @location(0) position: vec3f, @location(1) uv: vec2f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f }
@vertex fn vs(i: VIn) -> VOut { var o: VOut; o.vUv = i.uv; o.pos = glDepth(vec4f(i.position.xy, 0.0, 1.0)); return o; }
fn hash(q: vec3u) -> f32 { var v = q * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
v = v ^ (v >> vec3u(16u)); v.x += v.y * v.z; return f32(v.x >> 8u) / 16777216.0; }
fn noise(p: vec3f) -> f32 {
  let i = floor(p); var f = p - i; f = f * f * (3.0 - 2.0 * f); let b = vec3u(vec3i(i) + 4096);
  return mix(mix(mix(hash(b), hash(b + vec3u(1, 0, 0)), f.x), mix(hash(b + vec3u(0, 1, 0)), hash(b + vec3u(1, 1, 0)), f.x), f.y),
    mix(mix(hash(b + vec3u(0, 0, 1)), hash(b + vec3u(1, 0, 1)), f.x), mix(hash(b + vec3u(0, 1, 1)), hash(b + vec3u(1, 1, 1)), f.x), f.y),
      f.z);
}
fn fbm(q: vec3f, n: i32) -> f32 { var p = q; var s = 0.0; var a = 1.0; var t = 0.0; for (var i = 0; i < n; i++) { s += a * noise(p);
t += a; a *= 0.55; p = p.yzx * 2.03 + 17.3; } return s / t; }
fn ridge(q: vec3f, n: i32) -> f32 { var p = q; var s = 0.0; var a = 1.0; var t = 0.0; for (var i = 0; i < n; i++) {
  let r = 1.0 - abs(2.0 * noise(p) - 1.0); s += a * r * r; t += a; a *= 0.57; p = p.yzx * 2.07 + 9.1; } return s / t; }
fn bend(p: vec3f, n: i32) -> vec3f { return vec3f(fbm(p, n), fbm(p + 31.7, n), fbm(p + 63.4, n)) - 0.5; }
fn own(q: vec3f, wide: f32) -> vec3f {
  let s = normalize(cross(q, select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 0.0, 1.0), abs(q.z) < 0.9))); let t = cross(q, s);
  var sum = vec3f(0.0);
  var w = 0.0;
  for (var i = 0; i < 24; i++) { let k = f32(i); let r = sqrt((k + 0.5) / 24.0); let a = k * 2.399963; let g = exp(-2.2 * r * r);
  sum += g * textureSampleLevel(guideT, guideS, faceAt(q + (s * cos(a) + t * sin(a)) * r * wide), 0.0).rgb; w += g; }
  return sum / w;
}
fn dark(q: vec3f) -> vec3f {
  let s = normalize(cross(q, select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 0.0, 1.0), abs(q.z) < 0.9))); let t = cross(q, s);
  var sum = vec3f(0.0);
  var w = 1e-6;
  for (var i = 0; i < 24; i++) { let k = f32(i); let r = sqrt((k + 0.5) / 24.0) * 0.5; let a = k * 2.399963;
  let c = textureSampleLevel(deepT, deepS, faceAt(q + (s * cos(a) + t * sin(a)) * r), 0.0).rgb;
  let g = exp(-40.0 * max(c.r, max(c.g, c.b))); sum += g * c; w += g; }
  return sum / w;
}
fn planet(d: vec3f) -> vec4f {
  let c = dot(d, D.globe.xyz); let S = D.globe.w; let cover = smoothstep(-0.0008, 0.0008, c - sqrt(max(1.0 - S * S, 0.0)));
  if (S <= 0.0 || cover <= 0.0) { return vec4f(0.0); }
  let N = (d * (c - sqrt(max(S * S - 1.0 + c * c, 0.0))) - D.globe.xyz) / S; let A = normalize(cross(D.globe.xyz, vec3f(0.0, 1.0, 0.2)));
  let B = cross(A, D.globe.xyz);
  let m = vec2f(dot(N, A), dot(N, B)) * 2.9; let w = vec3f(m * 2.4, D.look.x + 3.0);
  let bent = vec2f(fbm(w * 1.7, 9), fbm(w * 1.7 + 31.0, 9)) - 0.5;
  let q = vec2f(0.5 + D.look.x * 0.13, 0.5) + m * vec2f(0.17, 0.26) + bent * 0.13;
  let wide = textureSampleLevel(groundT, groundS, q, 2.6).rgb;
  let wet = smoothstep(-0.06, 0.12, wide.b - max(wide.r, wide.g));
  let land = textureSampleLevel(groundT, groundS, q, 0.0) + vec4f(vec3f(0.1, 0.17, 0.15) * pow(4.0 * wet * (1.0 - wet), 2.0), 0.0);
  let rough = fbm(w * 11.0 + bent.xyx * 3.0, 7);
  let storm = textureSampleLevel(cloudsT, cloudsS, vec2f(0.2, 0.5) + m * vec2f(0.17, 0.26) + bent * 0.2, 0.0).a;
  let sky = vec3f(w.xy * vec2f(1.5, 2.4) + bent * 2.6, D.look.x + 40.0); let high = fbm(sky, 9);
  let cloud = clamp(smoothstep(0.5, 0.68, high * 0.88 + storm * 0.18) * (0.35 + 1.25 * rough), 0.0, 1.0) * (1.0 - D.look.w);
  let side = clamp(1.0 + 5.0 * (high - fbm(sky + vec3f(dot(D.globeSun, A), dot(D.globeSun, B), 0.0) * 0.09, 9)), 0.55, 1.3);
  let mu = clamp(-dot(N, d), 0.0, 1.0); let day = dot(N, D.globeSun); let lit = smoothstep(-0.06, 0.34, day);
  let dusk = smoothstep(-0.12, 0.02, day) * (1.0 - smoothstep(0.02, 0.24, day));
  var c3 = mix(land.rgb * (0.3 + 1.4 * rough), vec3f(0.86, 0.9, 0.94) * side, min(cloud, 0.92)) *
    mix(vec3f(1.0), vec3f(1.0, 0.6, 0.36), dusk) * lit * 1.05;
  c3 = mix(c3, D.air * (0.75 * lit + 0.02), 0.62 * pow(1.0 - mu, 3.2)) + D.city * land.a * (1.0 - smoothstep(-0.1, 0.06, day)) *
    (1.0 - 0.8 * cloud) * (0.5 + 9.0 * pow(smoothstep(0.42, 0.75, fbm(w * 34.0, 5)), 1.5)) * smoothstep(0.24, 0.5, rough) * 1.6 + D.air *
      0.012;
  return vec4f(c3 / (1.0 + 0.45 * max(c3.r, max(c3.g, c3.b))), cover);
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let f = (v.vUv * 2.0 - 1.0) * ${FACE_EDGE};
  let d = normalize(D.ahead + cross(D.ahead, D.above) * f.x + D.above * f.y); let o = d + D.look.x;
  let w = bend(o * 2.2, 3); let w2 = bend(o * 7.0 + 80.0, 4);
  let g = own(normalize(d + w * 0.34), 0.085); let g2 = own(normalize(d + w * 0.5), 0.32); let p = o * 3.4 + w * 1.1 + w2 * 0.32;
  let L = max(g.r, max(g.g, g.b)); let n = fbm(p * 1.5, 8); let r = ridge(p * 1.3 + 4.0, 7);
  let E = pow(clamp(L * 2.4, 0.0, 1.0), 0.65);
  let body = smoothstep(0.38, 1.05, E + (n - 0.5) * 1.5 + (r - 0.4) * 0.4) * smoothstep(0.02, 0.3, E);
  let thread = smoothstep(0.42, 1.0, r);
  let e = body * (0.22 + 0.5 * thread * thread + 0.85 * max(0.0, n - 0.4)) * min(1.1, L * 1.7 + 0.15) + pow(E, 1.6) * (0.35 + 0.65 * n) *
    0.24;
  let hue = g / max(L, 0.02); var c = pow(hue, vec3f(1.15)) * e + (hue * 0.45 + 0.55) * pow(clamp(e - 0.4, 0.0, 1.0), 1.6) * 0.8;
  let x = ridge(o * 1.9 + w + w2 * 0.22 + 50.0, 7) * 0.55 + fbm(p * 1.3 + 70.0, 8) * 0.45;
  let dust = smoothstep(0.5, 0.68, x) * smoothstep(0.05, 0.45, E);
  c *= exp(-dust * vec3f(1.5, 1.9, 2.2)) * D.look.y; c /= 1.0 + 0.35 * dot(c, c);
  c += g2 * D.look.z * smoothstep(0.2, 0.75, fbm(o * 1.7 + w * 0.8 + 120.0, 4)) * (0.6 + 0.4 * smoothstep(0.05, 0.5, abs(d.z))) *
    (1.0 - 0.5 * dust);
  c += min(dark(d), vec3f(0.12)) * (1.0 - 0.5 * dust);
  let side = dot(d, D.band.xyz);
  c += D.band.w * exp(-side * side * 16.0) * (0.15 + 1.5 * n * n) * (1.0 - 0.8 * smoothstep(0.42, 0.62, x)) *
    mix(vec3f(0.55, 0.66, 1.0), vec3f(1.0, 0.8, 0.6), smoothstep(0.4, 0.62, fbm(o * 1.3 + 9.0, 4)));
  let l = max(dot(c, vec3f(0.3, 0.59, 0.11)), 1e-3); let much = max(l - 0.22, 0.0);
  c *= (min(l, 0.22) + 0.85 * much / (1.0 + 1.3 * much)) / l;
  let world = planet(d); c = mix(c, world.rgb, world.a);
  c += (hash(vec3u(vec2u(v.pos.xy), 7u)) - 0.5) / 255.0;
  return vec4f(clamp(c, vec3f(0.0), vec3f(1.0)), clamp(body * 0.7 + dust * 0.6, 0.0, 1.0));
}`
});
const spaceSky = simple({
  name: 'spaceSky',
  match: m => m.isShaderMaterial && m.name === 'spaceSky',
  textures: ['baked'],
  params: [
    ['sunAt', 'c3'],
    ['sunTint', 'c3'],
    ['globe', 'v4'],
    ['globeSun', 'c3'],
    ['over', 'f'],
    ['air', 'c3']
  ],
  vertex: () => [['position', 3, 0]],
  code: () => `${FACES}
struct VOut { @builtin(position) pos: vec4f, @location(0) vDir: vec3f, @location(1) vHere: vec3f, @location(2) vSun: vec3f }
@vertex fn vs(@location(0) position: vec3f) -> VOut {
  var o: VOut; o.vDir = position; let p = P.proj * D.modelView * vec4f(position, 1.0); o.pos = glDepth(p);
  let s = P.proj * D.modelView * vec4f(D.sunAt, 0.0); let f = vec2f(P.proj[0][0], P.proj[1][1]); o.vHere = vec3f(p.xy / f, p.w);
  o.vSun = vec3f(s.xy / f, s.w);
  return o;
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let d = normalize(v.vDir); let made = textureSampleLevel(bakedT, bakedS, faceAt(d), 0.0); var c = made.rgb; var cover = made.a;
  let a = distance(v.vHere.xy / v.vHere.z, v.vSun.xy / max(v.vSun.z, 1e-3)); var front = step(1e-3, v.vSun.z);
  if (D.globe.w > 0.0) {
    let rim = sqrt(1.0 - D.globe.w * D.globe.w); let up = (rim - dot(d, D.globe.xyz)) / D.globe.w;
    let day = dot((d * rim - D.globe.xyz) / D.globe.w, D.globeSun); front *= smoothstep(-0.002, 0.002, up);
    cover = max(cover, 1.0 - smoothstep(-0.001, 0.001, up));
    c += mix(vec3f(1.0, 0.42, 0.18), D.air, smoothstep(-0.02, 0.22, day)) * smoothstep(-0.14, 0.3, day) *
      select(0.75 * exp(min(up, 0.0) * 160.0), 0.62 * exp(-up * 420.0) + 0.13 * exp(-up * 70.0), up > 0.0);
  }
  c += front * (vec3f(1.0) * (1.0 - smoothstep(0.0062, 0.0078, a)) + D.sunTint * (0.00035 / (a * a + 0.00035) + 0.05 * exp(-a * 11.0)));
  return vec4f(c + (fract(sin(dot(v.pos.xy, vec2f(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0, mix(1.0, cover, D.over));
}`
});
const spaceStars = simple({
  name: 'spaceStars',
  match: m => m.isShaderMaterial && m.name === 'spaceStars',
  textures: ['baked'],
  params: [
    ['dot2', 'v2'],
    ['globe', 'v4']
  ],
  vertex: () => [
    ['position', 3, 0],
    ['uv', 2, 1],
    ['color', 4, 2]
  ],
  code: () => `${FACES}
struct VIn { @location(0) position: vec3f, @location(1) uv: vec2f, @location(2) color: vec4f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vAt: vec2f, @location(1) vTint: vec3f, @location(2) vDir: vec3f }
@vertex fn vs(i: VIn) -> VOut {
  var o: VOut; var p = P.proj * D.modelView * vec4f(i.position, 1.0);
  o.vAt = i.uv; o.vTint = i.color.rgb; o.vDir = i.position; p = vec4f(p.xy + i.uv * D.dot2 * i.color.a * p.w, p.zw); o.pos = glDepth(p);
  if (D.globe.w > 0.0 && dot(normalize(i.position), D.globe.xyz) > sqrt(1.0 - D.globe.w * D.globe.w)) { o.pos = vec4f(2.0, 2.0, 2.0, 1.0); }
  return o;
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let r = dot(v.vAt, v.vAt);
  return vec4f(v.vTint * (exp(-r * 5.0) - 0.0067) * step(r, 1.0) *
    (1.0 - 0.85 * textureSampleLevel(bakedT, bakedS, faceAt(v.vDir), 0.0).a), 1.0);
}`
});

families.push(spaceSkyBake, spaceSky, spaceStars);
