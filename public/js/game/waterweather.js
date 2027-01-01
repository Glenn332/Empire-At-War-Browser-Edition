// What the weather of a battle over land does to plain water (<Water_Weather> of a <Ground_Look>): rain makes rings on it,
// roughens it and dulls what it mirrors, snow stills and greys it, and dust lies on it. groundwater.js asks each frame how
// much of it there is, groundmaterials.js draws it, and gpu/programs-ground.js has the same for WebGPU: change them together.
//
//   <Water_Weather Rain="1" Snow="1" Dust="1" />
import { number } from './effectrows.js';

const MOST = 2;
const ALL = 0.999; // the most of it, as the fraction of a number
// each kind of weather: its number for the shaders, the names its phases have in WeatherScenarios.xml, and how rough the
// water gets in it, in a lull and as much more in a gust
const KINDS = {
  rain: { index: 0, names: /rain/i, rough: [0.55, 0.45] },
  snow: { index: 1, names: /snow|blizzard/i, rough: [0.05, 0.2] },
  dust: { index: 2, names: /sand|dust|ash/i, rough: [0.4, 0.5] }
};

// { rain, snow, dust }: how much of each, or null without the row
export const readWaterWeather = node =>
  node
    ? {
        rain: Math.min(MOST, number(node, 'Rain', 1)),
        snow: Math.min(MOST, number(node, 'Snow', 1)),
        dust: Math.min(MOST, number(node, 'Dust', 1))
      }
    : null;

// Which of the three falls in a weather with these phases, or null.
export function fallingKind(phases) {
  const name = phases?.find(({ strength }) => strength > 0)?.name || '';
  return ['snow', 'dust', 'rain'].find(kind => KINDS[kind].names.test(name)) || null;
}

// Fills `out` for the shaders. x: the number of what falls, and as its fraction how much; y: how rough it makes the water.
// level: how strong the weather is now; wind: how strong its wind, or null
export function weatherOnWater(row, kind, level, wind, out) {
  if (!row || !kind) return out.set(0, 0);
  const { index, rough } = KINDS[kind],
    much = Math.min(1, level) * row[kind];
  return out.set(index + Math.min(ALL, much), much * (rough[0] + rough[1] * Math.min(1, wind ?? 0.5)));
}

// How much further the water in such weather can turn aside what it mirrors than in none, and how far it draws it out up and
// down: no more than what WEATHER_GLSL does at its strongest. groundwater.js mirrors only what the water can ask for.
export const turnedBy = weather => (weather ? weather.y * (2 * 0.55 + 2 * 0.7 * 1.3) + (weather.x < 1 ? 5 * (weather.x % 1) : 0) : 0);
export const drawnBy = weather => (weather ? 0.03 * weather.y : 0);

// WEATHER_GLSL has the functions and three pieces of what the water does: once its waves are known, once it is known what it
// mirrors, and before all of it is added up.
// amounts: how much rain, snow and dust falls on it. fallen: near the eye the slope of the rings that drops make (x, y), and
// the light on a ring, on the splash of a drop or on a flake before it melts (z). toward: the way to the eye, as the far side
// of a ring is the brighter
export const WEATHER_GLSL = {
  functions: `
  uniform vec2 weather; uniform vec3 ambient, fillColor;
  vec3 amounts() { return vec3(lessThan(abs(floor(weather.x) - vec3(0.0, 1.0, 2.0)), vec3(0.5))) * fract(weather.x); }
  float anyOf(vec2 cell) { return fract(sin(dot(mod(cell, 289.0), vec2(12.9898, 78.233))) * 43758.5453); }
  vec3 fallen(vec2 place, vec2 toward, vec3 falls) {
    vec3 all = vec3(0.0); float isSnow = step(0.001, falls.y);
    for (float layer = 0.0; layer < 3.0; layer += 1.0) {
      vec2 at = place / (mix(1.8, 2.6, isSnow) + 1.2 * layer) + layer * 17.3, cell = floor(at);
      float clock = time * mix(1.5, 0.6, isSnow) + anyOf(cell + layer * 31.0) * 40.0, life = fract(clock), turn = mod(floor(clock), 97.0);
      vec2 offset = at - cell - 0.32 - 0.36 * vec2(anyOf(cell + turn), anyOf(cell.yx + turn + 53.0));
      float far = length(offset), ring = (far - life * 0.29) / 0.03, left = 1.0 - life, wave = exp(-ring * ring);
      vec2 way = offset / max(far, 0.001);
      all.xy -= way * ring * wave * 2.3 * left * falls.x;
      float splash = (1.0 - smoothstep(0.0, 0.2, life)) * (1.0 - smoothstep(0.015, 0.06, far));
      all.z += falls.x * (splash + 0.8 * left * left * wave * (0.6 - 0.4 * dot(way, toward))) + falls.y * left * (1.0 - smoothstep(0.02, 0.05, far));
    }
    return all;
  }
  vec3 mirroredAt(vec2 at) { return texture2D(glass, clamp(at, 0.002, 0.998)).rgb; }`,
  waves: `
    vec3 falls = amounts(), hit = vec3(0.0); float rough = weather.y, dull = dot(falls, vec3(0.38, 0.55, 0.55)), near = 1.0 - smoothstep(70.0, 230.0, away);
    if (near > 0.0 && falls.x + falls.y > 0.0) hit = fallen(vPlace.xy, toEye.xy / max(length(toEye.xy), 0.001), falls) * near;
    waves *= 1.0 + 0.55 * rough; ripples = ripples * (1.0 + 1.3 * rough) + hit.xy * 2.3;`,
  // (rough water turns the sides of its waves to the eye, which mirror less than a flat sheet, and draws things out up and down)
  mirrors: `
    share = mirrored(clamp(dot(up, toEye) + 0.14 * rough, 0.0, 1.0));
    vec2 at = (vMirror.xy + (waves + ripples * 0.7) * bend) / vMirror.w, drawn = vec2(0.0, 0.03 * rough);
    seen = seen * 0.3 + (mirroredAt(at + drawn * 0.5) + mirroredAt(at - drawn * 0.5)) * 0.22 + (mirroredAt(at + drawn) + mirroredAt(at - drawn)) * 0.13;`,
  adds: `
    glitter *= 1.0 - 0.8 * dull; seen = mix(seen, fogTint * 0.8, dull) * (1.0 - 0.3 * falls.y);
    depths = mix(depths * (1.0 - 0.35 * falls.y), fogTint * 0.4 * deepness() * (1.0 - share), 0.6 * falls.z);
    depths += (ambient + fillColor + sunColor * 0.6) * 0.55 * hit.z + fogTint * 0.1 * falls.z * smoothstep(0.15, 0.95, texture2D(bump, vPlace.xy / 130.0).x);`
};
export const WEATHER_WGSL = {
  functions: `
fn amounts() -> vec3f { return select(vec3f(0.0), vec3f(1.0), abs(floor(D.weather.x) - vec3f(0.0, 1.0, 2.0)) < vec3f(0.5)) * fract(D.weather.x); }
fn anyOf(cell: vec2f) -> f32 { return fract(sin(dot(cell - 289.0 * floor(cell / 289.0), vec2f(12.9898, 78.233))) * 43758.5453); }
fn fallen(place: vec2f, toward: vec2f, falls: vec3f) -> vec3f {
  var all = vec3f(0.0); let isSnow = step(0.001, falls.y);
  for (var layer = 0.0; layer < 3.0; layer += 1.0) {
    let at = place / (mix(1.8, 2.6, isSnow) + 1.2 * layer) + layer * 17.3; let cell = floor(at);
    let clock = D.time * mix(1.5, 0.6, isSnow) + anyOf(cell + layer * 31.0) * 40.0; let life = fract(clock); let whole = floor(clock); let turn = whole - 97.0 * floor(whole / 97.0);
    let offset = at - cell - 0.32 - 0.36 * vec2f(anyOf(cell + turn), anyOf(cell.yx + turn + 53.0));
    let far = length(offset); let ring = (far - life * 0.29) / 0.03; let left = 1.0 - life; let wave = exp(-ring * ring);
    let way = offset / max(far, 0.001);
    let splash = (1.0 - smoothstep(0.0, 0.2, life)) * (1.0 - smoothstep(0.015, 0.06, far));
    all += vec3f(-way * ring * wave * 2.3 * left * falls.x, falls.x * (splash + 0.8 * left * left * wave * (0.6 - 0.4 * dot(way, toward))) + falls.y * left * (1.0 - smoothstep(0.02, 0.05, far)));
  }
  return all;
}
fn mirroredAt(at: vec2f) -> vec3f { return textureSample(glassT, glassS, clamp(at, vec2f(0.002), vec2f(0.998))).rgb; }`,
  waves: `
  let falls = amounts(); var hit = vec3f(0.0); let rough = D.weather.y; let dull = dot(falls, vec3f(0.38, 0.55, 0.55)); let near = 1.0 - smoothstep(70.0, 230.0, away);
  if (near > 0.0 && falls.x + falls.y > 0.0) { hit = fallen(v.vPlace.xy, toEye.xy / max(length(toEye.xy), 0.001), falls) * near; }
  waves *= 1.0 + 0.55 * rough; ripples = ripples * (1.0 + 1.3 * rough) + hit.xy * 2.3;`,
  mirrors: `
  share = mirrored(clamp(dot(up, toEye) + 0.14 * rough, 0.0, 1.0));
  let at = (v.vMirror.xy + (waves + ripples * 0.7) * D.bend) / v.vMirror.w; let drawn = vec2f(0.0, 0.03 * rough);
  seen = seen * 0.3 + (mirroredAt(at + drawn * 0.5) + mirroredAt(at - drawn * 0.5)) * 0.22 + (mirroredAt(at + drawn) + mirroredAt(at - drawn)) * 0.13;`,
  adds: `
  glitter *= 1.0 - 0.8 * dull; seen = mix(seen, P.fogTint * 0.8, dull) * (1.0 - 0.3 * falls.y);
  depths = mix(depths * (1.0 - 0.35 * falls.y), P.fogTint * 0.4 * deepness(v) * (1.0 - share), 0.6 * falls.z);
  depths += (P.ambient + P.fillColor + P.sunColor * 0.6) * 0.55 * hit.z + P.fogTint * 0.1 * falls.z * smoothstep(0.15, 0.95, textureSample(bumpT, bumpS, v.vPlace.xy / 130.0).x);`
};
