import { fetchBinary } from './vfs.js';
import { fontPolicy, fontPixels } from './fontpolicy.js';
import { onLanguageChange } from './language.js';
import { loadGameFonts, modFace, creditFont } from './fonts.js';

const fonts = new Map();
const readyFonts = new Map();
const glyphWork = new Set();
const track = p => {
  glyphWork.add(p);
  p.then(
    () => glyphWork.delete(p),
    () => glyphWork.delete(p)
  );
  return p;
};
export async function settleNativeFonts() {
  while (glyphWork.size) await Promise.all([...glyphWork]);
}
onLanguageChange(settleNativeFonts, 3);
const keyOf = (face, height, stretch, bold, charset) =>
  JSON.stringify([face.toUpperCase(), Math.max(1, Math.round(height)), Math.fround(stretch), !!bold, charset]);
export function nativeFont(face, height, stretch = 1, bold = false, charset) {
  const policy = fontPolicy(face);
  return readyFonts.get(keyOf(policy.face, height, stretch, bold, charset ?? policy.charset)) || null;
}
// The engine snaps its 2D text quads to whole pixels counted from the centre of the screen, so on a screen with an odd
// number of pixels across (or down) every quad sits half a pixel off the pixel grid on that axis, and its linear
// filter shows each screen pixel as the average of two texels (straight colour and alpha averaged). Text that lands
// one texel to one device pixel gets that average baked in; text drawn at a component Scale is sampled again with its
// sample points half a pixel over; text shown at another scale keeps its own pixels.
function halfPixelText(canvas, cols, rows) {
  const source = canvas._glyphPixels,
    mode = `${+cols}${+rows}`;
  if (!source || (canvas.dataset.halfPixel || '00') === mode) return;
  const { width, height } = canvas,
    row = width * 4,
    quad = canvas._quadSource;
  let pixels = new Uint8ClampedArray(source);
  // a resampled quad moves its sample points by the half pixel instead
  if (quad) pixels = quadResample(quad.pixels, quad.width, quad.height, quad.scale, cols ? 0.5 : 0, rows ? 0.5 : 0).pixels;
  else if (cols) {
    const from = pixels;
    pixels = new Uint8ClampedArray(from.length);
    for (let i = 0; i < from.length; i++) pixels[i] = ((i % row >= 4 ? from[i - 4] : 0) + from[i]) / 2;
  }
  if (rows && !quad) {
    const from = pixels;
    pixels = new Uint8ClampedArray(from.length);
    for (let i = 0; i < from.length; i++) pixels[i] = ((i >= row ? from[i - row] : 0) + from[i]) / 2;
  }
  canvas.getContext('2d').putImageData(new ImageData(pixels, width, height), 0, 0);
  if (mode === '00') delete canvas.dataset.halfPixel;
  else canvas.dataset.halfPixel = mode;
}

const dirty = new Set();
let snapFrame = 0;
// Text painted while its dialog is hidden or not yet on the page has no box to snap yet; snap it the first time it
// gets one. The observer keeps what it watches alive, so text that stays off the page is let go after a while.
const waiting = new Map();
const shown =
  typeof ResizeObserver === 'function'
    ? new ResizeObserver(entries => {
        for (const { target, contentRect } of entries)
          if (contentRect.width && contentRect.height) {
            shown.unobserve(target);
            waiting.delete(target);
            queueSnap(target.parentElement || target);
          }
      })
    : null;
function waitForBox(canvas) {
  if (!shown || waiting.has(canvas)) return;
  waiting.set(canvas, performance.now());
  shown.observe(canvas);
}
function dropDetached() {
  const now = performance.now();
  for (const [canvas, since] of waiting)
    if (!canvas.isConnected && now - since > 10000) {
      shown.unobserve(canvas);
      waiting.delete(canvas);
    }
}
// An element's own translation in page pixels (its transform's offset plus its translate property, times its zoom),
// [0, 0] when it has neither, or null for anything but a translation and a scale from its corner.
function ownShift(e) {
  const cs = getComputedStyle(e),
    z = e.currentCSSZoom || 1;
  let x = 0,
    y = 0;
  if (cs.transform !== 'none') {
    const m = new DOMMatrix(cs.transform);
    if (Math.abs(m.b) > 1e-6 || Math.abs(m.c) > 1e-6) return null;
    if ((Math.abs(m.a - 1) > 1e-6 || Math.abs(m.d - 1) > 1e-6) && !/^0(px)? 0(px)?/.test(cs.transformOrigin)) return null;
    x += m.e;
    y += m.f;
  }
  if (cs.translate !== 'none') {
    const t = cs.translate.split(' ').map(parseFloat);
    x += t[0] || 0;
    y += t[1] || 0;
  }
  return [x * z, y * z];
}

// Where the browser paints an element's corner, in page pixels, leaving out the element's own translate property.
// Each box with a transform is painted from its layout place rounded to whole device pixels within the space of the
// transformed box around it, and its transform is added to that exactly, so the bounding rect (unrounded) can be up to
// half a device pixel off on each level. Measured with one-pixel checkers in a zoomed command bar. Returns null where a
// box on the way is scaled or turned (the rounding happens in its own space there).
export function paintedCorner(el, pr = devicePixelRatio || 1) {
  if (typeof DOMMatrix === 'undefined') return null;
  const chain = [];
  for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
    const cs = getComputedStyle(e);
    if (cs.transform === 'none' && cs.translate === 'none' && e !== el) continue;
    const shift = ownShift(e);
    if (!shift) return null;
    if (e !== el && cs.transform !== 'none') {
      const m = new DOMMatrix(cs.transform);
      if (Math.abs(m.a - 1) > 1e-6 || Math.abs(m.d - 1) > 1e-6) return null;
    }
    chain.unshift([e, shift]);
  }
  let x = 0,
    y = 0,
    spaceX = 0,
    spaceY = 0;
  for (const [e, [tx, ty]] of chain) {
    const r = e.getBoundingClientRect(),
      lx = r.left - tx,
      ly = r.top - ty;
    x += Math.round((lx - spaceX) * pr + 1e-4) / pr + tx;
    y += Math.round((ly - spaceY) * pr + 1e-4) / pr + ty;
    spaceX = r.left;
    spaceY = r.top;
  }
  const z = el.currentCSSZoom || 1,
    t = getComputedStyle(el).translate,
    [ox = 0, oy = 0] = t === 'none' ? [] : t.split(' ').map(parseFloat);
  return [x - ox * z, y - oy * z];
}

function queueSnap(el) {
  dirty.add(el);
  if (snapFrame) return;
  snapFrame = requestAnimationFrame(runSnap);
}
// Snaps at once instead of on the next frame, for text that has just been laid out: a frame of new rows not yet on
// whole pixels showed as a jump.
export function snapNativeTextNow(el) {
  dirty.add(el);
  if (snapFrame) cancelAnimationFrame(snapFrame);
  runSnap();
}
function runSnap() {
    snapFrame = 0;
    const items = new Map();
    for (const root of dirty)
      for (const canvas of root.querySelectorAll('canvas[data-native-glyphs]'))
        if (!items.has(canvas)) {
          const rect = canvas.getBoundingClientRect(),
            style = getComputedStyle(canvas),
            w = parseFloat(style.width),
            h = parseFloat(style.height);
          // not on the page or not shown yet (its dialog is detached or hidden): snap it once it has a box
          if (!root.isConnected || !rect.width || !rect.height) {
            waitForBox(canvas);
            continue;
          }
          const cx = canvas.width / +canvas.dataset.sx / w,
            cy = canvas.height / +canvas.dataset.sy / h;
          const sx = rect.width / w / (+canvas.dataset.correctX || 1),
            sy = rect.height / h / (+canvas.dataset.correctY || 1);
          items.set(canvas, { canvas, rect, sx, sy, cx, cy });
        }
    dirty.clear();
    if (waiting.size) dropDetached();
    // snap to whole device pixels, so text drawn at the screen's pixel ratio maps 1:1. Component text (data-gui-snap)
    // follows the engine: each edge goes to a whole pixel counted from the screen centre, down across and up the
    // screen, with the half pixel of an odd axis left to the blend above. Other text goes down on both axes.
    const pr = Math.min(Math.max(devicePixelRatio || 1, 1), 2),
      screenW = Math.round((globalThis.visualViewport?.width || innerWidth) * pr),
      screenH = Math.round((globalThis.visualViewport?.height || innerHeight) * pr);
    for (const { canvas, rect, sx, sy, cx, cy } of items.values()) {
      const corner = paintedCorner(canvas),
        x = corner ? corner[0] : rect.x - (+canvas.dataset.snapX || 0) * sx,
        y = corner ? corner[1] : rect.y - (+canvas.dataset.snapY || 0) * sy;
      const gui = !!canvas.closest('[data-gui-snap]'),
        left = gui ? screenW / 2 + Math.floor(x * pr - screenW / 2 + 1e-3) - (screenW % 2) / 2 : Math.floor(x * pr + 1e-3),
        top = gui ? screenH / 2 + 1 - Math.floor(screenH / 2 + 1 - y * pr + 1e-3) - (screenH % 2) / 2 : Math.floor(y * pr + 1e-3);
      const dx = (left / pr - x) / sx,
        dy = (top / pr - y) / sy;
      canvas.dataset.snapX = dx;
      canvas.dataset.snapY = dy;
      canvas.dataset.correctX = cx;
      canvas.dataset.correctY = cy;
      canvas.style.transformOrigin = '0 0';
      canvas.style.transform = `scale(${cx},${cy})`;
      canvas.style.translate = `${dx}px ${dy}px`;
      // the size the canvas shows at once this correction applies, in device pixels
      const shownW = sx * cx * parseFloat(canvas.style.width) * pr,
        shownH = sy * cy * parseFloat(canvas.style.height) * pr;
      const oneToOne = Math.abs(shownW - canvas.width) < 0.05 && Math.abs(shownH - canvas.height) < 0.05;
      // Dialog labels already sit on whole pixels. Blending them again on odd screens
      // makes thin strokes disappear against the panel, especially on gold check boxes.
      const blend = oneToOne && (screenW % 2 === 1 || screenH % 2 === 1) && !canvas.closest('.dlg');
      halfPixelText(canvas, blend && screenW % 2 === 1, blend && screenH % 2 === 1);
    }
}
export const snapNativeText = queueSnap;
// a new window size moves the screen centre the snap counts from, and can change which axes are odd
if (typeof addEventListener === 'function' && typeof document !== 'undefined') addEventListener('resize', () => queueSnap(document.body));
export const nativeFontPath = (face, height, stretch = 1, page = 0, bold = false, charset = 0) =>
  `Data/Fonts/Raster/${encodeURIComponent(face)}~${height}~f${new Uint32Array(new Float32Array([stretch]).buffer)[0]}~${page}${bold ? '~b1' : ''}${charset ? '~c' + charset : ''}.json`;
const emOf = (height, stretch) => {
  const em =
    Math.fround(stretch) >= Math.fround(1.0001) || Math.fround(stretch) <= Math.fround(0.9999)
      ? Math.max(1, Math.floor(height * stretch + 0.5))
      : height;
  return { em, hx: height / em };
};
function rasterPage(own, height, stretch, page, bold) {
  const { unitsPerEm, winAscent, winDescent, notdef } = own.info;
  const { em, hx } = emOf(height, stretch);
  const ascent = Math.ceil((winAscent * em) / unitsPerEm) || Math.ceil(em * 0.8),
    cell = Math.max(1, ascent + (Math.ceil((winDescent * em) / unitsPerEm) || Math.ceil(em * 0.2)));
  const canvas = new OffscreenCanvas(1, 1),
    ctx = canvas.getContext('2d', { willReadFrequently: true }),
    font = `${bold ? 700 : 400} ${em}px ${JSON.stringify(own.name)}`;
  ctx.font = font;
  ctx.fontKerning = 'none';
  const chars = Array.from({ length: 256 }, (_, i) => String.fromCharCode(page * 256 + i)),
    blank = i => page === 0 && (i < 32 || i === 173);
  const widths = chars.map((c, i) =>
    blank(i)
      ? Math.round(((notdef * em) / unitsPerEm) * hx)
      : page === 0 && i >= 128 && i < 160
        ? 0
        : Math.max(0, Math.round(ctx.measureText(c).width * hx))
  );
  const box = Math.max(1, ...widths);
  canvas.width = box * 16;
  canvas.height = cell * 16;
  ctx.font = font;
  ctx.fontKerning = 'none';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#fff';
  chars.forEach((c, i) => {
    const w = widths[i];
    if (!w || blank(i)) return;
    const x = (i & 15) * box,
      y = (i >> 4) * cell;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, cell);
    ctx.clip();
    ctx.setTransform(hx, 0, 0, 1, x, y + ascent);
    ctx.fillText(c, 0, 0);
    ctx.restore();
  });
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height).data,
    offsets = new Array(256);
  let total = 0;
  for (let i = 0; i < 256; i++) {
    offsets[i] = total;
    total += widths[i] * cell;
  }
  const data = new Uint8Array(total);
  for (let i = 0; i < 256; i++) {
    const w = widths[i],
      x0 = (i & 15) * box,
      y0 = (i >> 4) * cell;
    for (let y = 0; y < cell; y++)
      for (let x = 0; x < w; x++) data[offsets[i] + y * w + x] = image[((y0 + y) * canvas.width + x0 + x) * 4 + 3];
  }
  return { height: cell, ascent, face: own.name, page, widths, offsets, data };
}
function withCredit(value, credit, height, stretch, bold) {
  const { em, hx } = emOf(height, stretch),
    cell = value.height,
    canvas = new OffscreenCanvas(1, 1),
    ctx = canvas.getContext('2d', { willReadFrequently: true });
  const font = `${bold ? 700 : 400} ${em}px ${JSON.stringify(credit.name)}`;
  ctx.font = font;
  ctx.fontKerning = 'none';
  const w = Math.max(1, Math.round(ctx.measureText('$').width * hx));
  canvas.width = w;
  canvas.height = cell;
  ctx.font = font;
  ctx.fontKerning = 'none';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#fff';
  ctx.setTransform(hx, 0, 0, 1, 0, value.ascent);
  ctx.fillText('$', 0, 0);
  const image = ctx.getImageData(0, 0, w, cell).data,
    glyph = new Uint8Array(w * cell);
  for (let i = 0; i < glyph.length; i++) glyph[i] = image[i * 4 + 3];
  const widths = [...value.widths],
    offsets = new Array(256);
  widths[36] = w;
  let total = 0;
  for (let i = 0; i < 256; i++) {
    offsets[i] = total;
    total += widths[i] * cell;
  }
  const data = new Uint8Array(total);
  for (let i = 0; i < 256; i++)
    data.set(i === 36 ? glyph : value.data.subarray(value.offsets[i], value.offsets[i] + value.widths[i] * cell), offsets[i]);
  return { ...value, widths, offsets, data };
}
const pagesOf = text => [...new Set(Array.from({ length: text.length }, (_, i) => text.charCodeAt(i) >>> 8))];
export async function loadNativeFont(face, height, stretch = 1, bold = false, charset) {
  const policy = fontPolicy(face);
  face = policy.face;
  charset ??= policy.charset;
  height = Math.max(1, Math.round(height));
  const key = keyOf(face, height, stretch, bold, charset);
  if (!fonts.has(key))
    fonts.set(
      key,
      (async () => {
        const pages = new Map(),
          pending = new Map();
        await loadGameFonts();
        const own = modFace(face),
          credit = creditFont(face);
        const page = async n => {
          if (!pending.has(n))
            pending.set(
              n,
              track(
                (async () => {
                  if (own) {
                    let value = rasterPage(own, height, stretch, n, bold);
                    if (credit && n === 0) value = withCredit(value, credit, height, stretch, bold);
                    pages.set(n, value);
                    return value;
                  }
                  const bytes = await fetchBinary(nativeFontPath(face, height, stretch, n, bold, charset));
                  if (!bytes) {
                    pages.set(n, null);
                    return null;
                  }
                  const value = JSON.parse(new TextDecoder().decode(bytes));
                  const encoded = Uint8Array.from(atob(value.mask), c => c.charCodeAt(0));
                  value.data =
                    value.compression === 'gzip'
                      ? new Uint8Array(
                          await new Response(new Blob([encoded]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
                        )
                      : encoded;
                  delete value.mask;
                  const shown = credit && n === 0 ? withCredit(value, credit, height, stretch, bold) : value;
                  pages.set(n, shown);
                  return shown;
                })()
              )
            );
          return pending.get(n);
        };
        const metrics = await page(0);
        // a face the game data names but nobody has (a mod's font that isn't installed) falls back to Arial, as Windows
        // substitutes it, so the text still goes through the game's glyph path instead of the page's own text
        if (!metrics) {
          const arial = !own && !/^arial$/i.test(face) ? await loadNativeFont('Arial', height, stretch, bold, charset) : null;
          // ready under this face's own name too: text that asks for it again would otherwise load it without end
          if (arial) readyFonts.set(key, arial);
          return arial;
        }
        const font = {
          height: metrics.height,
          ascent: metrics.ascent,
          face: metrics.face,
          pages,
          has: text => pagesOf(String(text)).every(n => pages.has(n)),
          ensure: text => Promise.all(pagesOf(String(text)).map(page)),
          measure(text, padding = 0) {
            let width = 0;
            for (let i = 0; i < text.length; i++) {
              const code = text.charCodeAt(i),
                p = pages.get(code >>> 8);
              width += ((p || metrics).widths[p ? code & 255 : 63] || 0) + padding;
            }
            return width;
          }
        };
        readyFonts.set(key, font);
        return font;
      })().catch(() => null)
    );
  return track(fonts.get(key));
}

export const componentFont = (face, height) => nativeFont(face, height, 1, true);
export const loadComponentFont = (face, height) => loadNativeFont(face, height, 1, true);

export async function prepareComponentFonts(components, screenHeight) {
  await Promise.all(
    [...components.values()]
      .filter(c => c.val('Font_Name'))
      .map(c => loadNativeFont(c.val('Font_Name').trim(), fontPixels(screenHeight, c.num('Font_Point_Size', 7) || 7), 1, true))
  );
}

export function nativeTextMask(font, text, padding = 0) {
  const width = Math.max(2, Math.ceil(font.measure(text, padding) / 2) * 2),
    height = font.height,
    data = new Uint8Array(width * height);
  let cursor = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i),
      found = font.pages.get(code >>> 8),
      page = found || font.pages.get(0),
      index = found ? code & 255 : 63;
    const w = page.widths[index],
      offset = page.offsets[index];
    for (let y = 0; y < height; y++)
      for (let x = 0; x < w; x++) if (cursor + x >= 0 && cursor + x < width) data[y * width + cursor + x] = page.data[offset + y * w + x];
    cursor += w + padding;
  }
  return { width, height, data };
}

const rgba = value => {
  if (Array.isArray(value)) return value.length >= 3 ? [value[0], value[1], value[2], value[3] ?? 255] : [255, 255, 255, 255];
  if (!value) return [255, 255, 255, 255];
  if (value[0] === '#') {
    const h = value.slice(1);
    if (h.length === 3) return [...h].map(c => parseInt(c + c, 16)).concat(255);
    return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)).concat(h.length === 8 ? parseInt(h.slice(6), 16) : 255);
  }
  const n = value.match(/[\d.]+/g)?.map(Number) || [255, 255, 255, 1];
  return [n[0], n[1], n[2], Math.round((n[3] ?? 1) * 255)];
};

export function nativeTextPixels(mask, { outline = false, emboss = false, top = '#fff', bottom = top, screenHeight = 768 } = {}) {
  const { width: w, height: h, data } = mask,
    dx = outline ? 1 : 0,
    dy = outline || emboss ? 1 : 0,
    width = w + (outline ? 2 : emboss ? 1 : 0),
    height = h + (outline ? 2 : emboss ? 1 : 0),
    pixels = new Uint8ClampedArray(width * height * 4),
    shine = emboss && !outline ? new Uint8ClampedArray(width * height * 4) : null;
  const a = rgba(top),
    b = rgba(bottom),
    n = Math.trunc(Math.fround(screenHeight / 600) + 0.5);
  if (outline) {
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const m = data[y * w + x];
        if (!m) continue;
        for (let j = 0; j < 3; j++)
          for (let i = 0; i < 3; i++) {
            const at = ((y + j) * width + x + i) * 4;
            pixels[at + 3] = Math.max(pixels[at + 3], m);
          }
      }
    for (let y = 1; y <= h; y++) pixels[(y * width + w + 1) * 4 + 3] = data[(y - 1) * w + w - 1];
    for (let x = 1; x <= w; x++) pixels[((h + 1) * width + x) * 4 + 3] = data[(h - 1) * w + x - 1];
    pixels[((h + 1) * width + w + 1) * 4 + 3] = 0;
  } else if (emboss)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const m = data[y * w + x];
        if (m) pixels[(y * width + x) * 4 + 3] = Math.trunc(m * 0.5);
      }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const m = data[y * w + x];
      if (!m) continue;
      const at = ((y + dy) * width + x + dx) * 4,
        t = (y + dy + 0.5) / height,
        alpha = (a[3] + (b[3] - a[3]) * t) / 255;
      for (let c = 0; c < 3; c++) pixels[at + c] = (m * (a[c] + (b[c] - a[c]) * t)) / 255;
      pixels[at + 3] = m;
      if (shine) {
        let min = 255;
        if (y < h - n) for (let i = 1; i <= n; i++) min = Math.min(min, data[(y + i) * w + x]);
        const q = Math.trunc(Math.fround((255 - min) * 0.2509804));
        shine[at] = shine[at + 1] = shine[at + 2] = 255;
        shine[at + 3] = q * alpha;
      }
    }
  for (let y = 0; y < height; y++) {
    const alpha = (a[3] + ((b[3] - a[3]) * (y + 0.5)) / height) / 255;
    for (let x = 0; x < width; x++) pixels[(y * width + x) * 4 + 3] *= alpha;
  }
  return { width, height, pixels, shine };
}

// The engine draws a component's text texture as a quad of the texture's size times the component's Scale, so a Scale
// other than 1 resamples the full-size text with the texture's bilinear filter: each screen pixel blends the four
// texels nearest its centre (straight colour and alpha), with no averaging over the texels in between. Doing that
// here and showing the result one canvas pixel to one device pixel keeps the hard strokes the original shows; left to
// the page, a shrunk canvas comes out thinner and softer.
function quadResample(pixels, width, height, scale, shiftX = 0, shiftY = 0) {
  const w = Math.max(1, Math.ceil(width * scale)),
    h = Math.max(1, Math.ceil(height * scale)),
    out = new Uint8ClampedArray(w * h * 4),
    at = (x, y, c) => (x < 0 || y < 0 || x >= width || y >= height ? 0 : pixels[(y * width + x) * 4 + c]);
  for (let j = 0; j < h; j++) {
    const v = (j + 0.5 - shiftY) / scale - 0.5,
      y0 = Math.floor(v),
      fy = v - y0;
    for (let i = 0; i < w; i++) {
      const u = (i + 0.5 - shiftX) / scale - 0.5,
        x0 = Math.floor(u),
        fx = u - x0;
      for (let c = 0; c < 4; c++)
        out[(j * w + i) * 4 + c] =
          (at(x0, y0, c) * (1 - fx) + at(x0 + 1, y0, c) * fx) * (1 - fy) + (at(x0, y0 + 1, c) * (1 - fx) + at(x0 + 1, y0 + 1, c) * fx) * fy;
    }
  }
  return { width: w, height: h, pixels: out };
}

export function paintNativeText(el, text, font, { scaleX = 1, scaleY = scaleX, padding = 0, quadScale = 1, ...options } = {}) {
  const version = (el._nativeTextVersion || 0) + 1;
  el._nativeTextVersion = version;
  el.setAttribute('aria-label', text);
  el.style.filter = '';
  el.style.textShadow = '';
  el.style.backgroundImage = 'none';
  const render = () => {
    if (el._nativeTextVersion !== version) return;
    const bitmap = nativeTextPixels(nativeTextMask(font, String(text), padding), options);
    const resample = quadScale > 0 && Math.abs(quadScale - 1) > 1e-6;
    const make = source => {
      const { width, height, pixels: data } = resample
          ? quadResample(source, bitmap.width, bitmap.height, quadScale)
          : { width: bitmap.width, height: bitmap.height, pixels: source },
        sx = resample ? scaleX * quadScale : scaleX,
        sy = resample ? scaleY * quadScale : scaleY;
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      canvas.setAttribute('aria-hidden', 'true');
      canvas.dataset.nativeGlyphs = '';
      canvas.dataset.sx = sx;
      canvas.dataset.sy = sy;
      canvas._glyphPixels = data;
      if (resample) canvas._quadSource = { pixels: source, width: bitmap.width, height: bitmap.height, scale: quadScale };
      canvas.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0);
      canvas.style.cssText = `display:block;width:${width / sx}px;height:${height / sy}px;max-width:none;flex:none;pointer-events:none`;
      return canvas;
    };
    const base = make(bitmap.pixels);
    if (bitmap.shine) {
      const shine = make(bitmap.shine),
        pair = document.createElement('span');
      pair.style.cssText = 'display:block;position:relative;flex:none;max-width:none;pointer-events:none';
      shine.style.position = 'absolute';
      shine.style.left = '0';
      shine.style.top = '0';
      shine.style.mixBlendMode = 'plus-lighter';
      pair.append(base, shine);
      el.replaceChildren(pair);
    } else el.replaceChildren(base);
    queueSnap(el);
  };
  render();
  if (pagesOf(String(text)).some(n => !font.pages.has(n))) font.ensure(String(text)).then(render);
  return { width: Math.max(2, Math.ceil(font.measure(String(text), padding) / 2) * 2), height: font.height };
}
