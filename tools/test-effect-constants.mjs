import assert from 'node:assert/strict';
import path from 'node:path';
import { openGame } from './megfs.mjs';
import { compileEffectBytes, effectUniforms } from '../public/js/d3d9/material.js';
import { lighting } from '../public/js/model.js';

const game = openGame(process.env.SWR_GAME || path.resolve(import.meta.dirname, '../../Star Wars Empire at War'));
// This effect computes a vector after DebugColor. Earlier material values must
// remain available even when the last output determines the size of the table.
const bytes = game.read(game.resolve('Data/Art/Shaders/MeshShadowVolume.fxo'));
const effect = compileEffectBytes(new Uint8Array(bytes), 'meshshadowvolume.fx', 3);
const color = effect.vertex.cpu.find(entry => entry.constant.name === 'DebugColor').constant;
assert.ok(effect.vertex.constantProgramInShader);
assert.ok(effect.vertex.inputBase > color.index);
const values = [0.25, 0.5, 0.75, 1];
const uniforms = effectUniforms(effect, { DebugColor: values }, null, false, lighting, { value: 0 }, { white: () => null });
const start = color.index * 4;
assert.deepEqual(Array.from(uniforms.sw_vc.value.slice(start, start + 4)), values);
assert.ok(effect.glsl.vertexShader.includes(`sw_vc[${color.index}]`));
assert.ok(uniforms.sw_wgsl.value.includes(`B.vc[${color.index}]`));

// A picture the material leaves out is read as black by a shader, so an additive shell without one adds nothing.
{
  const { unsetAdditiveTexture } = await import('../public/js/model.js');
  const { blackTexture, whiteTexture } = await import('../public/js/dds.js');
  assert.equal(unsetAdditiveTexture(3), blackTexture());
  assert.equal(unsetAdditiveTexture(0), whiteTexture());
  const shield = compileEffectBytes(new Uint8Array(game.read(game.resolve('Data/Art/Shaders/MeshShield.fxo'))), 'meshshield.fx', 3);
  const sources = { white: () => 'white', black: () => 'black', load: name => name };
  const read = params =>
    Object.entries(effectUniforms(shield, params, null, false, lighting, { value: 0 }, sources))
      .filter(([name]) => name.startsWith('sw_tex'))
      .map(([, uniform]) => uniform.value);
  const unset = read({});
  assert.deepEqual(unset.slice(0, 3), ['black', 'black', 'black'], 'the three pictures of the shield');
  assert.ok(read({ BaseTexture: 'W_shield.dds' }).includes('W_shield.dds'));
}
