import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';

globalThis.GPUBufferUsage = { UNIFORM: 1, COPY_DST: 2, VERTEX: 4, INDEX: 8, STORAGE: 16 };
globalThis.GPUTextureUsage = { COPY_DST: 1, TEXTURE_BINDING: 2, RENDER_ATTACHMENT: 4 };
globalThis.GPUColorWrite = { ALL: 15 };
globalThis.GPUShaderStage = { VERTEX: 1, FRAGMENT: 2 };

const { env } = await import('../public/js/gpu/env.js');
const { families } = await import('../public/js/gpu/programs.js');
const { GPURenderer } = await import('../public/js/gpu/renderer.js');

const VERT = '// mock vert';
const FRAG = '// mock frag';
const DEPTH_FRAG = '// mock depth frag';
env.programSources = { VERT, FRAG, DEPTH_FRAG };
env.lighting = {};

const modelFam = families.find(f => f.name === 'model');
const d3d9Fam = families.find(f => f.name === 'd3d9Effect');

// 1. Opaque model shader omits discard when ghost=0 and dissolve=0; includes discard + |F when active
const mat = new THREE.ShaderMaterial({
  vertexShader: VERT,
  fragmentShader: FRAG,
  defines: {},
  uniforms: { ghost: { value: 0 }, dissolve: { value: 0 }, opacity: { value: 1 } }
});
assert.equal(modelFam.fades(mat), false, 'opaque model has fades=false');
const opaqueKey = modelFam.key(mat, false);
const opaqueCode = modelFam.code(mat, false);
assert.ok(!opaqueKey.endsWith('|F'), 'opaque key has no |F');
assert.ok(!/\bdiscard\b/.test(opaqueCode), 'opaque model WGSL must have zero discard for Apple Silicon HSR');

mat.uniforms.dissolve.value = 0.25;
assert.equal(modelFam.fades(mat), true, 'dissolving model has fades=true');
const fadeKey = modelFam.key(mat, false);
const fadeCode = modelFam.code(mat, false);
assert.ok(fadeKey.endsWith('|F'), 'fading key ends with |F');
assert.ok(/\bdiscard\b/.test(fadeCode), 'fading model WGSL retains discard');

// UNLIT always reports fades=false (no duplicate pipeline)
const unlitMat = new THREE.ShaderMaterial({
  vertexShader: VERT,
  fragmentShader: DEPTH_FRAG,
  defines: { UNLIT: 1 },
  uniforms: { ghost: { value: 1 }, dissolve: { value: 0.5 } }
});
assert.equal(modelFam.fades(unlitMat), false, 'UNLIT never creates a |F variant');

// Depth twin follows same rule
const depthMat = new THREE.ShaderMaterial({
  vertexShader: VERT,
  fragmentShader: DEPTH_FRAG,
  defines: {},
  uniforms: { ghost: { value: 0 }, dissolve: { value: 0 } }
});
assert.ok(!/\bdiscard\b/.test(modelFam.code(depthMat, false)), 'opaque depth twin has zero discard');
depthMat.uniforms.ghost.value = 1;
assert.ok(/\bdiscard\b/.test(modelFam.code(depthMat, false)), 'ghost depth twin keeps discard');

// 2. d3d9Effect strips indented finishPixel(compiled, true).join('\n  ') output (matching real d3d9/material.js:1452)
const d3d9OpaqueWgsl = [
  '@fragment fn fs(v: VOut) -> @location(0) vec4f {',
  '  var sw_color = vec4f(1.0);',
  '  if (D.ghost > 0.5 && glMod(floor(v.pos.xy.x) + floor(v.pos.xy.y), 2.0) < 1.0) { discard; }',
  '  if (D.dissolve > 0.0 && bayer4(v.pos.xy) < D.dissolve) { discard; }',
  '  return sw_color;',
  '}'
].join('\n');
const d3d9AlphaWgsl = [
  '@fragment fn fs(v: VOut) -> @location(0) vec4f {',
  '  var sw_color = vec4f(1.0);',
  '  if (!(round(sw_color.a * 255.0) >= 128.0)) { discard; }',
  '  if (D.ghost > 0.5 && glMod(floor(v.pos.xy.x) + floor(v.pos.xy.y), 2.0) < 1.0) { discard; }',
  '  if (D.dissolve > 0.0 && bayer4(v.pos.xy) < D.dissolve) { discard; }',
  '  return sw_color;',
  '}'
].join('\n');
const d3d9Mat = new THREE.ShaderMaterial({
  defines: { D3D9_EFFECT: 'mod_opaque' },
  uniforms: {
    sw_wgsl: { value: d3d9OpaqueWgsl },
    sw_wgslInstanced: { value: d3d9OpaqueWgsl },
    ghost: { value: 0 },
    dissolve: { value: 0 }
  }
});
assert.ok(!/\bdiscard\b/.test(d3d9Fam.code(d3d9Mat, false)), 'opaque indented d3d9Effect strips ghost/dissolve discard');
assert.ok(!/\bdiscard\b/.test(d3d9Fam.code(d3d9Mat, true)), 'instanced indented d3d9Effect strips ghost/dissolve discard');
assert.ok(!d3d9Fam.key(d3d9Mat, false).endsWith('|F'), 'opaque d3d9Effect omits |F');
d3d9Mat.uniforms.ghost.value = 1;
assert.ok(/\bdiscard\b/.test(d3d9Fam.code(d3d9Mat, false)), 'ghost d3d9Effect retains discard');
assert.ok(d3d9Fam.key(d3d9Mat, false).endsWith('|F'), 'ghost d3d9Effect appends |F');

const d3d9AlphaMat = new THREE.ShaderMaterial({
  defines: { D3D9_EFFECT: 'mod_alpha' },
  uniforms: {
    sw_wgsl: { value: d3d9AlphaWgsl },
    sw_wgslInstanced: { value: d3d9AlphaWgsl },
    ghost: { value: 0 },
    dissolve: { value: 0 }
  }
});
const alphaStripped = d3d9Fam.code(d3d9AlphaMat, false);
assert.ok(alphaStripped.includes('round(sw_color.a * 255.0) >= 128.0'), 'alpha-test discard preserved');
assert.ok(
  !alphaStripped.includes('D.ghost') && !alphaStripped.includes('D.dissolve'),
  'fade discards stripped from indented alpha-tested shader'
);

// 3. Bidirectional zero-flicker fallback (both opaque->fade AND fade->opaque) + compile() warming both variants
const resolvers = [];
const mockDevice = {
  createShaderModule: d => ({ label: d.label, code: d.code, getCompilationInfo: () => Promise.resolve({ messages: [] }) }),
  createBindGroupLayout: d => d,
  createPipelineLayout: d => d,
  createRenderPipeline: d => ({ label: d.label, sync: true }),
  createRenderPipelineAsync: d =>
    new Promise(resolve => {
      resolvers.push(() => resolve({ label: d.label, async: true }));
    })
};
const r = Object.create(GPURenderer.prototype);
r.device = mockDevice;
r.modules = new Map();
r.pipelines = new Map();
r.layouts = new Map();
r.pending = new Set();
r.syncPipelines = false;
r.g0 = {};
r.g2 = {};
r.g3 = {};
const T = { key: 'canvas|4', format: 'bgra8unorm', depthFormat: 'depth24plus-stencil8', samples: 4 };

// 3a. Fade-first material switching to opaque falls back to ready |F pipeline while opaque compiles
const fadeFirstMat = new THREE.ShaderMaterial({
  vertexShader: VERT,
  fragmentShader: FRAG,
  defines: {},
  uniforms: { ghost: { value: 1 }, dissolve: { value: 0 } }
});
const S1 = { fam: modelFam, variants: new Map() };
const pFade = r.pipeline(S1, fadeFirstMat, false, THREE.FrontSide, false, T);
assert.equal(pFade.ready, false);
resolvers.shift()();
await Promise.resolve();
await Promise.resolve();
assert.equal(pFade.ready, true);

fadeFirstMat.uniforms.ghost.value = 0;
const pBackToOpaquePending = r.pipeline(S1, fadeFirstMat, false, THREE.FrontSide, false, T);
assert.equal(pBackToOpaquePending, pFade, 'fade->opaque must fall back to ready |F pipeline while opaque compiles');
resolvers.shift()();
await Promise.resolve();
await Promise.resolve();
const pOpaqueReady = r.pipeline(S1, fadeFirstMat, false, THREE.FrontSide, false, T);
assert.notEqual(pOpaqueReady, pFade, 'switches to opaque pipeline once ready');

// 3b. compile() warms BOTH opaque and |F variants, targets this.target, and respects { upload: false }
let targetPassed = 'unset',
  sentCalls = 0,
  mgCalls = 0;
r.target = { customShadow: true };
r.targetOf = t => {
  targetPassed = t;
  return T;
};
r.sent = () => sentCalls++;
r.materialGroup = () => mgCalls++;
const warmMat = new THREE.ShaderMaterial({
  vertexShader: VERT,
  fragmentShader: FRAG,
  defines: { SPECGLOW: 1 },
  uniforms: { ghost: { value: 0 }, dissolve: { value: 0 }, map: { value: { isTexture: true } } }
});
const S2 = { fam: modelFam, variants: new Map() };
r.stateOf = () => S2;
const fakeMesh = { isMesh: true, isInstancedMesh: false, material: warmMat, matrixWorld: new THREE.Matrix4() };
const fakeHolder = {
  traverseVisible(fn) {
    fn(fakeMesh);
  }
};
r.compile(fakeHolder, null, { upload: false });
assert.equal(targetPassed, r.target, 'GPURenderer.compile must target this.target');
assert.equal(sentCalls, 0, 'compile({ upload: false }) must not synchronously upload textures');
const variants = S2.variants.get(T.key);
assert.ok(variants[0] && variants[8], 'compile() must warm both opaque (vkey 0) and |F (vkey 8) variants');
// Even when the shared pipeline is already ready, compile({ upload: false }) must NOT call materialGroup() (which uploads textures).
variants[0].ready = true;
r.compile(fakeHolder, null, { upload: false });
assert.equal(mgCalls, 0, 'compile({ upload: false }) must skip materialGroup even when pipeline is already ready');
assert.equal(sentCalls, 0, 'compile({ upload: false }) still performs 0 uploads on ready pipeline');

// 4. LandGame compile routing and mirror staggering checks
const landSrc = readFileSync(new URL('../public/js/game/landgame.js', import.meta.url), 'utf8');
assert.ok(!landSrc.includes('this.renderer.compileAsync(o, cam'), 'castShadows twin must not compile on dead WebGL renderer');
assert.ok(landSrc.includes('R.setRenderTarget(S.target)'), 'castShadows twin binds shadow target for WebGPU compile');
assert.ok(landSrc.includes('upload: false'), 'world.prepare preserves sendTextures upload budget');
assert.ok(landSrc.includes('B.renderer = R'), 'LandInstances receives active renderer');
assert.ok(landSrc.includes('didCast = this.castShadows()'), 'landgame passes didCast to water mirror');

// Simulate terrain.js mirror cadence directly
const runCadence = defers => {
  let skipped = 0,
    drawnOnce = false;
  return defers
    .map(defer => {
      if (drawnOnce && !(skipped >= 2 || (skipped >= 1 && !defer))) {
        skipped++;
        return 0;
      }
      drawnOnce = true;
      skipped = 0;
      return 1;
    })
    .join('');
};
assert.equal(runCadence([false, false, false, false, false, false, false, false]), '10101010', 'shadows off keeps every-2nd-frame cadence');
assert.equal(
  runCadence([true, false, true, false, true, false, true, false, true, false]),
  '1001010101',
  'alternating shadows locks mirror onto non-shadow frames'
);

console.log('gpu opaque hsr and compiles ok');
