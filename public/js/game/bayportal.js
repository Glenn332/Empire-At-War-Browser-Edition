import * as THREE from '../../vendor/three/build/three.module.js';
import { CLOUD_GLSL, lighting } from '../model.js';

// Add light without dimming the runway or writing a solid surface into depth.
export const containmentMaterial = new THREE.ShaderMaterial({
  uniforms: { time: { value: 0 }, cloudRange: lighting.cloudRange },
  transparent: true,
  depthWrite: false,
  side: THREE.DoubleSide,
  forceSinglePass: true,
  blending: THREE.AdditiveBlending,
  vertexShader: `
    varying vec2 field;
    varying float through;
    ${CLOUD_GLSL}
    void main() {
      field = position.xy / 0.948;
      through = throughCloud((modelMatrix * vec4(position, 1.0)).xyz);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: `
    varying vec2 field;
    varying float through;
    uniform float time;
    void main() {
      vec2 p = abs(field);
      float edge = max(0.0, min(min(1.0 - p.x, 0.46 - p.y), (1.34 - p.x - p.y) * 0.7071));
      float ripple = sin(field.x * 17.0 + time * 1.3) + sin(field.x * 31.0 - time);
      float band = 0.5 + 0.5 * cos(field.y * 22.0 - time * 2.4 + ripple * 0.25);
      float lines = sin(field.y * 340.0 + ripple + time * 3.0) * (1.0 - smoothstep(0.003, 0.015, fwidth(field.y)));
      float glow = exp(-edge * 13.0) * (0.38 + 0.10 * band);
      float veil = 0.064 + 0.028 * band + 0.012 * lines;
      vec3 light = vec3(0.06, 0.43, 1.0) * (veil + glow) + vec3(0.46, 0.9, 1.0) * (exp(-edge * 115.0) + 0.19 * exp(-abs(edge - 0.053) * 125.0));
      gl_FragColor = vec4(light * through, 1.0);
    }`
});
containmentMaterial.userData.bayField = true;

// Project the full deck through the mouth at z = -0.105. Adding a multiple
// of the eye in homogeneous coordinates leaves clip x, y and w unchanged.
// Only depth changes, so parallax survives even on a very thin ship.
const vertexShader = `
attribute vec3 aColor;
varying vec3 eye;
varying vec3 local;
varying vec2 tile;
varying vec3 tint;
varying float through;
${CLOUD_GLSL}
void main() {
  through = throughCloud((modelMatrix * vec4(position, 1.0)).xyz);
  mat3 basis = mat3(modelViewMatrix);
  eye = -(modelViewMatrix[3].xyz * basis) / dot(basis[0], basis[0]);
  local = position;
  tile = uv;
  tint = aColor;
  #ifdef THROUGH_DECK
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #else
  float shift = max(0.0, -position.z - 0.105) * 0.94 / max(0.001, eye.z + 0.105);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position + eye * shift, 1.0 + shift);
  #endif
}`;
const fragmentShader = `
uniform sampler2D map;
uniform vec3 fogTint;
varying float through;
varying vec3 eye;
varying vec3 local;
varying vec2 tile;
varying vec3 tint;
void main() {
  vec3 surface = texture2D(map, tile).rgb * tint;
  #ifdef THROUGH_DECK
  {
    float haze = 0.035;
  #else
  if (eye.z <= -0.045) discard;
  if (local.z < -0.105) {
    vec2 p = abs(mix(eye.xy, local.xy, (eye.z + 0.105) / (eye.z - local.z)));
    float edge = min(min(0.92 - p.x, 0.4232 - p.y), 1.2328 - p.x - p.y);
    if (edge < 0.0) discard;
    float haze = 0.022 + 0.22 * exp(-edge * 29.0) + 0.028 * abs(local.z);
    #endif
    float lamp = abs(fract((-local.z - 0.2) / 0.49 + 0.5) - 0.5);
    float strip = abs(fract(local.x / 0.28 + 0.5) - 0.5);
    float arch = exp(-lamp * 7.0) * smoothstep(0.05, 0.4, local.y);
    float reflection = exp(-strip * 6.0) * exp(-lamp * 4.0) * smoothstep(0.37, 0.39, -local.y);
    float side = smoothstep(0.69, 0.89, abs(local.x)) * exp(-lamp * 5.0);
    surface *= 0.74 + 0.26 * cos(lamp * 6.283);
    surface += vec3(0.18, 0.55, 1.0) * haze + vec3(0.62, 0.8, 1.0) * (0.32 * arch + 0.19 * reflection + 0.15 * side);
  }
  gl_FragColor = vec4(mix(fogTint, surface, through), 1.0);
}`;

export function portalMaterial(map, through = false) {
  const material = new THREE.ShaderMaterial({
    defines: through ? { THROUGH_DECK: 1 } : {},
    vertexShader,
    fragmentShader,
    uniforms: { map: { value: map }, fogTint: lighting.fogTint, cloudRange: lighting.cloudRange },
    side: THREE.DoubleSide
  });
  material.userData.bayPortal = true;
  return material;
}
