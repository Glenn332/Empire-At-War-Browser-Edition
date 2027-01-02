// The alpha test of a lit model runs before its shadow and light work, after every texture it reads.
import assert from 'node:assert/strict';
import * as THREE from 'three';

globalThis.GPUShaderStage = { VERTEX: 1, FRAGMENT: 2 };
const { env } = await import('../public/js/gpu/env.js');
const { families } = await import('../public/js/gpu/programs.js');
env.programSources = { VERT: '// vert', FRAG: '// frag', DEPTH_FRAG: '// depth' };
env.lighting = {};

const flags = ['BUMP', 'GLOSS', 'GLOSSMAP', 'SPECGLOW', 'COLORIZE', 'SELF_SHADOW', 'FOW_DIM', 'SKINNED'];
const code = (defines, name = 'model') => {
  const m = new THREE.ShaderMaterial({ vertexShader: '// vert', fragmentShader: '// frag', defines, uniforms: {} });
  const fam = families.find(f => f.name === name) || families.find(f => f.match(m));
  const src = fam.code(m, false);
  return src.slice(src.indexOf('@fragment'));
};
const count = (src, what) => src.split(what).length - 1;

for (let bits = 0; bits < 1 << flags.length; bits++) {
  const defines = Object.fromEntries(flags.filter((_, i) => bits & (1 << i)).map(k => [k, 1]));
  const lit = code({ ...defines, ALPHA: 1 }),
    at = lit.indexOf('<= D.alphaRef'),
    label = Object.keys(defines).join('+') || 'plain';
  assert.equal(count(lit, '<= D.alphaRef'), 1, label + ': one alpha test');
  assert.match(lit.slice(at), /^<= D\.alphaRef\) \{ discard; return vec4f\(0\.0\); \}/, label + ': the pixel leaves at once');
  assert.ok(at < lit.indexOf('sunlit('), label + ': before the shadow lookup');
  assert.ok(!/textureSample\(/.test(lit.slice(at)), label + ': no implicit-derivative sample after the return');
  assert.ok(!code(defines).includes('alphaRef'), label + ': no alpha test without ALPHA');
}

const mirror = code({ ALPHA: 1, REFLECT: 1 }, null);
assert.ok(mirror.indexOf('<= D.alphaRef') > mirror.lastIndexOf('skyAt('), 'a reflecting model tests after its reflection lookup');

// The shadow of what is cut out has its holes too: a depth twin tests the picture, and only then.
const model = families.find(f => f.name === 'model'),
  twin = defines => new THREE.ShaderMaterial({ vertexShader: '// vert', fragmentShader: '// depth', defines, uniforms: {} });
for (const own of [{}, { UNLIT: 1 }])
  for (const depthOnly of [true, false]) {
    const cut = model.code(twin({ ...own, ALPHA: 1 }), true, { depthOnly });
    assert.equal(count(cut.slice(cut.indexOf('@fragment')), '<= D.alphaRef'), 1, 'its holes');
    assert.ok(model.depthFragment(twin({ ...own, ALPHA: 1 })));
    assert.ok(!model.code(twin(own), true, { depthOnly }).includes('<= D.alphaRef'), 'what is whole asks no picture');
  }
assert.ok(!model.depthFragment(twin({ UNLIT: 1 })));
console.log('early cut-out: ok');
