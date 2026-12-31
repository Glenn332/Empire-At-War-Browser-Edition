import assert from 'node:assert/strict';
import { GPURenderer } from '../public/js/gpu/renderer.js';

function runPush(target, material) {
  const r = Object.create(GPURenderer.prototype);
  r.target = target;
  r.lists = { opaque: [], transparent: [], items: [], n: 0 };
  const obj = { id: 1, renderOrder: 0, userData: {} };
  r.push(obj, {}, material, 0, 0, null);
  return r.lists;
}

const shadow = { depthOnly: true, depthBuffer: true };
const colorRt = { depthOnly: false, depthBuffer: true };

// Depth-only pass skips materials that write neither depth nor stencil.
assert.equal(
  runPush(shadow, { id: 1, transparent: true, depthWrite: false, stencilWrite: false, userData: {} }).n,
  0,
  'depthOnly skips transparent depthWrite=false'
);
assert.equal(
  runPush(shadow, { id: 2, transparent: false, depthWrite: false, stencilWrite: false, userData: {} }).n,
  0,
  'depthOnly skips opaque depthWrite=false'
);
assert.equal(
  runPush(shadow, { id: 3, transparent: false, depthTest: false, depthWrite: true, stencilWrite: false, userData: {} }).n,
  0,
  'depthOnly skips depthTest=false without stencilWrite'
);

// Depth-only pass keeps materials that write depth or stencil.
assert.equal(
  runPush(shadow, { id: 4, transparent: false, depthWrite: true, stencilWrite: false, userData: {} }).opaque.length,
  1,
  'depthOnly keeps depthWrite=true'
);
assert.equal(
  runPush(shadow, { id: 5, transparent: true, depthWrite: true, stencilWrite: false, userData: {} }).transparent.length,
  1,
  'depthOnly keeps alpha-cutout depthWrite=true'
);
assert.equal(
  runPush(shadow, { id: 6, transparent: true, depthWrite: false, stencilWrite: true, userData: {} }).transparent.length,
  1,
  'depthOnly keeps stencilWrite=true'
);

// Color passes keep depthWrite=false materials.
assert.equal(
  runPush(null, { id: 7, transparent: true, depthWrite: false, stencilWrite: false, userData: {} }).transparent.length,
  1,
  'main pass keeps depthWrite=false'
);
assert.equal(
  runPush(colorRt, { id: 8, transparent: true, depthWrite: false, stencilWrite: false, userData: {} }).transparent.length,
  1,
  'color render target keeps depthWrite=false'
);

console.log('shadow dead draws: ok');
