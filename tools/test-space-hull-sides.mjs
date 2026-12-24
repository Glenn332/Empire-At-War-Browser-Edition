// Solid ship parts in a batch are drawn from the outside only; see-through and skinned ones keep both sides.
import assert from 'node:assert/strict';
import * as THREE from '../public/vendor/three/build/three.module.js';

globalThis.fetch = async () => new Response(null, { status: 404 });
const { Instances } = await import('../public/js/game/instances.js');
const { GPURenderer } = await import('../public/js/gpu/renderer.js');

const solid = new THREE.ShaderMaterial({ side: THREE.DoubleSide });
const glass = new THREE.ShaderMaterial({ side: THREE.DoubleSide, transparent: true });
const hull = new THREE.BoxGeometry(1, 1, 1);

const instances = new Instances(new THREE.Scene());
const batch = (material, skinned = false) => {
  const p = { src: hull, mat: material, skinned, order: 0 };
  instances.size(p, 8);
  return p;
};
const pools = [batch(solid), batch(glass), batch(solid, true)];
instances.size(pools[0], 16); // a batch that grows is made anew

const drawn = [];
const renderer = Object.create(GPURenderer.prototype);
Object.assign(renderer, { scene: null, camera: new THREE.PerspectiveCamera(), draw: (o, g, m, group, side) => drawn.push(side) });
for (const p of pools) renderer.renderObject({ object: p.im, geometry: p.im.geometry, material: p.mat, group: null });
renderer.renderObject({ object: new THREE.Mesh(hull, solid), geometry: hull, material: solid, group: null });
assert.deepEqual(
  drawn,
  [THREE.FrontSide, THREE.DoubleSide, THREE.DoubleSide, THREE.DoubleSide],
  'solid batch: outside only; glass, skinned batch and a mesh outside the batches: as the material says'
);
console.log('space hull sides ok');
process.exit(0);
