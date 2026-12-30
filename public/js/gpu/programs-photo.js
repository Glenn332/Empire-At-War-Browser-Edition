// The passes of photo mode (see game/photolens.js) for WebGPU.
import { families, simple } from './programs.js';
import { DEVELOP_FRAG, DEVELOP_VERT, GATHER_FRAG } from '../game/photolens.js';

const SCREEN_VERTEX = `
struct VIn { @location(0) position: vec3f, @location(1) uv: vec2f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f }
@vertex fn vs(i: VIn) -> VOut { var o: VOut; o.vUv = i.uv; o.pos = glDepth(vec4f(i.position.xy, 0.0, 1.0)); return o; }`;
const vertex = () => [
  ['position', 3, 0],
  ['uv', 2, 1]
];
const isPass = (material, fragment) => material.isShaderMaterial && material.vertexShader === DEVELOP_VERT && material.fragmentShader === fragment;

families.push(
  simple({
    name: 'photo-gather',
    textures: ['map'],
    vertex,
    match: material => isPass(material, GATHER_FRAG),
    code: () => `${SCREEN_VERTEX}
@fragment fn fs(v: VOut) -> @location(0) vec4f { return vec4f(textureSampleLevel(mapT, mapS, v.vUv, 0.0).rgb, 1.0); }`
  }),
  simple({
    name: 'photo-develop',
    textures: ['map'],
    params: [
      ['shade', 'c3'],
      ['scale', 'f'],
      ['light', 'c3'],
      ['exposure', 'f'],
      ['frame', 'v2'],
      ['contrast', 'f'],
      ['saturation', 'f'],
      ['warmth', 'f'],
      ['vignette', 'f'],
      ['grain', 'f'],
      ['seed', 'f'],
      ['aspect', 'f'],
      ['toning', 'f']
    ],
    vertex,
    match: material => isPass(material, DEVELOP_FRAG),
    code: () => `${SCREEN_VERTEX}
fn speck(at: vec2f) -> f32 { var p = fract(at.xyx * 0.1031 + D.seed); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  var c = textureSampleLevel(mapT, mapS, v.vUv, 0.0).rgb * D.scale * exp2(D.exposure / 2.2);
  c *= vec3f(1.0 + 0.22 * D.warmth, 1.0 + 0.02 * D.warmth, 1.0 - 0.22 * D.warmth);
  c = (c - 0.5) * D.contrast + 0.5;
  let l = clamp(dot(c, vec3f(0.299, 0.587, 0.114)), 0.0, 1.0);
  c = mix(vec3f(l), c, D.saturation);
  c += D.toning * ((D.shade - 0.5) * (1.0 - l) + (D.light - 0.5) * l);
  let q = (v.vUv - 0.5) / D.frame;
  c *= 1.0 - D.vignette * smoothstep(0.25, 0.75, length(q));
  let noise = speck(floor(v.vUv * vec2f(D.aspect, 1.0) * 900.0)) - 0.5;
  c += noise * D.grain * (1.0 - 0.6 * l);
  return vec4f(clamp(c, vec3f(0.0), vec3f(1.0)), 1.0);
}`
  })
);
