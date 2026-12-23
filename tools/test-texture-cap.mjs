// The planet texture cap keeps compressed top levels whole 4x4 blocks, and WebGPU skips textures that are not.
import assert from 'node:assert/strict';
import * as THREE from 'three';

globalThis.fetch = async () => new Response(null, { status: 404 });
globalThis.GPUTextureUsage ||= { COPY_SRC: 1, COPY_DST: 2, TEXTURE_BINDING: 4, STORAGE_BINDING: 8, RENDER_ATTACHMENT: 16 };

const { capCopy } = await import('../public/js/dds.js');
const { GPURenderer } = await import('../public/js/gpu/renderer.js');

const chain = (w, h, bytes) => {
  const out = [];
  for (;;) {
    out.push({ width: w, height: h, data: new Uint8Array(bytes(w, h)) });
    if (w === 1 && h === 1) return out;
    w = Math.max(1, w >> 1);
    h = Math.max(1, h >> 1);
  }
};
const dxt = (w, h) =>
  new THREE.CompressedTexture(
    chain(w, h, (x, y) => Math.ceil(x / 4) * Math.ceil(y / 4) * 16),
    w,
    h,
    THREE.RGBA_S3TC_DXT3_Format
  );
const capped = (t, cap) => {
  capCopy(t, cap);
  return [t.mipmaps[0].width, t.mipmaps[0].height, t.image.width, t.image.height];
};

assert.deepEqual(capped(dxt(4096, 2048), 1024), [1024, 512, 1024, 512], 'a compressed picture is capped at the first level in the cap');
assert.deepEqual(
  capped(dxt(2748, 1376), 1024),
  [2748, 1376, 2748, 1376],
  'a 2748x1376 picture has no level of whole blocks under the cap (1374x688, 687x344, ...), so it stays whole'
);
assert.deepEqual(capped(dxt(4068, 4068), 1024), [508, 508, 508, 508], 'the 1017x1017 level is passed over for 508x508');
const rgba = new THREE.DataTexture(null, 2748, 1376);
rgba.mipmaps = chain(2748, 1376, (x, y) => x * y * 4);
assert.deepEqual(capped(rgba, 1024), [687, 344, 687, 344], 'an unpacked picture has no blocks and is capped as before');

{
  let made = 0,
    label = null;
  const warned = [];
  const r = Object.create(GPURenderer.prototype);
  Object.assign(r, {
    device: {
      limits: { maxTextureDimension2D: 8192 },
      createTexture: d => {
        made++;
        label = d.label;
        return { size: d.size, createView: () => ({ size: d.size }), destroy() {} };
      },
      queue: { writeTexture() {} }
    },
    textures: new WeakMap(),
    depthViews: new WeakMap(),
    empty: { '2d': { empty: true } },
    trash: []
  });
  const warn = console.warn;
  console.warn = (...a) => warned.push(a.join(' '));
  try {
    const odd = dxt(687, 344);
    odd.name = 'w_odd.dds';
    odd.needsUpdate = true;
    assert.equal(r.texture(odd).view.empty, true, 'a compressed texture of partial blocks draws as the empty texture');
    assert.equal(made, 0, 'no GPU texture is made for it, so its bind group and frame stay valid');
    assert.match(warned.join('\n'), /w_odd\.dds 687x344 is not whole 4x4 blocks/, 'the warning names the file');
    const whole = dxt(2748, 1376);
    whole.name = 'w_whole.dds';
    whole.needsUpdate = true;
    assert.deepEqual(r.texture(whole).view.size, [2748, 1376, 1], 'a texture of whole blocks is made as before');
    assert.equal(made, 1);
    assert.equal(label, 'w_whole.dds', 'the GPU texture carries the file name into WebGPU error messages');
  } finally {
    console.warn = warn;
  }
}

{
  // An uncompressed single-level texture over the device limit (a mod's 12800x12800 galaxy map
  // under the default 8192) is scaled down at upload instead of failing to create.
  const sizes = [],
    written = [];
  const r = Object.create(GPURenderer.prototype);
  Object.assign(r, {
    device: {
      limits: { maxTextureDimension2D: 8 },
      createTexture: d => {
        sizes.push(d.size);
        return { size: d.size, createView: () => ({ size: d.size }), destroy() {} };
      },
      queue: { writeTexture: (dst, data, layout, size) => written.push({ data, layout, size }) }
    },
    textures: new WeakMap(),
    depthViews: new WeakMap(),
    empty: { '2d': { empty: true } },
    trash: []
  });
  const px = new Uint8Array(16 * 12 * 4);
  for (let y = 0; y < 12; y++) for (let x = 0; x < 16; x++) px.set([x < 8 ? 200 : 0, 100, y, 255], (y * 16 + x) * 4);
  const big = new THREE.DataTexture(px, 16, 12, THREE.RGBAFormat);
  big.name = 'Galaxy_Done_Names.dds';
  big.needsUpdate = true;
  assert.deepEqual(r.texture(big).view.size, [8, 6, 1], 'a 16x12 picture under an 8 limit is made 8x6');
  assert.deepEqual(sizes, [[8, 6, 1]]);
  const top = written[0];
  assert.deepEqual(top.size.slice(0, 2), [8, 6]);
  assert.equal(top.layout.bytesPerRow, 32);
  const at = (x, y) => Array.from(top.data.subarray((y * 8 + x) * 4, (y * 8 + x) * 4 + 4));
  assert.deepEqual(at(0, 0), [200, 100, 1, 255], 'each pixel averages the 2x2 it covers');
  assert.deepEqual(at(7, 5), [0, 100, 11, 255]);

  const { shrinkPixels } = await import('../public/js/gpu/renderer.js');
  const odd = shrinkPixels({ data: new Uint8Array((12800 / 100) * 4 * 3), width: 128, height: 3 }, 4, false, 4, 82);
  assert.deepEqual([odd.width, odd.height], [82, 1], 'a non-integer ratio keeps the aspect and fits the limit');
}

console.log(
  'Texture cap keeps compressed top levels whole 4x4 blocks; WebGPU leaves out partial-block textures and scales oversized uncompressed ones'
);
