// The <Water_Weather> of a battle over land (waterweather.js): off without the row, and then water is drawn as before; with
// it rain, snow and dust each change it as strongly as the weather is, in both renderers and beside the foam of a <Shore>.
import assert from 'node:assert/strict';
import { Texture, Vector2 } from 'three';
import { readGroundLook } from '../public/js/game/groundlook.js';
import { waterMaterials } from '../public/js/game/groundmaterials.js';
import { FOAM_GLSL } from '../public/js/game/groundshore.js';
import { GroundWater } from '../public/js/game/groundwater.js';
import { fallingKind, weatherOnWater, WEATHER_GLSL, WEATHER_WGSL } from '../public/js/game/waterweather.js';
import { families } from '../public/js/gpu/programs.js';
import { parseXML } from '../public/js/xml.js';

// ---- the row ----
const rowOf = text => readGroundLook(parseXML(`<Ground_Look>${text}</Ground_Look>`).child('Ground_Look')).waterWeather;
assert.equal(rowOf(''), null, 'off without the row');
assert.deepEqual(rowOf('<Water_Weather />'), { rain: 1, snow: 1, dust: 1 }, 'the short row is enough');
assert.deepEqual(rowOf('<Water_Weather Rain="7" Snow="0" Dust="much" />'), { rain: 2, snow: 0, dust: 1 }, 'kept in its limits');

// ---- what falls ----
const phasesOf = (...names) => names.map(name => ({ name, strength: name === 'clear' ? 0 : 1 }));
assert.equal(fallingKind(phasesOf('clear', 'rain')), 'rain', 'also while it is still clear');
assert.equal(fallingKind(phasesOf('snow')), 'snow');
assert.equal(fallingKind(phasesOf('sandstorm')), 'dust');
assert.equal(fallingKind(phasesOf('ash')), 'dust');
assert.equal(fallingKind(phasesOf('clear')), null);
assert.equal(fallingKind(null), null, 'a map without weather');

const on = (...weather) => weatherOnWater(...weather, new Vector2()).toArray(),
  all = rowOf('<Water_Weather />');
assert.deepEqual(on(all, null, 1, 1), [0, 0]);
assert.deepEqual(on(all, 'rain', 0, 1), [0, 0], 'nothing between two showers');
assert.ok(on(all, 'snow', 0.5, 0)[0] === 1.5 && on(all, 'dust', 1, 0)[0] === 2.999, 'what falls, and how much of it');
assert.ok(on(all, 'rain', 1, 1)[1] > on(all, 'rain', 1, 0)[1], 'wind makes it rougher');
assert.ok(on(all, 'rain', 1, 1)[1] > on(all, 'snow', 1, 1)[1], 'snow stills it');
assert.deepEqual(on(rowOf('<Water_Weather Rain="0" />'), 'rain', 1, 1), [0, 0]);

// ---- the water ----
globalThis.GPUShaderStage ||= { VERTEX: 1, FRAGMENT: 2, COMPUTE: 4 };
const known = families.length;
await import('../public/js/gpu/programs-ground.js');
const texture = new Texture(),
  topWith = (foam, weather) => waterMaterials({ glass: texture, bump: texture, own: texture, foam, weather }).top,
  familyOf = material => families.slice(known).filter(family => family.match(material)),
  textOf = material => familyOf(material)[0].code(material, false);
for (const foam of [0, 1]) {
  const plain = topWith(foam, null),
    wet = topWith(foam, new Vector2(0.5, 1));
  assert.ok(!/weather|fallen/i.test(plain.fragmentShader + textOf(plain)) && !plain.uniforms.weather, 'without the row as before');
  for (const piece of Object.values(WEATHER_GLSL)) assert.ok(wet.fragmentShader.includes(piece));
  for (const piece of Object.values(WEATHER_WGSL)) assert.ok(textOf(wet).includes(piece));
  assert.equal(familyOf(wet).length, 1, wet.name);
  assert.equal(wet.fragmentShader.includes(FOAM_GLSL), !!foam);
  const block = new Float32Array(64);
  familyOf(wet)[0].params(wet, block, 0);
  assert.ok(block.includes(0.5), 'what falls reaches WebGPU');
}
const foaming = foam => topWith(foam, new Vector2()),
  [family] = familyOf(foaming(1));
assert.ok(textOf(foaming(1.5)).includes('1.500 * shallow') && !textOf(foaming(1.5)).includes('D.foam'));
assert.notEqual(family.key(foaming(1), false), family.key(foaming(1.5), false), 'other foam is another program');

const water = new GroundWater({ water: 0 }, () => true, 0, all);
water.fallOn('rain', 1, null);
assert.ok(water.weather.x > 0.9 && water.weather.y > 0.5);
new GroundWater({ water: 0 }).fallOn('rain', 1, null);
console.log('water weather ok');
