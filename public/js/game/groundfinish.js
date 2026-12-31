// What a mod has laid over the ground of a battle over land once its pictures are drawn and lit: the relief of its cliffs
// (groundcliffs.js), the dark at the foot of things (groundfoot.js), and the wet along its water (groundshore.js). Only then
// the ground has this in its shader (terrain.js, and gpu/programs-ground.js for WebGPU).
import * as THREE from 'three';
import { CLIFFS_GLSL, CLIFFS_WGSL, rockyPictures } from './groundcliffs.js';
import { WET_GLSL, WET_WGSL } from './groundshore.js';

const NO_WATER = -1e6;

// In place of the picture of the feet where there is none: one for all battles, which no battle lets go.
const WHITE = new THREE.DataTexture(new Uint8Array([255]), 1, 1, THREE.RedFormat);
WHITE.needsUpdate = true;

// The values of the shader. foot: a FootShade or null; shore: a <Shore> or null; water: how high the water that wets the
// ground is, or null; cliffs: a <Cliffs> or null; pictures: the names of those the ground is painted with, in their order
export function finishValues({ foot = null, shore = null, water = null, cliffs = null, pictures = [] }) {
  const isWet = !!shore && water !== null;
  return {
    foot: { value: foot?.texture || WHITE },
    // how wide the picture of the feet is, as one over it; how high the water is, and how wet the ground along it
    finish: { value: new THREE.Vector4(foot ? 1 / (2 * foot.reach) : 0, isWet ? water : NO_WATER, isWet ? shore.wet : 0, 0) },
    strata: { value: cliffs ? new THREE.Vector4(cliffs.ledges, cliffs.high, cliffs.chips, cliffs.relief) : new THREE.Vector4(0, 0, 0, 0) },
    rocky: { value: new THREE.Vector4(...(cliffs ? rockyPictures(cliffs, pictures) : [0, 0, 0, 0])) }
  };
}

// read: before the pictures of the ground are lit; applied: after. c: the light the ground gives back.
export const FINISH_GLSL = {
  declared: `uniform sampler2D foot; uniform vec4 finish; ${CLIFFS_GLSL.declared}`,
  read: CLIFFS_GLSL.read,
  applied: `${CLIFFS_GLSL.applied}
    c *= texture(foot, vWorld.xy * finish.x + 0.5).r;${WET_GLSL}`
};
export const FINISH_WGSL = {
  declared: `@group(1) @binding(9) var footT: texture_2d<f32>;
@group(1) @binding(10) var footS: sampler;${CLIFFS_WGSL.declared}`,
  applied: `${CLIFFS_WGSL.applied}
  c *= footShade;${WET_WGSL}`,
  // (read before the ground branches, as WebGPU asks)
  read: `let footShade = textureSample(footT, footS, vWorld.xy * T.finish.x + 0.5).r;${CLIFFS_WGSL.read}`
};
