// The materials of the clouds over a battle on land (groundclouds.js). gpu/programs-clouds.js has the same programs for
// WebGPU, found by the name of the material: change both together.
//
// cloudMarch   goes the way out from the eye in steps through the air the clouds are in, for each dot of a picture smaller
//              than the screen: how light the cloud is, how much of the view it takes, and how far off it begins and ends
// cloudEven    takes four by four of those dots together: their steps begin at sixteen places, so that no steps are seen
// cloudLay     lays that picture over the view, before all that glows. Where it is known how far off a hull or a hill is
//              it hides none, some or all of it (WebGPU, `mode.z`: one layer before it, one for what is behind its edge);
//              else it comes in a few layers with a depth each
// cloudHigh    the thin clouds far above: one flat sheet, where there is sky
import * as THREE from 'three';
import { lighting } from '../model.js';
import { FAR_OFF, MAP_WIDE } from './cloudshapes.js';
import { HAZE_LAYERS_GLSL } from './hazelayers.js';

export const FARTHEST = 15000; // units from the eye that clouds are drawn to
export const PLANES = 2880; // units after which the planes that the steps end on are the same again
export const MEAN_HEAP = '0.494'; // stands for the finer heaps where they are too small to be seen, as text for the shaders

const QUAD_VERTEX = `
  varying vec2 vAt;
  void main() { vAt = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

// ---- the way through the clouds ----

// eye: its place, and how wide the heaps are; right, up, ahead: the view, and the kind (0 heaps, 1 a ceiling, 2 banks, and a
// quarter more where the steps are half as long again), how far the eye has come through the clouds, and how much of the view
// a unit of cloud takes; layer: from which height to which, and the range of a field; drift: how far the map has moved, and
// how much higher the highest foot of a ceiling is; sun: the way to it, and how wide the finer heaps are; own: the lowest foot,
// how much higher the highest, how tall the flattest is and how much taller the tallest (banks: how far the battle reaches
// from its middle)
const MARCH = `
  uniform sampler2D block, map; uniform vec4 eye, right, up, ahead, layer, drift, sun, own;
  varying vec2 vAt;
  // the large and the fine heaps at a place of the block: its slice and the next one, mixed
  vec2 heapsAt(vec3 place) {
    place = fract(place); float slice = place.z * 64.0, whole = floor(slice);
    vec4 both = texture2D(block, (vec2(mod(whole, 8.0), floor(whole / 8.0)) * 66.0 + 1.0 + place.xy * 64.0) / 528.0);
    return mix(both.rg, both.ba, slice - whole);
  }
  float coverOf(float red) { return clamp((red - 0.03) * 1.12, 0.0, 1.0); }
  // left by cloudAt: how high in its cloud the place is (0 to 1), how far off the nearest cloud is at least, and how thick a
  // ceiling is hereabouts
  float high, free, broad;
  // how much cloud there is at a place, none at 0 or less. fine: how much of the finer heaps is looked at, 0 to 2. Their mean
  // stands for the rest, or its outline would move as one comes nearer
  float cloudAt(vec3 place, float fine) {
    vec3 moved = place + drift.xyz;
    // (its sides swell and draw in with the height, or a tall one would stand like a wall)
    vec2 at = moved.xy + 22.0 * sin(place.z / vec2(150.0, 190.0) + moved.yx / vec2(390.0, 430.0)), heaps = vec2(-1.0), torn = vec2(-1.0);
    vec4 here = texture2D(map, at / ${MAP_WIDE}.0);
    float much = coverOf(here.r), above = place.z - own.x - here.g * own.y, tall = own.z + here.b * own.w, rough = 1.0, thick;
    high = (place.z - layer.x) / (layer.y - layer.x); free = 0.0; broad = 0.5;
    if (right.w < 0.5) {
      // (its heaps push its sides this far out: there is cloud beside its place on the map too, or they would end at a wall.
      // Less at the foot, or it would stand there like a box)
      float most = clamp(tall * 0.65 - 60.0, 0.0, 540.0), reach = most * (0.3 + 0.7 * smoothstep(0.0, 0.45, above / tall)), beside = here.a * ${FAR_OFF}.0;
      if (much <= 0.0 && beside > 0.7 * reach) { free = max(beside - 0.7 * most - 110.0, 0.0); return -1.0; }
      // (far under and far over what is here nothing need be looked for: the heaps of a neighbour hang a little lower or higher)
      if (above < -60.0 - 0.08 * own.y || above > 1.7 * tall + 0.08 * own.y) return -1.0;
      rough = clamp(720.0 / tall, 0.4, 1.3);
      // (all but the flattest are made of round heaps from foot to top, and draw in a little at the foot)
      // (their sides are torn on the way up, or they would hang in straight folds)
      if (reach > 40.0) {
        heaps = heapsAt(moved / eye.w); vec2 push = heaps - 0.6;
        push.y = mix(push.x * cos(place.z / 260.0), push.y, 0.4);
        // (this heap does not come from as far as the nearest cloud)
        if (much <= 0.0 && here.a * ${(FAR_OFF * 0.92).toFixed(1)} > (length(push) + 0.14) * reach) return -1.0;
        if (fine > 0.0) torn = heapsAt(moved.yzx / sun.w);
        push += 0.2 * min(fine, 1.0) * (torn - 0.5);
        // (a heap hangs as high as the cloud it belongs to: by the heights of the place it reaches to, the heaps between two
        // clouds would be cut off in long straight sides)
        vec4 home = texture2D(map, (at + push * reach) / ${MAP_WIDE}.0);
        much = coverOf(home.r); above += (here.g - home.g) * own.y; tall = own.z + home.b * own.w;
      }
      // (the foot rises towards the edge: a side that goes straight down to a flat foot would stand like a wall on a square corner)
      above -= 0.35 * min(tall, 900.0) * (1.0 - smoothstep(0.1, 0.9, much));
      // (nothing of a cloud is this far under its foot or over its top)
      high = above / tall; if (much <= 0.0 || above < -60.0 || high > 1.7) return -1.0;
      thick = 1.25 * pow(much, 0.65) - high - 0.1 - 0.3 * (1.0 - smoothstep(0.0, 0.25, much)) - 0.16 * (1.0 - smoothstep(0.0, 0.3, high));
      if (thick < -0.45) return thick;
      thick = min(thick, above / 85.0);
    } else {
      float full = clamp((here.a - layer.z) * layer.w, 0.0, 1.0);
      if (right.w < 1.5) {
        // (the foot of a ceiling rises and falls, it has gaps, and torn scraps hang below it)
        float wide = texture2D(map, (place.yx + drift.yx) / ${MAP_WIDE * 2.7} + 0.31).a;
        high = (place.z - layer.x - drift.w * wide) / (layer.y - layer.x - drift.w); broad = 0.6 * wide + 0.4 * here.a;
        thick = min((high - 0.55 * (1.0 - full)) * 2.2 - 0.1, (wide + 0.25 * (here.a - 0.5) - 0.37) * 5.0);
        float scrap = much > 0.0 ? min(1.25 * pow(much, 0.65) - above / tall - 0.35, above / 60.0) : -1.0;
        if (scrap > thick) { thick = scrap; high = 0.35; }
        if (thick < -0.6) return thick;
      } else {
        // (banks grow into a wall all round the battle)
        float wall = smoothstep(0.8, 1.12, max(abs(place.x) / own.x, abs(place.y) / own.y));
        thick = full * 0.17 + wall * (0.5 + 0.45 * full) - high - 0.03;
        if (thick < -0.45) return thick;
      }
    }
    if (heaps.x < 0.0) heaps = heapsAt(moved / eye.w);
    thick += (heaps.x - 0.62) * 0.62 * rough;
    if (thick > -0.2) {
      if (fine > 0.0 && torn.x < 0.0) torn = heapsAt(moved.yzx / sun.w);
      float finer = fine > 0.0 ? mix(${MEAN_HEAP}, torn.y, min(fine, 1.0)) : ${MEAN_HEAP};
      thick += (finer - 0.6) * 0.26 * rough;
    }
    if (thick > -0.1 && right.w < 0.5) {
      float finest = fine > 1.0 ? mix(${MEAN_HEAP}, heapsAt(moved.zxy / (sun.w * 0.37)).y, fine - 1.0) : ${MEAN_HEAP};
      thick += (finest - 0.6) * 0.2 * max(rough, 0.7);
    }
    return thick;
  }
  // how light the cloud is at a place where it is this thick, so far ahead of the eye
  float lightAt(vec3 place, float thick, float away) {
    float height = clamp(high, 0.0, 1.0);
    // (a ceiling hides the sun: it is dark where it hangs low and lighter up in its hollows)
    if (right.w > 0.5 && right.w < 1.5) return clamp(0.12 + 1.05 * height + 0.4 * (0.3 - thick) + 2.0 * (0.52 - broad), 0.0, 1.0);
    // (how much cloud the sun goes through on its way here)
    float before = (max(cloudAt(place + sun.xyz * 55.0, 1.0), 0.0) * 55.0 + max(cloudAt(place + sun.xyz * 160.0, 0.0), 0.0) * 130.0) * ahead.w;
    // (near by, the edge of a shadow in it would show as a line: there it is dark by how thick it is instead)
    if (right.w < 0.5) return 0.72 * mix(exp(-1.6 * thick), exp(-before * 1.5), smoothstep(80.0, 500.0, away)) + 0.28 * smoothstep(-0.1, 0.8, height);
    // (far off, the foot of a wall is as light as the haze over the ground before it)
    float foot = (1.0 - smoothstep(0.03, 0.24 + 0.22 * smoothstep(3500.0, 8000.0, away), height)) * smoothstep(1500.0, 4500.0, away);
    return clamp(0.6 * exp(-before * 0.9) + 0.55 * smoothstep(0.0, 0.6, height) - 0.2 * smoothstep(0.1, 0.6, thick) + 0.6 * foot, 0.0, 1.0);
  }
  float farness(float away) { return log2(max(away, 16.0) / 16.0) / 10.5; }
  float odd(vec2 spot) { return fract(spot.x * 0.5 + spot.y * spot.y * 0.75); }
  // the next place to look at. All lie on planes across the view that stand still in the clouds while the eye goes through
  // them: counted from the eye they would go with it, and a cloud would swim as one comes nearer
  float nextTo(float away, float apart, float begin) { return (floor((away + up.w) / apart - begin + 0.002) + 1.0 + begin) * apart - up.w; }
  // how far apart they are at least: closest near by and in the outer part of a cloud
  float apartAt(float away, float left) {
    if (away < 130.0) return 10.0;
    if (away < 400.0) return 20.0;
    if (away > 4500.0 || left < 0.25) return 80.0;
    return away < 2600.0 && left > 0.6 ? 20.0 : 40.0;
  }
  void main() {
    // (all that is far is told by how far ahead it is, not along the ray)
    vec3 ray = ahead.xyz + right.xyz * vAt.x + up.xyz * vAt.y;
    float rayLength = length(ray), level = max(length(ray.xy), 0.05), rise = abs(ray.z) < 1e-5 ? 1e-5 : ray.z;
    float low = (layer.x - eye.z) / rise, top = (layer.y - eye.z) / rise;
    float from = max(min(low, top), 8.0), to = min(max(low, top), ${FARTHEST}.0 / rayLength);
    if (to <= from) { gl_FragColor = vec4(0.5, 0.0, 1.0, 1.0); return; }
    // (the planes lie at sixteen places, one for each of the dots that cloudEven takes together)
    float begin = odd(floor(gl_FragCoord.xy * 0.5)) * 0.25 + odd(floor(gl_FragCoord.xy)) + 0.03, pace = 1.0 + 2.0 * fract(right.w), near = pace * (0.8 + 0.4 * begin), edge = right.w < 0.5 ? 0.24 : 0.35;
    float away = nextTo(from, pace * min(apartAt(from / pace, 0.5), 40.0), begin), last = 0.0, until = -1.0, lit = 0.0;
    float left = 1.0, light = 0.0, all = 0.0, first = 0.0, second = 0.0;
    for (int i = 0; i < 400; i++) {
      if (left < 0.05 || away > to) break;
      vec3 place = eye.xyz + ray * away;
      float thick = cloudAt(place, 2.0 - smoothstep(4000.0, 9000.0, away) - smoothstep(1000.0, 3000.0, away));
      float apart = pace * apartAt(away / near, left), wide = away < 400.0 * near ? 2.0 * apart : away > 4500.0 * near ? 160.0 * pace : 80.0 * pace;
      // (a long step that ends in cloud is gone again in short ones, to find where the cloud begins)
      if (thick > 0.0 && last > apart * 1.6) {
        until = away; away = nextTo(away - min(last, wide), apart, begin); last = 0.0;
        continue;
      }
      float go = (thick > -0.12 || away < until ? nextTo(away, apart, begin) : nextTo(max(away, away + free * 0.9 / level - wide), wide, begin)) - away;
      last = go;
      if (thick > 0.0) {
        float share = left * (1.0 - exp(-smoothstep(0.0, edge, thick) * ahead.w * go * rayLength));
        // (what hardly shows has the light of what is before it)
        if (share > 0.03 || all == 0.0) lit = lightAt(place, thick, away);
        light += share * lit;
        all += share; first += share * away; second += share * away * away; left -= share;
      }
      away += go;
    }
    if (all < 0.002) { gl_FragColor = vec4(0.5, 0.0, farness(from), farness(from + 200.0)); return; }
    float middle = first / all, deep = 1.6 * sqrt(max(second / all - middle * middle, 0.0));
    gl_FragColor = vec4(light / all, min(1.0, all * 1.0527), farness(middle - deep), farness(middle + deep));
  }`;
const EVEN = `
  uniform sampler2D low;
  void main() {
    ivec2 at = ivec2(gl_FragCoord.xy), last = textureSize(low, 0) - 1; vec4 sum = vec4(0.0);
    // (a dot without cloud says nothing of how far off it is)
    for (int i = 0; i < 16; i++) {
      vec4 one = texelFetch(low, clamp(at + ivec2(i % 4, i / 4) - 1, ivec2(0), last), 0);
      sum += vec4(one.r, 1.0, one.ba) * (one.g + 1e-5);
    }
    gl_FragColor = vec4(sum.r, sum.g * sum.g / 16.0, sum.ba) / sum.g;
  }`;

// ---- over the view ----

// mode: how many layers, one over that, whether it is known how far off things are, and how much of the haze lies before it;
// flash: where lightning is in them, how wide and how strong
const LAY_VERTEX = `
  uniform vec4 mode;
  varying vec2 vAt; varying float vLayer;
  void main() { vAt = position.xy; vLayer = (float(gl_InstanceID) + 0.5) * mode.y; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const LAY = `
  uniform sampler2D low; uniform vec4 right, up, ahead, mode, sun, flash; uniform vec3 eye, bright, dim, glare, fogTint; uniform vec2 fogRange; uniform mat4 projectionMatrix;${HAZE_LAYERS_GLSL}
  varying vec2 vAt; varying float vLayer;
  void main() {
    // (the four by four dots of cloudEven lie half a dot further on)
    vec4 cloud = texture2D(low, vAt * 0.5 + 0.5 - 0.5 / vec2(textureSize(low, 0)));
    if (cloud.g < 0.006) discard;
    vec3 ray = ahead.xyz + right.xyz * vAt.x + up.xyz * vAt.y; float rayLength = length(ray);
    float from = exp2(cloud.b * 10.5) * 16.0, to = max(exp2(cloud.a * 10.5) * 16.0, from + 60.0), middle = 0.5 * (from + to);
    float noise = mode.y < 1.0 ? fract(52.9829189 * fract(dot(gl_FragCoord.xy + vLayer * 97.0, vec2(0.06711056, 0.00583715)))) - 0.5 : 0.0;
    // (at one depth for the whole screen, a layer would end at a hard line on a hill that stands in the cloud. Spread over the
    // way to the next one they fade out there, and each lies as deep as the cloud before it is thick, so that as much of the
    // cloud shows before the hill as where that depth is known: smoothstep there, its inverse here)
    float full = min(cloud.g, 0.995), before = (1.0 - pow(1.0 - full, clamp(vLayer + noise * mode.y, 0.0, 1.0))) / full;
    float here = mix(from, to, 0.5 - sin(asin(clamp(1.0 - 2.0 * before, -1.0, 1.0)) / 3.0));
    float shown = 1.0 - pow(1.0 - full, mode.y);
    float clear = fogRange.y > 0.0 ? clamp((fogRange.y - middle * rayLength * mode.w) / max(1.0, fogRange.y - fogRange.x), 0.0, 1.0) : 1.0;
    vec3 color = mix(dim, bright, cloud.r) + glare * pow(clamp(dot(ray / rayLength, sun.xyz), 0.0, 1.0), 10.0) * (1.0 - 0.75 * cloud.g) * cloud.r;
    vec2 off = (eye + ray * middle).xy - flash.xy;
    color += flash.w * exp(-dot(off, off) / (flash.z * flash.z)) * (0.4 + 0.6 * (1.0 - cloud.r));
    shown *= smoothstep(0.0, 0.25, clear);
    // (each layer is rounded to a step of the screen's colours, and a thin one would vanish at a hard edge: noise of one step spreads that)
    gl_FragColor = vec4(mix(fogTint, inLayers(color, cameraPosition + ray * middle), clear) * shown + noise / 255.0, shown);
    vec4 deep = projectionMatrix * vec4(0.0, 0.0, -here, 1.0); gl_FragDepth = clamp(deep.z / deep.w * 0.5 + 0.5, 0.0, 1.0);
  }`;

// ---- far above ----

// kinds: how much there is of streaks, ripples and veil, and in how much of the sky any; deck: how closed a veil lies over
// all of it; place: how high it is, how wide its picture lies, and how far it has moved
const HIGH_VERTEX = `
  varying vec2 vAt;
  void main() { vAt = position.xy; gl_Position = vec4(position.xy, 1.0, 1.0); }`;
const HIGH = `
  uniform sampler2D high; uniform vec4 right, up, ahead, sun, kinds, place; uniform vec3 eye, bright, dim, glare, fogTint; uniform float deck;
  varying vec2 vAt;
  void main() {
    vec3 ray = normalize(ahead.xyz + right.xyz * vAt.x + up.xyz * vAt.y);
    vec2 at = (eye.xy + ray.xy * ((place.x - eye.z) / max(ray.z, 0.0001)) + place.zw) / place.y;
    vec4 large = texture2D(high, at), small = texture2D(high, at.yx * 2.7 + 0.37);
    if (ray.z < 0.015) discard;
    float torn = smoothstep(0.35, 0.95, large.b * 0.75 + small.b * 0.35);
    float streaks = large.r * kinds.x * (0.6 + 0.6 * small.b), ripples = large.g * kinds.y * smoothstep(0.35, 0.75, small.a) * (0.35 + 0.65 * torn);
    float shown = clamp(streaks + ripples + torn * kinds.z, 0.0, 1.0) * smoothstep(1.0 - kinds.w, 1.45 - kinds.w, large.a);
    shown = max(shown, deck * (0.72 + 0.28 * smoothstep(0.2, 0.7, large.b)));
    // (thin, it is as light as the sun makes it; a closed one is dark where it is thick)
    float light = mix(1.0 - 0.25 * shown, 1.0 - smoothstep(0.3, 0.7, large.a * 0.55 + large.b * 0.35 + small.b * 0.1), deck);
    vec3 color = mix(dim, bright, light) + glare * pow(clamp(dot(ray, sun.xyz), 0.0, 1.0), 8.0) * (1.0 - 0.6 * shown);
    shown *= smoothstep(0.015, 0.14, ray.z);
    gl_FragColor = vec4(mix(fogTint, color, smoothstep(0.03, 0.3, ray.z)) * shown, shown);
  }`;

// ---- the materials ----

const vector = (x = 0, y = 0, z = 0, w = 0) => ({ value: new THREE.Vector4(x, y, z, w) });
const color = () => ({ value: new THREE.Color() });

// What all of them know of the view.
export const cloudEye = () => ({ right: vector(), up: vector(), ahead: vector(), sun: vector(0, 0, 1) });

const picture = (name, fragmentShader, uniforms) =>
  new THREE.ShaderMaterial({
    name,
    vertexShader: QUAD_VERTEX,
    fragmentShader,
    uniforms,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending
  });

export const marchMaterial = view =>
  picture('cloudMarch', MARCH, {
    ...view,
    block: { value: null },
    map: { value: null },
    eye: vector(),
    layer: vector(),
    drift: vector(),
    own: vector()
  });
export const evenMaterial = () => picture('cloudEven', EVEN, { low: { value: null } });

const over = (name, vertexShader, fragmentShader, uniforms) =>
  new THREE.ShaderMaterial({
    name,
    vertexShader,
    fragmentShader,
    uniforms: {
      ...uniforms,
      eye: { value: new THREE.Vector3() },
      bright: color(),
      dim: color(),
      glare: color(),
      fogTint: lighting.fogTint
    },
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor
  });

export const layMaterial = view =>
  over('cloudLay', LAY_VERTEX, LAY, {
    ...view,
    low: { value: null },
    mode: vector(1, 1),
    flash: vector(0, 0, 1300, 0),
    fogRange: lighting.fogRange,
    hazeLayers: lighting.hazeLayers
  });
export const highMaterial = view =>
  over('cloudHigh', HIGH_VERTEX, HIGH, { ...view, high: { value: null }, kinds: vector(), place: vector(), deck: { value: 0 } });
