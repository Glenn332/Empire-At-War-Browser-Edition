// Unit tests for WebGPU TBDR bandwidth budget optimizations (no browser required).
import assert from 'node:assert/strict';
import * as THREE from 'three';

globalThis.GPUBufferUsage ||= { VERTEX: 32, INDEX: 16, COPY_DST: 8, STORAGE: 128, UNIFORM: 64 };
globalThis.GPUTextureUsage ||= { COPY_SRC: 1, COPY_DST: 2, TEXTURE_BINDING: 4, STORAGE_BINDING: 8, RENDER_ATTACHMENT: 16 };
globalThis.GPUShaderStage ||= { VERTEX: 1, FRAGMENT: 2, COMPUTE: 4 };
globalThis.GPUColorWrite ||= { RED: 1, GREEN: 2, BLUE: 4, ALPHA: 8, ALL: 15 };
globalThis.window ||= { location: { search: '' } };
globalThis.localStorage ||= { getItem: () => null, setItem() {} };
if (!globalThis.navigator?.gpu) {
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { ...(globalThis.navigator || {}), gpu: { getPreferredCanvasFormat: () => 'bgra8unorm' } }
  });
}
globalThis.document ||= {
  createElement: () => ({
    width: 1000,
    height: 600,
    style: {},
    getContext: () => ({
      configure() {},
      getCurrentTexture: () => ({ width: 1000, height: 600, createView: () => ({ kind: 'swapchain-view' }) })
    })
  })
};

const { env } = await import('../public/js/gpu/env.js');
const { families } = await import('../public/js/gpu/programs.js');
await import('../public/js/gpu/programs-space.js');
const { GPURenderer } = await import('../public/js/gpu/renderer.js');
const { PostFX } = await import('../public/js/game/post.js');
const { ScenePicture } = await import('../public/js/scenepicture.js');
const { gfx } = await import('../public/js/gfx.js');
const { renderGalacticScenes } = await import('../public/js/game/galacticscenes.js');
const { lighting, programSources } = await import('../public/js/model.js');

env.programSources = programSources;
env.lighting = lighting;

function makeMockDevice() {
  const created = { textures: [], passes: [], pipelines: [], modules: [], bundleEncoders: [], buffers: [], copies: [] };
  const makeView = (owner, desc) => ({ owner, desc });
  const device = {
    limits: { maxTextureDimension2D: 8192 },
    features: new Set(['texture-compression-bc', 'float32-filterable']),
    addEventListener() {},
    lost: new Promise(() => {}),
    destroy() {},
    createBindGroupLayout: () => ({}),
    createPipelineLayout: () => ({}),
    createBindGroup: desc => ({ desc }),
    createSampler: desc => ({ desc }),
    createBuffer: desc => {
      const b = { ...desc, size: desc.size, destroy() {} };
      created.buffers.push(b);
      return b;
    },
    createTexture: desc => {
      const t = {
        ...desc,
        destroyed: false,
        createView: vd => makeView(t, vd),
        destroy() {
          this.destroyed = true;
        }
      };
      created.textures.push(t);
      return t;
    },
    createShaderModule: desc => {
      const m = { ...desc, getCompilationInfo: async () => ({ messages: [] }) };
      created.modules.push(m);
      return m;
    },
    createRenderPipeline: desc => {
      created.pipelines.push(desc);
      return { desc, getBindGroupLayout: () => ({}) };
    },
    createRenderPipelineAsync: async desc => {
      created.pipelines.push(desc);
      return { desc, getBindGroupLayout: () => ({}) };
    },
    createRenderBundleEncoder: desc => {
      created.bundleEncoders.push(desc);
      return {
        setBindGroup() {},
        setPipeline() {},
        setVertexBuffer() {},
        setIndexBuffer() {},
        drawIndexedIndirect() {},
        finish: () => ({})
      };
    },
    createCommandEncoder: () => ({
      beginRenderPass: desc => {
        created.passes.push(desc);
        return {
          setViewport() {},
          setBindGroup() {},
          setPipeline() {},
          setStencilReference() {},
          setVertexBuffer() {},
          setIndexBuffer() {},
          draw() {},
          drawIndexed() {},
          drawIndexedIndirect() {},
          executeBundles() {},
          end() {}
        };
      },
      copyTextureToBuffer() {},
      copyTextureToTexture: (from, to) => created.copies.push([from.texture, to.texture]),
      finish: () => ({})
    }),
    queue: {
      writeBuffer() {},
      writeTexture() {},
      copyExternalImageToTexture() {},
      submit() {},
      onSubmittedWorkDone: async () => {}
    }
  };
  return { device, created };
}

function makeRenderer(w = 1920, h = 1080) {
  const { device, created } = makeMockDevice();
  const canvas = {
    width: w,
    height: h,
    style: {},
    getContext: () => ({
      configure() {},
      getCurrentTexture: () => ({
        width: w,
        height: h,
        createView: () => ({ kind: 'swapchain-view', w, h })
      })
    })
  };
  const r = new GPURenderer(device, canvas);
  r.syncPipelines = true;
  r.width = w;
  r.height = h;
  r.cssViewport = [0, 0, w, h];
  r.curViewport = [0, 0, w, h];
  return { r, created };
}

// 1. targetOf(null): 4x MSAA + depth when direct MSAA, 1x direct-to-swapchain without depth when canvasFlat, 1x + depth when antialias=false
{
  const { r, created } = makeRenderer(1920, 1080);
  const directMsaa = r.targetOf(null);
  assert.equal(directMsaa.samples, 4, 'direct canvas defaults to 4x MSAA');
  assert.ok(directMsaa.color, '4x MSAA canvas allocates multisampled color texture');
  assert.ok(directMsaa.depth, 'direct canvas allocates depth texture');

  created.textures.length = 0;
  r.canvasFlat = true;
  const flat = r.targetOf(null);
  assert.equal(flat.samples, 1, 'canvasFlat (PostFX) uses 1x samples on canvas');
  assert.equal(flat.color, null, '1x canvas renders directly to swapchain without intermediate color texture');
  assert.equal(flat.depth, null, 'canvasFlat skips allocating unused canvas depth texture');
  assert.equal(flat.depthFormat, undefined, 'canvasFlat has no depthFormat');
  assert.equal(created.textures.length, 0, 'canvasFlat allocates zero offscreen canvas textures');

  r.canvasFlat = false;
  r.antialias = false;
  const noAa = r.targetOf(null);
  assert.equal(noAa.samples, 1, 'antialias=false uses 1x samples on direct canvas');
  assert.equal(noAa.color, null, '1x non-MSAA canvas skips intermediate color texture');
  assert.ok(noAa.depth, 'direct non-MSAA canvas keeps depth texture');

  // compile() while canvasFlat is true must not allocate MSAA textures,
  // and must preserve hasStencil/depthOnly on the stand-in canvas target descriptor (Blocker 3)
  created.textures.length = 0;
  created.pipelines.length = 0;
  r.canvasFlat = true;
  r.antialias = true;
  const stencilScene = new THREE.Scene();
  const stencilMat = new THREE.MeshBasicMaterial({
    stencilWrite: true,
    stencilFunc: THREE.AlwaysStencilFunc,
    stencilFail: THREE.KeepStencilOp,
    stencilZFail: THREE.KeepStencilOp,
    stencilZPass: THREE.ReplaceStencilOp,
    stencilFuncMask: 0xff,
    stencilWriteMask: 0xff
  });
  stencilScene.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), stencilMat));
  r.compile(stencilScene, new THREE.PerspectiveCamera());
  assert.equal(created.textures.length, 0, 'compile() during canvasFlat allocates zero MSAA textures');
  assert.equal(created.pipelines.length, 1, 'compile() builds stencil pipeline under canvas key');
  assert.equal(created.pipelines[0].depthStencil.format, 'depth24plus-stencil8', 'stand-in canvas target keeps depth24plus-stencil8');
  assert.ok(created.pipelines[0].depthStencil.stencilFront, 'stand-in canvas target preserves stencilFront');
  assert.ok(created.pipelines[0].depthStencil.stencilBack, 'stand-in canvas target preserves stencilBack');
  r.canvasFlat = false;
  const realCanvasT = r.targetOf(null);
  const cachedStencilPipe = r.stateOf(stencilMat).variants.get(realCanvasT.key);
  assert.ok(
    cachedStencilPipe && cachedStencilPipe.some(p => p && p.stencil),
    'stencil pipeline cached under real canvas key has stencil: true'
  );
}

// 2. Depth-only shadow target: 0 color attachments, no stencil, valid WebGPU fragment/targets
{
  const { r, created } = makeRenderer(1024, 1024);
  const shadow = new THREE.WebGLRenderTarget(1024, 1024, { depthBuffer: true });
  shadow.depthOnly = true;
  shadow.depthTexture = new THREE.DepthTexture(1024, 1024);
  const T = r.targetOf(shadow);
  assert.equal(T.depthOnly, true, 'targetOf respects depthOnly');
  assert.equal(T.color, null, 'depthOnly target allocates zero color texture');
  assert.equal(T.format, undefined, 'depthOnly target has undefined color format');
  assert.equal(T.depthFormat, 'depth24plus', 'depthOnly target uses stencil-free depth24plus');
  assert.equal(T.hasStencil, false, 'depthOnly target has no stencil plane');
  assert.equal(r.textures.has(shadow.texture), false, 'depthOnly target does not register a color texture');

  const scene = new THREE.Scene();
  const cam = new THREE.OrthographicCamera(-10, 10, 10, -10, 1, 50);
  cam.position.set(0, 0, 10);
  cam.lookAt(0, 0, 0);
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const basicDepthMat = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
  scene.add(new THREE.Mesh(geo, basicDepthMat));

  created.passes.length = 0;
  created.pipelines.length = 0;
  r.setRenderTarget(shadow);
  r.clear();
  r.render(scene, cam);
  r.endFrame();

  assert.equal(created.passes.length, 1);
  const p = created.passes[0];
  assert.deepEqual(p.colorAttachments, [], 'depthOnly pass has zero colorAttachments');
  assert.equal(p.depthStencilAttachment.depthStoreOp, 'store', 'depthOnly shadow map always stores depth');
  assert.equal('stencilLoadOp' in p.depthStencilAttachment, false, 'depth24plus pass omits stencilLoadOp');
  assert.equal('stencilStoreOp' in p.depthStencilAttachment, false, 'depth24plus pass omits stencilStoreOp');
  assert.equal(created.pipelines.length, 1);
  assert.equal(created.pipelines[0].fragment, undefined, 'non-discard basic shadow shader omits fragment stage');

  // Alpha/discard model depth twin keeps void fragment stage with targets: []
  const modelMat = new THREE.ShaderMaterial({
    vertexShader: programSources.VERT,
    fragmentShader: programSources.DEPTH_FRAG,
    defines: {},
    uniforms: {
      map: { value: null },
      normalMap: { value: null },
      glossMap: { value: null },
      colorization: { value: new THREE.Vector4() },
      tint: { value: new THREE.Vector4() },
      emissive: { value: new THREE.Color() },
      shininess: { value: 16 },
      diffuse: { value: new THREE.Color(1, 1, 1) },
      opacity: { value: 1 },
      specular: { value: new THREE.Color() },
      glow: { value: 0 },
      ghost: { value: 0 },
      dissolve: { value: 0 },
      time: { value: 0 },
      detailScale: { value: 1 },
      alphaRef: { value: 0.5 }
    }
  });
  const modelFam = families.find(f => f.name === 'model');
  assert.ok(modelFam, 'model family exists');
  const depthWgsl = modelFam.code(modelMat, false, { fades: true, depthOnly: true });
  assert.ok(depthWgsl.includes('@fragment fn fs(v: VOut) {'), 'depthOnly model WGSL has void fragment entry point');
  assert.ok(!depthWgsl.includes('-> @location(0)'), 'depthOnly model WGSL has no color output location');
  assert.ok(depthWgsl.includes('discard'), 'depthOnly model WGSL preserves ghost/dissolve discard');

  const unlitModelMat = modelMat.clone();
  unlitModelMat.defines = { UNLIT: true };
  assert.equal(modelFam.depthFragment(unlitModelMat), false, 'UNLIT model omits fragment stage in depthOnly pass');

  // Blocker 1: UNLIT compiled in depth-only shadow pass FIRST must not poison normal pass module cache
  const unlitFresh = modelMat.clone();
  unlitFresh.fragmentShader = programSources.FRAG;
  unlitFresh.defines = { UNLIT: true };
  const unlitDepthKey = modelFam.key(unlitFresh, false, true);
  const unlitColorKey = modelFam.key(unlitFresh, false, false);
  assert.notEqual(unlitDepthKey, unlitColorKey, 'UNLIT depthOnly and normal module keys must differ');
  assert.ok(unlitDepthKey.endsWith('|DO'), 'UNLIT depthOnly module key appends |DO');

  created.pipelines.length = 0;
  const unlitDepthPipe = r.pipeline(r.stateOf(unlitFresh), unlitFresh, false, THREE.FrontSide, false, T);
  assert.ok(unlitDepthPipe.ready);
  assert.equal(created.pipelines[0].fragment, undefined, 'UNLIT depthOnly pipeline omits fragment stage');
  assert.ok(!r.modules.get(unlitDepthKey).code.includes('@fragment fn fs'), 'UNLIT depthOnly module has no fragment entry point');

  const canvasT = r.targetOf(null);
  created.pipelines.length = 0;
  const unlitColorPipe = r.pipeline(r.stateOf(unlitFresh), unlitFresh, false, THREE.FrontSide, false, canvasT);
  assert.ok(unlitColorPipe.ready);
  assert.ok(created.pipelines[0].fragment, 'UNLIT normal pipeline keeps fragment stage after depthOnly compile');
  assert.equal(created.pipelines[0].fragment.entryPoint, 'fs', 'UNLIT normal pipeline uses fs entry point');
  assert.ok(r.modules.get(unlitColorKey).code.includes('@fragment fn fs'), 'UNLIT normal module has valid fs entry point');

  // Blocker 2: d3d9Effect shaders with discard keep void fragment stage with targets: [] in depthOnly pass;
  // d3d9Effect shaders without discard omit fragment stage
  const makeD3d9Mat = (id, wgsl) =>
    new THREE.ShaderMaterial({
      vertexShader: '',
      fragmentShader: '',
      defines: { D3D9_EFFECT: id },
      uniforms: {
        sw_wgsl: { value: wgsl },
        sw_wgslInstanced: { value: wgsl },
        sw_vc: { value: new Float32Array(4) },
        sw_pc: { value: new Float32Array(4) }
      }
    });
  const d3d9DiscardWgsl = `@vertex fn vs() -> VOut { return VOut(); }
@fragment fn fs(v: VOut, @builtin(front_facing) front: bool) -> @location(0) vec4f {
  if (v.pos.x < 0.0) { discard; }
  return vec4f(1.0, 0.0, 0.0, 1.0);
}`;
  const d3d9OpaqueWgsl = `@vertex fn vs() -> VOut { return VOut(); }
@fragment fn fs(v: VOut, @builtin(front_facing) front: bool) -> @location(0) vec4f {
  return vec4f(0.0, 1.0, 0.0, 1.0);
}`;
  const d3d9DiscardMat = makeD3d9Mat('test_discard', d3d9DiscardWgsl);
  const d3d9OpaqueMat = makeD3d9Mat('test_opaque', d3d9OpaqueWgsl);
  const d3d9Fam = families.find(f => f.name === 'd3d9Effect');
  assert.ok(d3d9Fam, 'd3d9Effect family exists');
  assert.equal(d3d9Fam.depthFragment(d3d9DiscardMat), true, 'd3d9Effect with discard keeps fragment in depthOnly');
  assert.equal(d3d9Fam.depthFragment(d3d9OpaqueMat), false, 'd3d9Effect without discard omits fragment in depthOnly');
  assert.notEqual(
    d3d9Fam.key(d3d9DiscardMat, false, true),
    d3d9Fam.key(d3d9DiscardMat, false, false),
    'd3d9Effect keys differ for depthOnly'
  );

  const d3d9DepthWgsl = d3d9Fam.code(d3d9DiscardMat, false, true);
  assert.ok(d3d9DepthWgsl.includes('@fragment fn fs(v: VOut, @builtin(front_facing) front: bool) {'), 'd3d9 depthOnly WGSL has void fs');
  assert.ok(!d3d9DepthWgsl.includes('-> @location(0)'), 'd3d9 depthOnly WGSL strips @location(0) output');
  assert.ok(d3d9DepthWgsl.includes('discard;'), 'd3d9 depthOnly WGSL preserves discard');
  assert.ok(!/return\s+vec4f/.test(d3d9DepthWgsl), 'd3d9 depthOnly WGSL strips return value');

  created.pipelines.length = 0;
  const d3d9DiscardPipe = r.pipeline(r.stateOf(d3d9DiscardMat), d3d9DiscardMat, false, THREE.FrontSide, false, T);
  assert.ok(d3d9DiscardPipe.ready);
  assert.deepEqual(created.pipelines[0].fragment.targets, [], 'd3d9Effect discard depthOnly pipeline uses targets: []');
  assert.equal(created.pipelines[0].fragment.entryPoint, 'fs', 'd3d9Effect discard depthOnly pipeline uses fs entry point');

  created.pipelines.length = 0;
  const d3d9OpaquePipe = r.pipeline(r.stateOf(d3d9OpaqueMat), d3d9OpaqueMat, false, THREE.FrontSide, false, T);
  assert.ok(d3d9OpaquePipe.ready);
  assert.equal(created.pipelines[0].fragment, undefined, 'd3d9Effect without discard omits fragment stage in depthOnly');

  const alphaModelMat = modelMat.clone();
  alphaModelMat.fragmentShader = programSources.FRAG;
  alphaModelMat.defines = { ALPHA: true };
  const alphaDepthWgsl = modelFam.code(alphaModelMat, false, true);
  assert.ok(alphaDepthWgsl.includes('@fragment fn fs(v: VOut) {'), 'depthOnly ALPHA model keeps void fragment stage');
  assert.ok(!alphaDepthWgsl.includes('-> @location(0)'), 'depthOnly ALPHA model has no color output location');
  assert.ok(alphaDepthWgsl.includes('alphaRef'), 'depthOnly ALPHA model preserves alpha cutout discard');

  created.pipelines.length = 0;
  const modelPipe = r.pipeline(r.stateOf(modelMat), modelMat, false, THREE.FrontSide, false, T);
  assert.ok(modelPipe.ready);
  assert.deepEqual(created.pipelines[0].fragment.targets, [], 'depthOnly discard pipeline uses targets: []');
}

// 3. holdResolve & discardDepth behavior (including galacticscenes safety)
{
  const { r, created } = makeRenderer(800, 600);
  const cam = new THREE.PerspectiveCamera(45, 800 / 600, 1, 1000);
  const bg = new THREE.Scene(),
    mid = new THREE.Scene(),
    midfg = new THREE.Scene(),
    main = new THREE.Scene();
  bg.add(new THREE.Object3D());
  mid.add(new THREE.Object3D());
  midfg.add(new THREE.Object3D());
  main.add(new THREE.Object3D());

  created.passes.length = 0;
  renderGalacticScenes(r, cam, main, bg, mid, midfg);
  r.endFrame();
  assert.equal(created.passes.length, 4, 'all 4 galactic scene passes run');
  assert.equal(created.passes[0].colorAttachments[0].resolveTarget, undefined, 'background holds MSAA resolve');
  assert.equal(created.passes[0].depthStencilAttachment.depthStoreOp, 'discard', 'background discards depth before clearDepth');
  assert.equal(created.passes[1].colorAttachments[0].resolveTarget, undefined, 'midground holds MSAA resolve');
  assert.equal(created.passes[1].depthStencilAttachment.depthStoreOp, 'store', 'midground preserves depth for midforeground');
  assert.equal(created.passes[2].colorAttachments[0].resolveTarget, undefined, 'midforeground holds MSAA resolve');
  assert.equal(created.passes[2].depthStencilAttachment.depthStoreOp, 'store', 'midforeground preserves depth for main');
  assert.ok(created.passes[3].colorAttachments[0].resolveTarget, 'main resolves MSAA');
  assert.equal(created.passes[3].depthStencilAttachment.depthStoreOp, 'discard', 'main discards unused final depth');
  assert.equal(created.passes[3].depthStencilAttachment.stencilStoreOp, 'discard', 'main discards unused final stencil');

  // Depth target must NEVER discard depth even if discardDepth is true
  const shadow = new THREE.WebGLRenderTarget(256, 256, { depthBuffer: true });
  shadow.depthTexture = new THREE.DepthTexture(256, 256);
  created.passes.length = 0;
  r.discardDepth = true;
  r.setRenderTarget(shadow);
  r.clear();
  r.render(main, cam);
  r.endFrame();
  r.discardDepth = false;
  r.setRenderTarget(null);
  assert.equal(created.passes[0].depthStencilAttachment.depthStoreOp, 'store', 'depthTexture target never discards depth');
}

// 4. PostFX FXAA gating & canvasFlat sync
{
  const { r, created } = makeRenderer(1280, 720);
  const post = new PostFX(r);
  post.resize(1280, 720);
  post.bloom = true;

  const prevAa = gfx.aa;
  try {
    // 4x MSAA enabled with gfx.aa !== false -> FXAA stays ON (preserving foliage/specular edge smoothing), canvasFlat true
    gfx.aa = true;
    assert.equal(post.begin(), true);
    assert.equal(r.canvasFlat, true, 'PostFX.begin sets canvasFlat when active');
    post.end(new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1));
    assert.equal(post.mCombine.uniforms.smoothing.value, 1, 'FXAA stays enabled when gfx.aa is true even with 4x MSAA');
    r.endFrame();

    // 1x scene target with gfx.aa !== false -> FXAA on
    post.targets.scene.samples = 1;
    post.end(new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1));
    assert.equal(post.mCombine.uniforms.smoothing.value, 1, 'FXAA enabled when scene target is 1x and AA is on');
    r.endFrame();

    // gfx.aa === false -> FXAA off
    gfx.aa = false;
    post.targets.scene.samples = 1;
    post.end(new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1));
    assert.equal(post.mCombine.uniforms.smoothing.value, 0, 'FXAA disabled when gfx.aa is false');
    r.endFrame();

    // PostFX inactive -> canvasFlat reset to false
    post.bloom = false;
    post.heat = false;
    post.finish = null;
    assert.equal(post.begin(), false);
    assert.equal(r.canvasFlat, false, 'PostFX.begin clears canvasFlat when inactive');

    // combine WGSL branches on D.smoothing (does not unconditionally execute smoothEdges)
    const combineFam = families.find(f => f.name === 'combine');
    assert.ok(combineFam, 'combine family exists');
    const combineWgsl = combineFam.code(post.mCombine, false);
    assert.ok(combineWgsl.includes('if (D.smoothing > 0.5)'), 'combine WGSL branches on D.smoothing');
    assert.ok(combineWgsl.includes('if (D.bloom > 0.0) {'), 'combine WGSL guards bloom tap inside branch');
    assert.ok(combineWgsl.includes('if (D.haze > 0.0) {'), 'combine WGSL guards heat tap inside branch');
  } finally {
    gfx.aa = prevAa;
    created.passes.length = 0;
  }
}

// 5. Half-size depth for soft particles, softSplit skip when zero soft instances, pass 2 discards depth
{
  const { r, created } = makeRenderer(1000, 600);
  const cam = new THREE.PerspectiveCamera(45, 1000 / 600, 1, 1000);
  const spriteMat = new THREE.ShaderMaterial({
    uniforms: { map: { value: null }, cloudRange: lighting.cloudRange },
    vertexShader:
      'attribute vec4 center; attribute vec4 tint; varying vec2 vUv; varying vec4 vTint; void main() { vUv = position.xy * 0.5 + 0.5; vTint = tint; }',
    fragmentShader: 'uniform sampler2D map; varying vec2 vUv; varying vec4 vTint; void main() { gl_FragColor = vec4(1.0); }',
    transparent: true,
    depthWrite: false
  });
  const makeSpriteGeo = instanceCount => {
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0]), 3));
    geo.setAttribute('center', new THREE.InstancedBufferAttribute(new Float32Array(4), 4));
    geo.setAttribute('tint', new THREE.InstancedBufferAttribute(new Float32Array(4), 4));
    geo.instanceCount = instanceCount;
    return geo;
  };
  const emptySprite = new THREE.Mesh(makeSpriteGeo(0), spriteMat);
  emptySprite.frustumCulled = false;
  const activeSprite = new THREE.Mesh(makeSpriteGeo(2), spriteMat);
  activeSprite.frustumCulled = false;

  const T = r.targetOf(null);
  assert.equal(
    r.softWanted([{ object: emptySprite, geometry: emptySprite.geometry, material: spriteMat, group: null }], T),
    false,
    'softWanted skips empty InstancedBufferGeometry'
  );
  assert.equal(
    r.softWanted([{ object: activeSprite, geometry: activeSprite.geometry, material: spriteMat, group: null }], T),
    true,
    'softWanted fires for visible non-empty soft sprites'
  );

  const scene = new THREE.Scene();
  scene.add(activeSprite);
  created.passes.length = 0;
  r.discardDepth = true;
  r.render(scene, cam);
  r.endFrame();
  assert.deepEqual(r.targetOf(null).solid.tex.size, [500, 300], 'the depth for soft particles is half as wide and high as the canvas');
  assert.equal(created.passes.length, 3, 'softSplit creates pass1 + copy + pass2');
  assert.equal(created.passes[0].depthStencilAttachment.depthStoreOp, 'store', 'softSplit pass 1 stores depth for copy and pass 2');
  assert.equal(created.passes[2].depthStencilAttachment.depthStoreOp, 'discard', 'softSplit pass 2 discards unused depth');
  assert.equal(created.passes[2].depthStencilAttachment.stencilStoreOp, 'discard', 'softSplit pass 2 discards unused stencil');
  assert.ok(r.softPipes.ms, 'multisampled soft copy pipeline created');
  const softCopyMod = created.modules.find(m => m.code.includes('texture_depth_multisampled_2d'));
  assert.ok(softCopyMod.code.includes('* 2'), 'soft copy shader scales half-res coordinates by 2');
  assert.ok(
    softCopyMod.code.includes('vec2i(1, 0)') && softCopyMod.code.includes('vec2i(0, 1)') && softCopyMod.code.includes('vec2i(1, 1)'),
    'soft copy shader samples full 2x2 block'
  );
  assert.ok(softCopyMod.code.includes('min(min(d00, d10), min(d01, d11))'), 'soft copy shader stores min depth of 2x2 block');
  const spriteWgsl = families.find(f => f.name === 'sprites').code(spriteMat, false);
  assert.ok(spriteWgsl.includes('pos.xy * 0.5'), 'softFade samples the half-size depth at pos.xy * 0.5');
}

// Water takes a picture of what is drawn so far in the middle of the pass: the depth stays for what is drawn after it.
{
  const water = new THREE.ShaderMaterial({
      uniforms: { refraction: { value: null }, under: { value: null }, ripple: { value: null } },
      transparent: true
    }),
    sheet = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), water),
    picture = new ScenePicture(),
    scene = new THREE.Scene().add(sheet),
    cam = new THREE.PerspectiveCamera(45, 1000 / 600, 1, 1000);
  sheet.geometry.setAttribute('depth', new THREE.BufferAttribute(new Float32Array(4), 1));
  sheet.frustumCulled = false;
  sheet.onBeforeRender = drawer => picture.take(drawer);
  for (const antialias of [true, false]) {
    const { r, created } = makeRenderer(1000, 600);
    r.antialias = antialias;
    r.discardDepth = true;
    r.render(scene, cam);
    r.endFrame();
    const passes = created.passes.filter(pass => pass.depthStencilAttachment);
    assert.equal(passes.length, 2, 'the pass goes on after the picture');
    assert.equal(passes[0].depthStencilAttachment.depthStoreOp, 'store', 'with the depth from before');
    assert.equal(passes[1].depthStencilAttachment.depthLoadOp, 'load');
    assert.equal(created.copies.length, antialias ? 0 : 1);
    for (const [from] of created.copies) assert.ok(from, 'without antialiasing the picture is of the canvas itself');
  }
}

// 6. Land terrain WGSL shader loop guards & T.lit.x / T.lit.y active counts
{
  const terrainFam = families.find(f => f.name === 'terrain');
  assert.ok(terrainFam, 'terrain family exists');
  const wgsl = terrainFam.code({ uniforms: {} });
  assert.ok(wgsl.includes('let glowN = i32(T.lit.x);'), 'terrain WGSL reads glowN from T.lit.x');
  assert.ok(wgsl.includes('if (glowN > 0)'), 'terrain WGSL guards glow loop');
  assert.ok(wgsl.includes('for (var i = 0; i < glowN; i++)'), 'terrain WGSL loops up to glowN');
  assert.ok(wgsl.includes('let occN = i32(T.lit.y);'), 'terrain WGSL reads occN from T.lit.y');
  assert.ok(wgsl.includes('if (occN > 0)'), 'terrain WGSL guards occ loop');
  assert.ok(wgsl.includes('for (var i = 0; i < occN; i++)'), 'terrain WGSL loops up to occN');

  const slots = 64;
  const f = new Float32Array((slots * 4 + 3 + 32) * 4);
  const v4 = (x = 0, y = 0, z = 0, w = 0) => new THREE.Vector4(x, y, z, w);
  const mat = {
    uniforms: {
      texU: { value: Array.from({ length: slots }, () => v4()) },
      texV: { value: Array.from({ length: slots }, () => v4()) },
      matDiffuse: { value: Array.from({ length: slots }, () => new THREE.Color(1, 1, 1)) },
      matSpecular: { value: Array.from({ length: slots }, () => new THREE.Color(0, 0, 0)) },
      cloudAt: { value: new THREE.Vector3(0, 0, 1) },
      side: { value: 1000 },
      detail: { value: 1 },
      glowAt: { value: Array.from({ length: 8 }, () => v4()) },
      glowTint: { value: Array.from({ length: 8 }, () => v4()) },
      occAt: { value: Array.from({ length: 16 }, () => v4()) }
    }
  };
  terrainFam.block.fill(mat, f);
  assert.equal(f[slots * 16 + 136], 0, 'glowN is 0 when no glow entries are active');
  assert.equal(f[slots * 16 + 137], 0, 'occN is 0 when no occ entries are active');

  mat.uniforms.glowAt.value[4].set(1, 2, 3, 25);
  mat.uniforms.occAt.value[9].set(4, 5, 10, 0.5);
  terrainFam.block.fill(mat, f);
  assert.equal(f[slots * 16 + 136], 5, 'glowN covers highest active sparse glow slot');
  assert.equal(f[slots * 16 + 137], 10, 'occN covers highest active sparse occ slot');
}

console.log('gpu tbdr budget ok');
