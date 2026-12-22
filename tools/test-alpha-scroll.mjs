// MeshAlphaScroll.fx moves its texture by UVScrollRate, as the additive mesh shaders do: mods draw the sliding bars of
// the selected planet's marker with it.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';
import { parseALO } from '../public/js/alo.js';
import { buildModel, planetClock, programSources } from '../public/js/model.js';

const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)));
const read = name => {
  const bytes = archive.read(archive.resolve(name));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
};
globalThis.fetch = async input => {
  const key = archive.resolve(decodeURIComponent(String(input).replace(/^asset\//, ''))),
    bytes = key && archive.read(key);
  return new Response(bytes ? new Uint8Array(bytes) : null, { status: bytes ? 200 : 404 });
};

const marker = parseALO(read('Data/Art/Models/w_planet_select_neutral.alo'));
const quad = marker.meshes.find(mesh => mesh.name === 'planet_select');
const materialFor = (shader, UVScrollRate) => {
  const [sub] = quad.subs;
  const params = { BaseTexture: sub.material.params.BaseTexture, ...(UVScrollRate ? { UVScrollRate } : {}) };
  const instance = buildModel({ ...marker, meshes: [{ ...quad, subs: [{ ...sub, material: { shader, params } }] }] });
  let material;
  instance.root.traverse(node => {
    if (node.isMesh) material = node.material;
  });
  return material;
};

const sliding = materialFor('meshalphascroll.fx', [0, 0.125, 0, 0]);
assert.equal(sliding.defines.UV_SCROLL_RATE, 1);
assert.equal(sliding.defines.ALPHA, 1);
assert.equal(sliding.defines.NATIVE_MESH_ADDITIVE, undefined, 'It is lit and blended as an alpha mesh');
assert.deepEqual(sliding.uniforms.uvScrollRate.value.toArray(), [0, 0.125]);
assert.equal(sliding.uniforms.time, planetClock, 'It stops with the galaxy on pause');
assert.notEqual(materialFor('meshalphascroll.fx', [0, 0.25, 0, 0]), sliding, 'Two rates never share a material');
assert.deepEqual(materialFor('meshalphascroll.fx').uniforms.uvScrollRate.value.toArray(), [0, 0]);

const additive = materialFor('meshadditive.fx', [0.5, 0, 0, 0]);
assert.equal(additive.defines.UV_SCROLL_RATE, 1);
assert.equal(additive.defines.NATIVE_MESH_ADDITIVE, 1);
assert.equal(materialFor('meshalpha.fx', [0, 0.125, 0, 0]).defines.UV_SCROLL_RATE, undefined);
assert.match(programSources.VERT, /#ifdef UV_SCROLL_RATE\s+vUv \+= time \* uvScrollRate;/);

console.log('PASS: MeshAlphaScroll textures scroll at their UVScrollRate, additive scrolling and still alpha meshes are unchanged');
