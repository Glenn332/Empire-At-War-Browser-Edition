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

// Warm-up asks a new battle's renderer for a texture of an earlier scene that this battle may never draw.
const { GPURenderer } = await import('../public/js/gpu/renderer.js');
globalThis.GPUTextureUsage ??= { TEXTURE_BINDING: 1, COPY_DST: 2, RENDER_ATTACHMENT: 4 };
const makeRenderer = () => {
  const written = [];
  return Object.assign(Object.create(GPURenderer.prototype), {
    written,
    textures: new WeakMap(),
    depthViews: new WeakMap(),
    empty: {},
    mipmaps() {},
    device: {
      limits: { maxTextureDimension2D: 8192 },
      createTexture: () => ({ createView: () => ({}) }),
      queue: { writeTexture: (to, data) => written.push([...data]) }
    }
  });
};
const picturesIn = async () => {
  await previous.userData.pictures;
  await new Promise(resolve => setTimeout(resolve));
};
const battle = makeRenderer();
battle.sent(previous);
await picturesIn();
assert.equal(reads, 4);
assert.deepEqual(battle.written, [[255, 255, 255, 255]], 'pictures read again are uploaded when they arrive, drawn or not');
assert.equal(previous.image.data, undefined, 'and go away once they are uploaded');

const second = makeRenderer();
second.sent(previous);
await picturesIn();
assert.equal(reads, 5);
assert.equal(second.written.length, 1);
assert.deepEqual([...previous.image.data], [255, 255, 255, 255], 'a second renderer in the same scene makes them stay');
releaseKeptPictures();
assert.equal(previous.image.data, undefined, 'until the scene changes');

const closed = makeRenderer();
closed.sent(previous);
closed.disposed = true;
await picturesIn();
assert.equal(closed.written.length, 0, 'a closed renderer uploads nothing');
releaseKeptPictures();
assert.equal(previous.image.data, undefined, 'and its pictures go away at the next scene change');
