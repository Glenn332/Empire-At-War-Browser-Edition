// The <Cliffs> of a battle over land (groundcliffs.js): off without the row, and then the ground is drawn as before; only rock
// has relief; and the numbers of the shader are the same in both renderers.
import assert from 'node:assert/strict';
import { CLIFFS_GLSL, CLIFFS_WGSL, rockyPictures } from '../public/js/game/groundcliffs.js';
import { finishValues } from '../public/js/game/groundfinish.js';
import { readGroundLook } from '../public/js/game/groundlook.js';
import { groundMaterial } from '../public/js/game/terrain.js';
import { families } from '../public/js/gpu/programs.js';
import { parseXML } from '../public/js/xml.js';

// ---- the row ----
const rowOf = text => readGroundLook(parseXML(`<Ground_Look>${text}</Ground_Look>`).child('Ground_Look')).cliffs;
assert.equal(rowOf(''), null, 'off without the row');
const short = rowOf('<Cliffs />');
assert.deepEqual([short.relief, short.ledges, short.high, short.chips], [1, 0.6, 24, 0.8], 'the short row is enough');
const odd = rowOf('<Cliffs Relief="9" Ledges="-2" Ledge_High="0" Chips="many" />');
assert.deepEqual([odd.relief, odd.ledges, odd.high, odd.chips], [1, 0, 4, 0.8], 'wrong values are kept in their limits');

// ---- which pictures are rock ----
const rocky = (row, names) => rockyPictures(rowOf(row), names);
assert.deepEqual(rocky('<Cliffs />', ['W_Grass.tga', 'W_Rock02.tga', undefined, 'w_cliff.dds']), [10, 0, 0, 0]);
assert.deepEqual(rocky('<Cliffs Pictures="grass" />', ['W_Grass.tga', 'W_Rock02.tga']), [1, 0, 0, 0], 'the row can name them');
assert.deepEqual(rocky('<Cliffs />', Array(70).fill('rock')), [65535, 65535, 65535, 65535], 'no more than the shader has room for');

// ---- the shader ----
globalThis.GPUShaderStage ||= { VERTEX: 1, FRAGMENT: 2, COMPUTE: 4 };
const known = families.length;
await import('../public/js/gpu/programs-ground.js');
const groundWith = finish => groundMaterial({ layers: [] }, [], null, 1, null, finish),
  plain = await groundWith(null),
  steep = await groundWith(finishValues({ cliffs: short, pictures: ['rock'] })),
  flat = await groundWith(finishValues({})),
  family = families.slice(known).find(one => one.name === 'finished terrain');
assert.ok(!plain.fragmentShader.includes('rockOf') && !plain.uniforms.strata, 'without the row the ground is drawn as before');
assert.ok(!family.match(plain) && family.match(steep));
assert.ok(steep.fragmentShader.includes(CLIFFS_GLSL.read) && family.code(steep).includes(CLIFFS_WGSL.read));
assert.deepEqual(steep.uniforms.strata.value.toArray(), [0.6, 24, 0.8, 1]);
assert.deepEqual(flat.uniforms.strata.value.toArray(), [0, 0, 0, 0], 'a ground that only has a shore has no relief');
const lines = text => [...text.matchAll(/\d+\.\d+/g)].map(([number]) => number);
assert.deepEqual(lines(CLIFFS_GLSL.declared + CLIFFS_GLSL.read), lines(CLIFFS_WGSL.declared + CLIFFS_WGSL.read), 'the same relief in both');

console.log('ground cliffs ok');
