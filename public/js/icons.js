import { fetchBinary } from './vfs.js';
import { decodeTGA as decodePixels, loadTextureCanvas, textureRGBA } from './dds.js';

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
    return cv.toDataURL();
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
  if (url) sources.set(url, { name: key });
  return url;
}

// An icon drawn bigger than the atlas has it (the Hangar's ship cards): made `k` times its size once, by a Lanczos
// filter on colour weighted by alpha, then sharpened a little, so it reads crisp rather than a blur of big pixels.
export function iconUrlLarge(name, k = 4) {
  if (!name || !atlas) return '';
  const key = name.trim().toUpperCase(),
    cacheKey = `${key}|x${k}`;
  if (urls.has(cacheKey)) return urls.get(cacheKey);
  const r = rects.get(key);
  let url = '';
  if (r) {
    const w = Math.max(0, Math.min(r.w, pixels.width - r.x)),
      h = Math.max(0, Math.min(r.h, pixels.height - r.y)),
      src = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      const i = ((r.y + y) * pixels.width + r.x) * 4;
      src.set(pixels.data.subarray(i, i + w * 4), y * w * 4);
    }
    const big = upscaleIcon(src, w, h, k);
    url = pixelsUrl(w * k, h * k, (dst, at) => dst.set(big, at));
  }
  urls.set(cacheKey, url);
  if (url) sources.set(url, { name: key });
  return url;
}

// RGBA `src` (w by h) made k times bigger: Lanczos-3 across, then down, on alpha-weighted colour, then an unsharp
// mask. A flat image stays flat. Returns the new RGBA (w*k by h*k).
export function upscaleIcon(src, w, h, k) {
  const W = w * k,
    H = h * k,
    A = 3;
  const lanczos = x => (x === 0 ? 1 : Math.abs(x) >= A ? 0 : (A * Math.sin(Math.PI * x) * Math.sin((Math.PI * x) / A)) / (Math.PI * Math.PI * x * x));
  // the taps for each new column (or row) of a side n long: [first source index, weights...]
  const taps = (n, N) =>
    Array.from({ length: N }, (_, o) => {
      const c = (o + 0.5) / k - 0.5,
        from = Math.floor(c) - A + 1,
        ws = [];
      let sum = 0;
      for (let j = 0; j < 2 * A; j++) sum += ws[j] = lanczos(c - (from + j));
      return { from, ws: ws.map(v => v / sum) };
    });
  // alpha-weighted colour, in floats
  const pre = new Float32Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const a = src[i * 4 + 3] / 255;
    pre[i * 4] = src[i * 4] * a;
    pre[i * 4 + 1] = src[i * 4 + 1] * a;
    pre[i * 4 + 2] = src[i * 4 + 2] * a;
    pre[i * 4 + 3] = src[i * 4 + 3];
  }
  const across = new Float32Array(W * h * 4),
    tx = taps(w, W);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < W; x++) {
      const { from, ws } = tx[x];
      for (let j = 0; j < ws.length; j++) {
        const sx = Math.min(w - 1, Math.max(0, from + j)),
          s = (y * w + sx) * 4,
          d = (y * W + x) * 4,
          f = ws[j];
        across[d] += pre[s] * f;
        across[d + 1] += pre[s + 1] * f;
        across[d + 2] += pre[s + 2] * f;
        across[d + 3] += pre[s + 3] * f;
      }
    }
  const down = new Float32Array(W * H * 4),
    ty = taps(h, H);
  for (let y = 0; y < H; y++) {
    const { from, ws } = ty[y];
    for (let j = 0; j < ws.length; j++) {
      const sy = Math.min(h - 1, Math.max(0, from + j)),
        f = ws[j];
      for (let x = 0; x < W; x++) {
        const s = (sy * W + x) * 4,
          d = (y * W + x) * 4;
        down[d] += across[s] * f;
        down[d + 1] += across[s + 1] * f;
        down[d + 2] += across[s + 2] * f;
        down[d + 3] += across[s + 3] * f;
      }
    }
  }
  // a little sharper, against a 3 by 3 blur of itself; then the colour is divided out of the alpha again
  const out = new Uint8ClampedArray(W * H * 4),
    AMOUNT = 0.4,
    v = [0, 0, 0, 0];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const d = (y * W + x) * 4;
      for (let c = 0; c < 4; c++) {
        let blur = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const row = Math.min(H - 1, Math.max(0, y + dy)) * W;
          for (let dx = -1; dx <= 1; dx++) blur += down[(row + Math.min(W - 1, Math.max(0, x + dx))) * 4 + c];
        }
        v[c] = down[d + c] + (down[d + c] - blur / 9) * AMOUNT;
      }
      const a = Math.min(255, Math.max(0, v[3]));
      out[d + 3] = a;
      if (a > 0.5) for (let c = 0; c < 3; c++) out[d + c] = v[c] / (a / 255);
    }
  return out;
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
  if (url) sources.set(url, { name: key, additive: true, tint: t });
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

// A piece of the atlas drawn the way the engine draws it, for the device-pixel rectangle x, y, w, h (fractions allowed):
// each covered pixel samples the atlas bilinearly at its centre from the full-size level, with straight (not
// premultiplied) alpha, so the colour stored under the transparent texels around the art filters into its edges, and
// the result is multiplied by `tint` like the engine's vertex colour. Wrapping at the atlas border matches the
// engine's sampler. Shrinking averages several such samples per pixel instead of skipping texels. Returns
// { canvas, x, y } to draw unscaled at whole pixels, or null when the atlas pixels aren't there.
export function atlasLayer(name, x, y, w, h, tint = null) {
  const r = name ? rects.get(name.trim().toUpperCase()) : null;
  if (!r || !pixels) return null;
  return sampleLayer(pixels, r, x, y, w, h, tint);
}

// The same for any picture the page holds (a texture outside the atlas), registered with registerPicture.
const pictureData = new WeakMap();
export function pictureLayer(canvas, x, y, w, h, tint = null) {
  if (!canvas?.width || !canvas?.height) return null;
  let data = pictureData.get(canvas);
  if (!data) {
    data = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height);
    pictureData.set(canvas, data);
  }
  return sampleLayer(data, { x: 0, y: 0, w: canvas.width, h: canvas.height }, x, y, w, h, tint);
}

// Pictures that are not atlas pieces but can be redrawn the same way: a loose texture (canvas) or a button joined
// from left, middle and right pieces ({ joined: [{ look, x, w }], w, h } in the button's own units).
export function registerPicture(url, source) {
  if (url && source) sources.set(url, source);
}

function sampleLayer(image, r, x, y, w, h, tint) {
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
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  canvas.getContext('2d').putImageData(out, 0, 0);
  return { canvas, x: x0, y: y0 };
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
  return name ? rects.get(name.trim().toUpperCase()) : null;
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
