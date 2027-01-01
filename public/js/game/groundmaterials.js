// The materials of a battle over land (groundview.js) that the land game has none of its own for: water seen from close
// by, grass that turns to the eye, dust, the shadow under a craft and the dome of a shield. gpu/programs-ground.js has
// the same programs for WebGPU, found by the name of the material: change both together.
import * as THREE from 'three';
import { lighting } from '../model.js';
import { DEPTHS_GLSL } from './grounddepths.js';
import { FOAM_GLSL } from './groundshore.js';
import { SWAY_GLSL, swayValues } from './groundsway.js';
import { WEATHER_GLSL } from './waterweather.js';
import { wavesCode } from './waves.js';

const lights = names => Object.fromEntries(names.map(name => [name, lighting[name]]));
const DAYLIGHT = [
    'sunDir',
    'sunColor',
    'fillDir',
    'fillColor',
    'fillDir2',
    'fillColor2',
    'ambient',
    'fogTint',
    'fogRange',
    'depths',
    'deepHaze',
    'deepShade',
    'hazeLayers'
  ],
  SHADOW = ['shadowMap', 'shadowMatrix', 'shadowOn', 'shadowTexel', 'shadowTint'];

const HAZE_VALUES = ['fogTint', 'fogRange', 'depths', 'deepHaze', 'deepShade', 'hazeLayers'];
const HAZE = `
  uniform vec3 fogTint; uniform vec2 fogRange;
  ${DEPTHS_GLSL}
  float clearTo(vec3 place) { return fogRange.y > 0.0 ? clamp((fogRange.y - distance(cameraPosition, place)) / max(1.0, fogRange.y - fogRange.x), 0.0, 1.0) : 1.0; }
  // (for what only adds its light or lets through what is behind it)
  float leftAt(vec3 place) { return clearTo(place) * layersClear(place); }`;

// ---- water ----

const WATER_VERTEX = `
  attribute float depth;
  uniform mat4 mirror;
  varying vec3 vPlace; varying vec4 vMirror; varying float vDepth;
  void main() { vPlace = position; vDepth = depth; vMirror = mirror * vec4(position, 1.0); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
// (water with waves, or whose level moves: waves.js)
const wavingVertex = (waves, place = 'vPlace') => `
  attribute float depth;
  uniform mat4 mirror; uniform vec4 waveHigh, wavePhase; uniform float rise;
  varying vec3 vPlace; varying vec4 vMirror; varying float vDepth;${waves}
  void main() {
    vDepth = depth + rise; vPlace = vec3(position.xy, position.z + rise + wavesAt(position.xy, vDepth)); vMirror = mirror * vec4(position.xy, position.z + rise, 1.0);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(${place}, 1.0);
  }`;
// what hides the water behind a wave: at the same spot of the picture, and a little farther from the eye than the wave itself
export const behindWave = (place, eye) => `${place} + (${place} - ${eye}) * 0.004`;
// shore: how fast it gets deep, and one over the depth at which its edge has faded in
const WATER_COMMON = `
  uniform vec2 shore;
  varying vec3 vPlace; varying vec4 vMirror; varying float vDepth;
  ${HAZE}
  float covered() { return smoothstep(0.0, 1.0, vDepth * shore.y) * leftAt(vPlace); }
  float mirrored(float facing) { return 0.32 + 0.64 * pow(1.0 - facing, 3.0); }
  float deepness() { return 1.0 - exp(-1.3 * shore.x * max(vDepth, 0.0)); }`;
// what lies under the water: tinted, and darker the deeper it is
const WATER_BED = `
  uniform vec3 tint;
  ${WATER_COMMON}
  void main() {
    float facing = clamp(normalize(cameraPosition - vPlace).z, 0.0, 1.0), deep = deepness();
    vec3 bed = mix(vec3(1.0), tint, 0.4 + 0.6 * deep) * (1.0 - 0.93 * deep) * (1.0 - mirrored(facing));
    gl_FragColor = vec4(mix(vec3(1.0), bed, covered()), 1.0);
  }`;
// White water on the crests of waves, as text in both languages: foamOn(crest, rough, away), of how near the crest it is (0 to 1),
// the ripples there and how far the eye is. Far off flecks are enough. Close by it is in sheets that are thin at their edges and let
// the water through, made of a web of bubbles and streaks.
export const crestsCode = isWgsl => {
  const value = isWgsl ? 'let' : 'float',
    slopeAt = (size, turn, speed, one, other) =>
      `slope(${isWgsl ? 'place, vec4f' : 'vec4'}(wave.x * ${size}, wave.y + ${turn}, wave.z * ${speed}, wave.w), ${one}, ${other}).x`;
  return `
${isWgsl ? 'fn foamOn(place: vec3f, crest: f32, rough: f32, away: f32) -> f32 {\n  let wave = D.wave;' : 'float foamOn(float crest, float rough, float away) {'}
  ${value} top = smoothstep(0.45, 1.0, crest); ${value} flecks = ${slopeAt('0.4', '2.1', '0.5', '-0.4', '0.9')};
  ${value} sheet = smoothstep(-0.25, 1.15, 0.75 * ${slopeAt('1.3', '0.4', '0.4', '0.2', '1.7')} + 0.5 * flecks + 1.15 * top - 0.75);
  ${value} web = 1.0 - smoothstep(0.02, 0.6, abs(0.9 * ${slopeAt('0.11', '0.6', '3.0', '0.3', '2.2')} + 0.8 * ${slopeAt('0.043', '1.3', '5.0', '-0.5', '1.4')} + 0.35 * flecks + 0.3 * rough));
  return top * mix(sheet * (0.14 + 0.6 * web + 0.35 * sheet), smoothstep(0.0, 0.9, flecks + 0.9 * rough + 0.45 * top - 0.2), smoothstep(200.0, 800.0, away));
}`;
};
// what its surface adds: what it mirrors, its own colour and the glitter of the sun
// (hasFoam: with the foam of a <Shore>; hasWeather: with what a <Water_Weather> does)
// (waves: the text of wavesCode, with crestFoam, how much foam is on them)
const waterTop = (hasFoam, hasWeather, waves = '') => `
  uniform sampler2D bump, glass, own; uniform vec3 sheen, body, sunDir, sunColor; uniform vec4 wave; uniform float time, bend;
  ${WATER_COMMON}${hasFoam ? FOAM_GLSL : ''}${hasWeather ? WEATHER_GLSL.functions : ''}${waves && `\n  uniform vec4 waveHigh, wavePhase;${waves}`}
  vec2 slide(vec4 ripple, float aside) {
    vec2 across = vec2(vPlace.x * cos(ripple.y) + vPlace.y * sin(ripple.y), vPlace.y * cos(ripple.y)) / ripple.x;
    return across + ripple.z * time * vec2(cos(ripple.w + aside), sin(ripple.w + aside));
  }
  vec2 slope(vec4 ripple, float one, float other) { return (texture2D(bump, slide(ripple, one)).xy + texture2D(bump, slide(ripple, other)).xy - 1.0) * 2.0; }${waves && crestsCode(false)}
  void main() {
    vec3 toEye = cameraPosition - vPlace; float away = length(toEye); toEye /= away;
    vec2 waves = slope(wave, -0.7853982, 0.7853982);
    vec2 ripples = slope(vec4(wave.x * 0.21, wave.y + 0.9, wave.z * 2.3, wave.w + 0.5), -1.1, 0.8) / (1.0 + away * away / 810000.0);${hasWeather ? WEATHER_GLSL.waves : ''}${waves && '\n    vec3 sea = wavesSeen(vPlace.xy, vDepth, away);'}
    vec3 up = normalize(vec3(waves * 0.09 + ripples * 0.13${waves && ' - sea.xy'}, 1.0));
    float share = mirrored(clamp(dot(up, toEye), 0.0, 1.0));
    ${waves && 'waves -= sea.xy * 3.0;'}vec3 seen = texture2D(glass, clamp((vMirror.xy + (waves + ripples * 0.7) * bend) / vMirror.w, 0.002, 0.998)).rgb;${hasWeather ? WEATHER_GLSL.mirrors : ''}
    float glint = max(dot(up, normalize(toEye + sunDir)), 0.0);
    // (no glitter where a hill stands before the sun: what is mirrored there is dark)
    vec3 glitter = sunColor * (pow(glint, 900.0) * 2.2 + pow(glint, 120.0) * 0.16) * smoothstep(0.12, 0.45, dot(seen, vec3(0.333)));
    vec3 depths = body * texture2D(own, slide(vec4(wave.x * 6.0, wave.yzw), 0.0)).rgb * deepness() * (1.0 - share);${hasWeather ? WEATHER_GLSL.adds : ''}
    gl_FragColor = vec4((seen * sheen * share + depths + glitter) * covered()${hasFoam ? ' + foamAt(vDepth, waves) * (sunColor * max(sunDir.z, 0.0) * 0.5 + fogTint * 0.3) * leftAt(vPlace)' : ''}${waves && ' + foamOn(sea.z, ripples.y, away) * crestFoam * (sunColor * max(sunDir.z, 0.0) * 0.5 + fogTint * 0.3) * covered()'}, 1.0);
  }`;

export function waterMaterials({ mirror, glass, shore, tint, sheen, body, bump, own, wave, bend, time, foam = 0, weather = null }) {
  const make = (name, fragmentShader, uniforms, blendSrc, blendDst) =>
    new THREE.ShaderMaterial({
      name, vertexShader: WATER_VERTEX, fragmentShader,
      uniforms: { mirror: { value: mirror }, shore: { value: shore }, ...lights(HAZE_VALUES), ...uniforms },
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc, blendDst
    });
  return {
    bed: make('groundWaterBed', WATER_BED, { tint: { value: tint } }, THREE.ZeroFactor, THREE.SrcColorFactor),
    top: make(
      (foam ? 'groundFoamingWaterTop' : 'groundWaterTop') + (weather ? 'InWeather' : ''), waterTop(foam > 0, !!weather),
      { ...lights(['sunDir', 'sunColor']), bump: { value: bump }, glass: { value: glass }, own: { value: own }, sheen: { value: sheen }, body: { value: body }, wave: { value: wave }, bend: { value: bend }, time, ...(foam && { foam: { value: foam } }), ...(weather && { weather: { value: weather }, ...lights(['ambient', 'fillColor']) }) },
      THREE.OneFactor, THREE.OneFactor
    )
  };
}

// The same for water with waves, or whose level moves. values: of waterMaterials; movers: { high, phase, rise } of the waves now.
// hides: drawn before them and not seen, or what lies behind a wave would add its light to the wave
export function wavingMaterials(values, waves, { high, phase, rise }) {
  const { bed, top } = waterMaterials(values),
    code = wavesCode(waves, false) + `\n  const float crestFoam = ${(waves.row.foam || 0).toFixed(3)};`,
    vertexShader = wavingVertex(code),
    uniforms = { waveHigh: { value: high }, wavePhase: { value: phase }, rise };
  for (const material of [bed, top]) {
    Object.assign(material, { vertexShader, side: THREE.DoubleSide });
    Object.assign(material.uniforms, uniforms);
    material.userData.waves = waves;
  }
  const hides = new THREE.ShaderMaterial({
    name: 'groundWavingWaterHides',
    vertexShader: wavingVertex(code, behindWave('vPlace', 'cameraPosition')),
    fragmentShader: 'void main() { gl_FragColor = vec4(0.0); }',
    uniforms: bed.uniforms,
    side: THREE.DoubleSide,
    transparent: true, // (to be drawn among the rest of the water)
    colorWrite: false
  });
  hides.userData.waves = waves;
  bed.name = 'groundWavingWaterBed';
  top.name = values.weather ? 'groundWavingWaterTopInWeather' : 'groundWavingWaterTop';
  top.fragmentShader = waterTop(values.foam > 0, !!values.weather, code);
  return { hides, bed, top };
}

// ---- grass ----

// position: the middle of a blade's foot; leaf: how far beside it and over it a corner is, and how the blade is turned
// from the eye; ground (for each plant): the colour of the ground under it and how light it lies there
const grassVertex = isSwaying => `
  attribute vec3 leaf; attribute vec4 ground;${isSwaying ? SWAY_GLSL : ''}
  varying vec2 vUv; varying vec3 vPlace; varying float vUp; varying vec4 vGround;
  void main() {
    vec3 foot = (instanceMatrix * vec4(position, 1.0)).xyz, toEye = cameraPosition - foot;
    float size = length(instanceMatrix[0].xyz), above = clamp(toEye.z / max(length(toEye), 0.01), 0.0, 1.0), turn = leaf.z;
    vec2 way = toEye.xy / max(length(toEye.xy), 0.01);
    way = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * way;
    // (seen from above it leans away, so that there is still something of it to see)
    vec3 up = normalize(vec3(-way * above * 1.2, 1.0 - 0.4 * above));
    vPlace = foot + (vec3(-way.y, way.x, 0.0) * leaf.x + up * leaf.y) * size;
    vUp = clamp(leaf.y / 10.0, 0.0, 1.0); vUv = uv; vGround = ground;${isSwaying ? '\n    vPlace += swayed(foot.xy, leaf.y * size, fract(foot.x * 0.37 + foot.y * 0.23), 2.2, 1.0);' : ''}
    gl_Position = projectionMatrix * viewMatrix * vec4(vPlace, 1.0);
  }`;
const GRASS_FRAGMENT = `
  uniform sampler2D map; uniform float bright;
  uniform vec3 sunDir, sunColor, fillDir, fillColor, fillDir2, fillColor2, ambient;
  uniform highp sampler2DShadow shadowMap; uniform mat4 shadowMatrix; uniform float shadowOn, shadowTexel; uniform vec3 shadowTint;
  varying vec2 vUv; varying vec3 vPlace; varying float vUp; varying vec4 vGround;
  ${HAZE}
  float sunlit(vec3 place) {
    if (shadowOn < 0.5) return 1.0;
    vec3 at = (shadowMatrix * vec4(place + vec3(0.0, 0.0, 3.0), 1.0)).xyz;
    if (min(at.x, at.y) < 0.0 || max(at.x, max(at.y, at.z)) > 1.0) return 1.0;
    vec2 edge = min(at.xy, 1.0 - at.xy);
    return mix(1.0, texture(shadowMap, vec3(at.xy, at.z - 0.0015)), smoothstep(0.0, 0.05, min(edge.x, edge.y)));
  }
  void main() {
    vec4 picture = texture2D(map, vUv);
    float alpha = picture.a * smoothstep(0.0, 0.25, vUp);
    if (alpha < 0.2) discard;
    // (it goes over into the colour of the ground at its foot and far off, and is no brighter on snow)
    vec3 own = picture.rgb * bright * min(dot(vGround.rgb, vec3(0.299, 0.587, 0.114)), 0.62);
    float ownShare = (0.3 + 0.55 * vUp) * (1.0 - 0.6 * smoothstep(700.0, 3200.0, distance(cameraPosition, vPlace)));
    float deepShare = shadeShare(vPlace);
    vec3 light = mix(ambient, deepShade.rgb, deepShare) + (fillColor * max(fillDir.z, 0.0) + fillColor2 * max(fillDir2.z, 0.0)) * (1.0 - deepShare) + sunColor * max(sunDir.z, 0.0);
    vec3 color = mix(vGround.rgb, own, ownShare) * (0.78 + 0.34 * vUp) * light * mix(max(shadowTint, vec3(0.0)), vec3(1.0), sunlit(vPlace)) * vGround.a;
    gl_FragColor = vec4(inHaze(color, vPlace, clearTo(vPlace)), alpha);
  }`;

export function grassMaterial(map, bright, isSwaying = false) {
  return new THREE.ShaderMaterial({
    name: isSwaying ? 'groundSwayingGrass' : 'groundGrass',
    vertexShader: grassVertex(isSwaying),
    fragmentShader: GRASS_FRAGMENT,
    uniforms: { map: { value: map }, bright: { value: bright }, ...(isSwaying && swayValues), ...lights([...DAYLIGHT, ...SHADOW]) },
    side: THREE.DoubleSide, transparent: true, depthWrite: true
  });
}

// ---- dust, spray and smoke ----

// center: place and size; tint: colour and how thick; look: its turn, its picture's place in the sheet of 4 by 2, and 1 for
// one that lies flat on the water
const PUFF_VERTEX = `
  attribute vec4 center, tint, look;
  varying vec2 vUv; varying vec4 vTint; varying vec3 vPlace;
  void main() {
    float c = cos(look.x), s = sin(look.x);
    vUv = (look.yz + position.xy * 0.48 + 0.5) / vec2(4.0, 3.0); vTint = tint; vPlace = center.xyz;
    vec2 corner = mat2(c, s, -s, c) * position.xy * center.w;
    vec4 seen = viewMatrix * vec4(center.xyz + vec3(corner * max(look.w, 0.0), 0.0), 1.0);
    if (look.w < 0.0) {
      vec2 up = (viewMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xy; float l = length(up);
      up = l > 0.05 ? mat2(c, s, -s, c) * up / l : vec2(-s, c);
      seen.xy += (vec2(up.y, -up.x) * position.x - up * position.y * look.w * max(l, 0.4)) * center.w;
    } else seen.xy += corner * (1.0 - look.w);
    gl_Position = projectionMatrix * seen;
  }`;
const PUFF_FRAGMENT = `
  uniform sampler2D map;
  varying vec2 vUv; varying vec4 vTint; varying vec3 vPlace;
  ${HAZE}
  void main() {
    vec4 picture = texture2D(map, vUv);
    gl_FragColor = vec4(inHaze(vTint.rgb * picture.rgb, vPlace, clearTo(vPlace)), vTint.a * picture.a);
  }`;

export function puffMaterial(map) {
  return new THREE.ShaderMaterial({
    name: 'groundPuff', vertexShader: PUFF_VERTEX, fragmentShader: PUFF_FRAGMENT,
    uniforms: { map: { value: map }, ...lights(HAZE_VALUES) },
    transparent: true, depthWrite: false
  });
}

// ---- haze and streaks in the air ----

// center: place and size; tint: colour and how thick; way: along which it is drawn out, and how many times as long as wide
const AIR_VERTEX = `
  attribute vec4 center, tint, way;
  varying vec2 vAt; varying vec4 vTint; varying vec3 vPlace; varying float vOver;
  void main() {
    vAt = position.xy; vTint = tint; vPlace = center.xyz;
    vec3 seen = normalize(center.xyz - cameraPosition), across = cross(way.xyz, seen);
    across = normalize(dot(across, across) > 1e-6 ? across : abs(seen.z) > 0.5 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 0.0, 1.0));
    vec3 along = normalize(cross(seen, across));
    float drawn = 1.0 + (way.w - 1.0) * abs(dot(along, way.xyz));
    vec3 corner = along * position.x * drawn + across * position.y;
    vOver = length(way.xyz) / center.w + dot(normalize(way.xyz), corner);
    gl_Position = projectionMatrix * viewMatrix * vec4(center.xyz + corner * center.w, 1.0);
  }`;
const AIR_FRAGMENT = `
  varying vec2 vAt; varying vec4 vTint; varying vec3 vPlace;
  ${HAZE}
  void main() {
    float soft = clamp(1.0 - dot(vAt, vAt), 0.0, 1.0), rag = 0.8 + 0.2 * sin(vAt.x * 5.0 + vPlace.x) * sin(vAt.y * 4.0 + vPlace.y);
    gl_FragColor = vec4(inHaze(vTint.rgb, vPlace, clearTo(vPlace)), vTint.a * soft * soft * rag);
  }`;

export function airMaterial() {
  return new THREE.ShaderMaterial({
    name: 'groundAir',
    vertexShader: AIR_VERTEX,
    fragmentShader: AIR_FRAGMENT,
    uniforms: lights(HAZE_VALUES),
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide
  });
}

// The light of a lamp in the air about it (groundlamps.js), drawn from the same numbers: round, and it only adds. Its way is the
// one the ground faces, as long as its middle is high over it, and it fades toward the ground, which would cut it off in a line.
const GLOW_FRAGMENT = `
  varying vec2 vAt; varying vec4 vTint; varying vec3 vPlace; varying float vOver;
  ${HAZE}
  void main() {
    float soft = clamp(1.0 - dot(vAt, vAt), 0.0, 1.0);
    gl_FragColor = vec4(vTint.rgb * vTint.a * soft * soft * soft * smoothstep(0.0, 0.6, vOver) * leftAt(vPlace), 1.0);
  }`;

export function glowMaterial() {
  const material = airMaterial();
  Object.assign(material, {
    name: 'groundGlow',
    fragmentShader: GLOW_FRAGMENT,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor
  });
  return material;
}

// ---- the plain shadow under a craft, where shadows are off ----

const BLOT_VERTEX = `
  attribute float dark;
  varying vec2 vUv; varying float vDark;
  void main() { vUv = uv; vDark = dark; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const BLOT_FRAGMENT = `
  uniform sampler2D map;
  varying vec2 vUv; varying float vDark;
  void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, texture2D(map, vUv).a * vDark); }`;

export function blotMaterial(map) {
  return new THREE.ShaderMaterial({
    name: 'groundBlot', vertexShader: BLOT_VERTEX, fragmentShader: BLOT_FRAGMENT, uniforms: { map: { value: map } },
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4
  });
}

// ---- the dome of a shield ----

// look: seconds, how much of it is up, how weak the shield is, and how far it is in falling
// blows: where it was last hit (a way from its middle) and how long ago as a share, 1 for none
export const DOME_BLOWS = 6;
const DOME_VERTEX = `
  varying vec3 vWay, vPlace; varying vec2 vUv; varying float vFoot;
  void main() {
    vec4 place = modelMatrix * vec4(position, 1.0);
    vWay = position; vPlace = place.xyz; vUv = uv; vFoot = position.z;
    gl_Position = projectionMatrix * viewMatrix * place;
  }`;
const DOME_FRAGMENT = `
  uniform sampler2D map, bend; uniform vec3 tint; uniform vec4 look, blowA, blowB, blowC, blowD, blowE, blowF;
  varying vec3 vWay, vPlace; varying vec2 vUv; varying float vFoot;
  ${HAZE}
  float ring(vec4 blow, vec3 way) {
    if (blow.w >= 1.0) return 0.0;
    float away = acos(clamp(dot(way, blow.xyz), -1.0, 1.0)), off = (away - 0.05 - 0.4 * blow.w) * 22.0;
    return (1.0 - blow.w) * (exp(-off * off) + 0.9 * exp(-away * away * 60.0) * (1.0 - blow.w));
  }
  void main() {
    vec3 way = normalize(vWay), toEye = normalize(cameraPosition - vPlace);
    float rim = pow(1.0 - abs(dot(way, toEye)), 2.5);
    vec2 shift = (texture2D(bend, vUv * 3.0 + vec2(0.02, 0.03) * look.x).xy - 0.5) * 0.12;
    float web = dot(texture2D(map, vUv * vec2(8.0, 4.0) + shift + vec2(0.0, 0.015) * look.x).rgb, vec3(0.333));
    float hits = ring(blowA, way) + ring(blowB, way) + ring(blowC, way) + ring(blowD, way) + ring(blowE, way) + ring(blowF, way);
    float foot = exp(-abs(vFoot) * 26.0);
    // (a weak one flickers; one that falls burns away from its top down)
    float flicker = 1.0 - look.z * 0.45 * (0.5 + 0.5 * sin(look.x * 17.0 + way.z * 9.0));
    float front = 1.0 - look.w * 1.15 - way.z;
    float left = look.w > 0.0 ? smoothstep(0.0, 0.08, front + web * 0.15) : 1.0;
    float burning = look.w > 0.0 ? exp(-front * front * 196.0) : 0.0;
    float strong = (0.05 + 0.45 * rim + web * (0.10 + 0.35 * rim) + 0.5 * foot + hits * (0.55 + 0.6 * web)) * flicker * look.y * left + burning * look.y;
    vec3 color = mix(tint, vec3(1.0), clamp(hits * 0.45 + burning * 0.6, 0.0, 0.8)) * strong * leftAt(vPlace);
    gl_FragColor = vec4(color, min(0.55, strong * 0.35) * leftAt(vPlace));
  }`;

export const BLOW_NAMES = ['blowA', 'blowB', 'blowC', 'blowD', 'blowE', 'blowF'];
export function domeMaterial({ map, bend, tint }) {
  return new THREE.ShaderMaterial({
    name: 'groundDome', vertexShader: DOME_VERTEX, fragmentShader: DOME_FRAGMENT,
    uniforms: {
      map: { value: map }, bend: { value: bend }, tint: { value: tint }, look: { value: new THREE.Vector4(0, 1, 0, 0) },
      ...Object.fromEntries(BLOW_NAMES.map(name => [name, { value: new THREE.Vector4(0, 0, 1, 1) }])),
      ...lights(HAZE_VALUES)
    },
    side: THREE.DoubleSide, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor
  });
}
