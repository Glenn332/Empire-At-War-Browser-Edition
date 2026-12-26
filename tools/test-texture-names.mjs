// A model names a texture by the picture it was made from, or with something after the name: the game takes the .dds
// file of that name.
import assert from 'node:assert/strict';

const FILES = new Map(
  ['PLANET.DDS', 'HULL.PNG', 'HULL.DDS', 'ONLY.TGA', 'STARS.DDS'].map((name, index) => ['DATA/ART/TEXTURES/' + name, index + 1])
);
const asked = [];
globalThis.fetch = async url => {
  const path = decodeURIComponent(String(url).replace(/^.*?asset\//, '').split('?')[0]).toUpperCase();
  asked.push(path);
  // the server gives the .dds file for a .tga name
  const file = FILES.get(path) ?? FILES.get(path.replace(/\.TGA$/, '.DDS'));
  return file ? new Response(new Uint8Array([file])) : new Response(null, { status: 404 });
};

const { textureFound } = await import('../public/js/dds.js');
const { fetchBinary } = await import('../public/js/vfs.js');

for (const name of ['planet', 'planet.dds', 'planet.tga', 'planet.png', 'planet.jpg', 'planet.dds  ', 'planet.dds.dds', 'Planet.dds.', '..\\Textures\\planet.psd'])
  assert.equal(await textureFound(name), true, `"${name}" is planet.dds`);
for (const name of ['nothing', 'nothing.tga', 'nothing.png', 'only.dds', 'planet_night.png'])
  assert.equal(await textureFound(name), false, `"${name}" has no file`);

const hull = await fetchBinary('Data/Art/Textures/hull.png');
assert.equal(new Uint8Array(hull)[0], FILES.get('DATA/ART/TEXTURES/HULL.PNG'), 'a file of the very name comes first');
asked.length = 0;
assert.equal(await textureFound('hull.png'), true);
assert.ok(!asked.includes('DATA/ART/TEXTURES/HULL.DDS'), 'and the .dds file is not read then');
asked.length = 0;
await textureFound('gone.tga');
assert.deepEqual(asked, ['DATA/ART/TEXTURES/GONE.TGA'], 'a .tga name is asked for once');
console.log('Textures are found by the names mods give them');
