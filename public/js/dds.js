import { diag } from './diag.js';
import * as THREE from '../vendor/three/build/three.module.js';
import { fetchBinary } from './vfs.js';
import { gfx } from './gfx.js';
import { decodeDXT, decodeRGTC } from './ddsdecode.js';
import { buildMips, mipsFit } from './ddsmips.js';
import { decodePNG, isPNG } from './png.js';
import { releaseCanvas } from './canvasrelease.js';

const FOURCC = s => s.charCodeAt(0) | (s.charCodeAt(1) << 8) | (s.charCodeAt(2) << 16) | (s.charCodeAt(3) << 24);
const DXT1 = FOURCC('DXT1'),
  DXT3 = FOURCC('DXT3'),
  DXT5 = FOURCC('DXT5'),
  DX10 = FOURCC('DX10'),
  RGTC1 = [FOURCC('ATI1'), FOURCC('BC4U')],
  RGTC2 = [FOURCC('ATI2'), FOURCC('BC5U')];
const DXGI = { 70: 1, 71: 1, 72: 1, 73: 3, 74: 3, 75: 3, 76: 5, 77: 5, 78: 5, 79: 'r1', 80: 'r1', 81: 'r1', 82: 'r2', 83: 'r2', 84: 'r2', 97: 7, 98: 7, 99: 7 };

const isDDS = buf => buf.byteLength >= 4 && new DataView(buf).getUint32(0, true) === 0x20534444;
export function parseDDS(buffer) {
  const h = new Int32Array(buffer, 0, 31);
  if (h[0] !== 0x20534444) throw new Error('not a DDS file');
  const height = h[3],
    width = h[4];
  const mipCount = h[2] & 0x20000 ? Math.max(1, h[7]) : 1;
  const pfFlags = h[20],
    fourCC = h[21],
    bits = h[22];
  const rMask = h[23] >>> 0,
    gMask = h[24] >>> 0,
    bMask = h[25] >>> 0,
    aMask = h[26] >>> 0;
  const cube = (h[28] & 0x200) !== 0;
  let offset = 128;
  const mipmaps = [];
  if (pfFlags & 0x4) {
    let format, block, kind;
    if (fourCC === DX10) {
      kind = DXGI[new Int32Array(buffer, 128, 1)[0]];
      if (!kind) throw new Error('unsupported DDS DXGI format ' + new Int32Array(buffer, 128, 1)[0]);
      offset = 148;
    } else kind = fourCC === DXT1 ? 1 : fourCC === DXT3 ? 3 : fourCC === DXT5 ? 5 : RGTC1.includes(fourCC) ? 'r1' : RGTC2.includes(fourCC) ? 'r2' : 0;
    if (kind === 'r1' || kind === 'r2') {
      const ch = kind === 'r1' ? 1 : 2;
      let w = width,
        hh = height;
      for (let i = 0; i < mipCount; i++) {
        const size = Math.max(1, (w + 3) >> 2) * Math.max(1, (hh + 3) >> 2) * 8 * ch;
        if (offset + size > buffer.byteLength) break;
        mipmaps.push({ data: decodeRGTC(new Uint8Array(buffer, offset, size), w, hh, ch), width: w, height: hh });
        offset += size;
        w = Math.max(1, w >> 1);
        hh = Math.max(1, hh >> 1);
      }
      return { width, height, format: THREE.RGBAFormat, compressed: false, mipmaps, cube, hasAlpha: false };
    }
    if (kind === 7) {
      format = THREE.RGBA_BPTC_Format;
      block = 16;
    } else if (kind === 1) {
      format = THREE.RGBA_S3TC_DXT1_Format;
      block = 8;
    } else if (kind === 3) {
      format = THREE.RGBA_S3TC_DXT3_Format;
      block = 16;
    } else if (kind === 5) {
      format = THREE.RGBA_S3TC_DXT5_Format;
      block = 16;
    } else throw new Error('unsupported DDS fourCC ' + fourCC.toString(16));
    let w = width,
      hh = height;
    for (let i = 0; i < mipCount; i++) {
      const size = Math.max(1, (w + 3) >> 2) * Math.max(1, (hh + 3) >> 2) * block;
      if (offset + size > buffer.byteLength) break;
      mipmaps.push({ data: new Uint8Array(buffer, offset, size), width: w, height: hh });
      offset += size;
      w = Math.max(1, w >> 1);
      hh = Math.max(1, hh >> 1);
    }
    return { width, height, format, compressed: true, mipmaps, cube, hasAlpha: kind !== 1 };
  }
  const bpp = bits >> 3;
  const shift = m => {
    let s = 0;
    if (!m) return 0;
    while (!((m >>> s) & 1)) s++;
    return s;
  };
  const scale = m => {
    const v = m >>> shift(m);
    return v ? 255 / v : 0;
  };
  const rs = shift(rMask),
    gs = shift(gMask),
    bs = shift(bMask),
    as = shift(aMask);
  const rk = scale(rMask),
    gk = scale(gMask),
    bk = scale(bMask),
    ak = scale(aMask);
  const lum = (pfFlags & 0x20000) !== 0 || (gMask === 0 && bMask === 0 && rMask !== 0);
  const alphaOnly = rMask === 0 && gMask === 0 && bMask === 0 && aMask !== 0;
  const src = new Uint8Array(buffer);
  let w = width,
    hh = height;
  for (let i = 0; i < mipCount; i++) {
    const n = w * hh;
    if (offset + n * bpp > buffer.byteLength) break;
    const out = new Uint8Array(n * 4);
    for (let j = 0, p = offset; j < n; j++, p += bpp) {
      let v = 0;
      for (let k = 0; k < bpp; k++) v |= src[p + k] << (8 * k);
      v >>>= 0;
      const o = j * 4;
      if (alphaOnly) {
        out[o] = out[o + 1] = out[o + 2] = 255;
      } else {
        const r = ((v & rMask) >>> rs) * rk;
        out[o] = r;
        out[o + 1] = lum ? r : ((v & gMask) >>> gs) * gk;
        out[o + 2] = lum ? r : ((v & bMask) >>> bs) * bk;
      }
      out[o + 3] = aMask ? ((v & aMask) >>> as) * ak : 255;
    }
    mipmaps.push({ data: out, width: w, height: hh });
    offset += n * bpp;
    w = Math.max(1, w >> 1);
    hh = Math.max(1, hh >> 1);
  }
  return { width, height, format: THREE.RGBAFormat, compressed: false, mipmaps, cube, hasAlpha: aMask !== 0 };
}

export function decodeTGA(buf) {
  const d = new DataView(buf),
    b = new Uint8Array(buf);
  if (b[0] === 0x42 && b[1] === 0x4d) {
    const at = d.getUint32(10, true),
      w = d.getInt32(18, true),
      hh = d.getInt32(22, true),
      h = Math.abs(hh),
      bpp = d.getUint16(28, true),
      px = bpp >> 3;
    if ((d.getUint32(30, true) !== 0 && d.getUint32(30, true) !== 3) || (bpp !== 32 && bpp !== 24)) throw new Error('unsupported bitmap');
    const out = new Uint8Array(w * h * 4),
      row = (w * px + 3) & ~3;
    for (let y = 0; y < h; y++) {
      let p = at + y * row,
        o = (hh > 0 ? h - 1 - y : y) * w * 4;
      for (let x = 0; x < w; x++, p += px, o += 4) {
        out[o] = b[p + 2];
        out[o + 1] = b[p + 1];
        out[o + 2] = b[p];
        out[o + 3] = px === 4 ? b[p + 3] : 255;
      }
    }
    return { data: out, width: w, height: h, alpha: px === 4 };
  }
  const idLen = b[0],
    type = b[2],
    w = d.getUint16(12, true),
    h = d.getUint16(14, true),
    bpp = b[16],
    desc = b[17];
  if ((type !== 2 && type !== 10) || (bpp !== 32 && bpp !== 24)) throw new Error('unsupported TGA');
  const px = bpp >> 3,
    topDown = (desc & 0x20) !== 0;
  const out = new Uint8Array(w * h * 4);
  let p = 18 + idLen;
  const put = (i, q) => {
    const o = ((topDown ? Math.floor(i / w) : h - 1 - Math.floor(i / w)) * w + (i % w)) * 4;
    out[o] = b[q + 2];
    out[o + 1] = b[q + 1];
    out[o + 2] = b[q];
    out[o + 3] = px === 4 ? b[q + 3] : 255;
  };
  if (type === 2) for (let i = 0; i < w * h; i++, p += px) put(i, p);
  else
    for (let i = 0; i < w * h; ) {
      const head = b[p++],
        n = (head & 127) + 1;
      if (head & 128) {
        for (let k = 0; k < n; k++) put(i++, p);
        p += px;
      } else for (let k = 0; k < n; k++, p += px) put(i++, p);
    }
  return { data: out, width: w, height: h, alpha: px === 4 };
}

function parseTGA(buffer) {
  const p = decodeTGA(buffer);
  return {
    width: p.width,
    height: p.height,
    format: THREE.RGBAFormat,
    compressed: false,
    mipmaps: [{ data: p.data, width: p.width, height: p.height }],
    cube: false,
    hasAlpha: p.alpha
  };
}

export const parseTexture = buf => (isDDS(buf) ? parseDDS(buf) : parseTGA(buf));

const isPicture = buf => {
  if (buf.byteLength < 4) return false;
  const b = new Uint8Array(buf, 0, Math.min(12, buf.byteLength));
  return (
    (b[0] === 0xff && b[1] === 0xd8) ||
    (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) ||
    (b[0] === 0x42 && b[1] === 0x4d) ||
    (b.length >= 12 &&
      b[0] === 0x52 &&
      b[1] === 0x49 &&
      b[2] === 0x46 &&
      b[3] === 0x46 &&
      b[8] === 0x57 &&
      b[9] === 0x45 &&
      b[10] === 0x42 &&
      b[11] === 0x50)
  );
};
const pictureBitmap = buf => createImageBitmap(new Blob([buf]), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
async function parsePicture(buf) {
  const png = isPNG(buf) ? (await pngElsewhere(buf)) || (await decodePNG(buf).catch(() => null)) : null;
  if (png)
    return {
      width: png.width,
      height: png.height,
      format: THREE.RGBAFormat,
      compressed: false,
      mipmaps: [{ data: png.data, width: png.width, height: png.height }],
      cube: false,
      hasAlpha: png.alpha
    };
  const bmp = await pictureBitmap(buf),
    w = bmp.width,
    h = bmp.height;
  const cv =
    typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(w, h)
      : Object.assign(document.createElement('canvas'), { width: w, height: h });
  const g = cv.getContext('2d');
  g.drawImage(bmp, 0, 0);
  bmp.close();
  const data = new Uint8Array(g.getImageData(0, 0, w, h).data.buffer);
  releaseCanvas(cv);
  return {
    width: w,
    height: h,
    format: THREE.RGBAFormat,
    compressed: false,
    mipmaps: [{ data, width: w, height: h }],
    cube: false,
    hasAlpha: true
  };
}
const parseAnyTexture = async buf => (isPicture(buf) ? parsePicture(buf) : parseTexture(buf));

const textures = new Map();
let fallback;

function detail(dds) {
  let skip = dds.cube ? 0 : Math.min(gfx.texMip | 0, dds.mipmaps.length - 1);
  while (skip > 0 && Math.min(dds.mipmaps[skip].width, dds.mipmaps[skip].height) < 64) skip--;
  return skip > 0 ? { ...dds, mipmaps: dds.mipmaps.slice(skip), width: dds.mipmaps[skip].width, height: dds.mipmaps[skip].height } : dds;
}

const dxtKind = dds =>
  !dds.compressed ? 0 : dds.format === THREE.RGBA_S3TC_DXT1_Format ? 1 : dds.format === THREE.RGBA_S3TC_DXT3_Format ? 3 : 5;

let dxtOK;
export function dxtSupported() {
  if (dxtOK === undefined) {
    dxtOK = !(typeof location !== 'undefined' && /[?&]nodxt/.test(location.search));
    if (dxtOK)
      try {
        const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(1, 1) : document.createElement('canvas');
        const gl = c.getContext('webgl2') || c.getContext('webgl');
        if (gl) {
          dxtOK = !!gl.getExtension('WEBGL_compressed_texture_s3tc');
          const lose = gl.getExtension('WEBGL_lose_context');
          if (lose) lose.loseContext();
        }
        releaseCanvas(c);
      } catch {}
    if (!dxtOK) console.warn('textures: no DXT support here, unpacked to RGBA');
  }
  return dxtOK;
}

let bptcOK;
export function bptcSupported() {
  if (bptcOK === undefined) {
    bptcOK = false;
    try {
      const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(1, 1) : document.createElement('canvas');
      const gl = c.getContext('webgl2') || c.getContext('webgl');
      if (gl) {
        bptcOK = !!gl.getExtension('EXT_texture_compression_bptc');
        const lose = gl.getExtension('WEBGL_lose_context');
        if (lose) lose.loseContext();
      }
      releaseCanvas(c);
    } catch {}
  }
  return bptcOK;
}

async function wholeBlocks(dds) {
  if (dds.format === THREE.RGBA_BPTC_Format) {
    if (dds.width % 4 || dds.height % 4 || !bptcSupported()) throw new Error('BC7 textures are not supported here');
    return dds;
  }
  if (!dds.compressed || (dds.width % 4 === 0 && dds.height % 4 === 0 && dxtSupported())) return dds;
  const kind = dxtKind(dds);
  const mipmaps = await Promise.all(
    dds.mipmaps.map(async m => {
      const off = await decodeElsewhere(m.data, m.width, m.height, kind, true);
      return { data: off && off.rgba ? off.rgba : decodeDXT(m.data, m.width, m.height, kind), width: m.width, height: m.height };
    })
  );
  return { ...dds, format: THREE.RGBAFormat, compressed: false, mipmaps };
}

async function fullChain(dds) {
  if (!dds.compressed || dds.format === THREE.RGBA_BPTC_Format || dds.cube || dds.mipmaps.length > 1 || !mipsFit(dds.width, dds.height)) return dds;
  const kind = dxtKind(dds),
    top = dds.mipmaps[0];
  const off = await decodeElsewhere(top.data, top.width, top.height, kind, false, true);
  const rest = off && off.mips ? off.mips : buildMips(top.data, top.width, top.height, kind);
  return { ...dds, mipmaps: [top, ...rest] };
}

function makeTexture(dds, repeat) {
  let tex;
  if (dds.compressed) {
    tex = new THREE.CompressedTexture(dds.mipmaps, dds.width, dds.height, dds.format);
  } else {
    tex = new THREE.DataTexture(dds.mipmaps[0].data, dds.width, dds.height, THREE.RGBAFormat);
    if (dds.mipmaps.length > 1) tex.mipmaps = dds.mipmaps;
    else tex.generateMipmaps = true;
  }
  const mipped = dds.mipmaps.length > 1 || !dds.compressed;
  tex.minFilter = mipped ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.anisotropy = 8;
  tex.colorSpace = THREE.NoColorSpace;
  tex.userData.hasAlpha = dds.hasAlpha;
  tex.needsUpdate = true;
  return tex;
}

let absent = null;
function missingTexture() {
  if (!absent) {
    absent = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat);
    absent.userData.missing = true;
    absent.needsUpdate = true;
  }
  return absent;
}
let black = null;
export function blackTexture() {
  if (!black) {
    black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, THREE.RGBAFormat);
    black.needsUpdate = true;
  }
  return black;
}
export function whiteTexture() {
  if (!fallback) {
    fallback = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat);
    fallback.needsUpdate = true;
  }
  return fallback;
}

const TEXTURE_FOLDER = 'Data/Art/Textures/';
const fileOf = name => (/\.[a-z0-9]{2,4}$/i.test(name) ? name : name + '.dds');
// The name up to its first dot, without folders, as a .dds file.
const ddsFileOf = name =>
  name
    .split('.')
    .find(part => part)
    ?.split(/[\\/]/)
    .pop() + '.dds';
// The file of the texture `name`: the one of that name, else the .dds file of the same name, as in the original game.
// Many mod models name the picture a texture was made from (hull.png, hull.jpg) or a name with something after it
// ("planet.dds  ", "planet.dds.dds"), with only planet.dds in the mod.
async function textureFile(name, options) {
  const file = fileOf(name),
    ddsFile = ddsFileOf(name);
  const found = await fetchBinary(TEXTURE_FOLDER + file, options);
  // (a .tga name without a file has already been looked for as .dds)
  if (found || file.replace(/\.tga$/i, '.dds').toUpperCase() === ddsFile.toUpperCase()) return found;
  return fetchBinary(TEXTURE_FOLDER + ddsFile, options);
}

export function loadTexture(name, { repeat = true } = {}) {
  if (!name) return whiteTexture();
  const key = name.toUpperCase() + (repeat ? '' : '|C');
  let tex = textures.get(key);
  if (tex) return tex;
  tex = new FileTexture();
  tex.userData.pending = true;
  textures.set(key, tex);
  tex.userData.ready = picture(name, repeat).then(real => {
    tex.copy(real);
    tex.userData.hasAlpha = real.userData.hasAlpha;
    tex.userData.missing = !!real.userData.missing;
    tex.userData.pending = false;
    if (real !== fallback && !real.userData.missing) {
      files.set(tex.source, { name, repeat });
      tex.onUpdate = releasePictures;
    }
    tex.needsUpdate = true;
    return tex;
  });
  return tex;
}

function picture(name, repeat) {
  return textureFile(name, { keep: false }).then(async buf => {
    if (!buf) return missingTexture();
    let real;
    try {
      const parsed = buf ? await wholeBlocks(detail(await parseAnyTexture(buf))) : null;
      const file = parsed ? await fullChain(parsed) : null;
      if (file && file !== parsed) keepChain(name, repeat, file.mipmaps);
      real = file ? diag.task('texture ' + name, () => makeTexture(file, repeat)) : null;
      if (real) real.name = name;
    } catch (e) {
      console.warn('texture', name, e.message);
    }
    return real || whiteTexture();
  });
}

const files = new WeakMap();
const keepData = new WeakSet(),
  kept = new Set(),
  restoring = new WeakMap();
let readAgain = new WeakSet();
const hasPictures = t => !!(t.mipmaps?.[0]?.data || t.image?.data);

// A file without mip levels gets them built here: decoding the whole picture and making every level, a quarter second
// for a 4096 planet. The galaxy map reads its planets again each time it comes back from a battle (a new renderer), and
// a mod whose planets all come that way kept the map busy for minutes with planets drawn blank. The small levels of each
// built chain stay here, so a texture limited to at most that size (the map's planets) takes them instead of the file.
const CHAIN_KEEP = 1024,
  CHAIN_BUDGET = 192 << 20,
  chains = new Map();
let chainBytes = 0;
const chainKey = (name, repeat) => name.toUpperCase() + (repeat ? '' : '|C');
// WebGL and WebGPU only accept a compressed texture whose top level is whole 4x4 blocks.
const wholeBlockLevel = m => m.width % 4 === 0 && m.height % 4 === 0;

function keepChain(name, repeat, mips) {
  const key = chainKey(name, repeat);
  const at = mips.findIndex(m => Math.max(m.width, m.height) <= CHAIN_KEEP && wholeBlockLevel(m));
  if (chains.has(key) || at < 0 || !mips.every(m => m.data)) return;
  const levels = mips.slice(at).map(m => ({ ...m, data: m.data.slice() }));
  const bytes = levels.reduce((n, m) => n + m.data.byteLength, 0);
  chains.set(key, { levels, bytes, whole: at === 0 });
  chainBytes += bytes;
  for (const [k, c] of chains) {
    if (chainBytes <= CHAIN_BUDGET) break;
    chains.delete(k);
    chainBytes -= c.bytes;
    storeLevels(k, c);
  }
}

// Keep overflow out of the JS heap. Unlink the cache immediately so only this page
// can use it and the browser can reclaim it when the page closes.
const STORAGE_BUDGET = 256 << 20;
const stored = new Map();
let storage,
  storedBytes = 0,
  nextEntry = 0;

async function temporaryCache() {
  const name = 'swr-mips-' + crypto.randomUUID();
  const cache = await caches.open(name);
  return (await caches.delete(name)) ? cache : null;
}

function storeLevels(key, chain) {
  if (!globalThis.isSecureContext || stored.has(key) || storedBytes + chain.bytes > STORAGE_BUDGET) return;
  storage ??= temporaryCache().catch(() => null);
  const path = new URL('mips/' + ++nextEntry, location.href).href;
  const layout = chain.levels.map(({ width, height, data }) => ({ width, height, length: data.byteLength }));
  const ready = storage
    .then(async cache => {
      if (!cache) throw new Error('No temporary storage');
      await cache.put(path, new Response(new Blob(chain.levels.map(level => level.data))));
      return cache;
    })
    .catch(() => {
      stored.delete(key);
      storedBytes -= chain.bytes;
      return null;
    });
  stored.set(key, { ready, path, layout, whole: chain.whole });
  storedBytes += chain.bytes;
}

async function readLevels(entry) {
  const cache = await entry.ready;
  const response = await cache?.match(entry.path);
  if (!response) return null;
  const buffer = await response.arrayBuffer();
  let offset = 0;
  const mipmaps = entry.layout.map(({ width, height, length }) => {
    const data = new Uint8Array(buffer, offset, length);
    offset += length;
    return { width, height, data };
  });
  const { width, height } = mipmaps[0];
  return { mipmaps, source: new THREE.Source({ width, height }) };
}

async function picturesFor(file, cap) {
  const small = keptChain(file, cap);
  if (small) return small;
  const entry = stored.get(chainKey(file.name, file.repeat));
  if (entry && (entry.whole || cap > 0)) {
    const saved = await readLevels(entry).catch(() => null);
    if (saved) return saved;
  }
  return picture(file.name, file.repeat);
}

// The kept levels shaped like a loaded picture, or null when this texture needs the file.
function keptChain(file, cap) {
  const key = chainKey(file.name, file.repeat),
    c = chains.get(key);
  if (!c || !(c.whole || cap > 0)) return null;
  chains.delete(key);
  chains.set(key, c);
  const top = c.levels[0];
  return { mipmaps: c.levels, source: new THREE.Source({ width: top.width, height: top.height }) };
}

class FileTexture extends THREE.Texture {
  // A copy of a material draws the same textures. three.js clones each one for it, and a clone of a texture whose
  // pictures went reads the whole file again, mostly to be thrown away. capClone makes a texture of its own.
  clone() {
    return this;
  }

  copy(source) {
    // a copy made with capClone keeps its limit, so the pictures it reads again know it from the start
    const cap = this.userData.cap;
    super.copy(source);
    if (cap) this.userData.cap = cap;
    this.isCompressedTexture = source.isCompressedTexture === true;
    this.isDataTexture = source.isDataTexture === true;
    this.onUpdate = source.onUpdate;
    if (files.has(this.source) && !hasPictures(this)) {
      this.source = waiting(this, files.get(this.source));
      restorePictures(this);
    }
    return this;
  }
}

function waiting(t, file) {
  const { width, height, depth } = t.image;
  const source = new THREE.Source({
    width,
    height,
    depth,
    get complete() {
      if (restoring.has(t)) return false;
      restorePictures(t, readAgain.has(t));
      readAgain.add(t);
      kept.add(new WeakRef(t));
      return false;
    }
  });
  files.set(source, file);
  return source;
}

function releasePictures(t) {
  const file = files.get(t.source);
  if (!file || keepData.has(t) || !hasPictures(t)) return;
  t.mipmaps = t.mipmaps.map(m => ({ width: m.width, height: m.height }));
  t.source = waiting(t, file);
  // A material that copies the cached texture (planet.fx samplers, with their own filtering) uploads the copy, and the
  // cached one is never drawn, so it would hold the file's pictures for the whole session. Drop them too: a later copy
  // or upload reads the file again (see FileTexture.copy and waiting()).
  releaseBase(t, file);
}

function releaseBase(t, file) {
  const base = textures.get(file.name.toUpperCase() + (file.repeat ? '' : '|C'));
  if (base && base !== t && !keepData.has(base) && hasPictures(base)) {
    base.mipmaps = base.mipmaps.map(m => ({ width: m.width, height: m.height }));
    base.source = waiting(base, file);
  }
}

// The largest picture a copied texture keeps: mip levels above `cap` texels are dropped before it reaches the GPU.
function capPictures(t) {
  const cap = t.userData.cap | 0;
  if (!cap || !(t.mipmaps?.length > 1)) return;
  let skip = 0;
  for (let i = 1; i < t.mipmaps.length && Math.max(t.mipmaps[skip].width, t.mipmaps[skip].height) > cap; i++)
    if (!t.isCompressedTexture || wholeBlockLevel(t.mipmaps[i])) skip = i;
  if (!skip) return;
  const file = files.get(t.source),
    top = t.mipmaps[skip];
  // The kept levels are views into the whole file: copy them out, or the dropped top levels stay in memory with it.
  t.mipmaps = t.mipmaps.slice(skip).map(m => (m.data ? { ...m, data: m.data.slice() } : m));
  t.source = new THREE.Source({ width: top.width, height: top.height, depth: t.image?.depth });
  if (file) files.set(t.source, file);
}

// Limit a copied texture to `cap` texels (0 = the whole file) and send it to the GPU again. Used for the galaxy map's
// planets: the zoomed-out view draws them a few hundred pixels across, and only the planet zoomed into needs the
// full picture. A copy whose pictures were already let go after upload reads the file again.
export function capTexture(t, cap) {
  cap = cap | 0;
  if (!t || (t.userData.cap | 0) === cap) return;
  t.userData.cap = cap;
  const file = files.get(t.source);
  if (!file) return;
  const load = ++capLoads;
  t.userData.capLoad = load;
  picturesFor(file, cap).then(real => {
    if (t.userData.capLoad !== load || !real.mipmaps?.length) return;
    t.mipmaps = real.mipmaps.slice();
    t.source = real.source;
    files.set(t.source, file);
    capPictures(t);
    t.needsUpdate = true;
  });
}
let capLoads = 0;

// A copy of a cached texture that is limited to `cap` texels from the start: when the cached one's pictures already
// went, the copy reads them again knowing its limit, so it can take the kept small levels of a built chain.
export function capClone(source, cap) {
  const t = new FileTexture();
  t.userData.cap = cap | 0;
  return t.copy(source);
}

// The whole file behind a texture as one of its own, or null without a file. Nothing here keeps it or reads it again:
// it goes with whoever asked.
export async function wholeTexture(t) {
  const file = files.get(t.source),
    real = file && (await picturesFor(file, 0).catch(() => null));
  if (!real) return null;
  const own = new THREE.Texture().copy(t);
  own.mipmaps = real.mipmaps;
  own.source = real.source;
  own.isCompressedTexture = t.isCompressedTexture;
  own.isDataTexture = t.isDataTexture;
  own.onUpdate = null;
  own.needsUpdate = true;
  return own;
}

// A copy of a cached texture, limited to `cap` texels when its pictures are in.
// The cached texture it was copied from is never drawn by the copy's material, so its pictures go now rather than when
// the copy reaches the GPU: a planet off screen is not drawn, and would hold the whole file until the camera passes it.
export function capCopy(t, cap) {
  t.userData.cap = cap | 0;
  if (!hasPictures(t)) return;
  capPictures(t);
  const file = files.get(t.source);
  if (file && t.userData.cap) releaseBase(t, file);
}

function restorePictures(t, keep = false) {
  if (keep) keepData.add(t);
  const file = files.get(t.source);
  if (!file || hasPictures(t)) return;
  // (copying to a texture replaces its userData, also while its file is being read)
  if (restoring.has(t)) {
    t.userData.pictures = restoring.get(t);
    return;
  }
  const pictures = picturesFor(file, t.userData.cap | 0).then(real => {
    t.mipmaps = real.mipmaps.slice();
    t.source = real.source;
    files.set(t.source, file);
    capPictures(t);
    t.needsUpdate = true;
  });
  restoring.set(t, pictures);
  const done = () => restoring.delete(t);
  pictures.then(done, done);
  t.userData.pictures = pictures;
}

// Every switch between the galaxy and a battle makes a new renderer, which reads the textures of earlier scenes again
// and lets their pictures go once they are uploaded, as the first time. A texture asked for a second time in the same
// scene keeps them, so two renderers drawing it do not take turns reading the file. That holds only until the next
// switch: kept for good they piled up for the whole session (2.5 GB with a big mod after a few battles).
export function releaseKeptPictures() {
  readAgain = new WeakSet();
  for (const ref of kept) {
    kept.delete(ref);
    const t = ref.deref();
    if (!t) continue;
    keepData.delete(t);
    const file = files.get(t.source);
    if (!file || restoring.has(t) || !hasPictures(t)) continue;
    t.mipmaps = (t.mipmaps || []).map(m => ({ width: m.width, height: m.height }));
    t.source = waiting(t, file);
  }
}

// Space warm-up scans the session cache. Uploading a placeholder would read the file again
// and keep its pictures until the next switch, even for art used only in earlier battles.
// Compiling or drawing a material still restores the textures it actually uses.
export async function texturesReady() {
  let n = -1;
  while (n !== textures.size) {
    n = textures.size;
    await Promise.all([...textures.values()].map(t => t.userData.ready));
  }
  return [...textures.values()].filter(hasPictures);
}

export async function eachTextureReady(upload) {
  const seen = new Set();
  for (let fresh; (fresh = [...textures.values()].filter(texture => !seen.has(texture))).length; )
    await Promise.all(
      fresh.map(async texture => {
        seen.add(texture);
        await texture.userData.ready;
        if (hasPictures(texture)) return upload(texture);
      })
    );
}

export function textureBytes() {
  let n = 0;
  for (const t of textures.values()) {
    if (t.mipmaps && t.mipmaps.length) for (const m of t.mipmaps) n += m.data ? m.data.byteLength : 0;
    else if (t.image && t.image.width) n += t.image.width * t.image.height * 4;
  }
  return n;
}

// Whether there is a file for the texture `name`, one that can be read or not.
export const textureFound = async name => !!(await textureFile(name));
export async function loadDDS(name) {
  const buf = await textureFile(name, { keep: false });
  if (!buf) return null;
  try {
    return await parseAnyTexture(buf);
  } catch (e) {
    console.warn('texture', name, e.message);
    return null;
  }
}

let urlWorker = null,
  urlNext = 0;
const urlWaiting = new Map();
export async function canvasUrl(cv) {
  if (urlWorker === null) {
    try {
      urlWorker =
        typeof OffscreenCanvas !== 'undefined' ? new Worker(new URL('./canvasurlworker.js', import.meta.url), { type: 'module' }) : false;
      if (urlWorker) {
        urlWorker.onmessage = e => {
          const w = urlWaiting.get(e.data.id);
          urlWaiting.delete(e.data.id);
          w && w(e.data.blob);
        };
        urlWorker.onerror = () => {
          urlWorker = false;
          for (const w of urlWaiting.values()) w(null);
          urlWaiting.clear();
        };
      }
    } catch {
      urlWorker = false;
    }
  }
  if (!urlWorker) return cv.toDataURL();
  const bitmap = await createImageBitmap(cv),
    id = ++urlNext;
  const blob = await new Promise(res => {
    urlWaiting.set(id, res);
    urlWorker.postMessage({ id, bitmap }, [bitmap]);
  });
  return blob ? URL.createObjectURL(blob) : cv.toDataURL();
}

// The top level of a .dds or .tga as straight (not premultiplied) RGBA, or null for formats this can't read. A canvas
// premultiplies, which throws away the colour stored under fully transparent texels; the engine filters with that
// colour, so art drawn the engine's way needs it.
export function textureRGBA(buf) {
  if (!buf || isPicture(buf)) return null;
  const t = parseTexture(buf);
  if (t.format === THREE.RGBA_BPTC_Format) return null;
  const kind = dxtKind(t),
    m = t.mipmaps[0],
    rgba = kind ? decodeDXT(m.data, t.width, t.height, kind) : m.data;
  return new ImageData(new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, t.width * t.height * 4).slice(), t.width, t.height);
}

export async function loadTextureCanvas(name) {
  const buf = await textureFile(name, { keep: false });
  if (!buf) return null;
  if (isPicture(buf)) {
    const bmp = await pictureBitmap(buf),
      cv = document.createElement('canvas');
    cv.width = bmp.width;
    cv.height = bmp.height;
    cv.getContext('2d').drawImage(bmp, 0, 0);
    bmp.close();
    return cv;
  }
  const dds = parseTexture(buf);
  const { width, height } = dds;
  const cv = document.createElement('canvas');
  cv.width = width;
  cv.height = height;
  const g = cv.getContext('2d');
  if (dds.format === THREE.RGBA_BPTC_Format) throw new Error('BC7 textures are not supported here');
  const kind = dxtKind(dds);
  const off = kind ? await decodeElsewhere(dds.mipmaps[0].data, width, height, kind) : null;
  if (off && off.bitmap) {
    g.drawImage(off.bitmap, 0, 0);
    off.bitmap.close();
    return cv;
  }
  const rgba = off && off.rgba ? off.rgba : kind ? decodeDXT(dds.mipmaps[0].data, width, height, kind) : dds.mipmaps[0].data;
  g.putImageData(new ImageData(new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, width * height * 4), width, height), 0, 0);
  return cv;
}

let decoders = null,
  decodeSeq = 0,
  nextDecoder = 0,
  decodersToCome = 0,
  decoderWatch = 0,
  decoderAnswered = false;
const decoding = new Map();
// How long the first worker may take to answer at all, and how long none may answer while pictures wait for them.
const DECODER_WAIT_MS = 4000,
  DECODER_STALL_MS = 15000,
  DECODER_GRACE_MS = 1000;
// Without the workers the page decodes the pictures itself, those already asked for too.
function decodersFailed() {
  clearTimeout(decoderWatch);
  for (const d of decoders || []) d.terminate();
  decoders = [];
  decodersToCome = 0;
  for (const done of decoding.values()) done(null);
  decoding.clear();
}
// A worker can stop without an error. Pictures it still had would never arrive, and a load waiting for them never ended.
function watchDecoders() {
  clearTimeout(decoderWatch);
  if (!decoding.size) return;
  decoderWatch = setTimeout(() => {
    // answers that came in while the page was busy are handled first
    decoderWatch = setTimeout(() => {
      console.warn(`textures: ${decoding.size} pictures not decoded after ${DECODER_STALL_MS} ms, decoding on the page`);
      decodersFailed();
    }, DECODER_GRACE_MS);
  }, DECODER_STALL_MS);
}
// Another worker gets pictures once it has answered: one that never starts gets none.
function addDecoder() {
  const worker = new Worker(new URL('./ddsworker.js', import.meta.url), { type: 'module' });
  worker.onmessage = () => {
    if (!decoders.length) return worker.terminate();
    listenTo(worker);
    decoders.push(worker);
  };
  worker.onerror = () => worker.terminate();
  worker.postMessage({ hello: true });
}
function listenTo(w) {
  w.onmessage = e => {
    if (!decoderAnswered) {
      decoderAnswered = true;
      try {
        for (; decodersToCome > 0; decodersToCome--) addDecoder();
      } catch {
        decodersToCome = 0;
      }
    }
    const done = decoding.get(e.data.id);
    decoding.delete(e.data.id);
    watchDecoders();
    if (done) done(e.data);
  };
  w.onerror = decodersFailed;
}
function startDecoder() {
  const worker = new Worker(new URL('./ddsworker.js', import.meta.url), { type: 'module' });
  listenTo(worker);
  decoders.push(worker);
}
function askDecoder(msg, copy) {
  if (decoders === null) {
    decoders = [];
    try {
      decodersToCome = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 2)) - 1;
      startDecoder();
      decoderWatch = setTimeout(() => {
        if (!decoderAnswered) decodersFailed();
      }, DECODER_WAIT_MS);
    } catch {
      decodersFailed();
    }
  }
  if (!decoders.length) return Promise.resolve(null);
  return new Promise(done => {
    const id = ++decodeSeq;
    decoding.set(id, done);
    if (decoderAnswered && decoding.size === 1) watchDecoders();
    decoders[nextDecoder++ % decoders.length].postMessage({ id, src: copy, ...msg }, [copy.buffer]);
  });
}
function decodeElsewhere(src, width, height, kind, rgba = false, mips = false) {
  return askDecoder({ width, height, kind, rgba, mips }, src.slice());
}
async function pngElsewhere(buf) {
  const r = await askDecoder({ png: true }, new Uint8Array(buf.slice(0)));
  return r && r.png ? r.png : null;
}
