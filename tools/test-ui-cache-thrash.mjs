import assert from 'node:assert/strict';

const stats = {
  createElement: 0,
  toDataURL: 0,
  getImageData: 0,
  putImageData: 0,
  measureText: 0,
  drawImageFromAtlas: 0,
  drawImageFromSmall: 0,
  styleWrites: 0,
  observerDeliveries: 0,
  atlasPixelsRead: 0
};

function resetStats() {
  for (const k of Object.keys(stats)) stats[k] = 0;
}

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
  let _w = w;
  let _h = h;
  let pixels = new Uint8ClampedArray(Math.max(0, _w * _h * 4));
  const ensure = () => {
    const need = Math.max(0, _w * _h * 4);
    if (pixels.length !== need) pixels = new Uint8ClampedArray(need);
  };
  let ctx = null;
  const cv = {
    isCanvas: true,
    get width() {
      return _w;
    },
    set width(v) {
      _w = v | 0;
      ensure();
      if (ctx) ctx._reset();
    },
    get height() {
      return _h;
    },
    set height(v) {
      _h = v | 0;
      ensure();
      if (ctx) ctx._reset();
    },
    getContext() {
      if (ctx) return ctx;
      let fillStyle = '#000000';
      let font = '10px sans-serif';
      let textAlign = 'start';
      let textBaseline = 'alphabetic';
      let imageSmoothingQuality = 'low';
      let globalAlpha = 1;
      let globalCompositeOperation = 'source-over';
      let lineWidth = 1;
      let strokeStyle = '#000000';
      let sx = 1;
      let sy = 1;
      ctx = {
        _reset() {
          font = '10px sans-serif';
          sx = 1;
          sy = 1;
        },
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
        get font() {
          return font;
        },
        set font(v) {
          font = v;
        },
        get textAlign() {
          return textAlign;
        },
        set textAlign(v) {
          textAlign = v;
        },
        get textBaseline() {
          return textBaseline;
        },
        set textBaseline(v) {
          textBaseline = v;
        },
        get imageSmoothingQuality() {
          return imageSmoothingQuality;
        },
        set imageSmoothingQuality(v) {
          imageSmoothingQuality = v;
        },
        get globalAlpha() {
          return globalAlpha;
        },
        set globalAlpha(v) {
          globalAlpha = v;
        },
        get globalCompositeOperation() {
          return globalCompositeOperation;
        },
        set globalCompositeOperation(v) {
          globalCompositeOperation = v;
        },
        get lineWidth() {
          return lineWidth;
        },
        set lineWidth(v) {
          lineWidth = v;
        },
        get strokeStyle() {
          return strokeStyle;
        },
        set strokeStyle(v) {
          strokeStyle = v;
        },
        getTransform() {
          return { a: sx, b: 0, c: 0, d: sy, e: 0, f: 0 };
        },
        scale(a, b) {
          sx *= a;
          sy *= b ?? a;
        },
        fillRect() {},
        beginPath() {},
        roundRect() {},
        stroke() {},
        fillText() {},
        measureText(text) {
          stats.measureText++;
          const px = parseFloat(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] || '10');
          return { width: String(text).length * px * 0.6 };
        },
        getImageData(x, y, rw, rh) {
          stats.getImageData++;
          ensure();
          const out = new Uint8ClampedArray(rw * rh * 4);
          for (let row = 0; row < rh; row++) {
            const sy0 = y + row;
            if (sy0 < 0 || sy0 >= _h) continue;
            for (let col = 0; col < rw; col++) {
              const sx0 = x + col;
              if (sx0 < 0 || sx0 >= _w) continue;
              const si = (sy0 * _w + sx0) * 4;
              const di = (row * rw + col) * 4;
              out[di] = pixels[si];
              out[di + 1] = pixels[si + 1];
              out[di + 2] = pixels[si + 2];
              out[di + 3] = pixels[si + 3];
            }
          }
          return new MockImageData(out, rw, rh);
        },
        putImageData(img, dx = 0, dy = 0) {
          stats.putImageData++;
          ensure();
          const src = img.data;
          const sw = img.width;
          const sh = img.height;
          for (let row = 0; row < sh; row++) {
            const ty = dy + row;
            if (ty < 0 || ty >= _h) continue;
            for (let col = 0; col < sw; col++) {
              const tx = dx + col;
              if (tx < 0 || tx >= _w) continue;
              const si = (row * sw + col) * 4;
              const di = (ty * _w + tx) * 4;
              pixels[di] = src[si];
              pixels[di + 1] = src[si + 1];
              pixels[di + 2] = src[si + 2];
              pixels[di + 3] = src[si + 3];
            }
          }
        },
        drawImage(src, ...args) {
          if (src?.width >= 1024 || src?.height >= 1024) stats.drawImageFromAtlas++;
          else stats.drawImageFromSmall++;
          ensure();
          let sx0 = 0,
            sy0 = 0,
            sw = src?.width || 0,
            sh = src?.height || 0,
            dx = 0,
            dy = 0,
            dw = sw,
            dh = sh;
          if (args.length === 2) [dx, dy] = args;
          else if (args.length === 4) [dx, dy, dw, dh] = args;
          else if (args.length === 8) [sx0, sy0, sw, sh, dx, dy, dw, dh] = args;
          if (src?._pixels && _w > 0 && _h > 0 && dw > 0 && dh > 0 && sw > 0 && sh > 0) {
            const sp = src._pixels;
            for (let row = 0; row < Math.min(Math.round(dh), _h - Math.round(dy)); row++) {
              const ty = Math.round(dy) + row;
              if (ty < 0) continue;
              const srcY = Math.max(0, Math.min(src.height - 1, Math.floor(sy0 + (row / dh) * sh)));
              for (let col = 0; col < Math.min(Math.round(dw), _w - Math.round(dx)); col++) {
                const tx = Math.round(dx) + col;
                if (tx < 0) continue;
                const srcX = Math.max(0, Math.min(src.width - 1, Math.floor(sx0 + (col / dw) * sw)));
                const si = (srcY * src.width + srcX) * 4;
                const di = (ty * _w + tx) * 4;
                pixels[di] = sp[si];
                pixels[di + 1] = sp[si + 1];
                pixels[di + 2] = sp[si + 2];
                pixels[di + 3] = sp[si + 3];
              }
            }
          }
        },
        _getPixels() {
          return pixels;
        }
      };
      return ctx;
    },
    get _pixels() {
      return pixels;
    },
    toDataURL() {
      stats.toDataURL++;
      // Encode actual dimensions + deterministic checksum of pixels so pixel output differences are detectable.
      let h1 = 0x811c9dc5;
      for (let i = 0; i < pixels.length; i++) {
        h1 ^= pixels[i];
        h1 = Math.imul(h1, 0x01000193) >>> 0;
      }
      return `data:image/png;base64,${_w}x${_h}:${h1.toString(16)}`;
    }
  };
  return cv;
}

const activeObservers = new Set();
const microtasks = [];
const rafQueue = [];

class MockMutationObserver {
  constructor(cb) {
    this.cb = cb;
    this.records = [];
    this.root = null;
    this.scheduled = false;
  }
  observe(root) {
    this.root = root;
    activeObservers.add(this);
  }
  disconnect() {
    activeObservers.delete(this);
    this.records.length = 0;
  }
  takeRecords() {
    const out = this.records.splice(0);
    return out;
  }
  _notify(target, attr) {
    this.records.push({ type: 'attributes', target, attributeName: attr });
    if (!this.scheduled) {
      this.scheduled = true;
      microtasks.push(() => {
        this.scheduled = false;
        if (!this.records.length) return;
        stats.observerDeliveries++;
        this.cb(this.records.splice(0), this);
      });
    }
  }
}

function emitMutation(el, attr) {
  for (const obs of activeObservers) {
    let cur = el;
    while (cur) {
      if (cur === obs.root) {
        obs._notify(el, attr);
        break;
      }
      cur = cur.parentElement;
    }
  }
}

function flushFrames(maxFrames = 10) {
  let ran = 0;
  while (ran < maxFrames) {
    while (microtasks.length) microtasks.shift()();
    if (!rafQueue.length) break;
    const batch = rafQueue.splice(0);
    for (const fn of batch) fn();
    ran++;
  }
  while (microtasks.length) microtasks.shift()();
  return ran;
}

function makeStyle(el) {
  const vars = new Map();
  const data = {
    backgroundImage: '',
    backgroundSize: '',
    backgroundRepeat: '',
    backgroundPositionX: '0px',
    display: '',
    transform: 'none',
    translate: 'none',
    scale: 'none'
  };
  const touch = prop => {
    stats.styleWrites++;
    emitMutation(el, 'style');
    return prop;
  };
  return {
    get backgroundImage() {
      return data.backgroundImage;
    },
    set backgroundImage(v) {
      data.backgroundImage = String(v);
      touch('backgroundImage');
    },
    get backgroundSize() {
      return data.backgroundSize;
    },
    set backgroundSize(v) {
      data.backgroundSize = String(v);
      touch('backgroundSize');
    },
    get backgroundRepeat() {
      return data.backgroundRepeat;
    },
    set backgroundRepeat(v) {
      data.backgroundRepeat = String(v);
      touch('backgroundRepeat');
    },
    get backgroundPositionX() {
      return data.backgroundPositionX;
    },
    set backgroundPositionX(v) {
      data.backgroundPositionX = String(v);
      touch('backgroundPositionX');
    },
    get display() {
      return data.display;
    },
    set display(v) {
      data.display = String(v);
      touch('display');
    },
    get transform() {
      return data.transform;
    },
    set transform(v) {
      data.transform = String(v);
      touch('transform');
    },
    get translate() {
      return data.translate;
    },
    set translate(v) {
      data.translate = String(v);
      touch('translate');
    },
    get scale() {
      return data.scale;
    },
    set scale(v) {
      data.scale = String(v);
      touch('scale');
    },
    getPropertyValue(k) {
      return vars.get(k) || '';
    },
    setProperty(k, v) {
      vars.set(k, String(v));
      touch(k);
    }
  };
}

function makeEl(
  tagName,
  {
    rect = { left: 10.25, top: 20.5, width: 32, height: 32 },
    children = [],
    src = '',
    bg = '',
    bgSize = '100% 100%',
    bgRepeat = 'no-repeat',
    zoom = 1
  } = {}
) {
  let _src = src;
  const el = {
    tagName: tagName.toUpperCase(),
    isConnected: true,
    parentElement: null,
    currentCSSZoom: zoom,
    _rect: { ...rect },
    getBoundingClientRect() {
      return { ...this._rect };
    },
    querySelectorAll() {
      const out = [];
      const walk = node => {
        for (const c of node._children) {
          out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    },
    get src() {
      return _src;
    },
    set src(v) {
      _src = String(v);
      stats.styleWrites++;
      emitMutation(this, 'src');
    },
    getAttribute(k) {
      return k === 'src' ? _src : null;
    },
    _children: children,
    style: null,
    _cs: null
  };
  el.style = makeStyle(el);
  if (bg) el.style.backgroundImage = bg;
  if (bgSize) el.style.backgroundSize = bgSize;
  if (bgRepeat) el.style.backgroundRepeat = bgRepeat;
  // Don't count initial setup writes.
  stats.styleWrites = 0;
  for (const c of children) c.parentElement = el;
  el._cs = {
    get transform() {
      return el.style.transform || 'none';
    },
    get translate() {
      return el.style.translate || 'none';
    },
    get scale() {
      return el.style.scale || 'none';
    },
    get display() {
      return el.style.display || 'block';
    },
    get backgroundImage() {
      return el.style.backgroundImage;
    },
    get backgroundSize() {
      return el.style.backgroundSize;
    },
    get backgroundRepeat() {
      return el.style.backgroundRepeat;
    },
    get backgroundPositionX() {
      return el.style.backgroundPositionX;
    }
  };
  return el;
}

const documentElement = {};
globalThis.ImageData = MockImageData;
globalThis.devicePixelRatio = 1;
globalThis.MutationObserver = MockMutationObserver;
globalThis.requestAnimationFrame = fn => {
  rafQueue.push(fn);
  return rafQueue.length;
};
globalThis.getComputedStyle = el =>
  el._cs || {
    transform: 'none',
    translate: 'none',
    scale: 'none',
    display: 'block',
    backgroundImage: 'none',
    backgroundSize: '100% 100%',
    backgroundRepeat: 'no-repeat',
    backgroundPositionX: '0px'
  };
globalThis.document = {
  documentElement,
  addEventListener() {},
  removeEventListener() {},
  querySelector() {
    return null;
  },
  querySelectorAll() {
    return [];
  },
  getElementById() {
    return null;
  },
  createElement(tag) {
    if (tag === 'canvas') {
      stats.createElement++;
      return makeCanvas();
    }
    return makeEl(tag);
  }
};
globalThis.Element = class {};
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.location ||= { search: '', href: 'http://localhost/' };

// Build synthetic MT_CommandBar.mtd + MT_CommandBar.tga in memory.
function buildAtlasBuffers(iconCount, tintOffset) {
  const atlasW = 128;
  const cols = 8;
  const cell = 16;
  const rows = Math.ceil(iconCount / cols);
  const atlasH = Math.max(16, rows * cell);

  const mtd = new Uint8Array(4 + iconCount * 81);
  const md = new DataView(mtd.buffer);
  md.setUint32(0, iconCount, true);
  for (let i = 0; i < iconCount; i++) {
    const o = 4 + i * 81;
    const name = `ICON_${i}.TGA`;
    for (let j = 0; j < name.length; j++) mtd[o + j] = name.charCodeAt(j);
    const x = (i % cols) * cell;
    const y = Math.floor(i / cols) * cell;
    md.setUint32(o + 64, x, true);
    md.setUint32(o + 68, y, true);
    md.setUint32(o + 72, cell, true);
    md.setUint32(o + 76, cell, true);
  }

  const tga = new Uint8Array(18 + atlasW * atlasH * 4);
  const td = new DataView(tga.buffer);
  tga[2] = 2; // uncompressed true-color
  td.setUint16(12, atlasW, true);
  td.setUint16(14, atlasH, true);
  tga[16] = 32;
  tga[17] = 0x20; // top-left origin
  for (let i = 0; i < iconCount; i++) {
    const x0 = (i % cols) * cell;
    const y0 = Math.floor(i / cols) * cell;
    for (let y = 0; y < cell; y++) {
      for (let x = 0; x < cell; x++) {
        const p = 18 + ((y0 + y) * atlasW + (x0 + x)) * 4;
        // BGRA gradient
        tga[p] = (x * 16 + tintOffset) & 255;
        tga[p + 1] = (y * 16 + i * 3 + tintOffset) & 255;
        tga[p + 2] = (i * 11 + tintOffset) & 255;
        tga[p + 3] = 255;
      }
    }
  }
  return { mtd: mtd.buffer, tga: tga.buffer };
}

let currentAtlas = buildAtlasBuffers(64, 0);
globalThis.fetch = async url => {
  const s = String(url);
  if (s.includes('MT_CommandBar.mtd')) return new Response(currentAtlas.mtd, { status: 200 });
  if (s.includes('MT_CommandBar.tga')) return new Response(currentAtlas.tga, { status: 200 });
  return new Response(null, { status: 404 });
};

const { loadIcons, iconUrl, iconCanvasRect, iconAtlas, atlasLayer } = await import('../public/js/icons.js');
const { snapPictures, watchPictures } = await import('../public/js/game/pixelsnap.js');
const { GrabIconStamps, drawSquadronHealth, squadronHealthArt } = await import('../public/js/game/grabicon.js');
const { drawGroupBadge } = await import('../public/js/game/controlgroups.js');
const { GalacticGame } = await import('../public/js/game/galactic.js');

await loadIcons();

const urls = Array.from({ length: 64 }, (_, i) => iconUrl(`ICON_${i}.TGA`));
assert.ok(urls.every(Boolean), 'synthetic atlas icons loaded');

const report = {};
const failures = [];
const check = (name, fn) => {
  try {
    fn();
  } catch (err) {
    failures.push(`${name}: ${err.message}`);
  }
};

// --- 1. pixelsnap.js ---
{
  // 1a: LRU retains hot entries past 400 unique keys
  const hot = Array.from({ length: 10 }, (_, i) =>
    makeEl('IMG', { src: urls[i], rect: { left: 10.125 + i, top: 20.25, width: 16, height: 16 } })
  );
  resetStats();
  for (const el of hot) snapPictures(el, 1);
  const cold = [];
  for (let i = 0; i < 450; i++) {
    cold.push(
      makeEl('IMG', {
        src: urls[i % 64],
        rect: { left: 10 + (i % 100) * 0.01, top: 20 + Math.floor(i / 100) * 0.13, width: 16 + (i % 3), height: 16 }
      })
    );
  }
  for (const el of cold) snapPictures(el, 1);

  // Re-snap hot keys on fresh elements (tests render() LRU cache, independent of _snapKey).
  const hotFresh = Array.from({ length: 10 }, (_, i) =>
    makeEl('IMG', { src: urls[i], rect: { left: 10.125 + i, top: 20.25, width: 16, height: 16 } })
  );
  resetStats();
  const t0 = performance.now();
  for (let round = 0; round < 50; round++) {
    for (const el of hotFresh) {
      el.src = urls[hotFresh.indexOf(el)];
      snapPictures(el, 1);
    }
  }
  const hotMs = performance.now() - t0;
  const hotToDataURL = stats.toDataURL;
  report.pixelsnap_hot_after_450_cold = { toDataURL: hotToDataURL, ms: Number(hotMs.toFixed(2)) };
  check('pixelsnap LRU retains hot entries past 400 keys', () => {
    assert.equal(hotToDataURL, 0, `expected 0 cache misses for 10 hot keys after 450 cold keys, got ${hotToDataURL}`);
  });

  // 1b: _snapKey skips redundant renders & style writes (including tiled bar and shrunk health bar)
  const imgEl = makeEl('IMG', { src: urls[0], rect: { left: 5.5, top: 6.25, width: 20, height: 20 } });
  const bgEl = makeEl('DIV', { bg: `url("${urls[1]}")`, bgSize: '100% 100%', rect: { left: 15.5, top: 6.25, width: 20, height: 20 } });
  const barEl = makeEl('DIV', { bg: `url("${urls[2]}")`, bgSize: '40px 100%', rect: { left: 30.5, top: 6.25, width: 40, height: 8 } });
  const tileEl = makeEl('DIV', {
    bg: `url("${urls[3]}")`,
    bgSize: '12px 100%',
    bgRepeat: 'repeat-x',
    rect: { left: 80.5, top: 6.25, width: 48, height: 8 }
  });
  const root = makeEl('DIV', { children: [imgEl, bgEl, barEl, tileEl] });
  snapPictures(root, 1);
  // Shrink the bar fill's visible width from 40 -> 20 (full bar width stays 40px).
  barEl._rect.width = 20;
  // Move root elements by an exact integer number of pixels.
  imgEl._rect.left += 100;
  bgEl._rect.left += 100;
  barEl._rect.left += 100;
  tileEl._rect.left += 100;
  resetStats();
  const t1 = performance.now();
  for (let i = 0; i < 200; i++) snapPictures(root, 1);
  const resnapMs = performance.now() - t1;
  report.pixelsnap_unchanged_200_passes = { toDataURL: stats.toDataURL, styleWrites: stats.styleWrites, ms: Number(resnapMs.toFixed(2)) };
  check('pixelsnap _snapKey skips redundant renders and style writes', () => {
    assert.equal(stats.toDataURL, 0, `expected 0 toDataURL on unchanged elements, got ${stats.toDataURL}`);
    assert.equal(stats.styleWrites, 0, `expected 0 styleWrites on unchanged elements (tile backgroundRepeat?), got ${stats.styleWrites}`);
  });

  // 1c: watchPictures does not self-retrigger via MutationObserver
  activeObservers.clear();
  microtasks.length = 0;
  rafQueue.length = 0;
  const wImg = makeEl('IMG', { src: urls[4], rect: { left: 10.2, top: 10.4, width: 16, height: 16 } });
  const wTile = makeEl('DIV', {
    bg: `url("${urls[5]}")`,
    bgSize: '8px 100%',
    bgRepeat: 'repeat-x',
    rect: { left: 30.2, top: 10.4, width: 24, height: 8 }
  });
  const wRoot = makeEl('DIV', { children: [wImg, wTile] });
  resetStats();
  watchPictures(wRoot);
  const framesRun = flushFrames(10);
  report.pixelsnap_watch_frames = { framesRun, observerDeliveries: stats.observerDeliveries, styleWrites: stats.styleWrites };
  check('pixelsnap watchPictures settles in 1 frame without self-triggering', () => {
    assert.equal(
      framesRun,
      1,
      `expected watchPictures to settle in 1 frame, ran ${framesRun} (observerDeliveries=${stats.observerDeliveries})`
    );
    assert.equal(stats.observerDeliveries, 0, `expected 0 self-triggered MutationObserver deliveries, got ${stats.observerDeliveries}`);
  });
  activeObservers.clear();

  // 1d: Verify subpixel quantization check (exact .toFixed(3) vs 1/16px shift diff)
  const l0 = atlasLayer('ICON_0.TGA', 0.123, 0.25, 16, 16);
  const lQ = atlasLayer('ICON_0.TGA', Math.round(0.123 * 16) / 16, 0.25, 16, 16);
  const p0 = l0.canvas.getContext('2d').getImageData(0, 0, l0.canvas.width, l0.canvas.height).data;
  const pQ = lQ.canvas.getContext('2d').getImageData(0, 0, lQ.canvas.width, lQ.canvas.height).data;
  let maxDiff = 0;
  for (let i = 0; i < Math.min(p0.length, pQ.length); i++) maxDiff = Math.max(maxDiff, Math.abs(p0[i] - pQ[i]));
  report.pixelsnap_quantize_1_16_max_lsb_diff = maxDiff;
}

// --- 2. grabicon.js ---
{
  const stamps = new GrabIconStamps();
  const rect = iconCanvasRect('ICON_0.TGA');
  resetStats();
  for (let i = 0; i < 10; i++) stamps.stamp(null, `HOT_${i}`, rect, '#00ff00', 28, 0, 1, 8);
  for (let i = 0; i < 450; i++) stamps.stamp(null, `COLD_${i}`, rect, '#ff0000', 28, 0, 1, 8);
  const genAfterCold = stamps.generation;
  resetStats();
  const t0 = performance.now();
  for (let r = 0; r < 50; r++) {
    for (let i = 0; i < 10; i++) stamps.stamp(null, `HOT_${i}`, rect, '#00ff00', 28, 0, 1, 8);
  }
  const stampMs = performance.now() - t0;
  const hotRepaints = stats.createElement;
  report.grabicon_stamps = { genAfterCold, size: stamps.stamps.size, hotRepaints, ms: Number(stampMs.toFixed(2)) };
  check('GrabIconStamps LRU keeps generation stable past 400 entries', () => {
    assert.equal(genAfterCold, 0, `expected generation 0 after 460 entries, got ${genAfterCold}`);
    assert.equal(hotRepaints, 0, `expected 0 repaints of hot stamps after 450 cold entries, got ${hotRepaints}`);
  });

  // Cap check (> 1024 evicts oldest single entry, never wipes all).
  for (let i = 0; i < 700; i++) stamps.stamp(null, `CAP_${i}`, rect, '#0000ff', 28, 0, 1, 8);
  check('GrabIconStamps LRU caps size at 1024 without wipe storm', () => {
    assert.ok(stamps.stamps.size === 1024, `expected stamps.size === 1024, got ${stamps.stamps.size}`);
    assert.equal(stamps.generation, 0, `expected generation to remain 0, got ${stamps.generation}`);
  });

  // drawHealthLayer pre-crop check
  const bigAtlas = makeCanvas(4096, 4096);
  const fakeComp = {
    val(k) {
      if (k === 'Bar_Texture_Name') return 'bg0 bg1';
      if (k === 'Bar_Overlay_Name') return 'ov0 ov1';
      if (k === 'Offset') return '0 -16';
      if (k === 'Smooth_Bar') return 'true';
      return '';
    },
    num(k, d) {
      if (k === 'Max_Bar_Level') return 1;
      if (k === 'Scale') return 0.8;
      return d;
    }
  };
  const texMap = {
    bg0: { x: 0, y: 0, w: 34, h: 2 },
    bg1: { x: 34, y: 0, w: 34, h: 2 },
    ov0: { x: 0, y: 4, w: 34, h: 2 },
    ov1: { x: 34, y: 4, w: 34, h: 2 }
  };
  const health = squadronHealthArt(fakeComp, name => texMap[name]);
  const g = makeCanvas(512, 512).getContext('2d');
  resetStats();
  const t1 = performance.now();
  for (let i = 0; i < 200; i++) drawSquadronHealth(g, bigAtlas, health, 100, 100, 1.25, i % 2 ? 1 : 0.5);
  const healthMs = performance.now() - t1;
  report.grabicon_health_blits = {
    atlasBlits: stats.drawImageFromAtlas,
    smallBlits: stats.drawImageFromSmall,
    ms: Number(healthMs.toFixed(2))
  };
  check('drawHealthLayer stops blitting directly from 4096x4096 atlas per frame', () => {
    assert.ok(stats.drawImageFromAtlas <= 4, `expected <= 4 one-time atlas crops, got ${stats.drawImageFromAtlas}`);
    assert.ok(stats.drawImageFromSmall >= 200, `expected cached small-sprite blits, got ${stats.drawImageFromSmall}`);
  });
  drawSquadronHealth(g, bigAtlas, health, 100, 100, 1.25, 1, 1);
  const drawn = [];
  const counting = { drawImage: (picture, ...place) => drawn.push([picture.width, ...place]) };
  for (let i = 0; i < 200; i++) drawSquadronHealth(counting, bigAtlas, health, 100 + i, 100, 1.25, 1, 1);
  check('a bar at whole pixels is one picture, and keeps its place', () => {
    assert.equal(drawn.length, 200);
    assert.ok(drawn.every(([width, x], i) => width > 0 && x === drawn[0][1] + i));
  });
}

// --- 3. controlgroups.js ---
{
  const g = makeCanvas(512, 512).getContext('2d');
  resetStats();
  const t0 = performance.now();
  for (let i = 0; i < 100; i++) {
    for (let n = 0; n < 10; n++) drawGroupBadge(g, n, 100, 100, 10, true);
  }
  const badgeMs = performance.now() - t0;
  const measureCalls = stats.measureText;
  const smallBlits = stats.drawImageFromSmall;
  report.controlgroups_badge_1000 = { measureText: measureCalls, smallBlits, ms: Number(badgeMs.toFixed(2)) };
  check('drawGroupBadge caches digit badges 0..9 per (h, dpr)', () => {
    assert.equal(measureCalls, 10, `expected 10 measureText calls for 1000 draws of digits 0..9, got ${measureCalls}`);
    assert.equal(smallBlits, 1000, `expected 1000 cached canvas drawImage calls, got ${smallBlits}`);
  });

  // Changing h or dpr must re-render separately.
  resetStats();
  drawGroupBadge(g, 3, 100, 100, 12, true);
  globalThis.devicePixelRatio = 2;
  drawGroupBadge(g, 3, 100, 100, 12, true);
  globalThis.devicePixelRatio = 1;
  check('drawGroupBadge keys cache by (fontHeight, dpr)', () => {
    assert.equal(stats.measureText, 2, `expected 2 cache misses for new h and new dpr, got ${stats.measureText}`);
  });
}

// --- 4. galactic.js ---
{
  const g1 = Object.create(GalacticGame.prototype);
  const g2 = Object.create(GalacticGame.prototype);
  const firstCanvas = g1.tinted('ICON_0.TGA', [1, 0.5, 0.25]);
  assert.ok(firstCanvas, 'first tinted canvas created');

  // Identity tint [1, 1, 1] should skip tintCanvas (getImageData/putImageData).
  resetStats();
  const idCanvas = g1.tinted('ICON_1.TGA', [1, 1, 1]);
  assert.ok(idCanvas, 'identity tinted canvas created');
  report.galactic_identity_tint_getImageData = stats.getImageData;
  check('galactic tinted skips tintCanvas for identity [1, 1, 1]', () => {
    assert.equal(stats.getImageData, 0, `expected 0 getImageData for [1,1,1] tint, got ${stats.getImageData}`);
  });

  // Second GalacticGame instance reuses module-level cache for same atlas.
  resetStats();
  const t0 = performance.now();
  let reused = null;
  for (let i = 0; i < 60; i++) g1.tinted(`ICON_${i}.TGA`, [0.8, 0.9, 1]);
  const firstPassCreate = stats.createElement;
  const firstPassTint = stats.getImageData;
  resetStats();
  const t1 = performance.now();
  for (let pass = 0; pass < 4; pass++) {
    const inst = Object.create(GalacticGame.prototype);
    for (let i = 0; i < 60; i++) inst.tinted(`ICON_${i}.TGA`, [0.8, 0.9, 1]);
    if (pass === 0) reused = inst.tinted('ICON_0.TGA', [1, 0.5, 0.25]);
  }
  const reuseMs = performance.now() - t1;
  report.galactic_tints = {
    firstPassCreate,
    firstPassTint,
    fourMoreInstancesCreate: stats.createElement,
    fourMoreInstancesTint: stats.getImageData,
    reuseMs: Number(reuseMs.toFixed(2)),
    firstPassMs: Number((t1 - t0).toFixed(2))
  };
  check('galactic tints persists across new GalacticGame instances', () => {
    assert.equal(reused, firstCanvas, 'expected second instance to return cached canvas for same atlas');
    assert.equal(stats.createElement, 0, `expected 0 canvas allocations across 4 new instances, got ${stats.createElement}`);
    assert.equal(stats.getImageData, 0, `expected 0 tintCanvas calls across 4 new instances, got ${stats.getImageData}`);
  });

  // Switching atlas must invalidate cached tints.
  currentAtlas = buildAtlasBuffers(64, 77);
  await loadIcons();
  const afterAtlasCanvas = g2.tinted('ICON_0.TGA', [1, 0.5, 0.25]);
  check('galactic tints resets when atlas changes', () => {
    assert.notEqual(afterAtlasCanvas, firstCanvas, 'expected new canvas after atlas reload');
  });
}

console.log(JSON.stringify(report, null, 2));
if (failures.length) {
  console.error('FAILURES:\n' + failures.map(f => '  - ' + f).join('\n'));
  process.exit(1);
}
console.log('ui cache thrash ok');
// Importing galactic.js loads aidebug.js which starts an unref'd 1s setInterval.
process.exit(0);
