// WebGPU renderer: the numbers of an instanced thing marked `gpuStays` are sent to the card once and again only when their
// version changes, and what the card holds is what each thing was drawn with, whatever else is sent, grows or goes. A group
// marked `gpuBlock` is drawn from bundles that are kept, with what its things have now.
import assert from 'node:assert/strict';

// (the same numbers in every run)
let seed = 1;
Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

let log = [],
  sent = 0;
const pipes = [];
const recorder = (kind, colors) => ({
  kind,
  drawn: [],
  held: [], // (its vertex buffers at each draw)
  vb: [],
  now: null,
  setPipeline(p) {
    this.now = p;
  },
  setBindGroup() {},
  setVertexBuffer(i, b, at) {
    this.vb[i] = [b, at];
  },
  setIndexBuffer() {},
  setViewport() {},
  setStencilReference() {},
  // (`many`: how many of each, null where the card reads it for itself)
  drawIndexed(count, instances) {
    this.held.push(this.vb.slice(0, this.now.d.vertex.buffers.length));
    this.drawn.push(this.now);
    this.many.push(instances);
  },
  drawIndexedIndirect() {
    this.many.push(null);
    this.held.push(this.vb.slice(0, this.now.d.vertex.buffers.length));
    this.drawn.push(this.now);
  },
  draw() {
    this.held.push(this.vb.slice(0, this.now.d.vertex.buffers.length));
    this.drawn.push(this.now);
  },
  executeBundles(list) {
    for (const b of list) {
      assert.deepEqual(b.colors, this.colors, 'a bundle is made for the pass it is played in');
      this.drawn.push(...b.drawn);
      this.held.push(...b.held);
    }
  },
  finish() {
    return { drawn: this.drawn, held: this.held, many: this.many, colors: this.colors };
  },
  end() {},
  colors,
  many: []
});
const thing = extra => ({ destroy() {}, createView: () => ({}), ...extra });
const send = (b, at, src, from, n) => {
  const one = src.BYTES_PER_ELEMENT || 1,
    long = (n ?? (src.length ?? src.byteLength) - from) * one;
  b.mem.set(new Uint8Array(src.buffer || src, (src.byteOffset || 0) + from * one, long), at);
  if (b.mem.length >= 8 << 20) sent += long;
};
const device = {
  features: new Set(['depth32float-stencil8']),
  limits: { maxTextureDimension2D: 8192 },
  lost: new Promise(() => {}),
  addEventListener() {},
  queue: {
    writeBuffer: (b, at, src, from = 0, n) => send(b, at, src, from, n),
    writeTexture() {},
    submit() {},
    copyExternalImageToTexture() {},
    onSubmittedWorkDone: async () => {}
  },
  createShaderModule: d => ({ code: d.code, getCompilationInfo: async () => ({ messages: [] }) }),
  createRenderPipeline: d => (pipes.push(d), { d, getBindGroupLayout: () => ({}) }),
  createRenderPipelineAsync: async d => device.createRenderPipeline(d),
  createCommandEncoder: () => ({
    beginRenderPass(d) {
      const p = recorder(
        'pass',
        d.colorAttachments.map(c => c.view && 'bgra8unorm')
      );
      p.d = d;
      log.push(p);
      return p;
    },
    finish: () => ({})
  }),
  createRenderBundleEncoder: d => recorder('bundle', d.colorFormats)
};
for (const k of ['Buffer', 'Texture', 'Sampler', 'BindGroup', 'BindGroupLayout', 'PipelineLayout'])
  device['create' + k] = () => thing({ getMappedRange: () => new ArrayBuffer(4), unmap() {} });
device.createBuffer = d => thing({ mem: new Uint8Array(d.size), getMappedRange: () => new ArrayBuffer(d.size), unmap() {} });
const flags = () => new Proxy({}, { get: (_, k) => (typeof k === 'string' ? 1 : undefined) });
for (const k of ['GPUBufferUsage', 'GPUTextureUsage', 'GPUShaderStage', 'GPUColorWrite', 'GPUMapMode']) globalThis[k] = flags();
Object.defineProperty(globalThis, 'navigator', {
  value: { gpu: { getPreferredCanvasFormat: () => 'bgra8unorm' }, userAgent: '' },
  configurable: true
});

const THREE = await import('../public/vendor/three/build/three.module.js');
const { GPURenderer } = await import('../public/js/gpu/renderer.js');
const { families } = await import('../public/js/gpu/programs.js');
const { lighting } = await import('../public/js/model.js');
const { env } = await import('../public/js/gpu/env.js');
env.lighting = lighting;
env.programSources ||= {};

const layout = [];
const family = (name, more) => ({
  name,
  match: m => m.name === name,
  key: () => name,
  code: () =>
    `struct VOut { @builtin(position) pos: vec4f }\n@vertex fn vs() -> VOut {}\n@fragment fn fs(v: VOut) -> @location(0) vec4f { let a = 1; if (a > 0) { discard; } return vec4f(1.0); }`,
  attributes: () => ({ vertex: [['position', 3, 0]], instance: [] }),
  layout,
  textures: () => [],
  params: (m, f, o) => (f[o] = m.uniforms.v?.value ?? 0),
  ...more
});
families.unshift(
  family('solid', { storage: true, modelView: false }),
  family('leaves', {
    modelView: false,
    attributes: () => ({
      vertex: [['position', 3, 0]],
      instance: [
        ['instanceMatrix', 16, 8],
        ['seen', 1, 5]
      ]
    })
  }),
  family('limbs', { storage: true, modelView: false, bones: () => true, boneSource: m => m.userData.bones }),
  family('other', {})
);

const canvas = { width: 64, height: 64, style: {}, getContext: () => ({ configure() {}, getCurrentTexture: () => thing() }) };
const r = new GPURenderer(device, canvas);
r.syncPipelines = true;
const scene = new THREE.Scene(),
  camera = new THREE.PerspectiveCamera(60, 1, 1, 1000),
  geo = new THREE.BoxGeometry(1, 1, 1);

const things = [],
  add = (many, stays) => {
    const o = new THREE.InstancedMesh(geo, Object.assign(new THREE.ShaderMaterial(), { name: 'solid' }), many);
    o.frustumCulled = false;
    o.instanceMatrix.array.forEach((_, i, a) => (a[i] = Math.random()));
    o.instanceMatrix.gpuStays = stays;
    scene.add(o);
    things.push(o);
    return o;
  };
// Draws a frame and gives how many bytes went to where the numbers are; every thing's are there as it has them.
const drawn = new Map(),
  slotOf = new Map(),
  prepare = r.prepare;
r.prepare = function (o, ...a) {
  const q = prepare.call(this, o, ...a);
  if (q) {
    drawn.set(o, q.slot);
    slotOf.set(o, q.slot);
  }
  return q;
};
const frame = () => {
  sent = 0;
  drawn.clear();
  r.clear();
  r.render(scene, camera);
  r.endFrame();
  const on = things.filter(o => o.visible && o.parent);
  assert.equal(drawn.size, on.length);
  const card = new Float32Array(r.arenaObj.buffer.mem.buffer);
  for (const o of on) {
    const at = r.pslots.u32[drawn.get(o) * (r.pslots.f32.length / r.pslots.cap) + 60] * 4,
      n = o.count * 16;
    assert.deepEqual(card.subarray(at, at + n), o.instanceMatrix.array.subarray(0, n), 'the card has what it is drawn with');
  }
  return sent;
};

// ---- gpuStays: sent once, updated on needsUpdate, reclaimed when unused ----
const a = add(1000, true),
  b = add(500, true);
add(10, false);
const mats = 64 * 1510;
assert(frame() >= mats, 'the first time all is sent');
assert(frame() >= 64 * 1500, 'then to the place it keeps');
const rest = frame();
assert(rest < 64 * 1500 && rest >= 640, 'and no more, but for what is not marked: ' + rest);
a.instanceMatrix.array[5] = 7;
a.instanceMatrix.needsUpdate = true;
assert(frame() >= 64000, 'changed: sent again');
assert.equal(frame(), rest);
// fewer of them, then more without a new version
b.count = 100;
b.instanceMatrix.array[0] = 3;
b.instanceMatrix.needsUpdate = true;
frame();
b.count = 500;
frame();
assert.equal(frame(), rest);
// so much that the buffer grows in the middle of a frame, and stays
add(200000, false);
const big = add(150000, true);
for (let i = 0; i < 4; i++) frame();
assert(frame() < 64 * 300000, 'the 150000 are not sent again');
big.visible = false;
// things that come, change and go for long enough that the old ones' places are given away
for (let i = 0; i < 2000; i++) {
  if (i % 97 === 0) add(1 + ((Math.random() * 3000) | 0), true);
  if (i % 131 === 0) scene.remove(things[(3 + Math.random() * (things.length - 3)) | 0]);
  if (i % 11 === 0) {
    const o = things[(Math.random() * things.length) | 0];
    o.count = 1 + ((Math.random() * (o.instanceMatrix.count - 1)) | 0);
    o.instanceMatrix.array[(Math.random() * 16) | 0] = Math.random();
    o.instanceMatrix.needsUpdate = true;
  }
  if (i % 50 === 0 || i > 1900) frame();
  else r.clear(), r.render(scene, camera), r.endFrame();
}
assert(r.stay.used < 64 * 250000, 'places are given back: ' + r.stay.used);

// ---- things drawn one by one in an order of their own: what is as it was is not prepared again ----
for (const o of [...scene.children]) scene.remove(o);
things.length = 0;
{
  const looks = [1, 2, 3].map(() => Object.assign(new THREE.ShaderMaterial(), { name: 'solid', uniforms: { v: { value: 0 } } }));
  for (let k = 0; k < 60; k++) {
    const o = add(1 + (k % 9), true);
    o.matrixAutoUpdate = false;
    o.material = looks[k % 3];
    o.geometry = geo.clone();
    o.geometry.setAttribute('instanceTint', new THREE.InstancedBufferAttribute(new Float32Array(o.count * 4).map(Math.random), 4));
    o.geometry.attributes.instanceTint.gpuStays = true;
  }
  const check = () => {
    drawn.clear();
    let last = null;
    const { drawRun } = r;
    r.drawRun = function (...a) {
      drawRun.apply(this, a);
      last = { sig: this.sigOut.slice() };
    };
    r.clear();
    r.render(scene, camera);
    r.endFrame();
    r.drawRun = drawRun;
    const card = new Float32Array(r.arenaObj.buffer.mem.buffer),
      u = new Uint32Array(r.pslots.buffer.mem.buffer),
      f = new Float32Array(u.buffer),
      ind = new Uint32Array(r.indirect.buffer.mem.buffer),
      on = things.filter(o => o.visible && o.geometry !== geo);
    const inOrder = on
      .map(o => [last.sig.findIndex((x, i) => i % 9 === 2 && x === slotOf.get(o)), o.renderOrder])
      .sort((a, b) => a[0] - b[0]);
    assert(
      inOrder.every(([i, k], n) => i >= 0 && (!n || k >= inOrder[n - 1][1])),
      'each is drawn, and in the order it has now'
    );
    on.forEach(o => {
      const slot = slotOf.get(o),
        at = slot * 64;
      assert.equal(ind[slot * 5 + 1], o.count);
      assert.equal(ind[slot * 5], Math.min(36, o.geometry.drawRange.count));
      const where = last.sig.findIndex((x, i) => i % 9 === 2 && x === slot) + 4;
      assert.deepEqual(last.sig.slice(where, where + 3), [o.count, 0, ind[slot * 5]], 'what is kept has the numbers it is drawn with');
      assert.deepEqual(card.subarray(u[at + 60] * 4, u[at + 60] * 4 + o.count * 16), o.instanceMatrix.array.subarray(0, o.count * 16));
      assert.deepEqual(
        card.subarray(u[at + 61] * 4, u[at + 61] * 4 + o.count * 4),
        o.geometry.attributes.instanceTint.array.subarray(0, o.count * 4)
      );
      assert.equal(f[at + 32], o.material.uniforms.v.value);
    });
    return drawn.size;
  };
  check();
  check();
  assert.equal(check(), 0, 'none is prepared again');
  for (let i = 0; i < 400; i++) {
    const o = things[(Math.random() * 60) | 0],
      what = i % 8;
    if (what === 0) o.visible = !o.visible;
    if (what === 1) o.renderOrder = -Math.random();
    if (what === 2) o.count = 1 + ((Math.random() * o.instanceMatrix.count) | 0);
    if (what === 3) (o.instanceMatrix.array[2] = i), (o.instanceMatrix.needsUpdate = true);
    if (what === 4) looks[i % 3].uniforms.v.value = i;
    if (what === 5) o.geometry.setDrawRange(0, i % 3 ? 6 : Infinity);
    if (what === 6 && i % 5 === 0) o.geometry.dispose();
    if (what === 7 && i % 3 === 0) o.material = looks[i % 3];
    // (the buffer grows for things that come, and those that stay as they were are not asked for again)
    if (i % 100 === 50) add(100000 * (1 + i / 50), i % 200 === 50);
    if (i % 100 === 60) scene.remove(things.pop());
    check();
  }
  check();
  assert.equal(check(), 0);
}
for (const o of [...scene.children]) scene.remove(o);
things.length = 0;

// ---- those whose places are vertex buffers: the same, and each is drawn with its own numbers ----
{
  for (let k = 0; k < 40; k++) {
    const o = add(1 + (k % 9), true);
    o.matrixAutoUpdate = false;
    o.material = Object.assign(new THREE.ShaderMaterial(), { name: 'leaves', uniforms: { v: { value: 0 } } });
    o.geometry = geo.clone();
    o.geometry.setAttribute('seen', new THREE.InstancedBufferAttribute(new Float32Array(o.count).map(Math.random), 1));
    o.geometry.attributes.seen.gpuStays = true;
    o.renderOrder = k;
  }
  const check = () => {
    drawn.clear();
    log = [];
    r.clear();
    r.render(scene, camera);
    r.endFrame();
    const held = log.flatMap(p => p.held).filter(v => v.length === 3),
      on = things
        .filter(o => o.visible && o.geometry !== geo)
        .sort((x, y) => x.renderOrder - y.renderOrder || x.material.id - y.material.id);
    assert.equal(held.length, on.length);
    on.forEach((o, i) => {
      for (const [k, a] of [o.instanceMatrix, o.geometry.attributes.seen].entries()) {
        const [b, at] = held[i][k + 1],
          n = o.count * a.itemSize;
        assert.deepEqual(new Float32Array(b.mem.buffer, at, n), a.array.subarray(0, n));
      }
    });
    return drawn.size;
  };
  for (let i = 0; i < 4; i++) check();
  assert.equal(check(), 0, 'none is prepared again');
  const made = r.bundlesMade;
  check();
  assert.equal(r.bundlesMade, made, 'nor is what they are drawn from');
  for (let i = 0; i < 400; i++) {
    const o = things[(Math.random() * 40) | 0],
      what = i % 6;
    if (what === 0) o.visible = !o.visible;
    if (what === 1) o.renderOrder = Math.random() * 40;
    if (what === 2) o.count = 1 + ((Math.random() * o.instanceMatrix.count) | 0);
    if (what === 3) (o.instanceMatrix.array[2] = i), (o.instanceMatrix.needsUpdate = true);
    if (what === 4) (o.geometry.attributes.seen.array[0] = i), (o.geometry.attributes.seen.needsUpdate = true);
    if (what === 5 && i % 5 === 0) (r.stays = !r.stays), r.stay.gen++;
    if (i % 100 === 50) add(150000 * (1 + i / 50), i % 200 === 50);
    if (i % 100 === 60) scene.remove(things.pop());
    check();
  }
}
for (const o of [...scene.children]) scene.remove(o);
things.length = 0;

// ---- the battle is left and another draws with the same renderer: nothing of the first is held, and all is drawn ----
{
  const old = [add(150000, true), add(9, true)];
  for (let i = 0; i < 3; i++) frame();
  assert(r.stay.used >= 150000 * 64);
  scene.remove(...old);
  r.forget();
  assert.equal(r.stay.used, 0);
  assert.equal(r.stay.at.size, 0);
  add(20, true);
  add(30, false);
  for (let i = 0; i < 4; i++) frame();
  assert(r.arenaObj.cap < 150000 * 64, 'nor is there room for it any more');
  for (const o of [...scene.children]) scene.remove(o);
  things.length = 0;
}

// ---- a block: drawn from bundles kept, the same things in the same numbers as without it ----
for (const o of [...scene.children]) scene.remove(o);
things.length = 0;
const block = new THREE.Group(),
  looks = [1, 2, 3].map(() => Object.assign(new THREE.ShaderMaterial(), { name: 'solid', uniforms: { v: { value: 0 } } })),
  tinted = (many, k) => {
    const o = add(many, true);
    o.material = looks[k % 3];
    o.geometry = geo.clone();
    o.geometry.setAttribute('instanceTint', new THREE.InstancedBufferAttribute(new Float32Array(many * 4).map(Math.random), 4));
    o.geometry.attributes.instanceTint.gpuStays = true;
    o.visible = k % 4 !== 0;
    block.add(o);
    return o;
  };
block.gpuBlock = { version: 0, layout: 0 };
scene.add(block);
for (let k = 0; k < 700; k++) tinted(1 + (k % 9), k);
const plays = [],
  play = r.blockRun;
r.blockRun = function (...a) {
  const run = play.apply(this, a);
  if (plays.at(-1) !== run) plays.push(run);
  return run;
};
// What a block's picture was drawn with, from what the card holds.
const seenNow = () => {
  plays.length = 0;
  sent = 0;
  drawn.clear();
  r.clear();
  r.render(scene, camera);
  r.endFrame();
  if (!plays.length) return null;
  const card = new Float32Array(r.arenaObj.buffer.mem.buffer),
    slots = r.pslots.buffer.mem,
    at = new Uint32Array(slots.buffer),
    f = new Float32Array(slots.buffer),
    recs = new Map(),
    blockLooks = r.blockReady(block);
  assert.equal(plays.length, 1, 'a block is drawn as one');
  plays.forEach((st, i) => {
    assert(
      blockLooks[i].kids.every((o, k, all) => !k || o.material.id >= all[k - 1].material.id),
      'in the order of the materials'
    );
    blockLooks[i].kids.forEach((o, k) => recs.set(o, st.parts[Math.floor(k / 256)].recs[k % 256]));
    assert.deepEqual(
      st.bundles.flatMap(q => q.many),
      blockLooks[i].kids.filter(o => o.visible && o.count > 0).map(o => o.count),
      'only what is seen, and drawn directly: a draw whose number the card reads costs it many times as much'
    );
  });
  let many = 0;
  for (const o of block.children) {
    const rec = recs.get(o),
      n = o.visible ? o.count : 0;
    if (!rec) {
      assert(!n, 'a thing that is seen is there');
      continue;
    }
    assert.equal(rec.instances, n, 'as many as there are');
    if (!n) continue;
    many++;
    const u = at.subarray(rec.slot * 64, rec.slot * 64 + 64);
    assert.deepEqual(card.subarray(u[60] * 4, u[60] * 4 + n * 16), o.instanceMatrix.array.subarray(0, n * 16));
    assert.deepEqual(card.subarray(u[61] * 4, u[61] * 4 + n * 4), o.geometry.attributes.instanceTint.array.subarray(0, n * 4));
    assert.equal(f[rec.slot * 64 + 32], o.material.uniforms.v.value, 'its look as it is now');
  }
  return many;
};
assert.equal(seenNow(), null, 'as a plain group while its places are on their way');
assert.equal(seenNow(), 525);
let made = r.bundlesMade;
drawn.clear();
assert.equal(seenNow(), 525);
assert.equal(r.bundlesMade, made, 'nothing is made again');
assert.equal(drawn.size, 0, 'nor prepared');
assert.equal(sent, 0, 'nor sent');
looks[1].uniforms.v.value = 5;
assert.equal(seenNow(), 525);
assert.equal(r.bundlesMade, made);
// swapping a child's material and bumping layout regroups the block cleanly
block.children[1].material = looks[0];
block.gpuBlock.layout++;
block.gpuBlock.version++;
assert.equal(seenNow(), 525);
for (let i = 0; i < 300; i++) {
  if (i % 3 === 0) {
    for (let k = 0; k < 40; k++) {
      const o = block.children[(Math.random() * block.children.length) | 0];
      o.visible = Math.random() > 0.3;
      o.count = 1 + ((Math.random() * o.instanceMatrix.count) | 0);
      o.instanceMatrix.array[3] = Math.random();
      o.geometry.attributes.instanceTint.array[1] = Math.random();
      o.instanceMatrix.needsUpdate = o.geometry.attributes.instanceTint.needsUpdate = true;
    }
    block.gpuBlock.version++;
  }
  if (i % 40 === 20) add(20000 + i * 300, i % 80 === 20);
  if (i === 150) tinted(5, 1);
  if (i % 29 === 0) looks[i % 3].uniforms.v.value = i;
  seenNow();
}
assert.notEqual(seenNow(), null);
let grown = 0;
const { makeArena } = r;
r.makeArena = function (n) {
  if (!this.pass) grown++;
  return makeArena.call(this, n);
};
// and grows while nothing of the block changes
for (let i = 0; i < 4; i++) {
  add([40000, 300000, 700000, 1500000][i], true);
  for (let k = 0; k < 4; k++) assert.notEqual(seenNow(), null);
}
assert(grown > 0, 'and before a frame has begun');
// what is see-through, and what does not write or test depth, is never part of one: it keeps its place among all that is drawn
{
  const like = extra => Object.assign(new THREE.ShaderMaterial(), { name: 'solid', uniforms: { v: { value: 0 } } }, extra),
    adds = { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor },
    glow = like({ transparent: true, depthWrite: false, ...adds }),
    blended = like({ transparent: true, depthWrite: false }),
    pieces = [-10, -30, -50].map(z => {
      const o = tinted(2, 1);
      for (let i = 0; i < 2; i++) o.setMatrixAt(i, new THREE.Matrix4().setPosition(0, 0, z));
      o.computeBoundingSphere();
      return o;
    }),
    // what is drawn, in its order, and whether the block was drawn as one
    draw = isBundled => {
      r.bundles = isBundled;
      plays.length = 0;
      r.clear();
      r.render(scene, camera);
      r.endFrame();
      r.bundles = true;
      return [r.lists.transparent.map(({ object }) => object), r.lists.opaque.map(({ object }) => object), plays.length];
    },
    cases = {
      'one that adds': [glow, glow, glow],
      'one alpha blended': [blended, blended, blended],
      'one that writes depth': Array(3).fill(like({ transparent: true })),
      'glow, blended, glow': [glow, blended, glow],
      'a solid one that writes no depth': Array(3).fill(like({ depthWrite: false })),
      'a solid one that does not test it': Array(3).fill(like({ depthTest: false }))
    };
  camera.position.set(0, 0, 0);
  camera.updateMatrixWorld();
  for (const ball of [new THREE.Sphere(new THREE.Vector3(), 1000), undefined])
    for (const [name, materials] of Object.entries(cases)) {
      const what = `${name}${ball ? '' : ' (without a ball)'}`;
      materials.forEach((material, i) => (pieces[i].material = material));
      block.gpuBlock.ball = ball;
      block.gpuBlock.layout++;
      block.gpuBlock.version++;
      for (let i = 0; i < 3; i++) draw(true);
      const [clear, solid, played] = draw(true),
        plain = draw(false);
      assert.equal(played, 0, `${what}: not in a block`);
      assert.deepEqual(
        clear.map(({ id }) => id),
        plain[0].map(({ id }) => id),
        `${what}: in the order as without bundles`
      );
      assert.deepEqual(
        solid.map(({ id }) => id),
        plain[1].map(({ id }) => id),
        `${what}: the solid ones too`
      );
      if (materials[0].transparent) assert.deepEqual(clear, [...pieces].reverse(), `${what}: the farthest first`);
      else for (const piece of pieces) assert(solid.includes(piece), `${what}: drawn for itself`);
    }
  for (const piece of pieces) (piece.material = looks[0]), block.remove(piece), things.splice(things.indexOf(piece), 1);
  delete block.gpuBlock.ball;
  block.gpuBlock.layout++;
  block.gpuBlock.version++;
}
// a material that is hidden, which no version tells, takes its things out in the next frame and brings them back when it is shown
{
  for (let i = 0; i < 3; i++) seenNow();
  const all = () => {
      plays.length = 0;
      r.clear();
      r.render(scene, camera);
      r.endFrame();
      return plays[0].bundles.flatMap(({ many }) => many);
    },
    countsOf = hidden =>
      r
        .blockReady(block)[0]
        .kids.filter(o => o.visible && o.count && o.material !== hidden)
        .map(o => o.count);
  assert.deepEqual(all(), countsOf(null));
  for (const hidden of [looks[1], null, looks[2], null]) {
    for (const look of looks) look.visible = look !== hidden;
    assert.deepEqual(all(), countsOf(hidden), hidden ? 'what is hidden is not drawn' : 'what is shown again is there');
    made = r.bundlesMade;
    assert.deepEqual(all(), countsOf(hidden));
    assert.equal(r.bundlesMade, made, 'nothing is recorded while nothing changes');
  }
}
// one with bones, whose place on the card is another in every frame, makes the group a plain one (kept, its pieces were torn apart from the next frame on)
const limb = tinted(1, 1);
limb.material = Object.assign(new THREE.ShaderMaterial(), { name: 'limbs', defines: {} });
limb.material.userData.bones = new Float32Array(16 * 24).map(Math.random);
for (let i = 0; i < 6; i++) {
  limb.material.userData.bones[i] = i;
  // (others come first, so that the bones' place moves)
  add(50 + i * 300, false).renderOrder = -1;
  drawn.clear();
  r.clear();
  r.render(scene, camera);
  r.endFrame();
  assert(drawn.has(limb), 'a thing with bones is prepared in every frame');
  const u = new Uint32Array(r.pslots.buffer.mem.buffer).subarray(drawn.get(limb) * 64, drawn.get(limb) * 64 + 64),
    card = new Float32Array(r.arenaObj.buffer.mem.buffer);
  assert.deepEqual(card.subarray(u[62] * 4, u[62] * 4 + 384), limb.material.userData.bones, 'its bones as they are now');
}
block.remove(limb);
for (let i = 0; i < 3; i++) seenNow();
assert.notEqual(seenNow(), null, 'without it they are kept again');
// what is not fit for it makes the group a plain one
add(1, false);
block.add(things.at(-1));
assert.equal(seenNow(), null);
console.log('gpu stays ok');
process.exit(0);
