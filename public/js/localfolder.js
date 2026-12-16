import { inApp } from './platform.js';
export { inApp };

const q = path => 'path=' + encodeURIComponent(path);
// older app builds list names without the child's path; nightly pages can run on them
const join = (dir, name) => dir.replace(/[\\/]+$/, '') + (dir.includes('/') && !dir.includes('\\') ? '/' : '\\') + name;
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

export function localFolder(
  path,
  name = path
    .replace(/[\\/]+$/, '')
    .split(/[\\/]/)
    .pop()
) {
  let kids = null;
  const list = () =>
    (kids ||= fetch('api/local/list?' + q(path))
      .then(async r => {
        if (!r.ok) throw new Error(`could not read the folder ${path} (${r.status})`);
        const m = new Map();
        for (const [n, dir, size, child = join(path, n)] of await r.json())
          m.set(n.toLowerCase(), dir ? localFolder(child, n) : file(child, n, size));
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

// fresh asks Steam again for workshop titles the app already knows (older app builds ignore it)
export async function localMods(fresh = false) {
  if (!inApp()) return null;
  try {
    return await asJson(await fetch('api/localmods' + (fresh ? '?fresh=1' : '')));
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
