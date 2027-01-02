// Haze in layers by height, the <Layer> rows of an <Air>: flat ones over the roofs of a city and in its streets, say, or one
// that lies on the ground. What is seen through them is worked out from how much of each the way from the eye goes through,
// so none ends at a line, also seen from within. They are in the shaders of all that <Depths> changes (grounddepths.js),
// of the water, the sky and the clouds; without a row nothing changes.
//
//   <Air Haze="0" Streaks="0">
//     <Layer Height="120" Spread="95" Hides_At="1400" Color="0.43 0.48 0.52" Sun="0.5" />
//     <Layer Kind="Ground" Spread="380" Hides_At="5200" Most="0.72" Color="0.6 0.66 0.7" />
//   </Air>

import { colorOf, number, numberIn } from './effectrows.js';

const MOST = 6; // layers
const PARTS = 3; // groups of four numbers for each
const FIRST = 2; // and those before the first layer
export const HAZE_LAYER_ROWS = FIRST + MOST * PARTS;
const BRIGHTEST = 4; // times white
const SUNNY = 0.25; // of the sun's light, what a layer of Sun="1" takes on toward it
const PATCHY = 0.9; // less than 1, or there would be holes in it

// The layers of an <Air>: { isGround, height (null: the lowest ground), spread, thick (at its thickest, a unit), most, color,
// sun, patches, drift ([x, y], units a second) }. None without a row that says enough.
export function readHazeLayers(node, warn = text => console.warn(text)) {
  const layers = [];
  for (const row of node?.all('Layer') || []) {
    const { attrs } = row,
      isGround = /^\s*ground\s*$/i.test(attrs.Kind || ''),
      height = parseFloat(attrs.Height),
      spread = number(row, 'Spread', 0),
      hidesAt = number(row, 'Hides_At', 0),
      color = colorOf(attrs.Color, BRIGHTEST),
      way = (numberIn(attrs.Drift_To, 0, -360, 360) * Math.PI) / 180,
      pace = numberIn(attrs.Drift, 0, 0, 500);
    if (!spread || !hidesAt || !color) warn('Layer: it needs a Spread and a Hides_At above 0 and a Color of three numbers');
    else if (!isGround && !Number.isFinite(height)) warn('Layer: it needs a Height, or Kind="Ground"');
    else if (layers.length === MOST) warn(`Layer: there can be ${MOST} at most`);
    else
      layers.push({
        isGround,
        height: Number.isFinite(height) ? height : null,
        spread: Math.max(1, spread),
        thick: 1 / Math.max(1, hidesAt),
        most: numberIn(attrs.Most, 1, 0, 1),
        color,
        sun: numberIn(attrs.Sun, 0, 0, 1),
        patches: numberIn(attrs.Patches, 0, 0, 1) * PATCHY,
        drift: [Math.cos(way) * pace, Math.sin(way) * pace]
      });
  }
  return layers;
}

// What the shaders get, in groups of four. The first: the way to the sun over the land, the end of the layers, 0 without any.
// The second: what the sun adds. Then for each layer its height, its spread (below 0: it lies on the ground), how thick it is
// and the most it hides; its colour and how much of the sun's it takes on; its patches and how far they have drifted.
// lighting: model.js; sun: { dir, color } or nothing; lowest: the lowest ground
export function setHazeLayers(lighting, layers, { sun = null, lowest = 0 } = {}) {
  const numbers = lighting.hazeLayers.value.fill(0);
  if (!layers?.length) return;
  // (from now on for good: what was sent stays in each shader until something else is)
  lighting.hazeLayers.needsUpdate = true;
  const [x, y] = sun?.dir || [0, 0],
    far = Math.hypot(x, y) || 1;
  numbers.set([x / far, y / far, FIRST + layers.length * PARTS, 0, ...(sun?.color || [0, 0, 0]).map(value => Math.min(1, value) * SUNNY)]);
  layers.forEach(({ isGround, height, spread, thick, most, color, sun: sunny, patches }, i) => {
    // (every second one has its patches where the one before it is thin)
    numbers.set(
      [height ?? lowest, isGround ? -spread : spread, thick, most, ...color, sunny, i % 2 ? -patches : patches],
      (FIRST + i * PARTS) * 4
    );
  });
}

// Their patches at a time of the battle, the same for all players.
export function driftHazeLayers(lighting, layers, time) {
  layers.forEach(({ drift }, i) => {
    lighting.hazeLayers.value[(FIRST + i * PARTS + 2) * 4 + 1] = drift[0] * time;
    lighting.hazeLayers.value[(FIRST + i * PARTS + 2) * 4 + 2] = drift[1] * time;
  });
}

// layersTo: what hides a place from the eye, its colour and its share. inLayers: a colour there as it is seen through them.
// layersClear: how much is left of something that only adds its light. A flat layer thins out up and down as
// (1 + up²)^-1.5, one on the ground as e^-up, and is as thick all the way down: the sums of both are known.
// The second is its twin for WebGPU.
export const HAZE_LAYERS_GLSL = `
uniform vec4 hazeLayers[${HAZE_LAYER_ROWS}];
vec4 layersTo(vec3 place) {
  vec3 way = place - cameraPosition;
  float up = abs(way.z) < 1.0 ? 1.0 : way.z, far = length(way) / up, all = 0.0, hides = 0.0;
  float sunny = clamp(dot(way.xy, hazeLayers[0].xy) / max(length(way.xy), 0.0001), 0.0, 1.0);
  vec3 tint = vec3(0.0), sun = hazeLayers[1].rgb * sunny * sunny * sunny;
  for (int i = ${FIRST}; i < int(hazeLayers[0].z); i += ${PARTS}) {
    vec4 lies = hazeLayers[i], own = hazeLayers[i + 1], torn = hazeLayers[i + 2];
    float spread = abs(lies.y), a = (cameraPosition.z - lies.x) / spread, b = a + up / spread;
    float much = lies.y > 0.0 ? b * inversesqrt(1.0 + b * b) - a * inversesqrt(1.0 + a * a) : (b < 0.0 ? b : 1.0 - exp(-b)) - (a < 0.0 ? a : 1.0 - exp(-a));
    much = max(0.0, much * lies.z * spread * far);
    if (torn.x != 0.0) {
      vec2 at = place.xy - torn.yz;
      much *= 1.0 + torn.x * sin(at.x / 900.0 + 1.3 * sin(at.y / 1300.0)) * sin(at.y / 760.0 + 1.1 * sin(at.x / 1050.0));
    }
    tint += much * (own.rgb + sun * own.a); all += much; hides += much * lies.w;
  }
  return all > 0.0 ? vec4(tint / all, (1.0 - exp(-all)) * hides / all) : vec4(0.0);
}
vec3 inLayers(vec3 color, vec3 place) {
  if (hazeLayers[0].z < 0.5) return color;
  vec4 hides = layersTo(place);
  return mix(color, hides.rgb, hides.a);
}
float layersClear(vec3 place) { return hazeLayers[0].z < 0.5 ? 1.0 : 1.0 - layersTo(place).a; }`;
export const HAZE_LAYERS_WGSL = `
fn layersTo(place: vec3f) -> vec4f {
  let way = place - P.cameraPosition;
  let up = select(way.z, 1.0, abs(way.z) < 1.0); let far = length(way) / up; var all = 0.0; var hides = 0.0;
  let sunny = clamp(dot(way.xy, P.hazeLayers[0].xy) / max(length(way.xy), 0.0001), 0.0, 1.0);
  var tint = vec3f(0.0); let sun = P.hazeLayers[1].rgb * sunny * sunny * sunny;
  for (var i = ${FIRST}; i < i32(P.hazeLayers[0].z); i += ${PARTS}) {
    let lies = P.hazeLayers[i]; let own = P.hazeLayers[i + 1]; let torn = P.hazeLayers[i + 2];
    let spread = abs(lies.y); let a = (P.cameraPosition.z - lies.x) / spread; let b = a + up / spread;
    var much = 0.0;
    if (lies.y > 0.0) { much = b * inverseSqrt(1.0 + b * b) - a * inverseSqrt(1.0 + a * a); }
    else { much = select(1.0 - exp(-max(b, 0.0)), b, b < 0.0) - select(1.0 - exp(-max(a, 0.0)), a, a < 0.0); }
    much = max(0.0, much * lies.z * spread * far);
    if (torn.x != 0.0) {
      let at = place.xy - torn.yz;
      much *= 1.0 + torn.x * sin(at.x / 900.0 + 1.3 * sin(at.y / 1300.0)) * sin(at.y / 760.0 + 1.1 * sin(at.x / 1050.0));
    }
    tint += much * (own.rgb + sun * own.a); all += much; hides += much * lies.w;
  }
  if (all <= 0.0) { return vec4f(0.0); }
  return vec4f(tint / all, (1.0 - exp(-all)) * hides / all);
}
fn inLayers(color: vec3f, place: vec3f) -> vec3f {
  if (P.hazeLayers[0].z < 0.5) { return color; }
  let hides = layersTo(place);
  return mix(color, hides.rgb, hides.a);
}
fn layersClear(place: vec3f) -> f32 {
  if (P.hazeLayers[0].z < 0.5) { return 1.0; }
  return 1.0 - layersTo(place).a;
}`;
