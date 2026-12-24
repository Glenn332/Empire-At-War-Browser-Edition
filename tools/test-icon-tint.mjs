import assert from 'node:assert/strict';

const counts = { getImageData: 0, toDataURL: 0, putImageData: 0 };
let forbidReadbacks = false;

class MockImageData {
  constructor(dataOrW, wOrH, h) {
    if (typeof dataOrW === 'number') {
      this.width = dataOrW;
      this.height = wOrH;
      this.data = new Uint8ClampedArray(this.width * this.height * 4);
    } else {
      this.data = dataOrW;
      this.width = wOrH;
      this.height = h ?? dataOrW.length / (wOrH * 4);
    }
  }
}

function makeCanvas(w = 0, h = 0) {
  let _w = w,
    _h = h;
  let pixels = new Uint8ClampedArray(Math.max(0, _w * _h * 4));
  let ctx = null;
  const ensure = () => {
    const need = Math.max(0, _w * _h * 4);
    if (pixels.length !== need) pixels = new Uint8ClampedArray(need);
  };
  return {
    get width() {
      return _w;
    },
    set width(v) {
      _w = v | 0;
      ensure();
    },
    get height() {
      return _h;
    },
    set height(v) {
      _h = v | 0;
      ensure();
    },
    get _pixels() {
      return pixels;
    },
    getContext() {
      if (ctx) return ctx;
      let fillStyle = '#000000';
      ctx = {
        get fillStyle() {
          return fillStyle;
        },
        set fillStyle(v) {
          if (typeof v === 'string' && v.startsWith('rgb(')) {
            const m = v.match(/[\d.]+/g);
            if (m && m.length >= 3) {
              fillStyle =
                '#' +
                m
                  .slice(0, 3)
                  .map(n => Number(n).toString(16).padStart(2, '0'))
                  .join('');
              return;
            }
          }
          fillStyle = v;
        },
        globalAlpha: 1,
        globalCompositeOperation: 'source-over',
        imageSmoothingQuality: 'low',
        scale() {},
        getTransform() {
          return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
        },
        drawImage() {},
        fillRect() {},
        beginPath() {},
        roundRect() {},
        stroke() {},
        getImageData() {
          counts.getImageData++;
          if (forbidReadbacks) throw new Error('unexpected getImageData GPU readback');
          return new MockImageData(new Uint8ClampedArray(pixels), _w, _h);
        },
        putImageData(img, dx = 0, dy = 0) {
          counts.putImageData++;
          ensure();
          for (let y = 0; y < img.height; y++) {
            const ty = dy + y;
            if (ty < 0 || ty >= _h) continue;
            for (let x = 0; x < img.width; x++) {
              const tx = dx + x;
              if (tx < 0 || tx >= _w) continue;
              const si = (y * img.width + x) * 4,
                di = (ty * _w + tx) * 4;
              pixels[di] = img.data[si];
              pixels[di + 1] = img.data[si + 1];
              pixels[di + 2] = img.data[si + 2];
              pixels[di + 3] = img.data[si + 3];
            }
          }
        }
      };
      return ctx;
    },
    toDataURL() {
      counts.toDataURL++;
      if (forbidReadbacks) throw new Error('unexpected toDataURL GPU readback');
      return 'data:image/png;base64,stub';
    }
  };
}

globalThis.ImageData = MockImageData;
globalThis.devicePixelRatio = 1;
globalThis.document = {
  createElement(tag) {
    assert.equal(tag, 'canvas');
    return makeCanvas();
  },
  addEventListener() {},
  removeEventListener() {}
};
globalThis.Element = class {};
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.location ||= { search: '', href: 'http://localhost/' };

// Build a 32x32 synthetic TGA atlas with alpha 0, 1, 127, 254, 255 and an overhanging icon rect.
const W = 32,
  H = 32;
const iconDefs = [
  { name: 'EDGE_TEST.TGA', x: 0, y: 0, w: 16, h: 16 },
  { name: 'OVERHANG.TGA', x: 24, y: 24, w: 16, h: 16 }
];
const mtd = new Uint8Array(4 + iconDefs.length * 81);
const md = new DataView(mtd.buffer);
md.setUint32(0, iconDefs.length, true);
iconDefs.forEach((ic, idx) => {
  const o = 4 + idx * 81;
  for (let j = 0; j < ic.name.length; j++) mtd[o + j] = ic.name.charCodeAt(j);
  md.setUint32(o + 64, ic.x, true);
  md.setUint32(o + 68, ic.y, true);
  md.setUint32(o + 72, ic.w, true);
  md.setUint32(o + 76, ic.h, true);
});
const tga = new Uint8Array(18 + W * H * 4);
const td = new DataView(tga.buffer);
tga[2] = 2;
td.setUint16(12, W, true);
td.setUint16(14, H, true);
tga[16] = 32;
tga[17] = 0x20;
const alphas = [0, 1, 127, 254, 255];
const srcRgba = new Uint8ClampedArray(W * H * 4);
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const r = (x * 8 + y * 3) & 255,
      g = (y * 9 + x * 5) & 255,
      b = (x * 13 + y * 7) & 255,
      a = alphas[(x + y * 3) % alphas.length];
    const o = (y * W + x) * 4;
    srcRgba[o] = r;
    srcRgba[o + 1] = g;
    srcRgba[o + 2] = b;
    srcRgba[o + 3] = a;
    const p = 18 + o;
    tga[p] = b;
    tga[p + 1] = g;
    tga[p + 2] = r;
    tga[p + 3] = a;
  }
}

globalThis.fetch = async url => {
  const s = String(url);
  if (s.includes('MT_CommandBar.mtd')) return new Response(mtd.buffer, { status: 200 });
  if (s.includes('MT_CommandBar.tga')) return new Response(tga.buffer, { status: 200 });
  return new Response(null, { status: 404 });
};

const { loadIcons, iconCanvasRect, tintedPiece, tintedPieceUrl } = await import('../public/js/icons.js');
const { GalacticGame } = await import('../public/js/game/galactic.js');
const { Radar } = await import('../public/js/game/radar.js');
const { GrabIconStamps } = await import('../public/js/game/grabicon.js');

await loadIcons();
forbidReadbacks = true;

function expectedBytes(rect, rgb) {
  const out = new Uint8ClampedArray(rect.w * rect.h * 4);
  const k = rgb.map(v => Math.max(0, v) / 255);
  for (let y = 0; y < rect.h; y++) {
    const sy = rect.y + y;
    if (sy < 0 || sy >= H) continue;
    for (let x = 0; x < rect.w; x++) {
      const sx = rect.x + x;
      if (sx < 0 || sx >= W) continue;
      const si = (sy * W + sx) * 4,
        di = (y * rect.w + x) * 4;
      out[di] = srcRgba[si] * k[0];
      out[di + 1] = srcRgba[si + 1] * k[1];
      out[di + 2] = srcRgba[si + 2] * k[2];
      out[di + 3] = srcRgba[si + 3];
    }
  }
  return out;
}

// 1. Exact pixel parity on normal rect, overhanging rect, negative tint, and >255 saturating tint
const rEdge = iconCanvasRect('EDGE_TEST.TGA');
const rOver = iconCanvasRect('OVERHANG.TGA');
for (const rect of [rEdge, rOver]) {
  for (const rgb of [
    [255, 255, 255],
    [128, 64, 255],
    [-10, 300, 127.5],
    [0, 0, 0]
  ]) {
    const cv = tintedPiece(rect, rgb);
    assert.ok(cv, 'tintedPiece returned canvas');
    assert.equal(cv.width, rect.w);
    assert.equal(cv.height, rect.h);
    assert.deepEqual(cv._pixels, expectedBytes(rect, rgb), `pixel mismatch for ${JSON.stringify(rect)} rgb=${rgb}`);

    const url = tintedPieceUrl(rect, rgb);
    assert.ok(url.startsWith('data:image/bmp;base64,'), `expected pure-JS BMP data URL, got ${url.slice(0, 30)}`);
  }
}

// 2. Callers: GalacticGame.tinted, Radar.icon, GrabIconStamps.stamp perform zero GPU readbacks
const g = Object.create(GalacticGame.prototype);
for (let i = 0; i < 40; i++) {
  const cv = g.tinted('EDGE_TEST.TGA', [i / 40, 0.5, 1]);
  assert.ok(cv);
}
const radar = Object.create(Radar.prototype);
radar.icons = new Map();
for (let i = 0; i < 40; i++) {
  const cv = radar.icon('EDGE_TEST.TGA', [i * 5, 128, 255]);
  assert.ok(cv);
}
const stamps = new GrabIconStamps();
const fakeBar = { blank: rEdge, alpha: 1, lit: new Set(), selected: null, over: null };
for (let i = 0; i < 20; i++) {
  const st = stamps.stamp(fakeBar, `U_${i}`, rEdge, '#33aa66', 28, 0, 1, 8);
  assert.ok(st);
}

assert.equal(counts.getImageData, 0, `expected 0 getImageData readbacks, got ${counts.getImageData}`);
assert.equal(counts.toDataURL, 0, `expected 0 toDataURL readbacks, got ${counts.toDataURL}`);
console.log(JSON.stringify({ counts, status: 'ok' }));
console.log('icon cpu tint ok');
// Importing galactic.js loads aidebug.js which starts a 1s setInterval.
process.exit(0);
