// The materials of a battle over land for WebGPU: the same as in game/groundmaterials.js, found by their names. Loaded only
// by a battle that is fought over land (game/groundview.js).
import { FINISH_WGSL } from '../game/groundfinish.js';
import { FOAM_WGSL } from '../game/groundshore.js';
import { THINS } from '../game/groundleaves.js';
import { SWAY_WGSL, swayBlock } from '../game/groundsway.js';
import { WEATHER_WGSL } from '../game/waterweather.js';
import { behindWave, crestsCode } from '../game/groundmaterials.js';
import { wavesCode } from '../game/waves.js';
import { families, finishedTerrain, simple } from './programs.js';

const named = name => material => material.isShaderMaterial && material.name === name;
const CLEAR = `
fn clearTo(place: vec3f) -> f32 { return select(1.0, clamp((P.fogRange.y - distance(P.cameraPosition, place)) / max(1.0, P.fogRange.y - P.fogRange.x), 0.0, 1.0), P.fogRange.y > 0.0); }
fn leftAt(place: vec3f) -> f32 { return clearTo(place) * layersClear(place); }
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
fn covered(v: VOut) -> f32 { return smoothstep(0.0, 1.0, v.vDepth * D.shore.y) * leftAt(v.vPlace); }
fn mirrored(facing: f32) -> f32 { return 0.32 + 0.64 * pow(1.0 - facing, 3.0); }
fn deepness(v: VOut) -> f32 { return 1.0 - exp(-1.3 * D.shore.x * max(v.vDepth, 0.0)); }
`;
const waterVertex = () => [
  ['position', 3, 0],
  ['depth', 1, 1]
];

const waterBedSpec = {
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
};
const waterBed = simple(waterBedSpec);

// (hasFoam: with the foam of a <Shore>; hasWeather: with what a <Water_Weather> does. Both do not fit into one block, so there
// how much foam a battle has is a number in the program)
const foamOf = ({ uniforms }) => (uniforms.foam?.value || 0).toFixed(3);
const waterTopSpec = (name, hasFoam, hasWeather = false, hasWaves = false) => ({
  name,
  match: named(name),
  params: [
    ['mirror', 'm4'],
    ['wave', 'v4'],
    ['sheen', 'c3'],
    ['time', 'f'],
    ['body', 'c3'],
    ['bend', 'f'],
    ['shore', 'v2'],
    ...(hasWeather ? [['weather', 'v2']] : hasFoam ? [['foam', 'f']] : [])
  ],
  ...(hasFoam && hasWeather && { variant: foamOf }),
  textures: ['bump', 'glass', 'own'],
  vertex: waterVertex,
  code: material => `${CLEAR}${WATER}${hasFoam ? (hasWeather ? FOAM_WGSL.replace('D.foam', foamOf(material)) : FOAM_WGSL) : ''}${hasWeather ? WEATHER_WGSL.functions : ''}
fn slide(place: vec3f, ripple: vec4f, aside: f32) -> vec2f {
  let across = vec2f(place.x * cos(ripple.y) + place.y * sin(ripple.y), place.y * cos(ripple.y)) / ripple.x;
  return across + ripple.z * D.time * vec2f(cos(ripple.w + aside), sin(ripple.w + aside));
}
fn slope(place: vec3f, ripple: vec4f, one: f32, other: f32) -> vec2f {
  return (textureSample(bumpT, bumpS, slide(place, ripple, one)).xy + textureSample(bumpT, bumpS, slide(place, ripple, other)).xy - 1.0) * 2.0;
}${hasWaves ? crestsCode(true) : ''}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let away = distance(P.cameraPosition, v.vPlace); let toEye = (P.cameraPosition - v.vPlace) / away; let wave = D.wave;
  ${hasWeather || hasWaves ? 'var' : 'let'} waves = slope(v.vPlace, wave, -0.7853982, 0.7853982);
  ${hasWeather ? 'var' : 'let'} ripples = slope(v.vPlace, vec4f(wave.x * 0.21, wave.y + 0.9, wave.z * 2.3, wave.w + 0.5), -1.1, 0.8) / (1.0 + away * away / 810000.0);${hasWeather ? WEATHER_WGSL.waves : ''}${hasWaves ? '\n  let sea = wavesSeen(v.vPlace.xy, v.vDepth, away);' : ''}
  let up = normalize(vec3f(waves * 0.09 + ripples * 0.13${hasWaves ? ' - sea.xy' : ''}, 1.0));${hasWaves ? '\n  waves -= sea.xy * 3.0;' : ''}
  ${hasWeather ? 'var' : 'let'} share = mirrored(clamp(dot(up, toEye), 0.0, 1.0));
  ${hasWeather ? 'var' : 'let'} seen = textureSample(glassT, glassS, clamp((v.vMirror.xy + (waves + ripples * 0.7) * D.bend) / v.vMirror.w, vec2f(0.002), vec2f(0.998))).rgb;${hasWeather ? WEATHER_WGSL.mirrors : ''}
  let glint = max(dot(up, normalize(toEye + P.sunDir)), 0.0);
  ${hasWeather ? 'var' : 'let'} glitter = P.sunColor * (pow(glint, 900.0) * 2.2 + pow(glint, 120.0) * 0.16) * smoothstep(0.12, 0.45, dot(seen, vec3f(0.333)));
  ${hasWeather ? 'var' : 'let'} depths = D.body * textureSample(ownT, ownS, slide(v.vPlace, vec4f(wave.x * 6.0, wave.yzw), 0.0)).rgb * deepness(v) * (1.0 - share);${hasWeather ? WEATHER_WGSL.adds : ''}
  return vec4f((seen * D.sheen * share + depths + glitter) * covered(v)${hasFoam ? ' + foamAt(v.vPlace, v.vDepth, waves) * (P.sunColor * max(P.sunDir.z, 0.0) * 0.5 + P.fogTint * 0.3) * leftAt(v.vPlace)' : ''}${hasWaves ? ' + foamOn(v.vPlace, sea.z, ripples.y, away) * crestFoam * (P.sunColor * max(P.sunDir.z, 0.0) * 0.5 + P.fogTint * 0.3) * covered(v)' : ''}, 1.0);
}`
});
const waterTop = simple(waterTopSpec('groundWaterTop', false)),
  foamingWaterTop = simple(waterTopSpec('groundFoamingWaterTop', true)),
  waterTopInWeather = simple(waterTopSpec('groundWaterTopInWeather', false, true)),
  foamingWaterTopInWeather = simple(waterTopSpec('groundFoamingWaterTopInWeather', true, true));

// Water with waves, or whose level moves (game/waves.js): the same, with its corners lifted. What moves it takes the room of
// what stays as it is in a battle, which is numbers in the program.
const MOVERS = [
  ['rise', 'f'],
  ['waveHigh', 'v4'],
  ['wavePhase', 'v4']
];
const LIFTS = `  let deep = i.depth + D.rise; let flat = vec3f(i.position.xy, i.position.z + D.rise); let place = flat + vec3f(0.0, 0.0, wavesAt(flat.xy, deep));
  o.vPlace = place; o.vDepth = deep; o.vMirror = D.mirror * vec4f(flat, 1.0);
  o.pos = glDepth(P.proj * D.modelView * vec4f(place, 1.0));
  return o;`;
const inNumbers = value =>
  typeof value === 'number'
    ? value.toFixed(6)
    : `vec${value.toArray().length}f(${value
        .toArray()
        .map(part => part.toFixed(6))
        .join(', ')})`;
const wavesOf = ({ userData: { waves } }) => wavesCode(waves, true) + `\nconst crestFoam = ${waves.row.foam.toFixed(3)};`;
const waving = (code, material, fixed) =>
  (wavesOf(material) + code)
    .replace(/ {2}o\.vPlace = [^}]*return o;/, LIFTS)
    .replace(new RegExp(`\\bD\\.(${fixed.join('|')})\\b`, 'g'), (_, name) => inNumbers(material.uniforms[name].value));
const waterHidesSpec = {
  ...waterBedSpec,
  code: () => `${CLEAR}${WATER}
@fragment fn fs(v: VOut) -> @location(0) vec4f { return vec4f(0.0); }`
};
const wavingSpec = (spec, name, fixed) => ({
  ...spec,
  name,
  match: named(name),
  params: [...spec.params.filter(([param]) => !fixed.includes(param)), ...MOVERS],
  variant: material => wavesOf(material) + fixed.map(param => material.uniforms[param] && inNumbers(material.uniforms[param].value)),
  code: material => {
    const hasFoam = !!material.uniforms.foam,
      { code } = name.includes('Top') ? waterTopSpec(name, hasFoam, name.endsWith('InWeather'), true) : spec;
    const text = waving(
      code(material),
      material,
      fixed.filter(param => material.uniforms[param])
    );
    return name.endsWith('Hides') ? text.replace('vec4f(place, 1.0)', `vec4f(${behindWave('place', 'P.cameraPosition')}, 1.0)`) : text;
  }
});
const STAYS = ['wave', 'sheen', 'body', 'bend', 'shore', 'foam'],
  wavingWaterBed = simple(wavingSpec(waterBedSpec, 'groundWavingWaterBed', ['tint', 'shore'])),
  wavingWaterHides = simple(wavingSpec(waterHidesSpec, 'groundWavingWaterHides', ['tint', 'shore'])),
  wavingWaterTop = simple(wavingSpec(waterTopSpec('', false), 'groundWavingWaterTop', STAYS)),
  wavingWaterTopInWeather = simple(wavingSpec(waterTopSpec('', false, true), 'groundWavingWaterTopInWeather', STAYS));

const sky = simple({
  name: 'groundSky',
  match: named('groundSky'),
  params: [
    ['look', 'v4'],
    ['amount', 'v2'],
    ['drift', 'v2'],
    ['bright', 'c3'],
    ['added', 'f'],
    ['veil', 'c3']
  ],
  textures: ['map', 'clouds', 'shapes'],
  vertex: () => [
    ['position', 3, 0],
    ['uv', 2, 1]
  ],
  code: () => `
struct VIn { @location(0) position: vec3f, @location(1) uv: vec2f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f, @location(1) vWay: vec3f }
@vertex fn vs(i: VIn) -> VOut { var o: VOut; o.vUv = i.uv; o.vWay = (D.model * vec4f(i.position, 1.0)).xyz - P.cameraPosition; o.pos = glDepth(P.proj * D.modelView * vec4f(i.position, 1.0)); return o; }
fn heaps(at: vec2f, dx: vec2f, dy: vec2f) -> f32 {
  let own = textureSampleGrad(cloudsT, cloudsS, at * 0.16 + D.drift, dx * 0.16, dy * 0.16);
  let large = clamp((mix(dot(own.rgb, vec3f(0.3, 0.59, 0.11)), own.a, D.look.z) - D.amount.x) * D.amount.y, 0.0, 1.0);
  return large * 0.55 + textureSampleGrad(shapesT, shapesS, at * 0.21 + D.drift * 1.3 + vec2f(0.3, 0.0), dx * 0.21, dy * 0.21).a * 0.5 + D.added;
}
fn wisps(at: vec2f, dx: vec2f, dy: vec2f) -> f32 {
  return (textureSampleGrad(shapesT, shapesS, at.yx * 0.83 + D.drift * 4.4, dx.yx * 0.83, dy.yx * 0.83).a - 0.5) * 0.3 + (textureSampleGrad(shapesT, shapesS, at * 2.3 + D.drift * 11.9, dx * 2.3, dy * 2.3).a - 0.5) * 0.14;
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let way = normalize(v.vWay); let up = max(way.z, 0.0); let hazy = 1.0 - smoothstep(-0.02, 0.2, way.z);
  let at = way.xy / (up + 0.09); let dx = dpdx(at); let dy = dpdy(at);
  var color = textureSample(mapT, mapS, v.vUv).rgb + D.veil; let warm = P.sunColor / max(max(P.sunColor.r, max(P.sunColor.g, P.sunColor.b)), 0.01);
  let toSun = clamp(dot(way, P.sunDir), 0.0, 1.0); let power = D.look.y * clamp(dot(color, vec3f(0.3, 0.59, 0.11)) * 1.6, 0.06, 1.0); let near = pow(toSun, 5.0);
  color += warm * power * (near * 0.1 + pow(toSun, 60.0) * 0.22 + smoothstep(0.99965, 0.99985, toSun) * 1.2);
  if (D.look.x > 0.0 && way.z > 0.0) {
    let heap = heaps(at, dx, dy); let much = heap + wisps(at, dx, dy); let before = heaps(at + P.sunDir.xy / max(length(P.sunDir.xy), 0.01) * 0.22, dx, dy); let thick = smoothstep(0.6, 1.1, much);
    let lit = clamp(0.85 + (heap - before) * 2.2 + (much - heap) * 0.8 - thick * 0.5, 0.0, 1.0);
    let cloud = D.bright * mix(vec3f(0.66, 0.7, 0.77), vec3f(1.0), lit) + warm * near * 0.14 * (1.0 - thick) * power;
    color = mix(color, cloud, clamp(smoothstep(0.42, 0.86, much) * smoothstep(0.02, 0.36, up) * 0.8 * D.look.x, 0.0, D.look.w));
  }
  color = mix(color, 1.0 - 0.2 * exp(4.0 - color * 5.0), step(vec3f(0.8), color));
  if (P.fogRange.y > 0.0) { color = mix(inLayers(color, P.cameraPosition + way * P.fogRange.y), P.fogTint + warm * power * near * 0.12, hazy); }
  return vec4f(color + (fract(sin(dot(v.pos.xy, vec2f(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0, 1.0);
}`
});

// A program that moves plants (groundsway.js): with the wind and the craft of the moment in a block of its own.
function swaying(spec) {
  const binding = spec.textures.length * 2,
    family = simple({ ...spec, code: () => `${SWAY_WGSL}@group(1) @binding(${binding}) var<uniform> S: Sway;\n${spec.code()}` });
  family.layout = [...family.layout, { binding, visibility: 3, buffer: { type: 'uniform' } }];
  family.block = swayBlock;
  return family;
}

const grassSpec = (name, move) => ({
  name,
  modelView: false,
  match: named(name),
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
  o.vUp = clamp(i.leaf.y / 10.0, 0.0, 1.0); o.vUv = i.uv; o.vGround = i.ground;${move}
  o.pos = glDepth(P.proj * P.view * vec4f(o.vPlace, 1.0));
  return o;
}
fn sunlit(place: vec3f) -> f32 {
  if (P.shadowOn < 0.5) { return 1.0; }
  let at = (P.shadowMatrix * vec4f(place + vec3f(0.0, 0.0, 3.0), 1.0)).xyz;
  if (min(at.x, at.y) < 0.0 || max(at.x, max(at.y, at.z)) > 1.0) { return 1.0; }
  let edge = min(at.xy, 1.0 - at.xy);
  return mix(1.0, textureSampleCompareLevel(shadowMap, shadowS, at.xy, at.z - 0.0015), smoothstep(0.0, 0.05, min(edge.x, edge.y)));
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let picture = textureSample(mapT, mapS, v.vUv);
  let alpha = picture.a * smoothstep(0.0, 0.25, v.vUp);
  if (alpha < 0.2) { discard; }
  let own = picture.rgb * D.bright * min(dot(v.vGround.rgb, vec3f(0.299, 0.587, 0.114)), 0.62);
  let ownShare = (0.3 + 0.55 * v.vUp) * (1.0 - 0.6 * smoothstep(700.0, 3200.0, distance(P.cameraPosition, v.vPlace)));
  let deepShare = shadeShare(v.vPlace);
  let light = mix(P.ambient, P.deepShade.rgb, deepShare) + (P.fillColor * max(P.fillDir.z, 0.0) + P.fillColor2 * max(P.fillDir2.z, 0.0)) * (1.0 - deepShare) + P.sunColor * max(P.sunDir.z, 0.0);
  let color = mix(v.vGround.rgb, own, ownShare) * (0.78 + 0.34 * v.vUp) * light * mix(max(P.shadowTint, vec3f(0.0)), vec3f(1.0), sunlit(v.vPlace)) * v.vGround.a;
  return vec4f(inHaze(color, v.vPlace, clearTo(v.vPlace)), alpha);
}`
});

const grass = simple(grassSpec('groundGrass', '')),
  swayingGrass = swaying(
    grassSpec('groundSwayingGrass', '\n  o.vPlace += swayed(foot.xy, i.leaf.y * size, fract(foot.x * 0.37 + foot.y * 0.23), 2.2, 1.0);')
  );

const leaves = swaying({
  name: 'groundLeaves',
  modelView: false,
  match: named('groundLeaves'),
  params: [
    ['look', 'v4'],
    ['diffuse', 'c3'],
    ['emissive', 'c3']
  ],
  textures: ['map'],
  vertex: () => [
    ['position', 3, 0],
    ['normal', 3, 1],
    ['uv', 2, 2],
    ['leaf', 4, 3]
  ],
  perInstance: [
    ['instanceMatrix', 16, 8],
    ['own', 4, 4]
  ],
  code: () => `${CLEAR}
struct VIn { @location(0) position: vec3f, @location(1) normal: vec3f, @location(2) uv: vec2f, @location(3) leaf: vec4f, @location(4) own: vec4f,
  @location(8) im0: vec4f, @location(9) im1: vec4f, @location(10) im2: vec4f, @location(11) im3: vec4f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f, @location(1) vNormal: vec3f, @location(2) vPlace: vec3f, @location(3) vLeaf: vec4f, @location(4) vOwn: vec4f }
@vertex fn vs(i: VIn) -> VOut {
  var o: VOut;
  let turned = mat4x4f(i.im0, i.im1, i.im2, i.im3); let place = (turned * vec4f(i.position, 1.0)).xyz; let foot = i.im3.xyz; let look = D.look;
  let size = length(i.im0.xyz); let high = max(0.0, place.z - foot.z); let turn = fract(i.leaf.z);
  var to = swayed(mix(foot.xy, place.xy, look.z), high, i.own.x, look.y, look.z * (0.2 + 0.8 * i.leaf.x * i.leaf.w));
  to.z += i.leaf.x * i.leaf.w * (0.25 + 0.75 * S.wind.z) * min(size, 2.0) * 0.55 * sin(S.clock.x * (2.3 + turn) + (turn + i.own.x) * 6.283) * min(1.0, S.wind.z * 5.0);
  o.vPlace = place + to; o.vUv = i.uv; o.vOwn = vec4f(i.own.yzw, high);
  let thin = smoothstep(0.78 * turn, 0.78 * turn + 0.22, clamp((distance(P.cameraPosition, foot) - ${THINS[0]}.0) / ${THINS[1] - THINS[0]}.0, 0.0, 1.0));
  o.vLeaf = vec4f(i.leaf.xy, select(thin, 0.0, i.leaf.z < 1.5), i.leaf.w);
  o.vNormal = normalize((turned * vec4f(i.normal, 0.0)).xyz);
  o.pos = glDepth(P.proj * P.view * vec4f(o.vPlace, 1.0));
  return o;
}
fn sunlit(place: vec3f) -> f32 {
  if (P.shadowOn < 0.5) { return 1.0; }
  let at = (P.shadowMatrix * vec4f(place, 1.0)).xyz;
  if (min(at.x, at.y) < 0.0 || max(at.x, max(at.y, at.z)) > 1.0) { return 1.0; }
  let edge = min(at.xy, 1.0 - at.xy);
  return mix(1.0, textureSampleCompareLevel(shadowMap, shadowS, at.xy, at.z - 0.0022), smoothstep(0.0, 0.05, min(edge.x, edge.y)));
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let picture = textureSample(mapT, mapS, v.vUv);
  let away = distance(P.cameraPosition, v.vPlace); let isLeaf = v.vLeaf.w; let look = D.look;
  let view = (v.vPlace - P.cameraPosition) / away; var normal = normalize(v.vNormal);
  let facing = abs(dot(normalize(cross(dpdx(v.vPlace), dpdy(v.vPlace))), view)); let far = smoothstep(350.0, 800.0, away);
  let edge = isLeaf * (1.0 - smoothstep(mix(0.09, 0.02, far), mix(0.13, 0.05, far), facing));
  if (picture.a <= mix(look.x * (1.0 - 0.3 * smoothstep(1500.0, 3000.0, away)), 1.01, max(v.vLeaf.z, edge))) { discard; }
  if (isLeaf < 0.5 && dot(normal, view) > 0.0) { normal = -normal; }
  let open = sunlit(v.vPlace + normal * 2.0 + P.sunDir * 12.0 * isLeaf); let toSun = dot(normal, P.sunDir); let deep = shadeShare(v.vPlace);
  var soft = mix(P.ambient, P.deepShade.rgb, deep) + (P.fillColor * max(dot(normal, P.fillDir) * 0.5 + 0.5, 0.0) + P.fillColor2 * max(dot(normal, P.fillDir2) * 0.5 + 0.5, 0.0)) * 0.7 * (1.0 - deep);
  soft *= mix(0.82, 1.0, open);
  soft = mix(soft, vec3f(dot(soft, vec3f(0.3, 0.59, 0.11))) * 1.08, 0.45 * isLeaf);
  let sun = mix(max(toSun, 0.0), max(0.0, (toSun + 0.4) / 1.4), isLeaf); let through = pow(max(dot(view, P.sunDir), 0.0), 5.0) * isLeaf * 0.7;
  var color = picture.rgb * mix(vec3f(1.0), look.w * v.vOwn.rgb, isLeaf);
  color *= D.emissive * 2.0 + D.diffuse * (soft * v.vLeaf.y * (1.0 - 0.45 * (1.0 - isLeaf) * exp(-v.vOwn.w * 0.25)) + P.sunColor * (0.09 * isLeaf + open * (sun * mix(1.0, v.vLeaf.y, 0.6) + through * vec3f(1.0, 1.1, 0.55))));
  let top = max(color.r, max(color.g, color.b)); let much = (top - min(color.r, min(color.g, color.b))) / max(top, 0.001);
  if (much > 0.44) { color = mix(color, mix(vec3f(dot(color, vec3f(0.3, 0.59, 0.11))), color, (0.44 + (much - 0.44) * 0.4) / much), isLeaf); }
  return vec4f(inHaze(color, v.vPlace, clearTo(v.vPlace)), 1.0);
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
  return vec4f(inHaze(v.vTint.rgb * picture.rgb, v.vPlace, clearTo(v.vPlace)), v.vTint.a * picture.a * softFade(v.pos, v.vView));
}`
});

// (the haze, and the light of a lamp in the air, which only adds)
const sheet = (name, color) => ({
  name,
  match: named(name),
  soft: true,
  vertex: () => [['position', 3, 0]],
  perInstance: [
    ['center', 4, 1],
    ['tint', 4, 2],
    ['way', 4, 3]
  ],
  code: () => `${CLEAR}
struct VIn { @location(0) position: vec3f, @location(1) center: vec4f, @location(2) tint: vec4f, @location(3) way: vec4f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vAt: vec2f, @location(1) vTint: vec4f, @location(2) vPlace: vec3f, @location(3) vView: vec2f, @location(4) vOver: f32 }
@vertex fn vs(i: VIn) -> VOut {
  var o: VOut;
  o.vAt = i.position.xy; o.vTint = i.tint; o.vPlace = i.center.xyz;
  let seen = normalize(i.center.xyz - P.cameraPosition);
  var across = cross(i.way.xyz, seen);
  let aside = select(vec3f(0.0, 0.0, 1.0), vec3f(1.0, 0.0, 0.0), abs(seen.z) > 0.5);
  across = normalize(select(aside, across, dot(across, across) > 1e-6));
  let along = normalize(cross(seen, across));
  let drawn = 1.0 + (i.way.w - 1.0) * abs(dot(along, i.way.xyz));
  let corner = along * i.position.x * drawn + across * i.position.y;
  o.vOver = length(i.way.xyz) / i.center.w + dot(normalize(i.way.xyz), corner);
  let at = P.view * vec4f(i.center.xyz + corner * i.center.w, 1.0);
  o.vView = vec2f(-at.z, i.center.w);
  o.pos = glDepth(P.proj * at);
  return o;
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let soft = clamp(1.0 - dot(v.vAt, v.vAt), 0.0, 1.0);
  ${color}
}`
});
const air = simple(
    sheet(
      'groundAir',
      `let rag = 0.8 + 0.2 * sin(v.vAt.x * 5.0 + v.vPlace.x) * sin(v.vAt.y * 4.0 + v.vPlace.y);
  return vec4f(inHaze(v.vTint.rgb, v.vPlace, clearTo(v.vPlace)), v.vTint.a * soft * soft * rag * softFade(v.pos, v.vView));`
    )
  ),
  glow = simple(
    sheet(
      'groundGlow',
      'return vec4f(v.vTint.rgb * v.vTint.a * soft * soft * soft * smoothstep(0.0, 0.6, v.vOver) * leftAt(v.vPlace) * softFade(v.pos, v.vView), 1.0);'
    )
  );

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
  let color = mix(D.tint, vec3f(1.0), clamp(hits * 0.45 + burning * 0.6, 0.0, 0.8)) * strong * leftAt(v.vPlace);
  return vec4f(color, min(0.55, strong * 0.35) * leftAt(v.vPlace));
}`
});

families.push(
  waterBed,
  waterTop,
  foamingWaterTop,
  waterTopInWeather,
  foamingWaterTopInWeather,
  wavingWaterHides,
  wavingWaterBed,
  wavingWaterTop,
  wavingWaterTopInWeather,
  sky,
  grass,
  swayingGrass,
  leaves,
  puff,
  air,
  glow,
  blot,
  dome,
  finishedTerrain(FINISH_WGSL)
);
