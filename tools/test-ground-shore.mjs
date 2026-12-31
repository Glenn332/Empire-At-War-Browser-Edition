// The <Shore> of a battle over land (groundshore.js): off without the row, and then the water and the ground are drawn as
// before; foam only over plain water, wet ground only beside it.
import assert from 'node:assert/strict';
import { Texture } from 'three';
import { FINISH_GLSL, finishValues } from '../public/js/game/groundfinish.js';
import { readGroundLook } from '../public/js/game/groundlook.js';
import { waterMaterials } from '../public/js/game/groundmaterials.js';
import { FOAM_GLSL, FOAM_WGSL, WET_GLSL } from '../public/js/game/groundshore.js';
import { families } from '../public/js/gpu/programs.js';
import { parseXML } from '../public/js/xml.js';

// ---- the row ----
const rowOf = text => readGroundLook(parseXML(`<Ground_Look>${text}</Ground_Look>`).child('Ground_Look')).shore;
assert.equal(rowOf(''), null, 'off without the row');
assert.deepEqual(rowOf('<Shore />'), { wet: 1, foam: 1 }, 'the short row is enough');
assert.deepEqual(rowOf('<Shore Wet="0" Foam="7" />'), { wet: 0, foam: 2 }, 'each for itself, kept in its limits');
assert.deepEqual(rowOf('<Shore Wet="-1" Foam="much" />'), { wet: 0, foam: 1 }, 'a bad value falls back');

// ---- the wet ground ----
assert.ok(FINISH_GLSL.applied.includes(WET_GLSL));
const finishOf = values => finishValues(values).finish.value.toArray();
assert.deepEqual(finishOf({ shore: { wet: 1, foam: 1 }, water: 40 }), [0, 40, 1, 0]);
assert.equal(finishOf({ shore: { wet: 1, foam: 1 } })[2], 0, 'no plain water, nothing wet');
assert.equal(finishOf({ water: 40 })[2], 0, 'no row, nothing wet');

assert.equal(
  finishValues({}).foot.value,
  finishValues({}).foot.value,
  'without shade at the foot of things there is one white dot for all battles'
);

// ---- the foam ----
globalThis.GPUShaderStage ||= { VERTEX: 1, FRAGMENT: 2, COMPUTE: 4 };
const known = families.length;
await import('../public/js/gpu/programs-ground.js');
const texture = new Texture(),
  topWith = foam => waterMaterials({ glass: texture, bump: texture, own: texture, foam }).top,
  plain = topWith(undefined),
  foaming = topWith(1),
  familyOf = material => families.slice(known).filter(family => family.match(material)),
  textOf = material => familyOf(material)[0].code(material, false).replaceAll('\r\n', '\n');
assert.equal(plain.name, 'groundWaterTop');
assert.ok(!/foam/i.test(plain.fragmentShader) && !plain.uniforms.foam, 'without the row the water is drawn as before');
assert.ok(foaming.fragmentShader.includes(FOAM_GLSL) && foaming.uniforms.foam.value === 1);
assert.deepEqual(
  familyOf(plain).map(family => family.name),
  ['groundWaterTop']
);
assert.deepEqual(
  familyOf(foaming).map(family => family.name),
  ['groundFoamingWaterTop']
);
assert.ok(!/foam/i.test(textOf(plain)) && textOf(foaming).includes(FOAM_WGSL.replaceAll('\r\n', '\n')));

console.log('ground shore ok');
