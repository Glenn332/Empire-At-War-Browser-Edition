import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { openGame } from './megfs.mjs';
import { lightDir, parseTED } from '../public/js/ted.js';
import { hasShadowVolume, parseALO } from '../public/js/alo.js';
import { SHADOW_BIAS } from '../public/js/gfx.js';
import { shadowBiasFor } from '../public/js/game/shadowfit.js';

const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)));
const open = path => {
  const bytes = archive.read(archive.resolve(path));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length);
};

// a light comes from where its two angles say: a turn of 0 is from the south, and it goes round towards the east.
const isNear = (actual, expected) => assert.ok(actual.every((value, i) => Math.abs(value - expected[i]) < 1e-3), String(actual));
isNear(lightDir(0, 0), [0, -1, 0]);
isNear(lightDir(Math.PI / 2, 0), [1, 0, 0]);
isNear(lightDir(0, Math.PI / 2), [0, 0, 1]);
const map = parseTED(open('Data/Art/Maps/_MP_LAND_ENDOR.ted'));
isNear(map.environments[1].lights[0].dir, [-0.491, -0.526, 0.695]);

// the minimap takes its colours from the terrain of the map, not of its planet
assert.equal(map.terrainType, 'Forest');

// only what was made to cast a shadow does: a crate, but no grass
const model = name => parseALO(open(`Data/Art/Models/${name}.alo`));
assert.equal(hasShadowVolume(model('W_GRNDCVR_A')), false);
assert.equal(hasShadowVolume(model('W_BUSH_TAT00')), false);
assert.equal(hasShadowVolume(model('W_CRATES01')), true);

// how far off a low thing loses its shadow depends on the dots of the shadow map, not on how deep it is
const lightOver = (half, elevation) => {
  const camera = new THREE.OrthographicCamera(-half, half, half, -half, 1, half * 6);
  camera.up.set(0, 0, 1);
  camera.position.set(Math.cos(elevation), 0, Math.sin(elevation)).multiplyScalar(half * 3);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  return camera;
};
const distance = (half, size, elevation = Math.PI / 4) => {
  const camera = lightOver(half, elevation);
  return shadowBiasFor(camera, size) * (camera.far - camera.near);
};
assert.ok(distance(9500, 4096) < 20, 'crates and barrels keep their shadow at the longest Shadow Distance');
assert.ok(distance(1000, 4096, 0.4) > distance(1000, 4096, 1.2), 'a low sun needs more');
assert.ok(shadowBiasFor(lightOver(1000, 0.2), 512) <= SHADOW_BIAS);

// both kinds of shader take it
for (const file of ['model.js', 'd3d9/material.js', 'game/terrain.js', 'gpu/programs.js'])
  assert.match(readFileSync(new URL(`../public/js/${file}`, import.meta.url), 'utf8'), /p\.z - (P\.)?shadowBias/, file);

console.log('land sunlight: ok');
