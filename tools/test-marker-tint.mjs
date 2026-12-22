// The planet selection marker: the owner's colour is its light scale, so it never colours Emissive or Specular.
import assert from 'node:assert/strict';
import * as THREE from '../public/vendor/three/build/three.module.js';
import { tintableMaterial, tintMaterial } from '../public/js/game/markertint.js';

const RED_OWNER = [0.8, 0.1, 0.2],
  BLUE_OWNER = [0.1, 0.2, 0.6];
const close = (actual, expected) => actual.forEach((value, i) => assert(Math.abs(value - expected[i]) < 1e-6, `${actual} is not ${expected}`));

const clock = { value: 0 };
const shared = new THREE.ShaderMaterial({
  uniforms: {
    diffuse: { value: new THREE.Color(1, 0.5, 1) },
    emissive: { value: new THREE.Color(1, 1, 1) },
    specular: { value: new THREE.Color(0.5, 0.5, 0.5) }
  }
});
shared.uniforms.time = clock;
const ruler = tintableMaterial(shared);
tintMaterial(ruler, BLUE_OWNER);
tintMaterial(ruler, RED_OWNER);
close(ruler.uniforms.diffuse.value.toArray(), [0.8, 0.05, 0.2]);
close(ruler.uniforms.emissive.value.toArray(), [1, 1, 1]);
close(ruler.uniforms.specular.value.toArray(), [0.5, 0.5, 0.5]);
assert.equal(ruler.uniforms.time, clock, 'It still scrolls with the galaxy clock');
close(shared.uniforms.diffuse.value.toArray(), [1, 0.5, 1]);

const effect = new THREE.ShaderMaterial({
  uniforms: { diffuse: { value: new THREE.Color(1, 1, 1) }, lightScale: { value: new THREE.Vector4(1, 1, 1, 1) } }
});
const tintedEffect = tintableMaterial(effect);
tintMaterial(tintedEffect, RED_OWNER);
close(tintedEffect.uniforms.lightScale.value.toArray(), [...RED_OWNER, 1]);
close(tintedEffect.uniforms.diffuse.value.toArray(), [1, 1, 1]);
close(effect.uniforms.lightScale.value.toArray(), [1, 1, 1, 1]);

console.log('PASS: the selection marker tints Diffuse or the light scale only, and never the materials it shares');
