// Solid ship parts in a batch are drawn from the outside only; see-through and skinned ones, and those whose mod effect
// turns culling off, keep both sides.
import assert from 'node:assert/strict';
import * as THREE from '../public/vendor/three/build/three.module.js';

globalThis.fetch = async () => new Response(null, { status: 404 });
const { Instances } = await import('../public/js/game/instances.js');
const { applyEffectStates } = await import('../public/js/model.js');
const { GPURenderer } = await import('../public/js/gpu/renderer.js');

const hull = new THREE.BoxGeometry(1, 1, 1);
const material = (options = {}) => new THREE.ShaderMaterial({ side: THREE.DoubleSide, ...options });
const instances = new Instances(new THREE.Scene());
const batch = (mat, skinned = false) => {
  const p = { src: hull, mat, skinned, order: 0 };
  instances.size(p, 8);
  return p;
};
const drawn = [];
const renderer = Object.create(GPURenderer.prototype);
Object.assign(renderer, { scene: null, camera: new THREE.PerspectiveCamera(), draw: (o, g, m, group, side) => drawn.push(side) });
const sideOf = (object, mat) => {
  renderer.renderObject({ object, geometry: hull, material: mat, group: null });
  return drawn.pop();
};
const { FrontSide, DoubleSide } = THREE;

const solid = batch(material());
assert.equal(sideOf(solid.im, solid.mat), FrontSide, 'a solid batch shows its outside only');
instances.size(solid, 16);
assert.equal(sideOf(solid.im, solid.mat), FrontSide, 'also after it grew');
const glass = batch(material({ transparent: true }));
assert.equal(sideOf(glass.im, glass.mat), DoubleSide, 'a see-through batch keeps both sides');
const skinned = batch(material(), true);
assert.equal(sideOf(skinned.im, skinned.mat), DoubleSide, 'a skinned batch keeps both sides');
assert.equal(sideOf(new THREE.Mesh(hull, solid.mat), solid.mat), DoubleSide, 'a mesh outside the batches is drawn as its material says');

// A mod's effect loads after its batch is made (D3D9 render state 22: 1 culls nothing, 2 the front, 3 the back)
for (const [mode, side] of [
  [1, DoubleSide],
  [2, DoubleSide],
  [3, FrontSide]
]) {
  const p = batch(material());
  applyEffectStates(p.mat, { renderStates: new Map([[22, mode]]) });
  assert.equal(sideOf(p.im, p.mat), side, `a mod effect with cull mode ${mode}`);
}
const late = batch(material());
late.mat.transparent = true;
assert.equal(sideOf(late.im, late.mat), DoubleSide, 'a material whose mod effect turns out see-through');
console.log('space hull sides ok');
process.exit(0);
