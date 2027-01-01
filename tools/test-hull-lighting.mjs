// How a hull takes light, the same in the WebGPU and the WebGL program: the sun's highlight uses the normal map's
// vector at its stored length, a wall the sunlight runs along is not in its own shadow, and the lights of shots
// (Cinematic Lighting) go through the limit that keeps a pale hull's detail.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SHOT_LIGHT_GLSL, SHOT_LIGHT_WGSL } from '../public/js/shotlight.js';

globalThis.GPUShaderStage = { VERTEX: 1, FRAGMENT: 2 };
const { env } = await import('../public/js/gpu/env.js');
const { families } = await import('../public/js/gpu/programs.js');
const { programSources } = await import('../public/js/model.js');
env.programSources = { VERT: '// vert', FRAG: '// frag', DEPTH_FRAG: '// depth' };
env.lighting = {};

const material = new THREE.ShaderMaterial({
  vertexShader: '// vert',
  fragmentShader: '// frag',
  defines: { BUMP: 1, GLOSS: 1, SELF_SHADOW: 1 },
  uniforms: {}
});
const wgsl = families.find(family => family.name === 'model').code(material, false);
const glsl = programSources.FRAG;
for (const [name, source] of [
  ['WebGPU', wgsl],
  ['WebGL', glsl]
]) {
  assert.match(source, /storedNormal = tn\.x \*/, name + ': keeps the stored vector');
  assert.match(source, /highlight = clamp\(dot\(storedNormal, normalize\(/, name + ': the highlight uses it');
  assert.match(source, /smoothstep\(-0\.05, 0\.0, dot\(normalize\(/, name + ': a wall along the sunlight is lit');
  assert.match(source, /light \+= limitShotLight\(min\(boltSum/, name + ': shot lights are limited');
  assert.equal(source.split('limitShotLight(').length - 1, 2, name + ': the limit is there once and used once');
}

// The limit itself, run as plain numbers on one channel.
const number = (source, pattern) => Number(source.match(pattern)[1]);
const limits = source => [number(source, /max\(([\d.]+) - max/), number(source, /, ([\d.]+)\);\n/)];
assert.deepEqual(limits(SHOT_LIGHT_GLSL), limits(SHOT_LIGHT_WGSL), 'both programs have the same limit');
const [fullLight, leastRoom] = limits(SHOT_LIGHT_GLSL);
const limited = (shot, other) => shot * Math.min(1, Math.max(fullLight - other, leastRoom) / Math.max(shot, 0.001));
assert.ok(1 + limited(1.4, 1) < 1.4, 'a hull in full sun gains little');
assert.ok(limited(1.4, 0.2) > 1, 'a dark side still lights up');
assert.ok(limited(1.4, 2) > 0, 'a shot always shows a little');
assert.equal(limited(0.1, 0.5), 0.1, 'a weak light is left as it is');
console.log('hull lighting: ok');
