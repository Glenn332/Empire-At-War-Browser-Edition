import assert from 'node:assert/strict';
import { GPURenderer } from '../public/js/gpu/renderer.js';
import { env } from '../public/js/gpu/env.js';

const renderer = { softOn: true, target: null, stateOf: () => ({ fam: { soft: () => true } }) };
const wanted = list => GPURenderer.prototype.softWanted.call(renderer, list, { depth: {} });
const sprite = count => ({ object: {}, geometry: { isInstancedBufferGeometry: true, instanceCount: count }, material: {} });
env.soft = true;
assert.equal(wanted([sprite(0)]), false, 'an empty sprite batch does not trigger a depth copy');
assert.equal(wanted([sprite(1)]), true, 'visible soft sprites still get the depth copy');
assert.equal(wanted([{ object: { isInstancedMesh: true, count: 0 }, geometry: {}, material: {} }]), false);
assert.equal(wanted([{ object: {}, geometry: { drawRange: { count: 0 } }, material: {} }]), false);
assert.equal(wanted([{ object: {}, geometry: {}, material: {}, group: { count: 0 } }]), false);
env.soft = false;
assert.equal(wanted([sprite(1)]), false, 'the player can turn soft particles off');
console.log('WebGPU soft depth: ok');
