// A translated mod effect's constant block holds only the registers its shaders read, not 256 of each, and is sent
// only when its values change. Every such material uploaded 8,256 bytes a frame before. The effects here are written
// by hand as shader instructions, so this needs no game files.
import assert from 'node:assert/strict';
import { Op, RegisterType } from '../public/js/d3d9/shadercode.js';
import { alphaBlendedEffect, effectUniforms } from '../public/js/d3d9/material.js';
import { lighting } from '../public/js/model.js';

globalThis.GPUBufferUsage ||= { VERTEX: 32, INDEX: 16, COPY_DST: 8, STORAGE: 128, UNIFORM: 64 };
const { GPURenderer } = await import('../public/js/gpu/renderer.js');
const { families } = await import('../public/js/gpu/programs.js');
const family = families.find(f => f.name === 'd3d9Effect');

const register = (type, index) => ({ type, index });
const constant = (index, relative) => ({ register: register(RegisterType.constant, index), swizzle: 0xe4, modifier: 0, relative });
const temp = index => ({ register: register(RegisterType.temp, index), swizzle: 0xe4, modifier: 0 });
const a0 = { register: register(RegisterType.address, 0), component: 0 };
const move = (type, index, source, op = Op.mov) => ({
  op,
  destination: { register: register(type, index), mask: 0xf, shift: 0, saturate: false },
  sources: [source],
  coissue: false,
  controls: 0
});

const plan = (stage, instructions, palette = null) => ({
  program: { stage, major: 3, minor: 0, instructions },
  fixed: null,
  stage,
  expressions: [],
  cpu: [],
  perDraw: new Map(),
  samplers: new Map(),
  palette,
  constantProgram: null,
  constantProgramInputs: [],
  constantProgramInShader: false,
  inputBase: 0,
  samplersUsed: new Map(),
  texcoordScale: 1
});

let ids = 1000;
function material(vertex, pixel, { palette = null } = {}) {
  const compiled = alphaBlendedEffect({
    id: ids++,
    effect: {},
    lit: false,
    alphaTest: 0,
    alphaRef: 0,
    vertex: plan('vertex', vertex, palette),
    pixel: plan('pixel', pixel),
    wgsl: new Map()
  });
  const uniforms = effectUniforms(compiled, {}, null, false, lighting, { value: 0 }, { white: () => null });
  uniforms.lightScale = { value: { x: 1, y: 1, z: 1, w: 1 } };
  uniforms.sunDir = { value: { x: 0, y: 0, z: 1 } };
  return { compiled, m: { isShaderMaterial: true, defines: { D3D9_EFFECT: compiled.id * 2 }, uniforms } };
}

const lengths = wgsl => {
  const [, v, p] = /struct Block \{ vc: array<vec4f, (\d+)>, pc: array<vec4f, (\d+)>,/.exec(wgsl);
  return [+v, +p];
};
const checkSizes = ({ compiled, m }, vertexCount, pixelCount) => {
  assert.deepEqual([compiled.glsl.vertexCount, compiled.glsl.pixelCount], [vertexCount, pixelCount]);
  for (const instanced of [false, true]) assert.deepEqual(lengths(family.code(m, instanced)), [vertexCount, pixelCount]);
  assert.equal(m.uniforms.sw_vc.value.length, vertexCount * 4);
  assert.equal(m.uniforms.sw_pc.value.length, pixelCount * 4);
  const size = family.block.size(m);
  assert.equal(size, (vertexCount + pixelCount + 4) * 16);
  assert.equal(size % 16, 0);
  // no literal register read is past its array
  for (const [, array, n] of family.code(m, false).matchAll(/B\.(vc|pc)\[(\d+)\]/g))
    assert.ok(+n < (array === 'vc' ? vertexCount : pixelCount));
};

// a typical shader
const plain = material([move(RegisterType.rasterOut, 0, constant(30))], [move(RegisterType.colorOut, 0, constant(11))]);
checkSizes(plain, 31, 12);
assert.ok(family.block.size(plain.m) < 1000);

// shaders that read no constant still have arrays of one (WGSL has no empty arrays)
const none = material(
  [move(RegisterType.temp, 0, temp(1)), move(RegisterType.rasterOut, 0, temp(0))],
  [move(RegisterType.colorOut, 0, temp(0))]
);
checkSizes(none, 1, 1);
assert.notEqual(family.key(none.m, false), family.key(plain.m, false));
assert.notEqual(family.key(plain.m, false), family.key(plain.m, true));

// relative reads: the whole register file without a bone palette; with one, up to the palette's end. Both languages
// answer zero past the array.
const relativeVertex = [move(RegisterType.address, 0, constant(3), Op.mova), move(RegisterType.rasterOut, 0, constant(5, a0))];
const relativePixel = [move(RegisterType.colorOut, 0, constant(2, a0))];
for (const [options, vertexCount] of [
  [{}, 256],
  [{ palette: { first: 40, count: 72, rowsPerBone: 3 } }, 112]
]) {
  const relative = material(relativeVertex, relativePixel, options);
  checkSizes(relative, vertexCount, 256);
  const wgsl = family.code(relative.m, false);
  for (const [name, array, count] of [
    ['sw_vcr', 'B.vc', vertexCount],
    ['sw_pcr', 'B.pc', 256]
  ]) {
    const body = new RegExp(`fn ${name}\\(n: i32\\) -> vec4f \\{[\\s\\S]*?return ${array}\\[n\\];`).exec(wgsl)?.[0];
    assert.ok(body?.includes(`if (n < 0 || n >= ${count}) { return vec4f(0.0); }`), name);
  }
  assert.ok(relative.compiled.glsl.vertexShader.includes(`if (n < 0 || n >= ${vertexCount}) return vec4(0.0);`));
}

// the block: the same values at the pixel registers' place, sent once while nothing changes
const writes = [];
const r = Object.create(GPURenderer.prototype);
r.device = { queue: { writeBuffer: (buffer, at, data) => writes.push(data.slice()) } };
r.frameNo = 0;
const { m } = plain;
const vc = m.uniforms.sw_vc.value,
  pc = m.uniforms.sw_pc.value;
vc.forEach((_, i) => (vc[i] = i + 1));
pc.forEach((_, i) => (pc[i] = -(i + 1)));
const size = family.block.size(m);
const f32 = new Float32Array(size / 4);
const S = { fam: family, block: { buffer: {}, f32, bits: new Uint32Array(f32.buffer), sent: null, frame: -1 } };
const frame = () => {
  r.frameNo++;
  const before = writes.length;
  r.fillBlock(S, m);
  r.fillBlock(S, m); // a second draw in the same frame
  return writes.length - before;
};

for (let i = 0; i < 5; i++) frame();
assert.equal(writes.length, 1);
assert.deepEqual(writes[0].subarray(0, vc.length), vc);
assert.deepEqual(writes[0].subarray(vc.length, vc.length + pc.length), pc);
assert.deepEqual(Array.from(writes[0].subarray(vc.length + pc.length, vc.length + pc.length + 8)), [1, 1, 1, 1, 0, 0, 1, 0]);

const changes = [
  () => (vc[0] += 1),
  () => (vc[vc.length - 1] += 1),
  () => (pc[0] += 1),
  () => (pc[pc.length - 1] += 1),
  () => (vc[1] = 0),
  () => (vc[1] = -0),
  () => (pc[1] = NaN),
  () => (pc[1] = 0),
  () => (m.uniforms.lightScale.value.w = 0.5),
  () => (m.uniforms.sunDir.value.x = 1)
];
for (const [i, change] of changes.entries()) {
  change();
  assert.equal(frame(), 1, 'change ' + i);
  assert.equal(frame(), 0, 'after change ' + i);
}

console.log('d3d9 constant blocks: sized to the registers read, sent when changed');
