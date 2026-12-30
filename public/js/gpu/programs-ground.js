// The materials of a battle over land for WebGPU: the same as in game/groundmaterials.js, found by their names. Loaded only
// by a battle that is fought over land (game/groundview.js).
import { families, simple } from './programs.js';

const named = name => material => material.isShaderMaterial && material.name === name;
const CLEAR = `
fn clearTo(place: vec3f) -> f32 { return select(1.0, clamp((P.fogRange.y - distance(P.cameraPosition, place)) / max(1.0, P.fogRange.y - P.fogRange.x), 0.0, 1.0), P.fogRange.y > 0.0); }
`;

const WATER = `
struct VIn { @location(0) position: vec3f, @location(1) depth: f32 }
struct VOut { @builtin(position) pos: vec4f, @location(0) vPlace: vec3f, @location(1) vMirror: vec4f, @location(2) vDepth: f32 }
@vertex fn vs(i: VIn) -> VOut {
  var o: VOut;
  o.vPlace = i.position; o.vDepth = i.depth; o.vMirror = D.mirror * vec4f(i.position, 1.0);
  o.pos = glDepth(P.proj * D.modelView * vec4f(i.position, 1.0));
  return o;
}
fn covered(v: VOut) -> f32 { return smoothstep(0.0, 1.0, v.vDepth * D.shore.y) * clearTo(v.vPlace); }
fn mirrored(facing: f32) -> f32 { return 0.32 + 0.64 * pow(1.0 - facing, 3.0); }
fn deepness(v: VOut) -> f32 { return 1.0 - exp(-1.3 * D.shore.x * max(v.vDepth, 0.0)); }
`;
const waterVertex = () => [
  ['position', 3, 0],
  ['depth', 1, 1]
];

const waterBed = simple({
  name: 'groundWaterBed',
  match: named('groundWaterBed'),
  params: [
    ['mirror', 'm4'],
    ['tint', 'c3'],
    ['shore', 'v2']
  ],
  vertex: waterVertex,
  code: () => `${CLEAR}${WATER}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let facing = clamp(normalize(P.cameraPosition - v.vPlace).z, 0.0, 1.0); let deep = deepness(v);
  let bed = mix(vec3f(1.0), D.tint, 0.4 + 0.6 * deep) * (1.0 - 0.93 * deep) * (1.0 - mirrored(facing));
  return vec4f(mix(vec3f(1.0), bed, covered(v)), 1.0);
}`
});

const waterTop = simple({
  name: 'groundWaterTop',
  match: named('groundWaterTop'),
  params: [
    ['mirror', 'm4'],
    ['wave', 'v4'],
    ['sheen', 'c3'],
    ['time', 'f'],
    ['body', 'c3'],
    ['bend', 'f'],
    ['shore', 'v2']
  ],
  textures: ['bump', 'glass', 'own'],
  vertex: waterVertex,
  code: () => `${CLEAR}${WATER}
fn slide(place: vec3f, ripple: vec4f, aside: f32) -> vec2f {
  let across = vec2f(place.x * cos(ripple.y) + place.y * sin(ripple.y), place.y * cos(ripple.y)) / ripple.x;
  return across + ripple.z * D.time * vec2f(cos(ripple.w + aside), sin(ripple.w + aside));
}
fn slope(place: vec3f, ripple: vec4f, one: f32, other: f32) -> vec2f {
  return (textureSample(bumpT, bumpS, slide(place, ripple, one)).xy + textureSample(bumpT, bumpS, slide(place, ripple, other)).xy - 1.0) * 2.0;
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let away = distance(P.cameraPosition, v.vPlace); let toEye = (P.cameraPosition - v.vPlace) / away; let wave = D.wave;
  let waves = slope(v.vPlace, wave, -0.7853982, 0.7853982);
  let ripples = slope(v.vPlace, vec4f(wave.x * 0.21, wave.y + 0.9, wave.z * 2.3, wave.w + 0.5), -1.1, 0.8) / (1.0 + away * away / 810000.0);
  let up = normalize(vec3f(waves * 0.09 + ripples * 0.13, 1.0));
  let share = mirrored(clamp(dot(up, toEye), 0.0, 1.0));
  let seen = textureSample(glassT, glassS, clamp((v.vMirror.xy + (waves + ripples * 0.7) * D.bend) / v.vMirror.w, vec2f(0.002), vec2f(0.998))).rgb;
  let glint = max(dot(up, normalize(toEye + P.sunDir)), 0.0);
  let glitter = P.sunColor * (pow(glint, 900.0) * 2.2 + pow(glint, 120.0) * 0.16) * smoothstep(0.12, 0.45, dot(seen, vec3f(0.333)));
  let depths = D.body * textureSample(ownT, ownS, slide(v.vPlace, vec4f(wave.x * 6.0, wave.yzw), 0.0)).rgb * deepness(v) * (1.0 - share);
  return vec4f((seen * D.sheen * share + depths + glitter) * covered(v), 1.0);
}`
});

const grass = simple({
  name: 'groundGrass',
  match: named('groundGrass'),
  params: [['bright', 'f']],
  textures: ['map'],
  vertex: () => [
    ['position', 3, 0],
    ['uv', 2, 1],
    ['leaf', 3, 2]
  ],
  perInstance: [
    ['instanceMatrix', 16, 8],
    ['ground', 4, 3]
  ],
  code: () => `${CLEAR}
struct VIn { @location(0) position: vec3f, @location(1) uv: vec2f, @location(2) leaf: vec3f, @location(3) ground: vec4f,
  @location(8) im0: vec4f, @location(9) im1: vec4f, @location(10) im2: vec4f, @location(11) im3: vec4f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f, @location(1) vPlace: vec3f, @location(2) vUp: f32, @location(3) vGround: vec4f }
@vertex fn vs(i: VIn) -> VOut {
  var o: VOut;
  let foot = (mat4x4f(i.im0, i.im1, i.im2, i.im3) * vec4f(i.position, 1.0)).xyz; let toEye = P.cameraPosition - foot;
  let size = length(i.im0.xyz); let above = clamp(toEye.z / max(length(toEye), 0.01), 0.0, 1.0); let turn = i.leaf.z;
  let way = mat2x2f(cos(turn), sin(turn), -sin(turn), cos(turn)) * (toEye.xy / max(length(toEye.xy), 0.01));
  let up = normalize(vec3f(-way * above * 1.2, 1.0 - 0.4 * above));
  o.vPlace = foot + (vec3f(-way.y, way.x, 0.0) * i.leaf.x + up * i.leaf.y) * size;
  o.vUp = clamp(i.leaf.y / 10.0, 0.0, 1.0); o.vUv = i.uv; o.vGround = i.ground;
  o.pos = glDepth(P.proj * P.view * vec4f(o.vPlace, 1.0));
  return o;
}
fn sunlit(place: vec3f) -> f32 {
  if (P.shadowOn < 0.5) { return 1.0; }
  let at = (P.shadowMatrix * vec4f(place + vec3f(0.0, 0.0, 3.0), 1.0)).xyz;
  if (min(at.x, at.y) < 0.0 || max(at.x, max(at.y, at.z)) > 1.0) { return 1.0; }
  let edge = min(at.xy, 1.0 - at.xy);
  return mix(1.0, mix(0.5, 1.0, textureSampleCompareLevel(shadowMap, shadowS, at.xy, at.z - 0.0015)), smoothstep(0.0, 0.05, min(edge.x, edge.y)));
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let picture = textureSample(mapT, mapS, v.vUv);
  let alpha = picture.a * smoothstep(0.0, 0.25, v.vUp);
  if (alpha < 0.2) { discard; }
  let own = picture.rgb * D.bright * min(dot(v.vGround.rgb, vec3f(0.299, 0.587, 0.114)), 0.62);
  let ownShare = (0.3 + 0.55 * v.vUp) * (1.0 - 0.6 * smoothstep(700.0, 3200.0, distance(P.cameraPosition, v.vPlace)));
  let deepShare = shadeShare(v.vPlace);
  let light = mix(P.ambient, P.deepShade.rgb, deepShare) + (P.fillColor * max(P.fillDir.z, 0.0) + P.fillColor2 * max(P.fillDir2.z, 0.0)) * (1.0 - deepShare) + P.sunColor * max(P.sunDir.z, 0.0);
  let color = mix(v.vGround.rgb, own, ownShare) * (0.78 + 0.34 * v.vUp) * light * sunlit(v.vPlace) * v.vGround.a;
  return vec4f(mix(hazeAt(v.vPlace), color, clearTo(v.vPlace)), alpha);
}`
});

const puff = simple({
  name: 'groundPuff',
  match: named('groundPuff'),
  textures: ['map'],
  soft: true,
  vertex: () => [['position', 3, 0]],
  perInstance: [
    ['center', 4, 1],
    ['tint', 4, 2],
    ['look', 4, 3]
  ],
  code: () => `${CLEAR}
struct VIn { @location(0) position: vec3f, @location(1) center: vec4f, @location(2) tint: vec4f, @location(3) look: vec4f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f, @location(1) vTint: vec4f, @location(2) vPlace: vec3f, @location(3) vView: vec2f }
@vertex fn vs(i: VIn) -> VOut {
  var o: VOut;
  let c = cos(i.look.x); let s = sin(i.look.x);
  o.vUv = (i.look.yz + i.position.xy * 0.48 + 0.5) / vec2f(4.0, 3.0); o.vTint = i.tint; o.vPlace = i.center.xyz;
  let corner = mat2x2f(c, s, -s, c) * i.position.xy * i.center.w;
  let seen = P.view * vec4f(i.center.xyz + vec3f(corner * max(i.look.w, 0.0), 0.0), 1.0);
  var card = corner * (1.0 - i.look.w);
  if (i.look.w < 0.0) {
    var up = (P.view * vec4f(0.0, 0.0, 1.0, 0.0)).xy; let l = length(up);
    up = select(vec2f(-s, c), mat2x2f(c, s, -s, c) * up / max(l, 1e-4), l > 0.05);
    card = (vec2f(up.y, -up.x) * i.position.x - up * i.position.y * i.look.w * max(l, 0.4)) * i.center.w;
  }
  // (one that lies flat meets the water all over: it is not faded there)
  o.vView = vec2f(-seen.z, select(i.center.w, 0.0, i.look.w > 0.5));
  o.pos = glDepth(P.proj * vec4f(seen.xy + card, seen.zw));
  return o;
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let picture = textureSample(mapT, mapS, v.vUv);
  return vec4f(mix(hazeAt(v.vPlace), v.vTint.rgb * picture.rgb, clearTo(v.vPlace)), v.vTint.a * picture.a * softFade(v.pos, v.vView));
}`
});

const air = simple({
  name: 'groundAir',
  match: named('groundAir'),
  soft: true,
  vertex: () => [['position', 3, 0]],
  perInstance: [
    ['center', 4, 1],
    ['tint', 4, 2],
    ['way', 4, 3]
  ],
  code: () => `${CLEAR}
struct VIn { @location(0) position: vec3f, @location(1) center: vec4f, @location(2) tint: vec4f, @location(3) way: vec4f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vAt: vec2f, @location(1) vTint: vec4f, @location(2) vPlace: vec3f, @location(3) vView: vec2f }
@vertex fn vs(i: VIn) -> VOut {
  var o: VOut;
  o.vAt = i.position.xy; o.vTint = i.tint; o.vPlace = i.center.xyz;
  let seen = normalize(i.center.xyz - P.cameraPosition);
  var across = cross(i.way.xyz, seen);
  across = normalize(select(vec3f(0.0, 0.0, 1.0), across, dot(across, across) > 1e-6));
  let along = normalize(cross(seen, across));
  let drawn = 1.0 + (i.way.w - 1.0) * abs(dot(along, i.way.xyz));
  let at = P.view * vec4f(i.center.xyz + (along * i.position.x * drawn + across * i.position.y) * i.center.w, 1.0);
  o.vView = vec2f(-at.z, i.center.w);
  o.pos = glDepth(P.proj * at);
  return o;
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let soft = clamp(1.0 - dot(v.vAt, v.vAt), 0.0, 1.0); let rag = 0.8 + 0.2 * sin(v.vAt.x * 5.0 + v.vPlace.x) * sin(v.vAt.y * 4.0 + v.vPlace.y);
  return vec4f(mix(hazeAt(v.vPlace), v.vTint.rgb, clearTo(v.vPlace)), v.vTint.a * soft * soft * rag * softFade(v.pos, v.vView));
}`
});

const blot = simple({
  name: 'groundBlot',
  match: named('groundBlot'),
  textures: ['map'],
  vertex: () => [
    ['position', 3, 0],
    ['uv', 2, 1],
    ['dark', 1, 2]
  ],
  code: () => `
struct VIn { @location(0) position: vec3f, @location(1) uv: vec2f, @location(2) dark: f32 }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f, @location(1) vDark: f32 }
@vertex fn vs(i: VIn) -> VOut { var o: VOut; o.vUv = i.uv; o.vDark = i.dark; o.pos = glDepth(P.proj * D.modelView * vec4f(i.position, 1.0)); return o; }
@fragment fn fs(v: VOut) -> @location(0) vec4f { return vec4f(0.0, 0.0, 0.0, textureSample(mapT, mapS, v.vUv).a * v.vDark); }`
});

const dome = simple({
  name: 'groundDome',
  match: named('groundDome'),
  params: [
    ['tint', 'c3'],
    ['look', 'v4'],
    ['blowA', 'v4'],
    ['blowB', 'v4'],
    ['blowC', 'v4'],
    ['blowD', 'v4'],
    ['blowE', 'v4'],
    ['blowF', 'v4']
  ],
  textures: ['map', 'bend'],
  vertex: () => [
    ['position', 3, 0],
    ['uv', 2, 1]
  ],
  code: () => `${CLEAR}
struct VIn { @location(0) position: vec3f, @location(1) uv: vec2f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vWay: vec3f, @location(1) vPlace: vec3f, @location(2) vUv: vec2f }
@vertex fn vs(i: VIn) -> VOut {
  var o: VOut;
  let place = D.model * vec4f(i.position, 1.0);
  o.vWay = i.position; o.vPlace = place.xyz; o.vUv = i.uv; o.pos = glDepth(P.proj * P.view * place);
  return o;
}
fn ring(blow: vec4f, way: vec3f) -> f32 {
  if (blow.w >= 1.0) { return 0.0; }
  let away = acos(clamp(dot(way, blow.xyz), -1.0, 1.0)); let off = (away - 0.05 - 0.4 * blow.w) * 22.0;
  return (1.0 - blow.w) * (exp(-off * off) + 0.9 * exp(-away * away * 60.0) * (1.0 - blow.w));
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let way = normalize(v.vWay); let toEye = normalize(P.cameraPosition - v.vPlace); let look = D.look;
  let rim = pow(1.0 - abs(dot(way, toEye)), 2.5);
  let shift = (textureSample(bendT, bendS, v.vUv * 3.0 + vec2f(0.02, 0.03) * look.x).xy - 0.5) * 0.12;
  let web = dot(textureSample(mapT, mapS, v.vUv * vec2f(8.0, 4.0) + shift + vec2f(0.0, 0.015) * look.x).rgb, vec3f(0.333));
  let hits = ring(D.blowA, way) + ring(D.blowB, way) + ring(D.blowC, way) + ring(D.blowD, way) + ring(D.blowE, way) + ring(D.blowF, way);
  let foot = exp(-abs(v.vWay.z) * 26.0);
  let flicker = 1.0 - look.z * 0.45 * (0.5 + 0.5 * sin(look.x * 17.0 + way.z * 9.0));
  let front = 1.0 - look.w * 1.15 - way.z;
  let left = select(1.0, smoothstep(0.0, 0.08, front + web * 0.15), look.w > 0.0);
  let burning = select(0.0, exp(-front * front * 196.0), look.w > 0.0);
  let strong = (0.05 + 0.45 * rim + web * (0.10 + 0.35 * rim) + 0.5 * foot + hits * (0.55 + 0.6 * web)) * flicker * look.y * left + burning * look.y;
  let color = mix(D.tint, vec3f(1.0), clamp(hits * 0.45 + burning * 0.6, 0.0, 0.8)) * strong * clearTo(v.vPlace);
  return vec4f(color, min(0.55, strong * 0.35) * clearTo(v.vPlace));
}`
});

families.push(waterBed, waterTop, grass, puff, air, blot, dome);
