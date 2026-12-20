import assert from 'node:assert/strict';
import { pictureLayer, sampleLayer } from '../public/js/icons.js';

// pictureLayer (and atlasLayer) redraw a picture at the device pixels a box covers by sampling it in script. This checks
// the sampler against the plain per-pixel form of the same filter, byte for byte, on synthetic pictures: enlarged,
// shrunk, shrunk on one axis only, at fractional and negative places, tinted, and sampling past the picture's border
// (which wraps, like the engine's sampler).

class ImageDataStub {
  constructor(w, h) {
    this.width = w;
    this.height = h;
    this.data = new Uint8ClampedArray(w * h * 4);
  }
}
globalThis.ImageData ??= ImageDataStub;
let drawn = null;
globalThis.document = { createElement: () => ({ getContext: () => ({ putImageData: d => (drawn = d) }) }) };

function reference(image, r, x, y, w, h, tint) {
  const x0 = Math.floor(x),
    y0 = Math.floor(y),
    cw = Math.ceil(x + w) - x0,
    ch = Math.ceil(y + h) - y0;
  const src = image.data,
    W = image.width,
    H = image.height,
    sx = r.w / w,
    sy = r.h / h,
    kx = Math.max(1, Math.ceil(sx - 1e-6)),
    ky = Math.max(1, Math.ceil(sy - 1e-6)),
    [tr, tg, tb, ta = 1] = tint || [1, 1, 1, 1],
    dst = new Uint8ClampedArray(cw * ch * 4),
    acc = [0, 0, 0, 0];
  const sample = (tx, ty) => {
    const fx = Math.floor(tx),
      fy = Math.floor(ty),
      ax = tx - fx,
      ay = ty - fy;
    for (let j = 0; j < 4; j++) {
      const xx = (((fx + (j & 1)) % W) + W) % W,
        yy = (((fy + (j >> 1)) % H) + H) % H,
        f = (j & 1 ? ax : 1 - ax) * (j >> 1 ? ay : 1 - ay),
        i = (yy * W + xx) * 4;
      acc[0] += src[i] * f;
      acc[1] += src[i + 1] * f;
      acc[2] += src[i + 2] * f;
      acc[3] += src[i + 3] * f;
    }
  };
  for (let py = 0; py < ch; py++) {
    const cy = y0 + py + 0.5;
    if (cy < y || cy >= y + h) continue;
    for (let px = 0; px < cw; px++) {
      const cx = x0 + px + 0.5;
      if (cx < x || cx >= x + w) continue;
      acc[0] = acc[1] = acc[2] = acc[3] = 0;
      for (let b = 0; b < ky; b++)
        for (let a = 0; a < kx; a++)
          sample(r.x + (cx - x + ((a + 0.5) / kx - 0.5)) * sx - 0.5, r.y + (cy - y + ((b + 0.5) / ky - 0.5)) * sy - 0.5);
      const n = kx * ky,
        o = (py * cw + px) * 4;
      dst[o] = (acc[0] / n) * tr;
      dst[o + 1] = (acc[1] / n) * tg;
      dst[o + 2] = (acc[2] / n) * tb;
      dst[o + 3] = (acc[3] / n) * ta;
    }
  }
  return { data: dst, x: x0, y: y0, w: cw, h: ch };
}

let seed = 12345;
const rand = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32;

function picture(w, h) {
  const image = new ImageDataStub(w, h);
  for (let i = 0; i < image.data.length; i++) image.data[i] = (rand() * 256) | 0;
  // some fully transparent texels with colour under them, as atlas art has around its edges
  for (let i = 3; i < image.data.length; i += 4 * 7) image.data[i] = 0;
  return { width: w, height: h, getContext: () => ({ getImageData: () => image }), image };
}

const cases = [
  ['enlarged', 37, 29, 3.25, 5.5, 120.4, 88.7, null],
  ['shrunk', 200, 160, 0.4, 0.9, 61.3, 47.2, null],
  ['shrunk across, enlarged down', 300, 12, 10.1, 2.2, 77.7, 40.3, null],
  ['same size, whole pixels', 64, 64, 8, 8, 64, 64, null],
  ['negative place', 50, 40, -7.6, -3.3, 81, 66.6, null],
  ['tinted', 40, 40, 0.5, 0.5, 55.5, 55.5, [0.5, 0.8, 1, 0.6]],
  ['thin bar', 256, 6, 0.3, 0.7, 1500.2, 9.4, null],
  ['one pixel', 9, 9, 4.2, 4.2, 0.9, 0.9, null]
];
const check = (name, got, want) => {
  assert.ok(got, name + ': a layer');
  assert.equal(got.x, want.x, name + ': left');
  assert.equal(got.y, want.y, name + ': top');
  assert.equal(drawn.width, want.w, name + ': width');
  assert.equal(drawn.height, want.h, name + ': height');
  assert.deepEqual(drawn.data, want.data, name + ': pixels');
};
for (const [name, pw, ph, x, y, w, h, tint] of cases) {
  drawn = null;
  const pic = picture(pw, ph);
  check(name, pictureLayer(pic, x, y, w, h, tint), reference(pic.image, { x: 0, y: 0, w: pw, h: ph }, x, y, w, h, tint));
}

// Pieces of a larger atlas: the sampler reads rows W texels wide and wraps at the whole atlas border, not the piece's.
const atlasCases = [
  ['atlas piece, enlarged', 128, 96, { x: 17, y: 11, w: 30, h: 20 }, 2.3, 4.7, 91.2, 61.9, null],
  ['atlas piece, shrunk', 128, 96, { x: 40, y: 30, w: 60, h: 50 }, -1.4, 0.6, 17.3, 13.1, null],
  ['atlas piece at right and bottom edge', 128, 96, { x: 100, y: 70, w: 28, h: 26 }, 3.5, 3.5, 70.4, 52.6, null],
  ['atlas piece at right and bottom edge, shrunk', 128, 96, { x: 100, y: 70, w: 28, h: 26 }, 0.2, 0.2, 9.6, 7.1, [1, 0.5, 0.25]],
  ['atlas piece at left and top edge', 128, 96, { x: 0, y: 0, w: 28, h: 26 }, 5.5, 5.5, 70.4, 52.6, null],
  ['atlas piece, enlarged across, shrunk down', 128, 96, { x: 9, y: 5, w: 12, h: 70 }, 1.1, 2.2, 60.8, 21.5, [0.9, 0.7, 0.5, 0.8]],
  ['atlas piece, shrunk across, enlarged down', 128, 96, { x: 9, y: 5, w: 90, h: 8 }, 1.1, 2.2, 21.5, 60.8, null]
];
for (const [name, pw, ph, r, x, y, w, h, tint] of atlasCases) {
  drawn = null;
  const pic = picture(pw, ph);
  check(name, sampleLayer(pic.image, r, x, y, w, h, tint), reference(pic.image, r, x, y, w, h, tint));
}

// A 3-element tint (alpha defaults to 1), a 1x1 source, and boxes that cover no pixel centre.
{
  drawn = null;
  const pic = picture(20, 20);
  check(
    'three-element tint',
    pictureLayer(pic, 1.5, 2.5, 33.3, 12.2, [0.3, 0.6, 0.9]),
    reference(pic.image, { x: 0, y: 0, w: 20, h: 20 }, 1.5, 2.5, 33.3, 12.2, [0.3, 0.6, 0.9])
  );
  drawn = null;
  const one = picture(1, 1);
  check(
    '1x1 source',
    pictureLayer(one, 0.3, 0.3, 7.4, 5.9, null),
    reference(one.image, { x: 0, y: 0, w: 1, h: 1 }, 0.3, 0.3, 7.4, 5.9, null)
  );
}
for (const [name, x, y, w, h] of [
  ['box between pixel centres', 0.1, 0.1, 0.2, 0.2],
  ['box between pixel centres on one axis', 0.1, 0.2, 40, 0.2],
  ['tiny box', 0.1, 0.1, 1e-9, 1e-9],
  ['tiny box on one axis', 3.1, 3.1, 1e-9, 10],
  ['empty across, tiny down', 0.5, 0.1, 1e-9, 0.2],
  ['tiny across, empty down', 0.1, 0.5, 0.2, 1e-9]
]) {
  drawn = null;
  const pic = picture(256, 256),
    t = performance.now(),
    got = pictureLayer(pic, x, y, w, h, null),
    want = reference(pic.image, { x: 0, y: 0, w: 256, h: 256 }, x, y, w, h, null);
  assert.ok(performance.now() - t < 1000, name + ': returns quickly');
  check(name, got, want);
  assert.ok(
    drawn.data.every(v => v === 0),
    name + ': stays transparent'
  );
}
assert.equal(pictureLayer(picture(4, 4), 0, 0, 0, 5), null, 'nothing for an empty box');

console.log(`picture sampling: ${cases.length + atlasCases.length + 8} cases match the per-pixel filter byte for byte`);
