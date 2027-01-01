// A mod's own selection ring shader: a pass without shaders that turns its picture by a texture transform worked out
// from the time, and multiplies it by the blob's colour.
import assert from 'node:assert/strict';
import path from 'node:path';
import { openGame } from './megfs.mjs';
import { ParameterType, StateSource, readEffect } from '../public/js/d3d9/effect.js';
import { fixedVertexLines, readFixedState } from '../public/js/d3d9/fixedfunction.js';
import { compileEffectBytes } from '../public/js/d3d9/material.js';

const TEXTURE_TRANSFORM = 0x7b + 3;
const constant = (operation, index, value) => ({
  operation, index, source: StateSource.constant, value: { type: ParameterType.int, value: Uint32Array.of(value) }
});
const pass = {
  states: [
    constant(0x67, 0, 4),
    { operation: TEXTURE_TRANSFORM, index: 0, source: StateSource.expression, expression: Uint32Array.of(1), value: {} }
  ]
};
const flags = Array.from({ length: 18 }, (_, k) => k + 0x67);
for (const operation of flags) {
  const state = readFixedState({ parameters: [] }, { states: [constant(operation, 0, 2)] });
  if (state.stages[0].transformFlags === 2) pass.states.push(constant(operation, 0, 2));
}
assert.equal(pass.states.length, 3, 'the texture transform flags are one of the stage states');
const state = readFixedState({ parameters: [] }, pass);
assert.deepEqual(state.expressions.map(({ kind, number }) => ({ kind, number })), [{ kind: 'textureTransform', number: 0 }]);

const values = transform => ({ light: () => 'L', ambient: 'A', material: n => 'M' + n, textureTransform: () => transform });
const coordinates = (transform, wgsl = false) => fixedVertexLines(state, values(transform), wgsl, 'false').find(line => line.startsWith('oT0'));
const registers = ['c0', 'c1', 'c2', 'c3'];
assert.equal(coordinates(registers), 'oT0 = vec4(dot(vec4(uv, 1.0, 0.0), c0), dot(vec4(uv, 1.0, 0.0), c1), dot(vec4(uv, 1.0, 0.0), c2), dot(vec4(uv, 1.0, 0.0), c3));');
assert.ok(coordinates(registers, true).includes('dot(vec4f(i.uv, 1.0, 0.0), c1)'));
assert.equal(coordinates(null), 'oT0 = vec4(uv, 1.0, 0.0);');

// The original game's ring has two passes (the mask, then the ring), neither lit nor turned.
const game = openGame(process.env.SWR_GAME || path.resolve(import.meta.dirname, '../../Star Wars Empire at War'));
const bytes = new Uint8Array(game.read(game.resolve('Data/Art/Shaders/BlobStencilMasked.fxo')));
assert.equal(readEffect(bytes).techniques.length, 1);
const ring = compileEffectBytes(bytes, 'BlobStencilMasked.fx', 3);
assert.equal(ring.extraPasses.length, 1);
assert.equal(ring.lit, false);
assert.equal(ring.extraPasses[0].blend.kind, 'alpha');
console.log('ok');
