import { openOverlay, openStep } from './mods.js';
import { languageId } from './language.js';
import { expansion } from './edition.js';
import { embeddedFile, findEmbedded, embeddedOwner } from './embedded.js';
import { isLua50Chunk, lua50ToSource } from './lua50.js';

const overlay = (globalThis.SWR_OVERLAY ? Promise.resolve(globalThis.SWR_OVERLAY) : openOverlay()).catch(e => {
  console.warn('mods', e);
  return null;
});
export const pageOverlay = () => overlay;
let overlayState = 'waiting';
overlay.then(o => (overlayState = o ? 'open' : 'none'));
const open = new Set();
export function pendingFiles() {
  return { folders: overlayState === 'waiting' && openStep ? 'waiting: ' + openStep : overlayState, queued: queued.length, inFlight: out, reading: [...open].slice(0, 5) };
}
const keyOf = path => String(path).replace(/[\\/]+/g, '\\').toUpperCase();

const cache = new Map();

// Files the page hands out itself, ahead of the mods and the game: a bonus mission's own plots and scripts. A worker
// reads them through the page (see spacemirror's answerFile).
const provided = new Map();
const uncache = k => {
  for (const c of [...cache.keys()]) if (keyOf(c.split('|')[0]) === k) cache.delete(c);
};
export function provideFile(path, text) {
  const k = keyOf(path);
  provided.set(k, new TextEncoder().encode(text).buffer);
  uncache(k);
}
export function clearProvided() {
  for (const k of provided.keys()) uncache(k);
  provided.clear();
}
export const providedFile = k => provided.get(k);
export const hasProvided = () => provided.size > 0;

const there = r => r.ok && r.status !== 204;

const base = () => globalThis.SWR_BASE || '';

// The battle worker receives its edition after imports, before its first asset request.
const pageEdition = typeof window !== 'undefined' ? expansion() : null;
const gameQuery = (prefix = '') => (pageEdition ?? expansion()) ? '' : prefix + 'game=eaw';
function url(path, language) {
  const q = [language === undefined ? '' : 'language=' + language, gameQuery()].filter(Boolean).join('&');
  return base() + 'asset/' + String(path).replace(/[\\/]+/g, '/').split('/').map(encodeURIComponent).join('/') + (q ? '?' + q : '');
}

let worker = null,
  nextId = 0;
const waiting = new Map();
const fetchHere = u => fetch(u).then(r => (there(r) ? r.arrayBuffer() : null));
const MAX_OUT = 48;
let out = 0;
const queued = [];
const next = () => {
  while (out < MAX_OUT && queued.length) {
    out++;
    const [u, ok, no] = queued.shift();
    fetchRetry(u)
      .then(ok, no)
      .finally(() => {
        out--;
        next();
      });
  }
};
const fetchRetry = (u, tries = 0) =>
  fetchNow(u).catch(e => (tries < 2 ? new Promise(r => setTimeout(r, 300 * (tries + 1))).then(() => fetchRetry(u, tries + 1)) : Promise.reject(e)));
function fetchOff(u) {
  return new Promise((ok, no) => {
    queued.push([u, ok, no]);
    next();
  });
}
function fetchNow(u) {
  if (worker === null) {
    try {
      // only the page fetches through a worker: a thread such as the battle's is off the page already, and a worker
      // inside a worker does not start in the desktop app's WebView2. The dedicated server reads its files directly.
      worker =
        typeof Worker !== 'undefined' && typeof document !== 'undefined' && !globalThis.headlessHost
          ? new Worker(new URL('./fetchworker.js', import.meta.url), { type: 'module' })
          : false;
      if (worker) {
        worker.onmessage = e => {
          const w = waiting.get(e.data.id);
          if (!w) return;
          waiting.delete(e.data.id);
          if (e.data.error) w.reject(new Error(e.data.error));
          else w.resolve(e.data.buf);
        };
        worker.onerror = () => {
          console.warn('fetchworker.js did not start; fetching on the page');
          worker = false;
          for (const w of waiting.values()) fetchHere(w.u).then(w.resolve, w.reject);
          waiting.clear();
        };
      }
    } catch {
      worker = false;
    }
  }
  if (!worker) return fetchHere(u);
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject, u });
    worker.postMessage({ id, url: new URL(u, location.href).href });
  });
}

export function fetchBinary(path, { language, keep = true } = {}) {
  if (language !== undefined) language = languageId(language) ?? 0;
  const key = path.toUpperCase() + (language === undefined ? '' : '|language=' + language);
  let p = cache.get(key);
  if (!p) {
    const own = () => fetchOff(url(path, language));
    const mine = provided.get(keyOf(path));
    p = mine
      ? Promise.resolve(mine)
      : overlay
          .then(o => (o ? o.read(keyOf(path), language) : undefined))
          .then(b => (b !== undefined ? b : own()))
          .then(b => b || embeddedFile(path));
    cache.set(key, p);
    open.add(path);
    p.finally(() => open.delete(path)).catch(() => {});
    p.then(
      b => {
        if (!keep && cache.get(key) === p) cache.delete(key);
      },
      () => {
        if (cache.get(key) === p) cache.delete(key);
      }
    );
  }
  return p;
}

export async function fetchHead(path, bytes) {
  const o = await overlay;
  const mine = o ? await o.read(keyOf(path), undefined, bytes) : undefined;
  if (mine !== undefined) return mine ? mine.slice(0, bytes) : null;
  const r = await fetch(url(path), { headers: { Range: 'bytes=0-' + (bytes - 1) } }).catch(() => null);
  if (!r || !there(r)) return null;
  const b = await r.arrayBuffer();
  return b.byteLength > bytes ? b.slice(0, bytes) : b;
}

const totalOf = response => {
  const match = /\/(\d+)\s*$/.exec(response.headers.get('Content-Range') || '');
  return match ? +match[1] : null;
};

export async function fetchPart(path, from, length) {
  const local = await overlay;
  if (local) {
    const mine = local.readPart
      ? await local.readPart(keyOf(path), from, length)
      : await local.read(keyOf(path), undefined, from + length).then(bytes => (bytes ? bytes.slice(from) : bytes));
    if (mine !== undefined) return mine && { bytes: mine, total: null };
  }
  const response = await fetch(url(path), { headers: { Range: `bytes=${from}-${from + length - 1}` } }).catch(() => null);
  if (response && response.status === 416) return { bytes: new ArrayBuffer(0), total: totalOf(response) };
  if (!response || !there(response)) return null;
  const bytes = await response.arrayBuffer();
  if (response.status === 206) return { bytes, total: totalOf(response) };
  return { bytes: bytes.slice(from, from + length), total: bytes.byteLength };
}

// XML is parsed once into a tree, so its bytes are not kept after the read (a large mod has hundreds of megabytes).
// The game's own text is in the Windows character set. The files of game modes and mod scripts, which came later, may
// also be saved as UTF-8, as text editors do today.
function decodeText(buf, path) {
  if (/[\\/](modes|labels|scripts[\\/]mods|modscripts)[\\/]/i.test(path))
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(buf);
    } catch {
      // not UTF-8
    }
  return new TextDecoder('windows-1252').decode(buf);
}

export async function fetchText(path) {
  const buf = await fetchBinary(path, { keep: !/\.xml$/i.test(path) });
  if (!buf) return null;
  if (/\.lua$/i.test(path) && isLua50Chunk(buf)) return lua50ToSource(buf);
  return decodeText(buf, path);
}

export const assetUrl = url;
// A whole media file in memory, as an object URL (null when there is no such file). Streaming a track instead would
// compete with the asset loads of a battle or galaxy for the service worker, and a stalled read mid-song cut it off.
// The caller revokes the URL when the track is done.
const MEDIA_TYPES = { MP3: 'audio/mpeg', WAV: 'audio/wav', OGG: 'audio/ogg' };
export async function mediaUrl(path) {
  const o = await overlay,
    type = MEDIA_TYPES[String(path).split('.').pop().toUpperCase()] || '';
  let b = o ? await o.read(keyOf(path)) : undefined;
  if (b === undefined) {
    const r = await fetch(url(path)).catch(() => null);
    b = r && there(r) ? await r.arrayBuffer().catch(() => null) : null;
  }
  return b && b.byteLength ? URL.createObjectURL(new Blob([b], { type })) : null;
}
export const loadedMods = () => overlay.then(o => (o ? o.names : []));
export function fetchGameFile(path) {
  return overlay.then(o => (o ? o.readGame(keyOf(path)) : undefined)).then(b => (b !== undefined ? b : fetchOff(url(path))));
}
// The original game's copy of a file, without any mod's (undefined or null when the game has none).
export function fetchBaseFile(path) {
  return overlay
    .then(o => (o ? o.readGame(keyOf(path)) : undefined))
    .then(b => (b !== undefined ? b : fetchOff(url(path).replace(/(\?|$)/, m => (m ? '?base&' : '?base')))));
}
export async function modInfo(path) {
  const o = await overlay,
    mine = o ? await o.infoFor(keyOf(path)) : undefined;
  if (mine !== undefined) return mine;
  const r = await fetch(base() + 'api/modinfo?key=' + encodeURIComponent(keyOf(path)) + gameQuery('&')).catch(() => null);
  return r && there(r) ? r.json().catch(() => null) : null;
}
export const modRank = path => overlay.then(o => (o ? o.rank(keyOf(path)) : -1));
export const fromInstall = () => overlay.then(o => !!(o && o.whole));

// The files the game and the player's mods hold; findFiles adds the ones that come with this edition.
async function findOwnFiles(regex) {
  const o = await overlay;
  if (o && o.whole) return o.find(regex, []);
  const list = await fetch(base() + 'api/find?q=' + encodeURIComponent(regex) + gameQuery('&')).then(r => r.json());
  return o ? o.find(regex, list) : list;
}

export async function findFiles(regex) {
  const own = await findOwnFiles(regex),
    embedded = await findEmbedded(regex);
  return embedded.length ? [...new Set([...own, ...embedded])] : own;
}

// The embedded mod a file comes from, or null when the game or one of the player's mods has it.
export async function shippedWith(path) {
  const mod = await embeddedOwner(path);
  if (!mod) return null;
  const literal = keyOf(path).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return (await findOwnFiles('^' + literal + '$').catch(() => [])).length ? null : mod;
}

// AI goals and Lua plans run in discovery order. Only search the mounted Data tree:
// a nested copy of a Scripts or XML folder must not change the simulation on one peer.
export async function simulationFiles(pattern) {
  const paths = await findFiles('^DATA\\\\' + pattern).catch(() => []);
  return paths.sort();
}

export class ChunkReader {
  constructor(buffer, start = 0, end = buffer.byteLength) {
    this.buf = buffer;
    this.dv = new DataView(buffer);
    this.pos = start;
    this.end = end;
  }
  *chunks(start = this.pos, end = this.end) {
    let p = start;
    while (p + 8 <= end) {
      const type = this.dv.getUint32(p, true);
      const raw = this.dv.getUint32(p + 4, true);
      const size = raw & 0x7fffffff;
      if (p + 8 + size > end) return;
      yield { type, container: raw >>> 31 === 1, start: p + 8, end: p + 8 + size };
      p += 8 + size;
    }
  }
  *minis(c) {
    let p = c.start;
    while (p + 2 <= c.end) {
      const type = this.dv.getUint8(p),
        size = this.dv.getUint8(p + 1);
      yield { type, start: p + 2, size };
      p += 2 + size;
    }
  }
  str(start, end) {
    const bytes = new Uint8Array(this.buf, start, end - start);
    let n = bytes.indexOf(0);
    if (n < 0) n = bytes.length;
    let s = '';
    for (let i = 0; i < n; i++) s += String.fromCharCode(bytes[i]);
    return s;
  }
  f32(p) {
    return this.dv.getFloat32(p, true);
  }
  u32(p) {
    return this.dv.getUint32(p, true);
  }
  i32(p) {
    return this.dv.getInt32(p, true);
  }
  vec(p, n) {
    const o = [];
    for (let i = 0; i < n; i++) o.push(this.dv.getFloat32(p + i * 4, true));
    return o;
  }
}

export async function answerWorkerFile(worker, request) {
  let result;
  try {
    const overlay = await pageOverlay();
    // files the page provides itself (a bonus mission's) go first; without a mod folder the thread reads the rest itself
    const mine = request.op === 'read' || request.op === 'readGame' ? providedFile(request.args[0]) : undefined;
    if (request.op === 'meta') result = overlay ? { names: overlay.names, whole: !!overlay.whole } : hasProvided() ? { names: [], whole: false } : null;
    else if (mine) result = mine;
    else if (overlay) result = await overlay[request.op](...request.args);
    else if (request.op === 'rank') result = -1;
    else if (request.op === 'find') result = request.args[1] || [];
  } catch (error) {
    console.warn('worker file', request.op, request.args && request.args[0], error);
  }
  if (result instanceof ArrayBuffer) result = result.slice(0);
  else if (ArrayBuffer.isView(result)) result = result.slice().buffer;
  worker.postMessage({ k: 'vfsr', id: request.id, result }, result instanceof ArrayBuffer ? [result] : []);
}
