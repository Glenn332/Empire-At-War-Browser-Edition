// Haze and shade that change with the height, from the <Depths> of a battle over land: warm above the roofs of a city, say,
// and cold in the streets far below. The shaders of the ground, of what stands on it and of craft read it (model.js,
// d3d9/material.js, terrain.js, groundmaterials.js, and gpu/programs.js for WebGPU); without a row nothing changes.
//
//   <Depths From="0" To="-600" Haze="0.05 0.14 0.16" Shade="0.1 0.22 0.25" />

import { colorOf } from './effectrows.js';
import { HAZE_LAYERS_GLSL, HAZE_LAYERS_WGSL } from './hazelayers.js';

const BRIGHTEST = 4; // times white

// { from, to, haze, shade } of a <Depths>, or null without one that says anything.
export function readDepths(node, warn = text => console.warn(text)) {
  if (!node) return null;
  const from = parseFloat(node.attrs.From),
    to = parseFloat(node.attrs.To),
    haze = colorOf(node.attrs.Haze, BRIGHTEST),
    shade = colorOf(node.attrs.Shade, BRIGHTEST);
  if (!(from > to && Number.isFinite(from - to))) warn('Depths: From has to be higher than To');
  else if (!haze && !shade) warn('Depths: it needs a Haze or a Shade of three numbers');
  else return { from, to, haze, shade };
  return null;
}

// depths: from readDepths, or null for the same haze and shade at every height. lighting: model.js
export function setDepths(lighting, depths) {
  const { from = 0, to = 0, haze = null, shade = null } = depths || {};
  lighting.depths.value.set(from, depths ? 1 / (from - to) : 0);
  lighting.deepHaze.value.set(...(haze || [0, 0, 0]), haze ? 1 : 0);
  lighting.deepShade.value.set(...(shade || [0, 0, 0]), shade ? 1 : 0);
}

// hazeAt: the colour of the haze at a place. shadeShare: how far the light all round, all but that of the sun, has gone
// over into deepShade there. inHaze: a colour at a place as it is seen from the eye, through the layers of haze too
// (hazelayers.js); clear: how much of it the haze by distance leaves. The second is its twin for WebGPU.
export const DEPTHS_GLSL = `
uniform vec2 depths; uniform vec4 deepHaze, deepShade;
float deepAt(vec3 place) { return clamp((depths.x - place.z) * depths.y, 0.0, 1.0); }
vec3 hazeAt(vec3 place) { return mix(fogTint, deepHaze.rgb, deepHaze.a * deepAt(place)); }
float shadeShare(vec3 place) { return deepShade.a * deepAt(place); }
${HAZE_LAYERS_GLSL}
vec3 inHaze(vec3 color, vec3 place, float clear) { return mix(hazeAt(place), inLayers(color, place), clear); }`;
export const DEPTHS_WGSL = `
fn deepAt(place: vec3f) -> f32 { return clamp((P.depths.x - place.z) * P.depths.y, 0.0, 1.0); }
fn hazeAt(place: vec3f) -> vec3f { return mix(P.fogTint, P.deepHaze.rgb, P.deepHaze.a * deepAt(place)); }
fn shadeShare(place: vec3f) -> f32 { return P.deepShade.a * deepAt(place); }
${HAZE_LAYERS_WGSL}
fn inHaze(color: vec3f, place: vec3f, clear: f32) -> vec3f { return mix(hazeAt(place), inLayers(color, place), clear); }`;
