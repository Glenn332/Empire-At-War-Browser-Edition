import assert from 'node:assert/strict';

// Two one-pixel DDS files, one from an earlier scene and one new to this battle.
const picture = new ArrayBuffer(132);
const header = new Uint32Array(picture);
header[0] = 0x20534444;
header[3] = header[4] = 1;
header[22] = 32;
header[23] = 255;
header[24] = 65280;
header[25] = 16711680;
header[26] = 4278190080;
header[32] = 4294967295;

let reads = 0;
globalThis.fetch = async url => {
  if (!String(url).includes('.dds')) return new Response(null, { status: 404 });
  reads++;
  return new Response(picture);
};
const { eachTextureReady, loadTexture, releaseKeptPictures, texturesReady } = await import('../public/js/dds.js');
const previous = loadTexture('previous');
await eachTextureReady(texture => texture.onUpdate(texture));
assert.equal(previous.image.data, undefined);
releaseKeptPictures();

const current = loadTexture('current');
const uploads = [];
await eachTextureReady(texture => uploads.push(texture));
assert.deepEqual(uploads, [current], 'initial warm-up skips released pictures');
assert.deepEqual(await texturesReady(), [current], 'later ship batches skip them too');
assert.equal(reads, 2);

// Drawing a material checks image completeness, which starts the missing file read.
assert.equal(previous.image.complete, false);
await previous.userData.pictures;
assert.equal(reads, 3);
assert.deepEqual([...previous.image.data], [255, 255, 255, 255]);
releaseKeptPictures();
assert.equal(previous.image.data, undefined, 'restored pictures go away at the next scene change');
