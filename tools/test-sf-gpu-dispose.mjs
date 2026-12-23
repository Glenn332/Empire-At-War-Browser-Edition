// Synthetic (--without-game) test proving GPURenderer frees texture and geometry GPU resources on dispose(),
// defers destruction while a command encoder is open, leaves surviving objects untouched, and never strongly
// pins undisposed objects (500-texture GC check). Built through the real GPURenderer constructor.
import assert from 'node:assert/strict';
import * as THREE from '../public/vendor/three/build/three.module.js';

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

function makeFakeDevice() {
  const live = new Set();
  const stats = { textures: 0, buffers: 0, destroyed: 0, writes: 0 };
  const track = (kind, desc) => {
    const res = {
      kind,
      size: desc.size,
      destroyed: false,
      createView: () => ({ kind: 'view', of: res }),
      destroy() {
        if (this.destroyed) return;
        this.destroyed = true;
        stats.destroyed++;
        live.delete(this);
      }
    };
    live.add(res);
    if (kind === 'tex') stats.textures++;
    else stats.buffers++;
    return res;
  };
  const device = {
    limits: { maxTextureDimension2D: 8192 },
    lost: new Promise(() => {}),
    addEventListener() {},
    destroy() {},
    queue: {
      writeTexture() {
        stats.writes++;
      },
      writeBuffer() {
        stats.writes++;
      },
      submit() {},
      onSubmittedWorkDone: async () => {}
    },
    createBindGroupLayout: () => ({}),
    createBindGroup: () => ({}),
    createSampler: () => ({}),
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
  return { device, canvas, live, stats };
}

// 1. Dispose frees texture and geometry (vertex + index) GPU resources, keeps survivors untouched,
// and assigns monotonic gens across texture disposal and re-upload.
{
  const { device, canvas, live } = makeFakeDevice();
  const gpu = new GPURenderer(device, canvas);
  gpu.frugal = true; // (as render.js sets it while a starfighter mode is drawn)
  const baseLive = new Set(live);

  const survivorTex = new THREE.DataTexture(new Uint8Array([1, 2, 3, 4]), 1, 1, THREE.RGBAFormat);
  survivorTex.needsUpdate = true;
  const victimTex = new THREE.DataTexture(new Uint8Array([9, 8, 7, 6]), 1, 1, THREE.RGBAFormat);
  victimTex.needsUpdate = true;

  const sEntry = gpu.texture(survivorTex);
  const vEntry = gpu.texture(victimTex);
  const survivorTexHandle = sEntry.tex;
  const victimTexHandle = vEntry.tex;
  assert.ok(survivorTexHandle && victimTexHandle);
  assert.ok(vEntry.gen > sEntry.gen, 'each uploaded texture receives a unique monotonic gen');

  const pipe = { vertex: [['position', 3]], stride: 12 };
  const survivorGeo = new THREE.BufferGeometry();
  survivorGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3));
  survivorGeo.setIndex(new THREE.BufferAttribute(new Uint16Array([0, 1, 2]), 1));
  const survivorVB = gpu.geometryOf(pipe, survivorGeo);
  const survivorIB = gpu.indexBuffer(survivorGeo.index).buffer;

  const victimGeo = new THREE.BufferGeometry();
  victimGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([2, 0, 0, 3, 0, 0, 2, 1, 0]), 3));
  victimGeo.setIndex(new THREE.BufferAttribute(new Uint16Array([0, 1, 2]), 1));
  const victimVB = gpu.geometryOf(pipe, victimGeo);
  const victimIB = gpu.indexBuffer(victimGeo.index).buffer;

  assert.equal([...live].filter(r => !baseLive.has(r)).length, 6, '2 textures + 2 vertex buffers + 2 index buffers');

  // Dispose victims while no command encoder is open: freed immediately, survivors untouched.
  victimTex.dispose();
  victimGeo.dispose();
  assert.equal(victimTexHandle.destroyed, true, 'texture dispose destroys its GPUTexture');
  assert.equal(victimVB.destroyed, true, 'geometry dispose destroys its vertex GPUBuffer');
  assert.equal(victimIB.destroyed, true, 'geometry dispose destroys its index GPUBuffer');
  assert.equal(survivorTexHandle.destroyed, false, 'surviving texture stays intact');
  assert.equal(survivorVB.destroyed, false, 'surviving geometry vertex buffer stays intact');
  assert.equal(survivorIB.destroyed, false, 'surviving geometry index buffer stays intact');
  assert.equal([...live].filter(r => !baseLive.has(r)).length, 3, 'only surviving resources remain live');

  // Disposing twice is a no-op; re-uploading victimTex works and produces a newer gen.
  victimTex.dispose();
  victimGeo.dispose();
  const reup = gpu.texture(victimTex);
  assert.ok(reup.tex && reup.tex !== victimTexHandle && !reup.tex.destroyed, 'disposed texture re-uploads cleanly');
  assert.ok(reup.gen > vEntry.gen, 're-uploaded texture gets a strictly higher gen');

  // 2. While a command encoder is open, dispose defers destruction to trash until endFrame() submits.
  gpu.begin();
  const deferredTexHandle = reup.tex;
  victimTex.dispose();
  assert.equal(deferredTexHandle.destroyed, false, 'texture waits in trash while encoder is open');
  assert.equal(gpu.trash.includes(deferredTexHandle), true);

  survivorGeo.dispose();
  assert.equal(survivorVB.destroyed, false, 'vertex buffer waits in trash while encoder is open');
  assert.equal(survivorIB.destroyed, false, 'index buffer waits in trash while encoder is open');

  gpu.endFrame();
  assert.equal(deferredTexHandle.destroyed, true, 'deferred texture destroyed after submit');
  assert.equal(survivorVB.destroyed, true, 'deferred vertex buffer destroyed after submit');
  assert.equal(survivorIB.destroyed, true, 'deferred index buffer destroyed after submit');
  assert.equal(survivorTexHandle.destroyed, false, 'still-surviving texture untouched');

  // 3. Disposing the renderer removes its dispose listeners from surviving objects.
  const keptGeo = new THREE.BufferGeometry();
  keptGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3));
  gpu.geometryOf(pipe, keptGeo);
  assert.ok((survivorTex._listeners?.dispose?.length || 0) > 0, 'texture listener is attached while renderer lives');
  assert.ok((keptGeo._listeners?.dispose?.length || 0) > 0, 'geometry listener is attached while renderer lives');
  gpu.dispose();
  assert.equal(survivorTex._listeners?.dispose?.length || 0, 0, 'renderer.dispose() unhooks texture dispose listeners');
  assert.equal(keptGeo._listeners?.dispose?.length || 0, 0, 'renderer.dispose() unhooks geometry dispose listeners');
}

// 3. Undisposed, unreferenced textures are still garbage-collected (no strong tracking Set).
{
  const { device, canvas } = makeFakeDevice();
  const gpu = new GPURenderer(device, canvas);
  gpu.frugal = true; // (as render.js sets it while a starfighter mode is drawn)
  let alive = 500;
  const reg = new FinalizationRegistry(() => {
    alive--;
  });
  for (let i = 0; i < 500; i++) {
    const tex = new THREE.DataTexture(new Uint8Array([i & 255, 0, 0, 255]), 1, 1, THREE.RGBAFormat);
    tex.needsUpdate = true;
    reg.register(tex, i);
    gpu.texture(tex);
  }
  if (globalThis.gc) {
    for (let i = 0; i < 5; i++) {
      globalThis.gc();
      await new Promise(r => setImmediate(r));
    }
    assert.ok(alive < 50, `expected most of 500 unreferenced textures to be GC'd, ${alive} remained alive`);
  } else {
    console.log('note: run with --expose-gc to verify 500-texture collection');
  }
  gpu.dispose();
}

// 4. Shared vertex/index attributes (Case A: instances.js / landinstances.js pool growth after deleting
// attributes/index on old.geometry, and Case B: troopbay.js disposing a loadModel() geometry shared with a pool).
{
  const { device, canvas } = makeFakeDevice();
  const gpu = new GPURenderer(device, canvas);
  gpu.frugal = true; // (as render.js sets it while a starfighter mode is drawn)
  const pipe = { vertex: [['position', 3]], stride: 12 };

  const makePoolGeo = src => {
    const g = new THREE.BufferGeometry();
    for (const k in src.attributes) g.setAttribute(k, src.attributes[k]);
    g.setIndex(src.index);
    return g;
  };

  // Case A: p.src + oldGeo + newGeo share position & index; oldGeo detaches attributes & index before dispose().
  const srcA = new THREE.BufferGeometry();
  srcA.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3));
  srcA.setIndex(new THREE.BufferAttribute(new Uint16Array([0, 1, 2]), 1));
  const oldGeo = makePoolGeo(srcA);
  const newGeo = makePoolGeo(srcA);

  const srcVB = gpu.geometryOf(pipe, srcA);
  const oldVB = gpu.geometryOf(pipe, oldGeo);
  const newVB = gpu.geometryOf(pipe, newGeo);
  assert.equal(oldVB, srcVB);
  assert.equal(newVB, srcVB);
  const srcIB = gpu.indexBuffer(srcA.index, srcA).buffer;
  const oldIB = gpu.indexBuffer(oldGeo.index, oldGeo).buffer;
  const newIB = gpu.indexBuffer(newGeo.index, newGeo).buffer;
  assert.equal(oldIB, srcIB);
  assert.equal(newIB, srcIB);

  for (const k in oldGeo.attributes) oldGeo.deleteAttribute(k);
  oldGeo.setIndex(null);
  oldGeo.dispose();
  assert.equal(srcVB.destroyed, false, 'Case A: detaching and disposing old pool geo keeps shared VB alive');
  assert.equal(srcIB.destroyed, false, 'Case A: detaching and disposing old pool geo keeps shared IB alive');
  assert.equal(gpu.geometryOf(pipe, newGeo), srcVB, 'Case A: new pool geo keeps drawing with live VB');
  assert.equal(gpu.indexBuffer(newGeo.index, newGeo).buffer, srcIB, 'Case A: new pool geo keeps drawing with live IB');

  // Case B: loadModel() geometry shared with an InstancedMesh pool is disposed while pool lives.
  const modelGeo = new THREE.BufferGeometry();
  modelGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([1, 0, 0, 2, 0, 0, 1, 1, 0]), 3));
  modelGeo.setIndex(new THREE.BufferAttribute(new Uint16Array([0, 1, 2]), 1));
  const poolGeo = makePoolGeo(modelGeo);

  const modelVB = gpu.geometryOf(pipe, modelGeo);
  const poolVB = gpu.geometryOf(pipe, poolGeo);
  const modelIB = gpu.indexBuffer(modelGeo.index, modelGeo).buffer;
  const poolIB = gpu.indexBuffer(poolGeo.index, poolGeo).buffer;
  assert.equal(modelVB, poolVB);
  assert.equal(modelIB, poolIB);

  modelGeo.dispose();
  assert.equal(poolVB.destroyed, false, 'Case B: disposing shared loadModel geo keeps pool VB alive');
  assert.equal(poolIB.destroyed, false, 'Case B: disposing shared loadModel geo keeps pool IB alive');
  assert.equal(gpu.geometryOf(pipe, poolGeo), poolVB);
  assert.equal(gpu.indexBuffer(poolGeo.index, poolGeo).buffer, poolIB);

  // Disposing the last live owner frees the buffers and removes them from maps cleanly.
  poolGeo.dispose();
  assert.equal(poolVB.destroyed, true, 'Case B: disposing last owner destroys shared VB');
  assert.equal(poolIB.destroyed, true, 'Case B: disposing last owner destroys shared IB');
  assert.equal(gpu.geos.get(poolGeo.attributes.position), undefined, 'Case B: key removed from geos map');
  assert.equal(gpu.instBufs.get(poolGeo.index), undefined, 'Case B: index removed from instBufs map');

  srcA.dispose();
  assert.equal(srcVB.destroyed, false, 'Case A: newGeo still owns shared VB');
  newGeo.dispose();
  assert.equal(srcVB.destroyed, true, 'Case A: disposing last owner destroys shared VB');
  assert.equal(srcIB.destroyed, true, 'Case A: disposing last owner destroys shared IB');
  assert.equal(gpu.geos.get(srcA.attributes.position), undefined, 'Case A: key removed from geos map');
  assert.equal(gpu.instBufs.get(srcA.index), undefined, 'Case A: index removed from instBufs map');

  gpu.dispose();
}

console.log('ok: gpu-dispose');

// Outside the starfighter modes nothing is freed on dispose() and every frame's values are sent, as before.
{
  const { device, stats } = makeFakeDevice();
  const canvas = { width: 64, height: 64, style: {}, addEventListener() {}, getContext: () => ({ configure() {}, getCurrentTexture: () => ({ createView: () => ({}) }) }) };
  const gpu = new GPURenderer(device, canvas);
  const freed = stats.destroyed,
    tex = {},
    held = { rt: false, tex: { destroy: () => stats.destroyed++ } };
  gpu.textures.set(tex, held);
  gpu.dropTexture(tex);
  assert.ok(gpu.textures.get(tex) === held && stats.destroyed === freed, 'a disposed texture is kept when no starfighter mode is drawn');
  const S = { fam: { block: { fill() {} } }, block: { buffer: {}, f32: new Float32Array(4), frame: -1 } };
  const sends = n => {
    const from = stats.writes;
    for (let i = 0; i < n; i++) {
      gpu.frameNo++;
      gpu.fillBlock(S, {});
    }
    return stats.writes - from;
  };
  assert.equal(sends(3), 3, 'unchanged values are sent every frame');
  gpu.frugal = true;
  assert.equal(sends(3), 1, 'in a starfighter mode they are sent once');
}
