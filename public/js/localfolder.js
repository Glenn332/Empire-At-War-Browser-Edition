import { inApp } from './platform.js';
export { inApp };

const q = path => 'path=' + encodeURIComponent(path);

// Paths on the app's disk. The app makes them; the page keeps them as they are and only compares
// them, by the rules of the system the app runs on: Windows ignores letter case and takes / for \,
// Linux, macOS and Android tell cases apart and keep \ as a letter of a name.
const windows = () => typeof navigator !== 'undefined' && /Windows/.test(navigator.userAgent);
const sep = () => (windows() ? '\\' : '/');
const trim = p => (windows() ? p.replace(/[\\/]+$/, '') : p.replace(/\/+$/, ''));
// equal for the same folder, and a folder's key starts every key inside it
export const pathKey = p => (windows() ? trim(p).replace(/\//g, '\\').toLowerCase() : trim(p)) + sep();
export const samePath = (a, b) => !!a && !!b && pathKey(a) === pathKey(b);
export const within = (p, dir) => !!p && !!dir && pathKey(p).startsWith(pathKey(dir)) && !samePath(p, dir);
export const baseName = p =>
  trim(p)
    .split(windows() ? /[\\/]/ : '/')
    .pop();
// an app from before it named the paths in a folder itself
const join = (dir, name) => trim(dir) + sep() + name;
const notFound = n => new DOMException(n + ' was not found', 'NotFoundError');

class LocalBlob {
  constructor(path, name, start, end) {
    this.path = path;
    this.name = name;
    this.start = start;
    this.end = end;
  }
  get size() {
    return this.end - this.start;
  }
  slice(a = 0, b = this.size) {
    const at = n => (n < 0 ? Math.max(this.size + n, 0) : Math.min(n, this.size));
    return new LocalBlob(this.path, this.name, this.start + at(a), this.start + Math.max(at(a), at(b)));
  }
  async arrayBuffer() {
    if (!this.size) return new ArrayBuffer(0);
    const r = await fetch('api/local/file?' + q(this.path), { headers: { Range: `bytes=${this.start}-${this.end - 1}` } });
    if (!r.ok) throw new Error(`could not read ${this.path} (${r.status})`);
    return r.arrayBuffer();
  }
  async text() {
    return new TextDecoder().decode(await this.arrayBuffer());
  }
}

function file(path, name, size) {
  return {
    kind: 'file',
    name,
    path,
    async getFile() {
      return new LocalBlob(path, name, 0, size);
    }
  };
}

export function localFolder(path, name = baseName(path)) {
  let kids = null;
  const list = () =>
    (kids ||= fetch('api/local/list?' + q(path))
      .then(async r => {
        if (!r.ok) throw new Error(`could not read the folder ${path} (${r.status})`);
        const m = new Map();
        for (const [n, dir, size, at = join(path, n)] of await r.json())
          m.set(n.toLowerCase(), dir ? localFolder(at, n) : file(at, n, size));
        return m;
      })
      .catch(e => {
        kids = null;
        throw e;
      }));
  const get = async (n, kind) => {
    const h = (await list()).get(n.toLowerCase());
    if (!h || h.kind !== kind) throw notFound(n);
    return h;
  };
  return {
    kind: 'directory',
    name,
    path,
    async *entries() {
      for (const h of (await list()).values()) yield [h.name, h];
    },
    getDirectoryHandle(n) {
      return get(n, 'directory');
    },
    getFileHandle(n) {
      return get(n, 'file');
    }
  };
}

const asJson = async r => (r.ok && /json/.test(r.headers.get('content-type') || '') ? r.json() : null);
// a change goes as a POST with the app's header: the app refuses it as a plain GET
const call = async (url, params = {}, change = false) => {
  const r = await fetch(url + '?' + new URLSearchParams(params), change ? { method: 'POST', headers: { 'X-SWR': '1' } } : undefined);
  if (r.status === 400) throw new Error(await r.text());
  return asJson(r);
};

export async function localMods() {
  if (!inApp()) return null;
  try {
    return await asJson(await fetch('api/localmods'));
  } catch {
    return null;
  }
}

export function appSetup(change, params) {
  return inApp() ? call('api/setup' + (change ? '/' + change : ''), params, !!change) : Promise.resolve(null);
}

export async function appPickFolder(title, from) {
  const r = await call('api/pick-folder', { title, ...(from ? { from } : {}) }, true);
  return r && r.path;
}
