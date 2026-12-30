// The <Sharper_Pictures> of a battle over land (groundpictures.js, sharperpictures.js): off without the row; a file's own blocks
// are kept where they fit; larger and smaller ones keep their colours; no edge gets a rim.
import assert from 'node:assert/strict';
import { decodeDXT } from '../public/js/ddsdecode.js';
import { readGroundLook } from '../public/js/game/groundlook.js';
import { sharperGround, sizeFor } from '../public/js/game/groundpictures.js';
import { blocksOf, doubled, halved, sharperPicture } from '../public/js/game/sharperpictures.js';
import { groundMaterial } from '../public/js/game/terrain.js';
import { parseXML } from '../public/js/xml.js';

globalThis.fetch = async () => new Response(null, { status: 404 }); // there are no pictures

// ---- the row ----
const rowOf = text => readGroundLook(parseXML(`<Ground_Look>${text}</Ground_Look>`).child('Ground_Look')).sharper;
assert.equal(rowOf(''), null, 'off without the row');
assert.deepEqual(rowOf('<Sharper_Pictures />'), { most: 1024 }, 'the short row is enough');
assert.deepEqual(rowOf('<Sharper_Pictures Most="9000" />'), { most: 2048 });
assert.deepEqual(rowOf('<Sharper_Pictures Most="700" />'), { most: 512 }, 'a size there is none of is the next smaller');

// ---- how large ----
const files = (count, width) => Array.from({ length: count }, () => ({ width }));
assert.equal(sizeFor(files(3, 256), 2048), 1024, 'small ones are enlarged');
assert.equal(sizeFor(files(3, 2048), 2048), 2048);
assert.equal(sizeFor(files(3, 4096), 1024), 1024, 'never more than was asked for');
assert.equal(sizeFor(files(40, 2048), 2048), 1024, 'none so large where there are many');
assert.equal(sizeFor(files(3, 512), 1024, 1), 512, 'less for a player who has turned textures down');
assert.equal(sizeFor([null], 512), 512);

// ---- the pictures ----
const SIDE = 16,
  half = new Uint8Array(SIDE * SIDE * 4).map((_, i) => (i % 4 === 3 ? 255 : (i >> 2) % SIDE < SIDE / 2 ? 40 : 200)),
  meanOf = dots => dots.reduce((sum, value, i) => sum + (i % 4 === 0 ? value : 0), 0) / (dots.length / 4),
  large = doubled(half, SIDE, SIDE);
assert.equal(large.length, half.length * 4);
assert.ok(Math.abs(meanOf(large) - meanOf(half)) < 1, 'as light as it was');
assert.ok(
  large.every((value, i) => i % 4 === 3 || (value >= 40 && value <= 200)),
  'no rim along its edge'
);
assert.ok(Math.abs(meanOf(halved(large, SIDE * 2, SIDE * 2)) - meanOf(half)) < 1);

const own = blocksOf(half, SIDE, SIDE),
  small = blocksOf(halved(half, SIDE, SIDE), 8, 8),
  sizes = [
    { data: own, width: 16, height: 16 },
    { data: small, width: 8, height: 8 }
  ],
  kept = sharperPicture({ sizes, kind: 5, size: 16 });
assert.equal(kept.length, 5, 'with all its smaller sizes');
assert.ok(kept[0] === own && kept[1] === small, 'the blocks of the file are kept');
assert.deepEqual(
  kept.map(blocks => blocks.length),
  [256, 64, 16, 16, 16]
);
const larger = sharperPicture({ sizes, kind: 5, size: 64 });
assert.deepEqual(
  larger.map(blocks => blocks.length),
  [4096, 1024, 256, 64, 16, 16, 16]
);
assert.ok(Math.abs(meanOf(decodeDXT(larger[0], 64, 64, 5)) - 120) < 6);
assert.equal(
  sharperPicture({ sizes: [{ data: new Uint8Array(12 * 6 * 4).fill(90), width: 12, height: 6 }], kind: 0, size: 32 }).length,
  6,
  'one that is no square'
);

// ---- the ground ----
const layers = [{ texture: 'missing' }, { texture: '' }],
  sharper = await sharperGround(layers, { most: 1024 }),
  material = await groundMaterial({ layers }, [0, 1], null, 1, null, null, sharper),
  { image, mipmaps } = material.uniforms.map.value;
assert.equal(material.uniforms.map.value, sharper.map);
assert.deepEqual([image.width, image.height, image.depth, mipmaps.length], [1024, 1024, 2, 11]);
assert.equal(material.uniforms.bump.value.image.width, 1024);
assert.equal(material.fragmentShader, (await groundMaterial({ layers }, [0, 1], null, 1)).fragmentShader, 'the shader is the same');
assert.equal((await groundMaterial({ layers }, [0], null, 1)).uniforms.map.value.image.width, 512, 'and without the row all is as before');

// ---- where the workers cannot be started ----
// (one picture that cannot be made larger leaves the others as they are, and the battle loads)
{
  const file = new Uint8Array(128 + 2048);
  new Uint32Array(file.buffer, 0, 32).set([0x20534444, 124, 0x1007, 64, 64, 0, 0, 1]);
  new Uint32Array(file.buffer, 76, 5).set([32, 4, 0x31545844, 0, 0]);
  globalThis.fetch = async () => new Response(file);
  globalThis.Worker = class {
    postMessage({ id, picture }) {
      if (!id) picture.sizes = null;
      setTimeout(() => this.onerror?.(new Event('error')), 1);
    }
    terminate() {}
  };
  const late = new Promise(resolve => setTimeout(() => resolve('it never ends'), 5000)),
    made = await Promise.race([sharperGround([{ texture: 'one.dds' }, { texture: 'two.dds' }], { most: 512 }), late]);
  assert.equal(made.map?.image.depth, 2, String(made));
  delete globalThis.Worker;
}
console.log('ground pictures ok');
process.exit(0);
