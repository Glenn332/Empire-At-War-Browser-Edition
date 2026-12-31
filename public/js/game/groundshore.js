// The <Shore> of a battle over land (<Ground_Look>): the ground is dark and wet along plain water, further up in some places
// than in others, and thin lines of foam run in over the shallows. groundfinish.js lays the wet over the ground,
// groundmaterials.js the foam over the water, and gpu/programs-ground.js has both for WebGPU: change them together.
//
//   <Shore Wet="1" Foam="1" />
import { number } from './effectrows.js';

const MOST = 2;

// { wet, foam }, or null without the row
export const readShore = node =>
  node ? { wet: Math.min(MOST, number(node, 'Wet', 1)), foam: Math.min(MOST, number(node, 'Foam', 1)) } : null;

// ---- the wet ground ----

// finish.y: how high the water is; finish.z: how wet the ground along it is; c: the light the ground gives back
export const WET_GLSL = `
    float rough = 0.5 + 0.25 * sin(vWorld.x * 0.023 + 2.0 * sin(vWorld.y * 0.011)) + 0.25 * sin(vWorld.y * 0.041 + 1.7 * sin(vWorld.x * 0.017));
    float wet = finish.z * (1.0 - smoothstep(0.0, 2.0 + 24.0 * rough * rough, vWorld.z - finish.y)) * (0.3 + 0.7 * rough);
    if (wet > 0.0) {
      float glint = max(dot(n, normalize(toEye + sunDir)), 0.0), low = 1.0 - max(dot(n, toEye), 0.0);
      c = c * (1.0 - 0.4 * min(wet, 1.8)) + min(wet, 1.0) * (sunColor * pow(glint, 50.0) * 0.22 * sunlit(vWorld) + fogTint * low * low * low * 0.16);
    }`;
export const WET_WGSL = `
  let rough = 0.5 + 0.25 * sin(vWorld.x * 0.023 + 2.0 * sin(vWorld.y * 0.011)) + 0.25 * sin(vWorld.y * 0.041 + 1.7 * sin(vWorld.x * 0.017));
  let wet = T.finish.z * (1.0 - smoothstep(0.0, 2.0 + 24.0 * rough * rough, vWorld.z - T.finish.y)) * (0.3 + 0.7 * rough);
  if (wet > 0.0) {
    let glint = max(dot(n, normalize(toEye + P.sunDir)), 0.0); let low = 1.0 - max(dot(n, toEye), 0.0);
    c = c * (1.0 - 0.4 * min(wet, 1.8)) + min(wet, 1.0) * (P.sunColor * pow(glint, 50.0) * 0.22 * sunlit(vWorld) + P.fogTint * low * low * low * 0.16);
  }`;

// ---- the foam ----

// How much foam there is where the water is `deep`: a ragged edge at the land, and lines that run in toward it, broken in
// places. waves: the slope of the water there
export const FOAM_GLSL = `
  uniform float foam;
  float foamAt(float deep, vec2 waves) {
    float shallow = smoothstep(0.05, 0.6, deep) * (1.0 - smoothstep(2.5, 8.0, deep));
    float line = pow(0.5 + 0.5 * sin(deep * 1.5 + time * 0.8 + waves.x * 0.9 + 1.5 * sin(vPlace.x * 0.013 + vPlace.y * 0.009)), 7.0);
    float edge = 1.0 - smoothstep(0.3, 1.3 + 0.4 * waves.y, deep);
    return foam * shallow * max(edge * 0.6, line) * smoothstep(-0.6, 0.7, 0.8 * waves.y + 0.6 * sin(vPlace.x * 0.031 - vPlace.y * 0.027)) * (0.55 + 0.45 * smoothstep(-0.25, 0.25, waves.x));
  }`;
export const FOAM_WGSL = `
fn foamAt(place: vec3f, deep: f32, waves: vec2f) -> f32 {
  let shallow = smoothstep(0.05, 0.6, deep) * (1.0 - smoothstep(2.5, 8.0, deep));
  let line = pow(0.5 + 0.5 * sin(deep * 1.5 + D.time * 0.8 + waves.x * 0.9 + 1.5 * sin(place.x * 0.013 + place.y * 0.009)), 7.0);
  let edge = 1.0 - smoothstep(0.3, 1.3 + 0.4 * waves.y, deep);
  return D.foam * shallow * max(edge * 0.6, line) * smoothstep(-0.6, 0.7, 0.8 * waves.y + 0.6 * sin(place.x * 0.031 - place.y * 0.027)) * (0.55 + 0.45 * smoothstep(-0.25, 0.25, waves.x));
}`;
