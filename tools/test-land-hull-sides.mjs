// Solid parts in a land batch are drawn from the outside only in the player's view; shadows, the water's mirror and the
// view on foot take both sides.
import assert from 'node:assert/strict';
import * as THREE from '../public/vendor/three/build/three.module.js';

Object.assign(globalThis, { devicePixelRatio: 1, innerWidth: 800, innerHeight: 600 });
globalThis.fetch = async () => new Response(null, { status: 404 });
const { LandInstances } = await import('../public/js/game/landinstances.js');
const { LandGame } = await import('../public/js/game/landgame.js');
const { shadowSize, pixelRatio } = await import('../public/js/gfx.js');
const { GPURenderer } = await import('../public/js/gpu/renderer.js');

const { FrontSide, DoubleSide } = THREE;
const hull = new THREE.BoxGeometry(1, 1, 1);
const drawn = [];
const renderer = Object.create(GPURenderer.prototype);
Object.assign(renderer, { scene: null, camera: new THREE.PerspectiveCamera(), draw: (o, g, m, group, side) => drawn.push(side) });
const sideOf = pool => {
  renderer.renderObject({ object: pool.im, geometry: hull, material: pool.mat, group: null });
  return drawn.pop();
};
const batches = new LandInstances(new THREE.Scene());
const poolOf = (skinned, options) =>
  batches.poolFor(
    { geometry: hull, material: new THREE.ShaderMaterial({ side: DoubleSide, defines: {}, uniforms: {}, ...options }), renderOrder: 0 },
    skinned
  );

const solid = poolOf(false),
  soldier = poolOf(true),
  glass = poolOf(false, { transparent: true });
assert.equal(sideOf(solid), FrontSide, 'a building shows its outside only');
assert.equal(sideOf(soldier), FrontSide, 'so does a soldier');
assert.equal(sideOf(glass), DoubleSide, 'a see-through part keeps both sides');

const game = Object.assign(Object.create(LandGame.prototype), { batches, props: [] });
let mirrored;
game.mirrorCards(() => (mirrored = [sideOf(solid), sideOf(soldier)]));
assert.deepEqual(mirrored, [DoubleSide, DoubleSide], "the water's mirror takes both sides");
assert.equal(sideOf(solid), FrontSide, 'the view after the mirror shows the outside again');

const size = shadowSize();
let cast;
const gpu = { getRenderTarget: () => null, setRenderTarget() {}, clear() {}, render: () => (cast = sideOf(solid)) };
batches.box.children.push(solid.im);
solid.im.visible = true;
Object.assign(game, {
  scene: batches.scene,
  camera: new THREE.PerspectiveCamera(),
  view: { x: 0, y: 0, dist: 500 },
  terrain: { size: 2, heights: new Float32Array(4) },
  gpuOn: true,
  gpu,
  ratioWas: pixelRatio(),
  cast: { size, frame: 0, target: { depthTexture: null }, camera: new THREE.OrthographicCamera(), bias: new THREE.Matrix4() }
});
game.castShadows();
assert.equal(cast, DoubleSide, 'a single-sided roof casts its shadow');
assert.equal(sideOf(solid), FrontSide, 'the view after the shadows shows the outside again');

batches.allSides = true;
batches.bothSides(false);
assert.equal(sideOf(solid), DoubleSide, 'the view on foot keeps both sides');
assert.equal(sideOf(poolOf(false)), DoubleSide, 'also in a batch made on foot');
console.log('land hull sides ok');
process.exit(0);
