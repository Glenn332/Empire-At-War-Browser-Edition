// What throws the shadow of a model that a mod's own effect draws has the scene's own light, so the WebGPU renderer can keep
// it from frame to frame, and the rest of its look apart from the model's.
import assert from 'node:assert/strict';
import * as THREE from 'three';

globalThis.GPUShaderStage = { VERTEX: 1, FRAGMENT: 2 };
const { env } = await import('../public/js/gpu/env.js');
const { families } = await import('../public/js/gpu/programs.js');
const { lighting, programSources, depthSourceOf, depthMaterial } = await import('../public/js/model.js');
env.programSources = programSources;
env.lighting = lighting;

const uniforms = {
    sunDir: lighting.sunDir,
    sunColor: lighting.sunColor,
    shadowMap: lighting.shadowMap,
    shadowMatrix: lighting.shadowMatrix,
    depths: lighting.depths,
    ambient: { value: new THREE.Color(1, 0, 0) },
    tint: { value: new THREE.Vector4(1, 2, 3, 4) },
    ghost: { value: 0 },
    dissolve: { value: 0 }
  },
  model = new THREE.ShaderMaterial({ vertexShader: programSources.VERT, fragmentShader: programSources.FRAG, defines: {} });
model.uniforms = uniforms;
model.userData.depthOk = true;

const source = depthSourceOf(model);
for (const name of ['sunDir', 'sunColor', 'shadowMap', 'shadowMatrix', 'depths'])
  assert.equal(source.uniforms[name], lighting[name], name + " is the scene's own");
assert.notEqual(source.uniforms.ambient, uniforms.ambient, "a light of the model's own stays its own");
assert.deepEqual(source.uniforms.ambient.value.toArray(), [1, 0, 0]);
assert.notEqual(source.uniforms.tint, uniforms.tint);
assert.equal(source.uniforms.ghost, uniforms.ghost, 'it fades with the model');

delete uniforms.ambient;
const caster = depthMaterial(depthSourceOf(model)),
  family = families.find(f => f.match(caster));
assert.equal(family.name, 'model');
assert.equal(family.light(caster), null, 'drawn with the light of the scene, as all that is kept');
console.log('shadow light ok');
