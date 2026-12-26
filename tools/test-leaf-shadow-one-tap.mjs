import assert from 'node:assert/strict';
import { families } from '../public/js/gpu/programs.js';
import { env } from '../public/js/gpu/env.js';

const model = families.find(f => f.name === 'model');
assert.ok(model, 'model program family');
env.programSources = { VERT: 'V', FRAG: 'F', DEPTH_FRAG: 'D' };

const mat = (defines, depth = false) => ({
  isShaderMaterial: true,
  vertexShader: 'V',
  fragmentShader: depth ? 'D' : 'F',
  defines
});

const taps = wgsl => (wgsl.match(/textureSampleCompareLevel\(shadowMap,/g) || []).length;

// Lit alpha-cutout models (leaves, ground cover) use a single hardware 2x2 PCF tap in sunlit().
const leaf = model.code(mat({ ALPHA: 1, FOW_DIM: 1 }), true);
assert.equal(taps(leaf), 1, 'lit alpha-cutout model uses 1 shadow tap');
assert.match(leaf.slice(leaf.indexOf('@fragment')), /sunlit\(/, 'lit alpha-cutout model still calls sunlit() in fragment shader');

// Lit opaque models keep 5-tap PCF.
const opaque = model.code(mat({ BUMP: 1 }), true);
assert.equal(taps(opaque), 5, 'lit opaque model keeps 5 shadow taps');

// Unlit and depth-pass alpha models omit sunlit().
assert.equal(taps(model.code(mat({ ALPHA: 1, UNLIT: 1 }), true)), 0, 'unlit alpha model omits shadow taps');
assert.equal(taps(model.code(mat({ ALPHA: 1 }, true), true)), 0, 'depth pass omits shadow taps');

console.log('leaf shadow one tap: ok');
