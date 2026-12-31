// The <Land_Sky> of a battle over land (landsky.js): off without the row, and then the map's sky is drawn as before; a picture of
// stars or of no clouds is told from one of clouds; WebGPU has a program for it and for no other.
import assert from 'node:assert/strict';
import { Texture } from 'three';
import { GroundSky } from '../public/js/game/groundlight.js';
import { readGroundLook } from '../public/js/game/groundlook.js';
import { cloudsIn, moreClouds } from '../public/js/game/landsky.js';
import { families } from '../public/js/gpu/programs.js';
import { parseXML } from '../public/js/xml.js';

// ---- the row ----
const rowOf = text => readGroundLook(parseXML(`<Ground_Look>${text}</Ground_Look>`).child('Ground_Look')).sky;
assert.equal(rowOf(''), null, 'off without the row');
assert.deepEqual(rowOf('<Land_Sky />'), { clouds: 1, glow: 1 }, 'the short row is enough');
assert.deepEqual(rowOf('<Land_Sky Clouds="0" Glow="5" />'), { clouds: 0, glow: 2 });

// ---- what a picture shows ----
const SIDE = 32,
  picture = dotAt => Uint8Array.from({ length: SIDE * SIDE * 4 }, (_, i) => dotAt((i >> 2) % SIDE, Math.floor(i / 4 / SIDE))[i % 4]),
  cut = cloudsIn(picture(x => [240, 230, 220, x * 8])),
  light = cloudsIn(picture(x => [x * 7, x * 7, x * 7, 255]));
assert.ok(cut.isCut && cut.from < 0.1 && cut.more > 0.8);
assert.ok(
  cut.color.every((value, i) => Math.abs(value - [240, 230, 220][i] / 255) < 0.01),
  'in the colour of the map'
);
assert.ok(!light.isCut && light.more > 0.7);
assert.ok(Math.abs(cut.share - 0.5) < 0.05, 'half of it is cloud');
const flat = Uint8Array.from({ length: 4096 }, (_, i) => (i >> 2) % 256),
  addedFor = share => moreClouds({ ...cut, share }, flat);
assert.ok(addedFor(0.2) < addedFor(0.5) && addedFor(0.5) < addedFor(0.9), 'the more clouds a map has, the more are drawn');
assert.equal(cloudsIn(picture(() => [90, 90, 90, 255])), null, 'no clouds');
assert.equal(
  cloudsIn(picture((x, y) => (x % 16 === 0 && y % 16 === 0 ? [255, 255, 255, 255] : [4, 4, 9, 255]))),
  null,
  'stars are no clouds'
);

// ---- the sky of a map without the row ----
const domes = new Map([['SKY', { CloudTexture: 'My_Clouds.tga' }]]);
assert.equal((await new GroundSky({}).finerDomes(domes)).size, 0);

// ---- its program for WebGPU ----
globalThis.GPUShaderStage ||= { VERTEX: 1, FRAGMENT: 2, COMPUTE: 4 };
const known = families.length;
await import('../public/js/gpu/programs-ground.js');
const family = families.slice(known).find(({ name }) => name === 'groundSky'),
  material = { isShaderMaterial: true, name: 'groundSky', uniforms: { map: { value: new Texture() } } };
assert.ok(family.match(material) && !family.match({ ...material, name: 'groundDome' }));
console.log('ground sky ok');
