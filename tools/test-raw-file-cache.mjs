import assert from 'node:assert/strict';

// Counts the reads that reach the game's files: one more for a second load means the first load's bytes were let go.
const reads = new Map();
const u32 = (...values) => new Uint8Array(new Uint32Array(values).buffer);

// a 1x1 uncompressed 32-bit DDS
const dds = u32(
  0x20534444,
  124,
  0x100f,
  1,
  1,
  4,
  0,
  1,
  ...Array(11).fill(0),
  32,
  0x41,
  0,
  32,
  0xff0000,
  0xff00,
  0xff,
  0xff000000,
  0x1000,
  0,
  0,
  0,
  0,
  0xffffffff
);
const FILES = new Map([
  ['DATA\\ART\\TEXTURES\\GROUND.DDS', dds],
  ['DATA\\ART\\MAPS\\FIELD.TED', new Uint8Array(0)]
]);
globalThis.SWR_OVERLAY = {
  names: [],
  read: async key => {
    reads.set(key, (reads.get(key) || 0) + 1);
    return FILES.get(key)?.slice().buffer ?? null;
  }
};
const { loadDDS } = await import('../public/js/dds.js');
const { loadMap, loadMapLayoutHeader } = await import('../public/js/ted.js');
const count = name => reads.get([...FILES.keys()].find(key => key.endsWith(name))) || 0;

// loads under way at the same time share one read
const [a, b] = await Promise.all([loadDDS('ground.dds'), loadDDS('ground.dds')]);
assert.equal(a.width, 1);
assert.equal(b.width, 1);
assert.equal(count('GROUND.DDS'), 1);

// a terrain texture's file is not kept once it is read
await loadDDS('ground.dds');
assert.equal(count('GROUND.DDS'), 2);

// nor is a map's, whichever way it was read first
await loadMapLayoutHeader('field.ted');
assert.equal(count('FIELD.TED'), 1);
await loadMap('field.ted');
assert.equal(count('FIELD.TED'), 2);
assert.equal((await loadMap('field.ted')).file, 'field.ted');
assert.equal(count('FIELD.TED'), 3);

console.log('raw file cache: map files and terrain textures are let go after they are read');
process.exit(0);
