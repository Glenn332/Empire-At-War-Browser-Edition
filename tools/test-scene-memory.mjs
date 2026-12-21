// Synthetic (--without-game) test for generation mark-and-sweep scene cache eviction with stale LRU budgets.
// Verifies: shared assets survive switches, stale entries survive within byte/count budgets, oldest stale entries
// are evicted first beyond budget, pinned current-gen entries are never evicted, evicted textures remain restorable
// through GPURenderer (never blank), in-flight fetches evicted mid-load stay safe, evicted geometries are removed
// from model.js's perModel cache, tex.userData.gpuBytes survives releasePictures, and sky atlas disposal works.
// Fails on origin/main (where scenecache.js does not exist and caches retain every scene forever).
import assert from 'node:assert/strict';
import * as THREE from '../public/vendor/three/build/three.module.js';

function makeDDS(r, g, b, a = 255) {
  const buf = new ArrayBuffer(132);
  const h = new Uint32Array(buf, 0, 32);
  h[0] = 0x20534444;
  h[3] = h[4] = 1;
  h[22] = 32;
  h[23] = 0x000000ff;
  h[24] = 0x0000ff00;
  h[25] = 0x00ff0000;
  h[26] = 0xff000000;
  new Uint8Array(buf, 128, 4).set([r, g, b, a]);
  return buf;
}

const fetches = [];
let holdNext = null;
globalThis.fetch = async url => {
  const s = String(url);
  fetches.push(s);
  if (holdNext && s.toUpperCase().includes(holdNext.match)) {
    const p = holdNext.promise;
    holdNext = null;
    await p;
  }
  if (s.toLowerCase().endsWith('.dds')) return new Response(makeDDS(200, 100, 50, 255));
  return new Response(null, { status: 404 });
};

globalThis.GPUTextureUsage ||= { COPY_SRC: 1, COPY_DST: 2, TEXTURE_BINDING: 4, STORAGE_BINDING: 8, RENDER_ATTACHMENT: 16 };
globalThis.GPUBufferUsage ||= {
  MAP_READ: 1,
  MAP_WRITE: 2,
  COPY_SRC: 4,
  COPY_DST: 8,
  INDEX: 16,
  VERTEX: 32,
  UNIFORM: 64,
  STORAGE: 128,
  INDIRECT: 256
};
globalThis.GPUShaderStage ||= { VERTEX: 1, FRAGMENT: 2, COMPUTE: 4 };
if (!globalThis.navigator?.gpu) {
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { ...globalThis.navigator, gpu: { getPreferredCanvasFormat: () => 'bgra8unorm' } }
  });
}

const { GPURenderer } = await import('../public/js/gpu/renderer.js');
const { loadTexture, eachTextureReady, touchTexture, adoptTexture, TEXTURE_STALE_BUDGET } = await import('../public/js/dds.js');
const { advanceSceneGeneration, currentGeneration, sweepSceneCaches, sceneCacheStats, SceneCache } = await import(
  '../public/js/scenecache.js'
);
const { loadALA } = await import('../public/js/ala.js');
const { buildModel } = await import('../public/js/model.js');
const { clearSkyAtlas, renderSkyAtlas, skyTarget } = await import('../public/js/skyreflect.js');

function makeFakeDevice() {
  const live = new Set();
  const track = (kind, desc) => {
    const res = {
      kind,
      size: desc.size,
      destroyed: false,
      createView: () => ({ of: res }),
      destroy() {
        if (this.destroyed) return;
        this.destroyed = true;
        live.delete(this);
      }
    };
    live.add(res);
    return res;
  };
  const device = {
    limits: { maxTextureDimension2D: 8192 },
    lost: new Promise(() => {}),
    addEventListener() {},
    destroy() {},
    queue: { writeTexture() {}, writeBuffer() {}, submit() {}, onSubmittedWorkDone: async () => {} },
    createBindGroupLayout: () => ({}),
    createBindGroup: () => ({}),
    createSampler: () => ({}),
    createShaderModule: () => ({}),
    createRenderPipeline: () => ({ getBindGroupLayout: () => ({}) }),
    createTexture: desc => track('tex', desc),
    createBuffer: desc => track('buf', desc),
    createCommandEncoder: () => ({ finish: () => ({}) })
  };
  const canvas = {
    width: 1,
    height: 1,
    style: {},
    getContext: type => (type === 'webgpu' ? { configure() {}, getCurrentTexture: () => track('tex', { size: [1, 1, 1] }) } : null)
  };
  return { device, canvas, live };
}

// 1. Stale-entry byte-budgeted LRU: stale survives within budget, oldest evicted first past it,
// get/touch/set promote to MRU, and pinned entries are never evicted even over budget.
{
  const evicted = [];
  const lru = new SceneCache('testLRU', {
    staleBudget: 200,
    sizeOf: v => v.bytes,
    onEvict: (_v, k) => evicted.push(k)
  });
  lru.set('a', { bytes: 100 });
  lru.set('b', { bytes: 100 });
  lru.set('c', { bytes: 100 });
  advanceSceneGeneration();
  // Promote 'a' to MRU in current gen while 'b' and 'c' are stale (200 bytes <= 200 budget).
  lru.get('a');
  lru.sweep();
  assert.deepEqual(evicted, [], 'stale entries survive within budget');
  assert.equal(lru.size, 3);

  // Next gen: 'b' is oldest stale, 'c' second, 'a' newest stale; 300 > 200 -> only 'b' evicted.
  advanceSceneGeneration();
  lru.set('pin1', { bytes: 150 });
  lru.set('pin2', { bytes: 150 }); // pinned bytes alone (300) exceed budget (200)
  lru.sweep();
  assert.deepEqual(evicted, ['b'], 'oldest stale entry evicted first past budget');
  assert.equal(lru.has('c'), true);
  assert.equal(lru.has('a'), true);
  assert.equal(lru.has('pin1'), true, 'pinned entries are never evicted even past budget');
  assert.equal(lru.has('pin2'), true, 'pinned entries are never evicted even past budget');

  // Promoting 'c' makes 'a' the oldest stale; adding 'd' stale pushes stale over budget -> 'a' evicted.
  advanceSceneGeneration();
  lru.touch('c');
  advanceSceneGeneration();
  lru.sweep(); // pin1/pin2 (300) + c (100) + a (100) = 500 > 200
  assert.deepEqual(evicted.slice(1), ['a', 'pin1', 'pin2'], 'eviction follows exact LRU order');
  assert.equal(lru.has('c'), true, 'promoted entry survives');
}

// 2. Texture gpuBytes survives releasePictures, and default sweep keeps stale textures within budget.
{
  const { device, canvas } = makeFakeDevice();
  const gpu = new GPURenderer(device, canvas);

  assert.ok(TEXTURE_STALE_BUDGET >= 128 * 1048576 && TEXTURE_STALE_BUDGET <= 512 * 1048576);
  const shared = loadTexture('shared_hull');
  const old = loadTexture('old_tex');
  await eachTextureReady(t => gpu.sent(t));
  const gpuBytesBefore = old.userData.gpuBytes;
  assert.ok(gpuBytesBefore > 0, 'gpuBytes computed from texture dimensions and format');
  assert.equal(old.image?.data, undefined, 'releasePictures stripped pixel buffer after upload');
  assert.equal(old.userData.gpuBytes, gpuBytesBefore, 'gpuBytes survives releasePictures');

  const sharedHandle = gpu.texture(shared).tex;
  advanceSceneGeneration();
  assert.equal(loadTexture('shared_hull'), shared, 'shared texture reused across consecutive scenes');
  touchTexture(shared);
  sweepSceneCaches();
  assert.equal(sharedHandle.destroyed, false, 'shared GPU copy preserved');
  assert.equal(sceneCacheStats().textures >= 2, true, 'small stale texture stays resident within byte budget');

  // Real in-flight-after-sweep path (dds.js: textures.peek(key) !== tex):
  let release;
  holdNext = { match: 'INFLIGHT_TEX', promise: new Promise(r => (release = r)) };
  const inflight = loadTexture('inflight_tex');
  // Push stale bytes past TEXTURE_STALE_BUDGET so the real textures cache evicts inflight mid-fetch.
  inflight.userData.gpuBytes = TEXTURE_STALE_BUDGET + 1;
  advanceSceneGeneration();
  sweepSceneCaches();
  assert.notEqual(loadTexture('inflight_tex'), inflight, 'inflight was really evicted from textures cache');
  // Re-evict the replacement (wait: we can just use another key or release inflight now).
  release();
  await inflight.userData.ready;
  assert.equal(inflight.mipmaps?.[0]?.data || inflight.image?.data, undefined, 'evicted in-flight texture drops decoded pixels');
  assert.equal(typeof inflight.onUpdate, 'function', 'evicted in-flight texture keeps releasePictures');
  const inflightBefore = fetches.length;
  assert.equal(gpu.texture(inflight).tex, undefined, 'evicted in-flight texture restores via gpu.texture()');
  await inflight.userData.pictures;
  assert.ok(fetches.length > inflightBefore, 'gpu.texture() re-fetched evicted in-flight texture');
  const inflightRestored = gpu.texture(inflight);
  assert.equal(!!(inflightRestored.tex && !inflightRestored.tex.destroyed), true, 'restored in-flight texture uploads cleanly');

  // Re-adoption when materialCache outlives an evicted FileTexture (both absent and reloaded branches).
  const makeMatModel = baseTex => ({
    bones: [{ name: 'root', parent: -1, visible: true, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0] }],
    proxies: [],
    meshes: [
      {
        name: 'm0',
        bone: 0,
        visible: true,
        subs: [
          {
            geometry: {
              nVerts: 3,
              nPrims: 1,
              stride: 12,
              format: 'F3',
              vertices: { pos: new Float32Array([99, 0, 0, 100, 0, 0, 99, 1, 0]) },
              indices: new Uint16Array([0, 1, 2])
            },
            material: { shader: 'meshgloss.fx', params: { BaseTexture: baseTex } }
          }
        ]
      }
    ]
  });
  const matModel = makeMatModel('adopt_tex');
  const inst1 = buildModel(matModel);
  let mat1 = null;
  inst1.root.traverse(o => {
    if (o.isMesh) mat1 = o.material;
  });
  const tex1 = mat1.uniforms.map.value;
  await tex1.userData.ready;
  gpu.sent(tex1);
  const tex1Handle = gpu.texture(tex1).tex;
  // Evict tex1 from the real textures cache while materialCache keeps mat1 alive.
  tex1.userData.gpuBytes = TEXTURE_STALE_BUDGET + 1;
  advanceSceneGeneration();
  sweepSceneCaches();
  assert.equal(tex1Handle.destroyed, true, 'evicted material texture GPU copy freed');
  // Rebuilding hits materialCache, which must re-adopt tex1 into textures (no duplicate, warmed, unpinned).
  const inst2 = buildModel(matModel);
  let mat2 = null;
  inst2.root.traverse(o => {
    if (o.isMesh) mat2 = o.material;
  });
  assert.equal(mat2, mat1, 'materialCache hit');
  assert.equal(mat2.uniforms.map.value, tex1, 'absent evicted texture re-adopted in place');
  assert.equal(loadTexture('adopt_tex'), tex1, 'subsequent loadTexture reuses re-adopted texture without duplicate');
  let warmed = 0;
  await eachTextureReady(t => {
    if (t === tex1) {
      warmed++;
      gpu.sent(t);
    }
  });
  assert.equal(warmed, 1, 're-adopted texture is warmed by eachTextureReady');
  assert.equal(tex1.image?.data, undefined, 're-adopted texture is not pinned with keep=true after upload');
  const reAdoptedHandle = gpu.texture(tex1).tex;
  assert.ok(reAdoptedHandle && !reAdoptedHandle.destroyed, 're-adopted texture has live GPU copy');
  // A future sweep evicts and disposes the re-adopted texture again.
  advanceSceneGeneration();
  sweepSceneCaches();
  assert.equal(reAdoptedHandle.destroyed, true, 're-adopted texture is evicted and disposed on future sweep');

  // Rebind branch: when another loadTexture already replaced the evicted texture, adoptTexture returns the live one.
  const replacement = loadTexture('adopt_tex');
  assert.notEqual(replacement, tex1);
  assert.equal(adoptTexture(tex1), replacement, 'adoptTexture rebinds to live replacement when already reloaded');

  // ownedClones disposal on planet.fx material eviction (without calling material.dispose()).
  const planetModel = {
    bones: [{ name: 'root', parent: -1, visible: true, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0] }],
    proxies: [],
    meshes: [
      {
        name: 'p0',
        bone: 0,
        visible: true,
        subs: [
          {
            geometry: {
              nVerts: 3,
              nPrims: 1,
              stride: 12,
              format: 'F3',
              vertices: { pos: new Float32Array([50, 0, 0, 51, 0, 0, 50, 1, 0]) },
              indices: new Uint16Array([0, 1, 2])
            },
            material: { shader: 'planet.fx', params: { BaseTexture: 'planet_base' } }
          }
        ]
      }
    ]
  };
  let planetMat = null;
  buildModel(planetModel).root.traverse(o => {
    if (o.isMesh) planetMat = o.material;
  });
  const planetClone = planetMat.uniforms.map.value;
  let planetMatDisposed = 0;
  let planetCloneDisposed = 0;
  planetMat.addEventListener('dispose', () => planetMatDisposed++);
  planetClone.addEventListener('dispose', () => planetCloneDisposed++);
  // Push > 160 stale materials past materialCache's staleMaxCount.
  for (let i = 0; i < 165; i++) {
    buildModel(makeMatModel(`filler_mat_${i}`));
  }
  advanceSceneGeneration();
  sweepSceneCaches();
  assert.equal(planetMatDisposed, 0, 'evicting planet material does not call material.dispose()');
  assert.equal(planetCloneDisposed, 1, 'evicting planet material disposes its owned texture clone');

  gpu.dispose();
}

// 3. Evicted geometry in model.js is also removed from geometryCache/perModel so a surviving model
// rebuilds cleanly instead of returning a disposed geometry outside geometryByContent.
{
  const makeTestModel = seed => ({
    bones: [{ name: 'root', parent: -1, visible: true, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0] }],
    proxies: [],
    meshes: [
      {
        name: 'm0',
        bone: 0,
        visible: true,
        subs: [
          {
            geometry: {
              nVerts: 3,
              nPrims: 1,
              stride: 12,
              format: 'F3',
              vertices: { pos: new Float32Array([seed, 0, 0, seed + 1, 0, 0, seed, 1, 0]) },
              indices: new Uint16Array([0, 1, 2])
            },
            material: { shader: 'meshgloss.fx', params: {} }
          }
        ]
      }
    ]
  });

  const firstModel = makeTestModel(0);
  const firstInst = buildModel(firstModel, { headless: true });
  let firstGeo = null;
  firstInst.root.traverse(o => {
    if (o.isMesh) firstGeo = o.geometry;
  });
  assert.ok(firstGeo);
  let disposedCount = 0;
  firstGeo.addEventListener('dispose', () => disposedCount++);

  // Push > 256 unique geometries into the stale generation so the oldest (firstGeo) is evicted.
  // Also verify geometryByContent.size counts total entries, not just shape buckets.
  for (let i = 1; i <= 260; i++) buildModel(makeTestModel(i * 10), { headless: true });
  assert.ok(sceneCacheStats().geometries >= 261, 'geometryByContent.size reports total entry count, not bucket count');
  advanceSceneGeneration();
  sweepSceneCaches();
  assert.equal(disposedCount, 1, 'oldest stale geometry beyond cap is disposed');

  // Rebuilding firstModel must create a fresh BufferGeometry rather than returning disposed firstGeo.
  const rebuilt = buildModel(firstModel, { headless: true });
  let rebuiltGeo = null;
  rebuilt.root.traverse(o => {
    if (o.isMesh) rebuiltGeo = o.geometry;
  });
  assert.ok(rebuiltGeo && rebuiltGeo !== firstGeo, 'evicted geometry removed from geometryCache/perModel');
}

// 4. In-flight loadALA evicted before resolving does not overwrite a newer cache entry.
{
  let release;
  holdNext = { match: 'STALE_ANIM', promise: new Promise(r => (release = r)) };
  const oldP = loadALA('stale_anim.ala');
  advanceSceneGeneration();
  // Create > 96 stale anims to push stale_anim past the stale cap.
  for (let i = 0; i < 98; i++) loadALA(`filler_${i}.ala`);
  advanceSceneGeneration();
  sweepSceneCaches();
  const newP = loadALA('stale_anim.ala');
  assert.notEqual(oldP, newP);
  release();
  await Promise.all([oldP, newP]);
  assert.equal(loadALA('stale_anim.ala'), await newP, 'newer entry is not overwritten by stale in-flight load');
}

// 5. clearSkyAtlas() disposes its render target.
{
  const dummyRenderer = {
    getRenderTarget: () => null,
    autoClear: true,
    setRenderTarget() {},
    clear() {},
    render() {}
  };
  renderSkyAtlas(dummyRenderer, { children: [] });
  const rt = skyTarget();
  assert.ok(rt);
  let rtDisposed = 0;
  rt.addEventListener('dispose', () => rtDisposed++);
  clearSkyAtlas();
  assert.equal(rtDisposed, 1, 'clearSkyAtlas disposes the sky atlas target');
  assert.equal(skyTarget(), null);
}

console.log('ok: scene-memory');
