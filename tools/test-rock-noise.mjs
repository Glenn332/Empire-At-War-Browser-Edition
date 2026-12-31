// An asteroid's rock noise is read from a small 3D texture that holds the values the shader used to hash per pixel.
import assert from 'node:assert/strict';
import * as THREE from '../public/vendor/three/build/three.module.js';

globalThis.GPUTextureUsage ||= { COPY_SRC: 1, COPY_DST: 2, TEXTURE_BINDING: 4, STORAGE_BINDING: 8, RENDER_ATTACHMENT: 16 };

const { env } = await import('../public/js/gpu/env.js');
const { families } = await import('../public/js/gpu/programs.js');
const { GPURenderer } = await import('../public/js/gpu/renderer.js');
env.programSources = { VERT: 'void main() {}', FRAG: 'void main() { gl_FragColor = vec4(1.0); }', DEPTH_FRAG: 'void main() { discard; }' };
env.lighting = {};

const material = defines =>
  new THREE.ShaderMaterial({ vertexShader: env.programSources.VERT, fragmentShader: env.programSources.FRAG, defines, uniforms: {} });
const familyOf = defines => families.find(f => f.match(material(defines)));

// Which program draws it, and with which bindings
for (const defines of [
  { BUMP: 1, DETAIL: 1 },
  { DETAIL: 1, REFLECT: 1 }
]) {
  const m = material(defines),
    fam = familyOf(defines),
    code = fam.code(m, true),
    slots = fam.layout.filter(e => e.texture),
    noise = slots.findIndex(e => e.texture.viewDimension === '3d');
  assert.ok(noise >= 0, 'the rock program binds a 3D texture');
  assert.match(code, new RegExp(`@binding\\(${slots[noise].binding}\\) var rockT: texture_3d<f32>;`), 'at the binding its shader reads');
  assert.doesNotMatch(code, /dHash/, 'and hashes nothing per pixel');
  assert.equal(fam.textures(m).length, slots.length, 'every texture binding has its texture');
  assert.ok(fam.textures(m)[noise].isData3DTexture);
  const bound = new Set(fam.layout.map(e => e.binding));
  for (const [, b] of code.matchAll(/@group\(1\) @binding\((\d+)\)/g)) assert.ok(bound.has(+b), `binding ${b} is in the layout`);
}
for (const defines of [{ BUMP: 1 }, { REFLECT: 1 }]) {
  const fam = familyOf(defines);
  assert.ok(fam && !fam.layout.some(e => e.texture?.viewDimension === '3d'), 'other models carry no noise texture');
}

// The same noise as dNoise in model.js
const rock = familyOf({ DETAIL: 1 })
  .textures(material({ DETAIL: 1 }))
  .at(-1);
const { data, width: n } = rock.image;
{
  const f = Math.fround,
    fract = x => f(x - Math.floor(x)),
    axis = i => f(fract(f(i * f(0.3183099) + f(0.1))) * 17),
    hash = (i, j, k) => {
      const [x, y, z] = [axis(i), axis(j), axis(k)];
      return fract(f(f(f(x * y) * z) * f(f(x + y) + z)));
    },
    cell = (i, j, k) => data[(((k % n) + n) % n) * n * n + (((j % n) + n) % n) * n + (((i % n) + n) % n)] / 255;
  let worst = 0;
  for (let k = -9; k < 40; k += 7)
    for (let j = -16; j < 48; j += 5) for (let i = -16; i < 48; i++) worst = Math.max(worst, Math.abs(cell(i, j, k) - hash(i, j, k)));
  assert.ok(worst <= 0.5 / 255 + 1e-6, `the values are the hashed ones to the nearest 1/255 (off by ${worst})`);
}

// It reaches the graphics chip as a 3D texture that repeats on every axis
{
  const made = [],
    views = [],
    writes = [],
    samplers = [];
  const r = Object.create(GPURenderer.prototype);
  Object.assign(r, {
    device: {
      limits: { maxTextureDimension2D: 8192 },
      createTexture: d => (made.push(d), { createView: v => (views.push(v), { view: v }), destroy() {} }),
      createSampler: d => (samplers.push(d), d),
      queue: { writeTexture: (to, bytes, layout, size) => writes.push({ bytes, layout, size }) }
    },
    textures: new WeakMap(),
    depthViews: new WeakMap(),
    samplers: new Map(),
    empty: { '2d': {}, '3d': {} }
  });
  const e = r.texture(rock, '3d');
  assert.equal(made.length, 1);
  assert.deepEqual([made[0].dimension, made[0].size, made[0].format], ['3d', [n, n, n], 'r8unorm']);
  assert.equal(views[0].dimension, '3d');
  assert.deepEqual([writes.length, writes[0].size, writes[0].layout.rowsPerImage], [1, [n, n, n], n], 'all its layers are sent');
  assert.equal(writes[0].bytes.length, n ** 3);
  r.sampler(rock, e.levels);
  assert.deepEqual([samplers[0].addressModeU, samplers[0].addressModeV, samplers[0].addressModeW], ['repeat', 'repeat', 'repeat']);

  const flat = new THREE.DataTexture(new Uint8Array(16), 2, 2);
  flat.needsUpdate = true;
  r.texture(flat);
  assert.deepEqual([made[1].dimension, made[1].size, views[1].dimension], ['2d', [2, 2, 1], '2d'], 'a flat texture stays flat');
}
console.log('rock noise ok');
