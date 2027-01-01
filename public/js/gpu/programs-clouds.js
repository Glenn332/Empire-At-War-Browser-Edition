// The materials of the clouds over a battle on land for WebGPU: the same as in game/cloudmaterials.js, found by their names,
// and explained there. Loaded only by a battle that has clouds (game/groundclouds.js).
import { FARTHEST, MEAN_HEAP } from '../game/cloudmaterials.js';
import { FAR_OFF, MAP_WIDE } from '../game/cloudshapes.js';
import { families, simple } from './programs.js';

const named = name => material => material.isShaderMaterial && material.name === name;
const vectors = names => names.map(name => [name, 'v4']);
const COLORS = [
  ['bright', 'c3'],
  ['dim', 'c3'],
  ['glare', 'c3']
];
const SCREEN = `
struct VIn { @location(0) position: vec3f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vAt: vec2f }
fn onScreen(position: vec3f) -> VOut { var o: VOut; o.vAt = position.xy; o.pos = glDepth(vec4f(position.xy, 0.0, 1.0)); return o; }
`;

const cloudMarch = simple({
  name: 'cloudMarch',
  match: named('cloudMarch'),
  vertex: () => [['position', 3, 0]],
  textures: ['block', 'map'],
  params: vectors(['eye', 'right', 'up', 'ahead', 'layer', 'drift', 'sun', 'own']),
  code: () => `${SCREEN}
@vertex fn vs(i: VIn) -> VOut { return onScreen(i.position); }
fn heapsAt(place: vec3f) -> vec2f {
  let inside = fract(place); let slice = inside.z * 64.0; let whole = floor(slice);
  let both = textureSampleLevel(blockT, blockS, (vec2f(glMod(whole, 8.0), floor(whole / 8.0)) * 66.0 + 1.0 + inside.xy * 64.0) / 528.0, 0.0);
  return mix(both.rg, both.ba, slice - whole);
}
fn mapAt(at: vec2f) -> vec4f { return textureSampleLevel(mapT, mapS, at, 0.0); }
fn coverOf(red: f32) -> f32 { return clamp((red - 0.03) * 1.12, 0.0, 1.0); }
var<private> high: f32; var<private> free: f32; var<private> broad: f32;
fn cloudAt(place: vec3f, fine: f32) -> f32 {
  let moved = place + D.drift.xyz; let layer = D.layer; let own = D.own;
  let at = moved.xy + 22.0 * sin(place.z / vec2f(150.0, 190.0) + moved.yx / vec2f(390.0, 430.0)); var heaps = vec2f(-1.0); var torn = vec2f(-1.0);
  let here = mapAt(at / ${MAP_WIDE}.0);
  var much = coverOf(here.r); var above = place.z - own.x - here.g * own.y; var tall = own.z + here.b * own.w; var rough = 1.0; var thick = 0.0;
  high = (place.z - layer.x) / (layer.y - layer.x); free = 0.0; broad = 0.5;
  if (D.right.w < 0.5) {
    let most = clamp(tall * 0.65 - 60.0, 0.0, 540.0); let reach = most * (0.3 + 0.7 * smoothstep(0.0, 0.45, above / tall)); let beside = here.a * ${FAR_OFF}.0;
    if (much <= 0.0 && beside > 0.7 * reach) { free = max(beside - 0.7 * most - 110.0, 0.0); return -1.0; }
    if (above < -60.0 - 0.08 * own.y || above > 1.7 * tall + 0.08 * own.y) { return -1.0; }
    rough = clamp(720.0 / tall, 0.4, 1.3);
    if (reach > 40.0) {
      heaps = heapsAt(moved / D.eye.w); var push = heaps - 0.6;
      push.y = mix(push.x * cos(place.z / 260.0), push.y, 0.4);
      if (much <= 0.0 && here.a * ${(FAR_OFF * 0.92).toFixed(1)} > (length(push) + 0.14) * reach) { return -1.0; }
      if (fine > 0.0) { torn = heapsAt(moved.yzx / D.sun.w); }
      push += 0.2 * min(fine, 1.0) * (torn - 0.5);
      let home = mapAt((at + push * reach) / ${MAP_WIDE}.0);
      much = coverOf(home.r); above += (here.g - home.g) * own.y; tall = own.z + home.b * own.w;
    }
    above -= 0.35 * min(tall, 900.0) * (1.0 - smoothstep(0.1, 0.9, much));
    high = above / tall; if (much <= 0.0 || above < -60.0 || high > 1.7) { return -1.0; }
    thick = 1.25 * pow(much, 0.65) - high - 0.1 - 0.3 * (1.0 - smoothstep(0.0, 0.25, much)) - 0.16 * (1.0 - smoothstep(0.0, 0.3, high));
    if (thick < -0.45) { return thick; }
    thick = min(thick, above / 85.0);
  } else {
    let full = clamp((here.a - layer.z) * layer.w, 0.0, 1.0);
    if (D.right.w < 1.5) {
      let wide = mapAt((place.yx + D.drift.yx) / ${MAP_WIDE * 2.7} + 0.31).a;
      high = (place.z - layer.x - D.drift.w * wide) / (layer.y - layer.x - D.drift.w); broad = 0.6 * wide + 0.4 * here.a;
      thick = min((high - 0.55 * (1.0 - full)) * 2.2 - 0.1, (wide + 0.25 * (here.a - 0.5) - 0.37) * 5.0);
      var scrap = -1.0; if (much > 0.0) { scrap = min(1.25 * pow(much, 0.65) - above / tall - 0.35, above / 60.0); }
      if (scrap > thick) { thick = scrap; high = 0.35; }
      if (thick < -0.6) { return thick; }
    } else {
      let wall = smoothstep(0.8, 1.12, max(abs(place.x) / own.x, abs(place.y) / own.y));
      thick = full * 0.17 + wall * (0.5 + 0.45 * full) - high - 0.03;
      if (thick < -0.45) { return thick; }
    }
  }
  if (heaps.x < 0.0) { heaps = heapsAt(moved / D.eye.w); }
  thick += (heaps.x - 0.62) * 0.62 * rough;
  if (thick > -0.2) {
    if (fine > 0.0 && torn.x < 0.0) { torn = heapsAt(moved.yzx / D.sun.w); }
    var finer: f32 = ${MEAN_HEAP}; if (fine > 0.0) { finer = mix(finer, torn.y, min(fine, 1.0)); }
    thick += (finer - 0.6) * 0.26 * rough;
  }
  if (thick > -0.1 && D.right.w < 0.5) {
    var finest: f32 = ${MEAN_HEAP}; if (fine > 1.0) { finest = mix(finest, heapsAt(moved.zxy / (D.sun.w * 0.37)).y, fine - 1.0); }
    thick += (finest - 0.6) * 0.2 * max(rough, 0.7);
  }
  return thick;
}
fn lightAt(place: vec3f, thick: f32, away: f32) -> f32 {
  let height = clamp(high, 0.0, 1.0);
  if (D.right.w > 0.5 && D.right.w < 1.5) { return clamp(0.12 + 1.05 * height + 0.4 * (0.3 - thick) + 2.0 * (0.52 - broad), 0.0, 1.0); }
  let before = (max(cloudAt(place + D.sun.xyz * 55.0, 1.0), 0.0) * 55.0 + max(cloudAt(place + D.sun.xyz * 160.0, 0.0), 0.0) * 130.0) * D.ahead.w;
  if (D.right.w < 0.5) { return 0.72 * mix(exp(-1.6 * thick), exp(-before * 1.5), smoothstep(80.0, 500.0, away)) + 0.28 * smoothstep(-0.1, 0.8, height); }
  let foot = (1.0 - smoothstep(0.03, 0.24 + 0.22 * smoothstep(3500.0, 8000.0, away), height)) * smoothstep(1500.0, 4500.0, away);
  return clamp(0.6 * exp(-before * 0.9) + 0.55 * smoothstep(0.0, 0.6, height) - 0.2 * smoothstep(0.1, 0.6, thick) + 0.6 * foot, 0.0, 1.0);
}
fn farness(away: f32) -> f32 { return log2(max(away, 16.0) / 16.0) / 10.5; }
fn odd(place: vec2f) -> f32 { return fract(place.x * 0.5 + place.y * place.y * 0.75); }
fn nextTo(away: f32, apart: f32, begin: f32) -> f32 { return (floor((away + D.up.w) / apart - begin + 0.002) + 1.0 + begin) * apart - D.up.w; }
fn apartAt(away: f32, left: f32) -> f32 {
  if (away < 130.0) { return 10.0; }
  if (away < 400.0) { return 20.0; }
  if (away > 4500.0 || left < 0.25) { return 80.0; }
  return select(40.0, 20.0, away < 2600.0 && left > 0.6);
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let ray = D.ahead.xyz + D.right.xyz * v.vAt.x + D.up.xyz * v.vAt.y; let eye = D.eye.xyz; let isHeap = D.right.w < 0.5;
  let rayLength = length(ray); let level = max(length(ray.xy), 0.05); let rise = select(ray.z, 1e-5, abs(ray.z) < 1e-5);
  let low = (D.layer.x - eye.z) / rise; let top = (D.layer.y - eye.z) / rise;
  let start = max(min(low, top), 8.0); let end = min(max(low, top), ${FARTHEST}.0 / rayLength);
  if (end <= start) { return vec4f(0.5, 0.0, 1.0, 1.0); }
  let begin = odd(floor(v.pos.xy * 0.5)) * 0.25 + odd(floor(v.pos.xy)) + 0.03; let pace = 1.0 + 2.0 * fract(D.right.w); let near = pace * (0.8 + 0.4 * begin); let edge = select(0.35, 0.24, isHeap);
  var away = nextTo(start, pace * min(apartAt(start / pace, 0.5), 40.0), begin); var last = 0.0; var until = -1.0; var lit = 0.0;
  var left = 1.0; var light = 0.0; var all = 0.0; var first = 0.0; var second = 0.0;
  for (var i = 0; i < 400; i++) {
    if (left < 0.05 || away > end) { break; }
    let place = eye + ray * away;
    let thick = cloudAt(place, 2.0 - smoothstep(4000.0, 9000.0, away) - smoothstep(1000.0, 3000.0, away));
    let apart = pace * apartAt(away / near, left); var wide = 80.0 * pace;
    if (away < 400.0 * near) { wide = 2.0 * apart; } else if (away > 4500.0 * near) { wide = 160.0 * pace; }
    if (thick > 0.0 && last > apart * 1.6) {
      until = away; away = nextTo(away - min(last, wide), apart, begin); last = 0.0;
      continue;
    }
    var go = nextTo(max(away, away + free * 0.9 / level - wide), wide, begin) - away;
    if (thick > -0.12 || away < until) { go = nextTo(away, apart, begin) - away; }
    last = go;
    if (thick > 0.0) {
      let share = left * (1.0 - exp(-smoothstep(0.0, edge, thick) * D.ahead.w * go * rayLength));
      if (share > 0.03 || all == 0.0) { lit = lightAt(place, thick, away); }
      light += share * lit;
      all += share; first += share * away; second += share * away * away; left -= share;
    }
    away += go;
  }
  if (all < 0.002) { return vec4f(0.5, 0.0, farness(start), farness(start + 200.0)); }
  let middle = first / all; let deep = 1.6 * sqrt(max(second / all - middle * middle, 0.0));
  return vec4f(light / all, min(1.0, all * 1.0527), farness(middle - deep), farness(middle + deep));
}`
});

const cloudEven = simple({
  name: 'cloudEven',
  match: named('cloudEven'),
  vertex: () => [['position', 3, 0]],
  textures: ['low'],
  code: () => `${SCREEN}
@vertex fn vs(i: VIn) -> VOut { return onScreen(i.position); }
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let at = vec2i(v.pos.xy); let last = vec2i(textureDimensions(lowT)) - 1; var sum = vec4f(0.0);
  for (var i = 0; i < 16; i++) {
    let one = textureLoad(lowT, clamp(at + vec2i(i % 4, i / 4) - 1, vec2i(0), last), 0);
    sum += vec4f(one.r, 1.0, one.b, one.a) * (one.g + 1e-5);
  }
  return vec4f(sum.r, sum.g * sum.g / 16.0, sum.b, sum.a) / sum.g;
}`
});

const cloudLay = simple({
  name: 'cloudLay',
  match: named('cloudLay'),
  vertex: () => [['position', 3, 0]],
  textures: ['low'],
  soft: true,
  params: [...vectors(['right', 'up', 'ahead', 'mode', 'flash']), ...COLORS],
  code: () => `
// how far ahead the solid thing at a dot of the depth picture is. That picture is half the size of the screen
fn solidAt(spot: vec2i) -> f32 {
  let depth = textureLoad(sceneD, clamp(spot, vec2i(0), vec2i(textureDimensions(sceneD)) - 1), 0).r;
  return select(1e6, P.proj[3][2] / (depth * 2.0 - 1.0 + P.proj[2][2]), depth > 0.0 && depth < 1.0);
}
struct VIn { @location(0) position: vec3f, @builtin(instance_index) layer: u32 }
struct VOut { @builtin(position) pos: vec4f, @location(0) vAt: vec2f, @location(1) vLayer: f32 }
struct FOut { @location(0) color: vec4f, @builtin(frag_depth) depth: f32 }
@vertex fn vs(i: VIn) -> VOut { var o: VOut; o.vAt = i.position.xy; o.vLayer = (f32(i.layer) + 0.5) * D.mode.y; o.pos = glDepth(vec4f(i.position.xy, 0.0, 1.0)); return o; }
@fragment fn fs(v: VOut) -> FOut {
  let cloud = textureSampleLevel(lowT, lowS, v.vAt * 0.5 + 0.5 - 0.5 / vec2f(textureDimensions(lowT)), 0.0);
  if (cloud.g < 0.006) { discard; }
  let ray = D.ahead.xyz + D.right.xyz * v.vAt.x + D.up.xyz * v.vAt.y; let rayLength = length(ray);
  let start = exp2(cloud.b * 10.5) * 16.0; let end = max(exp2(cloud.a * 10.5) * 16.0, start + 60.0); let middle = 0.5 * (start + end); let here = mix(start, end, v.vLayer);
  var shown = 1.0 - pow(1.0 - min(cloud.g, 0.995), D.mode.y);
  // (a hull or a hill inside it hides what lies behind. Trees are drawn after that is known: they are told by the depth here)
  var near = here;
  if (D.mode.z > 0.5) {
    // (at the edge of a hull it is not known which of the two a dot of the screen shows, the hull or what is behind it. The
    // first layer is the cloud before the hull, the second the rest of it: that lies behind, so the hull hides it by its depth)
    shown = min(cloud.g, 0.995); let isRest = v.vLayer > 0.5;
    if (P.soft > 0.5) {
      let spot = v.pos.xy * 0.5; let solid = solidAt(vec2i(spot)); let before = shown * smoothstep(start, end, solid); near = min(middle, solid * 0.998);
      if (isRest) {
        let corner = vec2i(floor(spot - 0.5));
        let behind = max(max(solidAt(corner), solidAt(corner + vec2i(1, 0))), max(solidAt(corner + vec2i(0, 1)), solidAt(corner + 1)));
        shown = (shown * smoothstep(start, end, behind) - before) / (1.0 - before); near = min(max(end, solid * 1.1), behind * 0.998);
      } else { shown = before; }
    } else if (isRest) { discard; } else { near = middle; }
    if (shown < 0.004) { discard; }
  }
  let clear = select(1.0, clamp((P.fogRange.y - middle * rayLength * D.mode.w) / max(1.0, P.fogRange.y - P.fogRange.x), 0.0, 1.0), P.fogRange.y > 0.0);
  var color = mix(D.dim, D.bright, cloud.r) + D.glare * pow(clamp(dot(ray / rayLength, P.sunDir), 1e-4, 1.0), 10.0) * (1.0 - 0.75 * cloud.g) * cloud.r;
  let off = (P.cameraPosition + ray * middle).xy - D.flash.xy;
  color += D.flash.w * exp(-dot(off, off) / (D.flash.z * D.flash.z)) * (0.4 + 0.6 * (1.0 - cloud.r));
  shown *= smoothstep(0.0, 0.25, clear);
  var o: FOut; o.color = vec4f(mix(P.fogTint, inLayers(color, P.cameraPosition + ray * middle), clear) * shown, shown);
  o.depth = clamp((P.proj[3][2] / near - P.proj[2][2]) * 0.5 + 0.5, 0.0, 1.0);
  return o;
}`
});

const cloudHigh = simple({
  name: 'cloudHigh',
  match: named('cloudHigh'),
  vertex: () => [['position', 3, 0]],
  textures: ['high'],
  params: [...vectors(['right', 'up', 'ahead', 'kinds', 'place']), ...COLORS, ['deck', 'f']],
  code: () => `${SCREEN}
@vertex fn vs(i: VIn) -> VOut { var o = onScreen(i.position); o.pos.z = 1.0; return o; }
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let ray = normalize(D.ahead.xyz + D.right.xyz * v.vAt.x + D.up.xyz * v.vAt.y); let eye = P.cameraPosition;
  let at = (eye.xy + ray.xy * ((D.place.x - eye.z) / max(ray.z, 0.0001)) + D.place.zw) / D.place.y;
  let large = textureSample(highT, highS, at); let small = textureSample(highT, highS, at.yx * 2.7 + 0.37);
  if (ray.z < 0.015) { discard; }
  let torn = smoothstep(0.35, 0.95, large.b * 0.75 + small.b * 0.35);
  let streaks = large.r * D.kinds.x * (0.6 + 0.6 * small.b); let ripples = large.g * D.kinds.y * smoothstep(0.35, 0.75, small.a) * (0.35 + 0.65 * torn);
  var shown = clamp(streaks + ripples + torn * D.kinds.z, 0.0, 1.0) * smoothstep(1.0 - D.kinds.w, 1.45 - D.kinds.w, large.a);
  shown = max(shown, D.deck * (0.72 + 0.28 * smoothstep(0.2, 0.7, large.b)));
  let light = mix(1.0 - 0.25 * shown, 1.0 - smoothstep(0.3, 0.7, large.a * 0.55 + large.b * 0.35 + small.b * 0.1), D.deck);
  let color = mix(D.dim, D.bright, light) + D.glare * pow(clamp(dot(ray, P.sunDir), 1e-4, 1.0), 8.0) * (1.0 - 0.6 * shown);
  shown *= smoothstep(0.015, 0.14, ray.z);
  return vec4f(mix(P.fogTint, color, smoothstep(0.03, 0.3, ray.z)) * shown, shown);
}`
});

families.push(cloudMarch, cloudEven, cloudLay, cloudHigh);
