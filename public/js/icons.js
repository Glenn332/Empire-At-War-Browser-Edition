import { fetchBinary } from './vfs.js';
import { decodeTGA as decodePixels, loadTextureCanvas } from './dds.js';

const decodeTGA = buf => {
  const p = decodePixels(buf);
  return new ImageData(new Uint8ClampedArray(p.data.buffer), p.width, p.height);
};

// An icon as an uncompressed PNG, written by hand: quick to make, and every engine reads it. (It was a 32-bit
// BITFIELDS BMP before, which Chromium decodes but macOS's ImageIO, and with it the macOS app's WebKit, does not:
// every build-bar icon came out blank on the Mac.)
const CRC = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(bytes, from, to) {
  let c = -1;
  for (let i = from; i < to; i++) c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function pixelsUrl(w, h, fill) {
  const rgba = new Uint8Array(w * h * 4);
  fill(rgba, 0);
  const row = w * 4 + 1,
    raw = h * row,
    blocks = Math.max(1, Math.ceil(raw / 65535)),
    zlen = 2 + raw + blocks * 5 + 4;
  const out = new Uint8Array(8 + 25 + 12 + zlen + 12),
    d = new DataView(out.buffer);
  out.set([137, 80, 78, 71, 13, 10, 26, 10]);
  let o = 8;
  const chunk = (type, len, write) => {
    d.setUint32(o, len);
    for (let i = 0; i < 4; i++) out[o + 4 + i] = type.charCodeAt(i);
    write(o + 8);
    d.setUint32(o + 8 + len, crc32(out, o + 4, o + 8 + len));
    o += 12 + len;
  };
  chunk('IHDR', 13, at => {
    d.setUint32(at, w);
    d.setUint32(at + 4, h);
    out.set([8, 6, 0, 0, 0], at + 8);
  });
  chunk('IDAT', zlen, at => {
    out[at] = 0x78;
    out[at + 1] = 0x01;
    let p = at + 2,
      a = 1,
      b = 0,
      left = raw,
      src = 0;
    // the scanlines (a 0 filter byte, then the row) in stored deflate blocks of at most 65535 bytes
    let inRow = 0;
    while (left > 0) {
      const n = Math.min(65535, left);
      left -= n;
      out[p] = left ? 0 : 1;
      d.setUint16(p + 1, n, true);
      d.setUint16(p + 3, ~n & 0xffff, true);
      p += 5;
      for (let k = 0; k < n; k++) {
        let v;
        if (inRow === 0) v = 0;
        else v = rgba[src++];
        if (++inRow === row) inRow = 0;
        out[p++] = v;
        a = (a + v) % 65521;
        b = (b + a) % 65521;
      }
    }
    d.setUint32(p, ((b << 16) | a) >>> 0);
  });
  chunk('IEND', 0, () => {});
  return 'data:image/png;base64,' + base64(out);
}

function base64(bytes) {
  if (bytes.toBase64) return bytes.toBase64();
  const parts = [];
  for (let i = 0; i < bytes.length; i += 0x8000) parts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)));
  return btoa(parts.join(''));
}

const rects = new Map();
let atlas = null,
  pixels = null;
const urls = new Map();

export async function loadIcons() {
  const [mtd, tga] = await Promise.all([
    fetchBinary('Data/Art/Textures/MT_CommandBar.mtd', { keep: false }),
    fetchBinary('Data/Art/Textures/MT_CommandBar.tga', { keep: false })
  ]);
  if (!mtd || !tga) return;
  const d = new DataView(mtd),
    b = new Uint8Array(mtd);
  const n = d.getUint32(0, true);
  for (let i = 0; i < n; i++) {
    const o = 4 + i * 81;
    let name = '';
    for (let j = 0; j < 64 && b[o + j]; j++) name += String.fromCharCode(b[o + j]);
    rects.set(name.toUpperCase(), {
      x: d.getUint32(o + 64, true),
      y: d.getUint32(o + 68, true),
      w: d.getUint32(o + 72, true),
      h: d.getUint32(o + 76, true)
    });
  }
  // The engine reads a .dds in place of a missing .tga, and many mods ship the atlas only as MT_CommandBar.dds,
  // which the file system then hands us for the .tga name. Decoding that as a TGA left every icon blank.
  if (new DataView(tga).getUint32(0, true) === 0x20534444) {
    const cv = await loadTextureCanvas('MT_CommandBar.tga').catch(e => console.warn('MT_CommandBar', e));
    if (!cv) return;
    pixels = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height);
    atlas = cv;
    return;
  }
  const img = (pixels = decodeTGA(tga));
  atlas = document.createElement('canvas');
  atlas.width = img.width;
  atlas.height = img.height;
  atlas.getContext('2d').putImageData(img, 0, 0);
}

export function iconUrl(name) {
  if (!name || !atlas) return '';
  const key = name.trim().toUpperCase();
  if (urls.has(key)) return urls.get(key);
  const r = rects.get(key);
  let url = '';
  if (r) {
    const src = pixels.data,
      cw = Math.max(0, Math.min(r.w, pixels.width - r.x)) * 4;
    url = pixelsUrl(r.w, r.h, (dst, at) => {
      for (let y = 0; y < Math.min(r.h, pixels.height - r.y); y++) {
        const i = ((r.y + y) * pixels.width + r.x) * 4;
        dst.set(src.subarray(i, i + cw), at + y * r.w * 4);
      }
    });
  }
  urls.set(key, url);
  return url;
}

export function iconAdditiveUrl(name, tint = null) {
  if (!name || !pixels) return '';
  const key = name.trim().toUpperCase(),
    t = tint && tint.slice(0, 3).some(v => v !== 1) ? tint.slice(0, 3) : null;
  const cacheKey = key + '|+' + (t ? t.join(',') : '');
  if (urls.has(cacheKey)) return urls.get(cacheKey);
  const r = rects.get(key);
  let url = '';
  if (r) {
    const src = pixels.data,
      [tr, tg, tb] = t || [1, 1, 1];
    url = pixelsUrl(r.w, r.h, (bytes, at) => {
      const dst = new Uint8ClampedArray(bytes.buffer, at);
      for (let y = 0; y < r.h; y++)
        for (let x = 0; x < r.w; x++) {
          const i = ((r.y + y) * pixels.width + r.x + x) * 4,
            o = (y * r.w + x) * 4;
          const cr = src[i] * tr,
            cg = src[i + 1] * tg,
            cb = src[i + 2] * tb,
            a = Math.max(cr, cg, cb);
          if (a <= 0) continue;
          dst[o] = (cr * 255) / a;
          dst[o + 1] = (cg * 255) / a;
          dst[o + 2] = (cb * 255) / a;
          dst[o + 3] = a;
        }
    });
  }
  urls.set(cacheKey, url);
  return url;
}

const opaque = new Map();
export function iconOpaque(name) {
  const key = name ? name.trim().toUpperCase() : '';
  if (opaque.has(key)) return opaque.get(key);
  const r = rects.get(key);
  if (!r || !pixels) return false;
  let solid = 0;
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) if (pixels.data[((r.y + y) * pixels.width + r.x + x) * 4 + 3] >= 250) solid++;
  const all = solid >= r.w * r.h * 0.8;
  opaque.set(key, all);
  return all;
}

export function iconCanvasRect(name) {
  return name ? rects.get(name.trim().toUpperCase()) : null;
}
export function iconAtlas() {
  return atlas;
}

export function warmIcons(names) {
  const todo = [...new Set(names)].filter(n => n && !urls.has(n.trim().toUpperCase()));
  return new Promise(done => {
    const step = () => {
      const until = performance.now() + 6;
      while (todo.length && performance.now() < until) iconUrl(todo.pop());
      if (todo.length) setTimeout(step, 0);
      else done();
    };
    step();
  });
}
