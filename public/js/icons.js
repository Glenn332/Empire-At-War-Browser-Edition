import { fetchBinary } from './vfs.js';
import { decodeTGA as decodePixels, loadTextureCanvas, textureRGBA } from './dds.js';
import { releaseCanvas } from './canvasrelease.js';

const decodeTGA = buf => {
  const p = decodePixels(buf);
  return new ImageData(new Uint8ClampedArray(p.data.buffer), p.width, p.height);
};

function pixelsUrl(w, h, fill) {
  const head = 14 + 108,
    bytes = new Uint8Array(head + w * h * 4),
    d = new DataView(bytes.buffer);
  fill(bytes, head);
  let seen = false;
  for (let i = head + 3; i < bytes.length && !seen; i += 4) seen = bytes[i] !== 0;
  if (!seen) {
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    cv.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(bytes.buffer, head), w, h), 0, 0);
    const url = cv.toDataURL();
    releaseCanvas(cv);
    return url;
  }
  d.setUint16(0, 0x4d42, true);
  d.setUint32(2, bytes.length, true);
  d.setUint32(10, head, true);
  d.setUint32(14, 108, true);
  d.setInt32(18, w, true);
  d.setInt32(22, -h, true);
  d.setUint16(26, 1, true);
  d.setUint16(28, 32, true);
  d.setUint32(30, 3, true);
  d.setUint32(34, w * h * 4, true);
  d.setUint32(54, 0x000000ff, true);
  d.setUint32(58, 0x0000ff00, true);
  d.setUint32(62, 0x00ff0000, true);
  d.setUint32(66, 0xff000000, true);
  d.setUint32(70, 0x73524742, true);
  return 'data:image/bmp;base64,' + base64(bytes);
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

// ---- marked icons: MY_ICON.TGA@FFCD3C is MY_ICON.TGA with a diamond of that colour in its corner ----
// The copy is made when something first asks for it, and kept in rows added under the game's own icons.
const MARKED = /^(.+)@([0-9A-F]{6})$/;
const MARK_SHARE = 0.17;
const SMALLEST_MARK = 4;
const ADDED_ROWS = 256;
const ROOM = 2;
let shelf = null;

export const markedIconName = (name, color) => name.trim() + '@' + color.slice(1);

function drawMark(at, color) {
  const size = Math.max(SMALLEST_MARK, Math.round(Math.min(at.w, at.h) * MARK_SHARE)),
    middle = size + 1,
    rgb = [0, 2, 4].map(from => parseInt(color.slice(from, from + 2), 16));
  for (let y = 0; y < Math.min(at.h, 2 * middle); y++)
    for (let x = 0; x < Math.min(at.w, 2 * middle); x++) {
      const away = Math.abs(x - middle) + Math.abs(y - middle);
      if (away > size) continue;
      // a dark edge keeps it readable on any picture
      pixels.data.set([...(away === size ? [0, 0, 0] : rgb), 255], ((at.y + y) * pixels.width + at.x + x) * 4);
    }
}

function addRows(height) {
  const data = new Uint8ClampedArray(pixels.width * height * 4);
  data.set(pixels.data);
  pixels = new ImageData(data, pixels.width, height);
  // the same canvas, for those who already hold it
  atlas.height = height;
  atlas.getContext('2d').putImageData(pixels, 0, 0);
}

function markedRect(key) {
  const [, name, color] = MARKED.exec(key) || [],
    from = name && rects.get(name);
  if (!from || !pixels || from.w > pixels.width) return undefined;
  shelf ||= { x: 0, y: pixels.height, height: 0 };
  if (shelf.x + from.w > pixels.width) shelf = { x: 0, y: shelf.y + shelf.height + ROOM, height: 0 };
  const at = { x: shelf.x, y: shelf.y, w: from.w, h: from.h };
  shelf.x += from.w + ROOM;
  shelf.height = Math.max(shelf.height, from.h);
  if (at.y + at.h > pixels.height) addRows(at.y + at.h + ADDED_ROWS);
  for (let y = 0; y < at.h; y++) {
    const start = ((from.y + y) * pixels.width + from.x) * 4;
    pixels.data.copyWithin(((at.y + y) * pixels.width + at.x) * 4, start, start + at.w * 4);
  }
  drawMark(at, color);
  atlas.getContext('2d').putImageData(pixels, 0, 0, at.x, at.y, at.w, at.h);
  rects.set(key, at);
  return at;
}

const rectOf = name => {
  const key = name.trim().toUpperCase();
  return rects.get(key) || markedRect(key);
};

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
    let raw = null;
    try {
      raw = textureRGBA(tga);
    } catch {}
    pixels = raw && raw.width === cv.width && raw.height === cv.height ? raw : cv.getContext('2d').getImageData(0, 0, cv.width, cv.height);
    atlas = cv;
    return;
  }
  const img = (pixels = decodeTGA(tga));
  atlas = document.createElement('canvas');
  atlas.width = img.width;
  atlas.height = img.height;
  atlas.getContext('2d').putImageData(img, 0, 0);
}

// Which atlas piece a URL from iconUrl / iconAdditiveUrl shows, so art set through a CSS variable can be redrawn from
// the atlas at the device pixels it lands on.
const sources = new Map();
export function iconSource(url) {
  return (url && sources.get(url)) || null;
}

export function iconUrl(name) {
  if (!name || !atlas) return '';
  const key = name.trim().toUpperCase();
  if (urls.has(key)) return urls.get(key);
  const r = rectOf(key);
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
  if (url) sources.set(url, { name: key });
  return url;
}

export function iconAdditiveUrl(name, tint = null) {
  if (!name || !pixels) return '';
  const key = name.trim().toUpperCase(),
    t = tint && tint.slice(0, 3).some(v => v !== 1) ? tint.slice(0, 3) : null;
  const cacheKey = key + '|+' + (t ? t.join(',') : '');
  if (urls.has(cacheKey)) return urls.get(cacheKey);
  const r = rectOf(key);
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
  if (url) sources.set(url, { name: key, additive: true, tint: t });
  return url;
}

const opaque = new Map();
export function iconOpaque(name) {
  const key = name ? name.trim().toUpperCase() : '';
  if (opaque.has(key)) return opaque.get(key);
  const r = rectOf(key);
  if (!r || !pixels) return false;
  let solid = 0;
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) if (pixels.data[((r.y + y) * pixels.width + r.x + x) * 4 + 3] >= 250) solid++;
  const all = solid >= r.w * r.h * 0.8;
  opaque.set(key, all);
  return all;
}

// A piece of the atlas drawn the way the engine draws it, for the device-pixel rectangle x, y, w, h (fractions allowed):
// each covered pixel samples the atlas bilinearly at its centre from the full-size level, with straight (not
// premultiplied) alpha, so the colour stored under the transparent texels around the art filters into its edges, and
// the result is multiplied by `tint` like the engine's vertex colour. Wrapping at the atlas border matches the
// engine's sampler. Shrinking averages several such samples per pixel instead of skipping texels. Returns
// { canvas, x, y } to draw unscaled at whole pixels, or null when the atlas pixels aren't there.
export function atlasLayer(name, x, y, w, h, tint = null) {
  const r = name ? rectOf(name) : null;
  if (!r || !pixels) return null;
  return sampleLayer(pixels, r, x, y, w, h, tint);
}

// The same for any picture the page holds (a texture outside the atlas), registered with registerPicture.
const pictureData = new WeakMap();
export function pictureLayer(source, x, y, w, h, tint = null) {
  if (!source?.width || !source?.height) return null;
  let data = source.data ? source : pictureData.get(source);
  if (!data) {
    data = source.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, source.width, source.height);
    pictureData.set(source, data);
  }
  return sampleLayer(data, { x: 0, y: 0, w: data.width, h: data.height }, x, y, w, h, tint);
}

// Pictures that are not atlas pieces but can be redrawn the same way: a loose texture (canvas) or a button joined
// from left, middle and right pieces ({ joined: [{ look, x, w }], w, h } in the button's own units).
export function registerPicture(url, source) {
  if (url && source) sources.set(url, source);
}

export function sampleLayer(image, r, x, y, w, h, tint) {
  if (!(w > 0) || !(h > 0)) return null;
  const x0 = Math.floor(x),
    y0 = Math.floor(y),
    cw = Math.ceil(x + w) - x0,
    ch = Math.ceil(y + h) - y0;
  if (cw <= 0 || ch <= 0 || cw * ch > 4e6) return null;
  const src = image.data,
    W = image.width,
    H = image.height,
    sx = r.w / w,
    sy = r.h / h,
    kx = Math.max(1, Math.ceil(sx - 1e-6)),
    ky = Math.max(1, Math.ceil(sy - 1e-6)),
    [tr, tg, tb, ta = 1] = tint || [1, 1, 1, 1],
    out = new ImageData(cw, ch),
    dst = out.data,
    n = kx * ky;
  // Where each column's and each row's samples fall in the atlas, worked out once instead of for every pixel: the two
  // texels either side (wrapped at the border) and the fraction between them.
  const [cFrom, cTo] = covered(cw, x0, x, w),
    [rFrom, rTo] = covered(ch, y0, y, h),
    some = cFrom < cTo && rFrom < rTo,
    cols = some && taps(cFrom, cTo, kx, x0, x, r.x, sx, W, 4),
    rows = some && taps(rFrom, rTo, ky, y0, y, r.y, sy, H, W * 4);
  for (let py = rFrom; some && py < rTo; py++) {
    for (let px = cFrom; px < cTo; px++) {
      let c0 = 0,
        c1 = 0,
        c2 = 0,
        c3 = 0;
      for (let b = 0; b < ky; b++) {
        const t = (py - rFrom) * ky + b,
          ay = rows.frac[t],
          r0 = rows.at[2 * t],
          r1 = rows.at[2 * t + 1];
        for (let a = 0; a < kx; a++) {
          const u = (px - cFrom) * kx + a,
            ax = cols.frac[u],
            q0 = cols.at[2 * u],
            q1 = cols.at[2 * u + 1];
          // the four texels around the sample, in the order and with the weights the bilinear filter gives them
          let i = r0 + q0,
            f = (1 - ax) * (1 - ay);
          c0 += src[i] * f;
          c1 += src[i + 1] * f;
          c2 += src[i + 2] * f;
          c3 += src[i + 3] * f;
          i = r0 + q1;
          f = ax * (1 - ay);
          c0 += src[i] * f;
          c1 += src[i + 1] * f;
          c2 += src[i + 2] * f;
          c3 += src[i + 3] * f;
          i = r1 + q0;
          f = (1 - ax) * ay;
          c0 += src[i] * f;
          c1 += src[i + 1] * f;
          c2 += src[i + 2] * f;
          c3 += src[i + 3] * f;
          i = r1 + q1;
          f = ax * ay;
          c0 += src[i] * f;
          c1 += src[i + 1] * f;
          c2 += src[i + 2] * f;
          c3 += src[i + 3] * f;
        }
      }
      const o = (py * cw + px) * 4;
      dst[o] = (c0 / n) * tr;
      dst[o + 1] = (c1 / n) * tg;
      dst[o + 2] = (c2 / n) * tb;
      dst[o + 3] = (c3 / n) * ta;
    }
  }
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  canvas.getContext('2d').putImageData(out, 0, 0);
  return { canvas, x: x0, y: y0 };
}

// Along one axis, the output pixels from the first to (not including) the second returned number have their centre
// inside the box q..q+size (the centres rise by one, so they are contiguous). None gives from >= to.
function covered(count, p0, q, size) {
  const inside = p => p0 + p + 0.5 >= q && p0 + p + 0.5 < q + size;
  let from = 0;
  while (from < count && !inside(from)) from++;
  let to = from;
  while (to < count && inside(to)) to++;
  return [from, to];
}

// For each of those pixels' k samples: the offsets of the two texels it falls between (wrapped at `limit`, times
// `stride`) and the fraction between them, at index (p - from) * k + s. Only called when both axes cover a pixel.
function taps(from, to, k, p0, q, start, scale, limit, stride) {
  const at = new Int32Array((to - from) * k * 2),
    frac = new Float64Array((to - from) * k);
  for (let p = from; p < to; p++) {
    const c = p0 + p + 0.5;
    for (let s = 0; s < k; s++) {
      const t = start + (c - q + ((s + 0.5) / k - 0.5)) * scale - 0.5,
        f = Math.floor(t),
        u = (p - from) * k + s;
      frac[u] = t - f;
      at[2 * u] = (((f % limit) + limit) % limit) * stride;
      at[2 * u + 1] = ((((f + 1) % limit) + limit) % limit) * stride;
    }
  }
  return { at, frac };
}

// Writes an atlas piece into dst (RGBA), each colour times rgb (0-255), alpha kept. What lies outside the atlas stays
// clear. It takes the pixels from memory: to read them back from a canvas, the page has to wait for the graphics card.
function fillTintedPiece(dst, r, rgb) {
  const src = pixels.data,
    W = pixels.width,
    H = pixels.height,
    kr = Math.max(0, rgb[0]) / 255,
    kg = Math.max(0, rgb[1]) / 255,
    kb = Math.max(0, rgb[2]) / 255,
    x0 = Math.max(0, -r.x),
    x1 = Math.min(r.w, W - r.x),
    y0 = Math.max(0, -r.y),
    y1 = Math.min(r.h, H - r.y);
  for (let y = y0; y < y1; y++) {
    for (let x = x0, i = ((r.y + y) * W + r.x + x) * 4, o = (y * r.w + x) * 4; x < x1; x++, i += 4, o += 4) {
      dst[o] = src[i] * kr;
      dst[o + 1] = src[i + 1] * kg;
      dst[o + 2] = src[i + 2] * kb;
      dst[o + 3] = src[i + 3];
    }
  }
}

// An atlas piece at its own size on a canvas, each colour times rgb (0-255), alpha kept.
export function tintedPiece(r, rgb) {
  if (!r || !pixels || !(r.w > 0) || !(r.h > 0)) return null;
  const out = new ImageData(r.w, r.h);
  fillTintedPiece(out.data, r, rgb);
  const cv = document.createElement('canvas');
  cv.width = r.w;
  cv.height = r.h;
  cv.getContext('2d').putImageData(out, 0, 0);
  return cv;
}

// The same as the address of a picture (data:), for CSS and <img>.
export function tintedPieceUrl(r, rgb) {
  if (!r || !pixels || !(r.w > 0) || !(r.h > 0)) return '';
  return pixelsUrl(r.w, r.h, (bytes, at) => fillTintedPiece(new Uint8ClampedArray(bytes.buffer, at, r.w * r.h * 4), r, rgb));
}

// Tints what a canvas holds the way the engine tints a texture: each pixel's colour times the tint (0-255 per channel),
// its alpha kept. A multiply blend with a filled rectangle takes the fill colour where the art is partly transparent,
// which turns black outlines and soft edges the tint's colour.
export function tintCanvas(ctx, width, height, rgb) {
  const pixels = ctx.getImageData(0, 0, width, height),
    d = pixels.data,
    k = rgb.map(v => Math.max(0, v) / 255);
  for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) d[i + c] *= k[c];
  ctx.putImageData(pixels, 0, 0);
}

// A CSS colour as [r, g, b] (0-255), read back through a canvas context so any colour syntax works.
export function cssRgb(ctx, color) {
  const before = ctx.fillStyle;
  ctx.fillStyle = '#000';
  ctx.fillStyle = color;
  const v = String(ctx.fillStyle);
  ctx.fillStyle = before;
  if (v[0] === '#') return [1, 3, 5].map(i => parseInt(v.slice(i, i + 2), 16));
  return (v.match(/[\d.]+/g) || [0, 0, 0]).slice(0, 3).map(Number);
}

export function iconCanvasRect(name) {
  return name ? rectOf(name) : null;
}
export function iconAtlas() {
  return atlas;
}

// Draws a piece of small UI art in one pass at the size it covers on screen. Shrinking takes high-quality smoothing
// (the canvas default aliases); enlarging keeps the plain smoothing filter. A pre-pass with hard pixels made enlarged
// art crisper, but it read as over-sharpened next to the original game.
export function drawIcon(ctx, img, sx, sy, sw, sh, dx, dy, dw, dh) {
  const t = ctx.getTransform(),
    scale = Math.hypot(t.a, t.b) || 1,
    shrink = dw * scale < sw && dh * scale < sh;
  const before = ctx.imageSmoothingQuality;
  ctx.imageSmoothingQuality = shrink ? 'high' : 'low';
  ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
  ctx.imageSmoothingQuality = before;
}

// An atlas icon drawn once at `w` x `h` CSS pixels at the screen's pixel ratio with drawIcon, cached. Overlays draw
// it every frame at the same size instead of stretching the atlas themselves.
const atlasIcons = new Map();
export function atlasIcon(rect, w, h = w) {
  const pr = Math.min(devicePixelRatio || 1, 2),
    key = rect.x + ',' + rect.y + ',' + rect.w + ',' + rect.h + ',' + w + ',' + h + ',' + pr;
  let cv = atlasIcons.get(key);
  if (!cv) {
    if (atlasIcons.size > 2000) atlasIcons.clear();
    cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.ceil(w * pr));
    cv.height = Math.max(1, Math.ceil(h * pr));
    drawIcon(cv.getContext('2d'), atlas, rect.x, rect.y, rect.w, rect.h, 0, 0, cv.width, cv.height);
    atlasIcons.set(key, cv);
  }
  return cv;
}
