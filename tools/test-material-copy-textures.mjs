// A copy of a material draws the textures of the first one, and reads no file for it.
import assert from 'node:assert/strict';
import * as THREE from 'three';

const picture = new ArrayBuffer(132);
new Uint32Array(picture).set([0x20534444, 0, 0, 1, 1]);
new Uint32Array(picture).set([32, 255, 65280, 16711680, 4278190080], 22);
let reads = 0;
globalThis.fetch = async url => {
  if (!String(url).includes('.dds')) return new Response(null, { status: 404 });
  reads++;
  return new Response(picture);
};
const { capClone, loadTexture } = await import('../public/js/dds.js');

const map = loadTexture('hull');
await map.userData.ready;
map.onUpdate(map); // uploaded: its pictures go
assert.equal(map.image.data, undefined);

const material = new THREE.ShaderMaterial({ uniforms: { map: { value: map }, opacity: { value: 1 } } });
const copy = material.clone();
await new Promise(done => setTimeout(done, 20));
assert.equal(copy.uniforms.map.value, map, 'the copy draws the same texture');
assert.notEqual(copy.uniforms.opacity, material.uniforms.opacity, 'its other values are its own');
assert.equal(reads, 1, 'no file is read again');

const own = capClone(map, 0);
await own.userData.pictures;
assert.notEqual(own, map, 'capClone still makes a texture of its own');
assert.equal(reads, 2);
assert(own.image.data);

console.log('material copies: ok');
