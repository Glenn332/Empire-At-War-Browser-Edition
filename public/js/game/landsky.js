// The <Land_Sky> of a battle over land (<Ground_Look>). The sky of a map is a dome with a small picture of clouds laid many
// times round it, made for a camera that looks down; a pilot sees white patches with hard edges, and no sun. Here the clouds
// keep the colours, the amount and the drift of the map, but lie flat over the land, have fine shapes and are lit from the side
// of the sun, which stands where the light of the map comes from. groundlight.js puts it on the dome; the material is found by
// its name in gpu/programs-ground.js: change both together. The clouds one flies through are another thing (<Clouds>).
//
//   <Land_Sky Clouds="1" Glow="1" />
import * as THREE from 'three';
import { loadDDS, loadTexture } from '../dds.js';
import { decodeDXT } from '../ddsdecode.js';
import { lighting } from '../model.js';
import { number } from './effectrows.js';
import { clamp, easedBetween } from './groundshape.js';
import { HAZE_LAYERS_GLSL } from './hazelayers.js';

const MOST = 2;
export const SHAPES = { side: 512, cover: 0.5, isAlone: false }; // of the map of clouds that has their fine shapes (cloudshapes.js)
const PARTS = 32; // how finely the thickness of clouds is counted
const MOST_ADDED = 0.5;
const PALEST = 0.9; // no cloud is lighter: more would burn out
const VEIL = 0.35; // how much of the light of its thin clouds is on the dome of a map
const LONGEST = 1000; // after so far each layer of clouds is where it began

// { clouds, glow }, or null without the row
export const readLandSky = node =>
  node ? { clouds: Math.min(MOST, number(node, 'Clouds', 1)), glow: Math.min(MOST, number(node, 'Glow', 1)) } : null;

// ---- what the clouds of a map are like ----

const lightOf = (red, green, blue) => 0.3 * red + 0.59 * green + 0.11 * blue;

// dots: red, green, blue and alpha of each, from 0 to 255. Where its clouds begin and how much more is all cloud, whether its
// alpha says so or its light, their colour, how much of the sky they hide (share, from 0 to 1) and the light that is in the gaps
// between them as well (veil). Null for a picture of stars, and for one without clouds.
export function cloudsIn(dots) {
  const count = dots.length / 4,
    alphas = Float32Array.from({ length: count }, (_, i) => dots[i * 4 + 3] / 255),
    lights = Float32Array.from({ length: count }, (_, i) => lightOf(dots[i * 4], dots[i * 4 + 1], dots[i * 4 + 2]) / 255),
    meanOf = values => values.reduce((sum, value) => sum + value, 0) / count,
    alpha = meanOf(alphas),
    isCut = Math.sqrt(meanOf(alphas.map(value => (value - alpha) ** 2))) > 0.05,
    much = isCut ? alphas : lights,
    sorted = much.slice().sort(),
    at = share => sorted[Math.min(count - 1, Math.floor(count * share))],
    brightest = lights.reduce((most, value) => Math.max(most, value), 0);
  if (at(0.97) - at(0.04) < 0.02 || (meanOf(lights) < 0.08 && brightest > 0.5)) return null;
  const color = [0, 0, 0],
    veil = [0, 0, 0],
    from = at(0.04),
    more = at(0.97) - from;
  let thick = 0,
    thin = 0;
  for (let i = 0; i < count; i++) {
    if (much[i] <= at(0.2)) {
      thin++;
      for (let part = 0; part < 3; part++) veil[part] += (VEIL * alphas[i] * dots[i * 4 + part]) / 255;
    }
    if (much[i] < at(0.8)) continue;
    thick++;
    for (let part = 0; part < 3; part++) color[part] += dots[i * 4 + part] / 255;
  }
  return {
    from,
    more,
    isCut,
    color: color.map(value => value / thick),
    veil: veil.map(value => value / thin),
    share: meanOf(much.map(value => clamp((value - from) / more, 0, 1))),
    parts: Array.from({ length: PARTS }, (_, i) => clamp((at((i + 0.5) / PARTS) - from) / more, 0, 1))
  };
}

// What to add to the thickness of the clouds, so that they hide as much of the sky as those of the map do. parts: how thick
// those are, from the thinnest to the thickest place; shapes: the dots of the map of fine shapes.
export function moreClouds({ share, parts }, shapes) {
  const fine = Float32Array.from({ length: shapes.length / 4 }, (_, i) => shapes[i * 4 + 3] / 255).sort(),
    own = parts.map((_, i) => fine[Math.floor(((i + 0.5) / PARTS) * fine.length)]),
    hidden = added => {
      let sum = 0;
      for (const large of parts) for (const small of own) sum += easedBetween(0.42, 0.86, large * 0.55 + small * 0.5 + added);
      return sum / PARTS ** 2;
    };
  let [least, most] = [-MOST_ADDED, MOST_ADDED];
  for (let turn = 0; turn < 12; turn++) {
    const middle = (least + most) / 2;
    if (hidden(middle) < share) least = middle;
    else most = middle;
  }
  return (least + most) / 2;
}

async function dotsOf(name) {
  const file = name ? await loadDDS(name).catch(() => null) : null,
    sizes = (file?.mipmaps || []).filter(({ data }) => data?.length),
    size = sizes.find(({ width }) => width <= 256) || sizes[sizes.length - 1],
    kind = file?.compressed
      ? { [THREE.RGBA_S3TC_DXT1_Format]: 1, [THREE.RGBA_S3TC_DXT3_Format]: 3, [THREE.RGBA_S3TC_DXT5_Format]: 5 }[file.format]
      : 0;
  if (!size || kind === undefined) return null;
  return kind ? decodeDXT(size.data, size.width, size.height, kind) : size.data;
}

// ---- the material ----

const VERTEX = `
  varying vec2 vUv; varying vec3 vWay;
  void main() { vUv = uv; vWay = (modelMatrix * vec4(position, 1.0)).xyz - cameraPosition; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
// look: how much of the clouds is drawn, how strong the sun is, 1 where the alpha of the picture has the clouds, how far the
// clouds hide the sky at the most; amount: where they begin, one over how much more is all cloud; added: to how thick they are;
// veil: the light between them
const FRAGMENT = `
  uniform sampler2D map, clouds, shapes; uniform vec4 look; uniform vec2 amount, drift; uniform float added; uniform vec3 veil, bright, fogTint, sunDir, sunColor; uniform vec2 fogRange;${HAZE_LAYERS_GLSL}
  varying vec2 vUv; varying vec3 vWay;
  // how thick the clouds are at a place over the land: their heaps, and what is finer
  float heaps(vec2 at, vec2 dx, vec2 dy) {
    vec4 own = textureGrad(clouds, at * 0.16 + drift, dx * 0.16, dy * 0.16);
    float large = clamp((mix(dot(own.rgb, vec3(0.3, 0.59, 0.11)), own.a, look.z) - amount.x) * amount.y, 0.0, 1.0);
    return large * 0.55 + textureGrad(shapes, at * 0.21 + drift * 1.3 + vec2(0.3, 0.0), dx * 0.21, dy * 0.21).a * 0.5 + added;
  }
  float wisps(vec2 at, vec2 dx, vec2 dy) {
    return (textureGrad(shapes, at.yx * 0.83 + drift * 4.4, dx.yx * 0.83, dy.yx * 0.83).a - 0.5) * 0.3 + (textureGrad(shapes, at * 2.3 + drift * 11.9, dx * 2.3, dy * 2.3).a - 0.5) * 0.14;
  }
  void main() {
    vec3 way = normalize(vWay); float up = max(way.z, 0.0), hazy = 1.0 - smoothstep(-0.02, 0.2, way.z);
    vec2 at = way.xy / (up + 0.09), dx = dFdx(at), dy = dFdy(at);
    vec3 color = texture2D(map, vUv).rgb + veil, warm = sunColor / max(max(sunColor.r, max(sunColor.g, sunColor.b)), 0.01);
    float toSun = clamp(dot(way, sunDir), 0.0, 1.0), power = look.y * clamp(dot(color, vec3(0.3, 0.59, 0.11)) * 1.6, 0.06, 1.0), near = pow(toSun, 5.0);
    color += warm * power * (near * 0.1 + pow(toSun, 60.0) * 0.22 + smoothstep(0.99965, 0.99985, toSun) * 1.2);
    if (look.x > 0.0 && way.z > 0.0) {
      float heap = heaps(at, dx, dy), much = heap + wisps(at, dx, dy), before = heaps(at + sunDir.xy / max(length(sunDir.xy), 0.01) * 0.22, dx, dy), thick = smoothstep(0.6, 1.1, much);
      float lit = clamp(0.85 + (heap - before) * 2.2 + (much - heap) * 0.8 - thick * 0.5, 0.0, 1.0);
      vec3 cloud = bright * mix(vec3(0.66, 0.7, 0.77), vec3(1.0), lit) + warm * near * 0.14 * (1.0 - thick) * power;
      color = mix(color, cloud, clamp(smoothstep(0.42, 0.86, much) * smoothstep(0.02, 0.36, up) * 0.8 * look.x, 0.0, look.w));
    }
    // (nothing burns out)
    color = mix(color, 1.0 - 0.2 * exp(4.0 - color * 5.0), step(0.8, color));
    // (as far through its layers as the haze by distance leaves anything to be seen)
    if (fogRange.y > 0.0) color = mix(inLayers(color, cameraPosition + way * fogRange.y), fogTint + warm * power * near * 0.12, hazy);
    // (a grain too fine to see, or colours that change this slowly show in steps)
    gl_FragColor = vec4(color + (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0, 1.0);
  }`;

// The material of a dome, params being those of its own, or null where the map's has no clouds that can be read: such a sky
// is one whole painted picture and stays as it is. shapes: a texture of cloudshapes.js cloudMap with SHAPES
export async function landSkyMaterial(params, { clouds, glow }, shapes) {
  const dots = await dotsOf(params.CloudTexture),
    own = dots && cloudsIn(dots);
  if (!own) return null;
  const { fogTint, fogRange, sunDir, sunColor } = lighting,
    { r, g, b } = fogTint.value,
    drift = new THREE.Vector2(),
    pace = params.CloudScrollRate ?? 0,
    material = new THREE.ShaderMaterial({
      name: 'groundSky',
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        map: { value: loadTexture(params.BaseTexture || '') },
        clouds: { value: loadTexture(params.CloudTexture) },
        shapes: { value: shapes },
        look: { value: new THREE.Vector4(clouds, glow, own.isCut ? 1 : 0, clamp(0.8 * clouds, 0, 1)) },
        amount: { value: new THREE.Vector2(own.from, 1 / own.more) },
        added: { value: moreClouds(own, shapes.image.data) },
        veil: { value: new THREE.Color(...own.veil) },
        drift: { value: drift },
        bright: { value: new THREE.Color(...[r, g, b].map((value, i) => Math.min(PALEST, value * 0.86 + own.color[i] * 0.3))) },
        fogTint,
        fogRange,
        hazeLayers: lighting.hazeLayers,
        sunDir,
        sunColor
      }
    });
  material.userData.tick = seconds => drift.set((drift.x + seconds * pace * 0.4) % LONGEST, (drift.y + seconds * pace * 0.17) % LONGEST);
  return material;
}
