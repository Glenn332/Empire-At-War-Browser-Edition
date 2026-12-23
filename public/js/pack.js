import { TarIndex, storedPaths, importCheckpoint } from './archive.js';
import { inApp } from './platform.js';
import { reloadPage } from './leaveguard.js';

// A page in a mod folder starts out under the host's worker, which does not serve this folder's game files.
const ownWorker = () => navigator.serviceWorker.controller?.scriptURL === new URL('sw.js', location.href).href;

export async function startServiceWorker({ mayReload = () => true } = {}) {
  if (!('serviceWorker' in navigator)) return false;
  if (inApp()) {
    try {
      for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
    } catch {}
    return false;
  }
  const within = (p, ms) => Promise.race([p, new Promise(res => setTimeout(res, ms))]);
  try {
    await within(navigator.serviceWorker.register('sw.js'), 4000);
    await within(navigator.serviceWorker.ready, 4000);
    if (!ownWorker()) {
      await within(new Promise(res => navigator.serviceWorker.addEventListener('controllerchange', res, { once: true })), 3000);
    }
    if (navigator.serviceWorker.controller && !globalThis.crossOriginIsolated && window.top === window && mayReload()) {
      let again = false;
      try {
        again = !sessionStorage.getItem('swr-coi-reload');
        if (again) sessionStorage.setItem('swr-coi-reload', '1');
      } catch {}
      if (again) {
        reloadPage();
        await new Promise(() => {});
      }
    }
    return !!navigator.serviceWorker.controller;
  } catch (e) {
    console.warn('service worker unavailable:', e.message);
    return false;
  }
}

export async function packInfo() {
  try {
    const root = await navigator.storage.getDirectory();
    const idx = JSON.parse(await (await (await root.getFileHandle('index.json')).getFile()).text());
    const tar = await (await root.getFileHandle(archiveName(idx))).getFile();
    if (idx.tarSize !== tar.size) return null;
    return { files: Object.keys(idx.files).length, tarSize: tar.size, imported: idx.imported, eaw: !!idx.eaw };
  } catch {
    return null;
  }
}

function archiveName(index) {
  const name = index.archive ?? 'game.tar';
  if (!/^game(?:-[0-9a-f-]{36})?\.tar$/.test(name)) throw new Error('Invalid stored archive name.');
  return name;
}

async function currentArchive(root) {
  try {
    const file = await (await root.getFileHandle('index.json')).getFile();
    return archiveName(JSON.parse(await file.text()));
  } catch (error) {
    if (error.name === 'NotFoundError' || error instanceof SyntaxError) return null;
    throw error;
  }
}

export function removePack() {
  return withPackLock(async () => {
    const root = await navigator.storage.getDirectory();
    const name = await currentArchive(root);
    await root.removeEntry('index.json').catch(error => {
      if (error.name !== 'NotFoundError') throw error;
    });
    if (name) await root.removeEntry(name).catch(() => {});
    await tellWorker();
  });
}

function tellWorker() {
  const sw = navigator.serviceWorker && navigator.serviceWorker.controller;
  if (!sw) return Promise.resolve();
  return new Promise(res => {
    const done = () => {
      navigator.serviceWorker.removeEventListener('message', done);
      res();
    };
    navigator.serviceWorker.addEventListener('message', done);
    sw.postMessage('reload-pack');
    setTimeout(done, 2000);
  });
}

export function fileStream(file, piece = 8 << 20) {
  let at = 0;
  return new ReadableStream(
    {
      async pull(ctl) {
        if (at >= file.size) {
          ctl.close();
          return;
        }
        const end = Math.min(file.size, at + piece);
        ctl.enqueue(new Uint8Array(await file.slice(at, end).arrayBuffer()));
        at = end;
      }
    },
    { highWaterMark: 0 }
  );
}

async function openSink(dir, name, handle) {
  let w = null;
  try {
    w = new Worker(new URL('./opfswriter.js', import.meta.url), { type: 'module' });
    const waiting = new Map(),
      ahead = [];
    let next = 0,
      failed = null,
      at = 0;
    const stop = e => {
      failed ||= e;
      for (const p of waiting.values()) p.rej(failed);
      waiting.clear();
    };
    w.onmessage = ({ data }) => {
      const p = waiting.get(data.id);
      waiting.delete(data.id);
      if (!data.error) {
        if (p) p.res();
        return;
      }
      stop(
        Object.assign(
          new Error(data.error.replace(/^QuotaExceededError: /, '')),
          /^QuotaExceededError/.test(data.error) ? { name: 'QuotaExceededError' } : {}
        )
      );
    };
    w.onerror = e => {
      e.preventDefault();
      stop(new Error(e.message || 'The writer stopped'));
    };
    const ask = (msg, transfer = []) =>
      new Promise((res, rej) => {
        if (failed) {
          rej(failed);
          return;
        }
        const id = ++next;
        waiting.set(id, { res, rej });
        w.postMessage({ ...msg, id }, transfer);
      });
    await ask({ open: await (await navigator.storage.getDirectory()).resolve(dir), name });
    return {
      async write(bytes) {
        const buf = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer;
        const from = at;
        at += buf.byteLength;
        const p = ask({ at: from, chunk: buf }, [buf]);
        p.catch(() => {});
        ahead.push(p);
        if (ahead.length > 8) await ahead.shift();
      },
      async close() {
        try {
          await Promise.all(ahead);
          await ask({ close: true });
        } finally {
          w.terminate();
        }
      },
      async abort() {
        await ask({ close: true }).catch(() => {});
        w.terminate();
      }
    };
  } catch (e) {
    if (w) w.terminate();
    if (typeof Worker !== 'undefined') console.warn('OPFS writer worker unavailable, writing from the page:', e.message);
  }
  if (!handle.createWritable) throw new Error('This browser cannot write to the Origin Private File System');
  const out = await handle.createWritable();
  return { write: bytes => out.write(bytes), close: () => out.close(), abort: () => out.abort() };
}

export async function storeTar(source, total, dir, name, onProgress = () => {}, what = 'the folder', signal) {
  if (!dir) throw new Error('This browser has no Origin Private File System');
  signal?.throwIfAborted();
  if (navigator.storage.persist) await navigator.storage.persist().catch(() => {});
  const sourceReader = source.getReader();
  let reader = sourceReader;
  const cancel = () => reader.cancel(signal?.reason).catch(() => {});
  signal?.addEventListener('abort', cancel, { once: true });
  let output, handle;
  try {
    signal?.throwIfAborted();
    const prefix = [];
    let read = 0;
    while (read < 2) {
      const { done, value } = await sourceReader.read();
      signal?.throwIfAborted();
      if (done) throw new Error('The archive is empty or incomplete.');
      if (value.length) prefix.push(value);
      read += value.length;
    }
    const first = prefix[0][0];
    const second = prefix[0][1] ?? prefix[1][0];
    if (first === 80 && second === 75) throw new Error('This is a .zip file. Make a .tar of ' + what + ' instead.');
    const compressed = first === 31 && second === 139;
    if (compressed && typeof DecompressionStream === 'undefined') throw new Error('This browser cannot decompress gzip streams.');
    let pending;
    const stream = new ReadableStream({
      async pull(controller) {
        if (!pending?.length) pending = prefix.shift();
        if (!pending) {
          const { done, value } = await sourceReader.read();
          if (done) return controller.close();
          read += value.length;
          pending = value;
        }
        // Feed gzip in small pieces so backpressure also applies to highly compressed data.
        if (compressed && pending.length > 32768) {
          controller.enqueue(pending.subarray(0, 32768));
          pending = pending.subarray(32768);
        } else {
          controller.enqueue(pending);
          pending = null;
        }
      },
      cancel: reason => sourceReader.cancel(reason)
    });
    reader = (compressed ? stream.pipeThrough(new DecompressionStream('gzip')) : stream).getReader();
    // An estimate may be stale. Warn on low space and let the actual write decide.
    const estimate = await navigator.storage.estimate?.().catch(() => null);
    const available = estimate?.quota ? Math.max(0, estimate.quota - (estimate.usage || 0)) : Infinity;
    signal?.throwIfAborted();
    handle = await dir.getFileHandle(name, { create: true });
    output = await openSink(dir, name, handle);
    const index = new TarIndex();
    const checkpoint = importCheckpoint(signal);
    let lastReport = 0;
    for (;;) {
      const { done, value } = await reader.read();
      signal?.throwIfAborted();
      if (done) break;
      for (let offset = 0; offset < value.length; offset += 1024 * 1024) {
        index.append(value.subarray(offset, offset + 1024 * 1024));
        const pause = checkpoint();
        if (pause) await pause;
      }
      await output.write(value);
      const now = performance.now();
      if (now - lastReport > 100) {
        lastReport = now;
        onProgress(total ? read / total : 0, index.paths.size, index.last, (compressed ? index.position : total) > available);
      }
    }
    const paths = index.finish();
    signal?.throwIfAborted();
    await output.close();
    output = null;
    const stored = await handle.getFile();
    signal?.throwIfAborted();
    if (stored.size !== index.position) throw new Error('The archive was not completely written. Check available storage.');
    return { handle, paths, count: paths.size, pos: index.position };
  } catch (error) {
    await cancel();
    if (output) await output.abort().catch(() => {});
    if (handle) await dir.removeEntry(name).catch(() => {});
    signal?.throwIfAborted();
    throw error;
  } finally {
    signal?.removeEventListener('abort', cancel);
  }
}

function withPackLock(action, signal) {
  return navigator.locks ? navigator.locks.request('swr-game-archive', { signal }, action) : action();
}

async function writeIndex(root, data, signal) {
  const handle = await root.getFileHandle('index.json', { create: true });
  const writer = await handle.createWritable();
  try {
    await writer.write(JSON.stringify(data));
    signal?.throwIfAborted();
    await writer.close();
  } catch (error) {
    await writer.abort().catch(() => {});
    throw error;
  }
}

export function importPack(source, total, onProgress = () => {}, onStage = () => {}, signal) {
  return withPackLock(async () => {
    const root = await navigator.storage.getDirectory();
    const previous = await currentArchive(root);
    // A closed tab can leave a staged copy behind. Only sweep under the cross-tab lock.
    if (navigator.locks && root.keys) {
      for await (const entry of root.keys()) {
        if (entry !== previous && /^game-[0-9a-f-]{36}\.tar$/.test(entry)) await root.removeEntry(entry).catch(() => {});
      }
    }
    const name = 'game-' + crypto.randomUUID() + '.tar';
    const { handle, paths, pos } = await storeTar(source, total, root, name, onProgress, 'the game folder', signal);
    let count;
    try {
      const base = await gameBase(paths, signal);
      if (base === null) throw new Error('This archive does not hold a game folder with GameData and corruption or EAWX.');
      onStage("Reading the game's archives");
      const { files, eaw } = await indexInstall(await handle.getFile(), paths, base, onStage, { signal });
      count = Object.keys(files).length;
      signal?.throwIfAborted();
      // Closing this single writable commits the new archive name and both indexes together.
      await writeIndex(root, { archive: name, tarSize: pos, imported: new Date().toISOString(), kind: 'install', files, eaw }, signal);
    } catch (error) {
      await root.removeEntry(name).catch(() => {});
      throw error;
    }
    await tellWorker().catch(() => {});
    if (previous) await root.removeEntry(previous).catch(() => {});
    onProgress(1, count);
    return { files: count, tarSize: pos };
  }, signal);
}

export async function tarTree(tar, paths, base, signal) {
  const checkpoint = importCheckpoint(signal);
  const dir = name => ({
    kind: 'directory',
    name,
    kids: new Map(),
    async *entries() {
      yield* this.kids;
    }
  });
  const top = dir('');
  for (const [low, [off, size, path]] of paths) {
    const pause = checkpoint();
    if (pause) await pause;
    if (!low.startsWith(base)) continue;
    const parts = path.slice(base.length).split('/').filter(Boolean),
      name = parts.pop();
    let d = top;
    for (const part of parts) {
      let k = d.kids.get(part);
      if (!k || k.kind !== 'directory') d.kids.set(part, (k = dir(part)));
      d = k;
    }
    d.kids.set(name, { kind: 'file', name, getFile: async () => tar.slice(off, off + size) });
  }
  return top;
}

async function indexInstall(tar, paths, base, progress, { expansion = true, signal } = {}) {
  const top = await tarTree(tar, paths, base, signal);
  const { scanGame } = await import('./mods.js');
  const at = rel => paths.get((base + rel).toLowerCase());
  return {
    files: expansion ? await indexOf(await scanGame(top, progress, 0, { signal }), at, signal) : null,
    eaw: await indexOf(await scanGame(top, progress, 0, { expansion: false, signal }), at, signal)
  };
}

export function ensureOriginal(onStage = () => {}) {
  return withPackLock(() => indexOriginal(onStage));
}

async function indexOriginal(onStage) {
  const root = await navigator.storage.getDirectory();
  const data = JSON.parse(await (await (await root.getFileHandle('index.json')).getFile()).text());
  if (data.eaw) return true;
  if (data.kind !== 'install') return false;
  onStage('Reading the archive for the original game');
  const tar = await (await root.getFileHandle(archiveName(data))).getFile();
  const paths = await storedPaths(tar);
  const base = await gameBase(paths);
  if (base === null) return false;
  onStage("Reading the original game's archives");
  data.eaw = (await indexInstall(tar, paths, base, onStage, { expansion: false })).eaw;
  await writeIndex(root, data);
  await tellWorker();
  return true;
}

async function gameBase(paths, signal) {
  const checkpoint = importCheckpoint(signal);
  let base = null;
  for (const path of paths.keys()) {
    const pause = checkpoint();
    if (pause) await pause;
    const m = /^(.*?)(?:gamedata|corruption|eawx)\/data\/megafiles\.xml$/.exec(path);
    if (m && (base === null || m[1].length < base.length)) base = m[1];
  }
  return base;
}

async function indexOf(found, at, signal) {
  const checkpoint = importCheckpoint(signal);
  const index = {};
  for (const [key, e] of Object.entries(found.files)) {
    const pause = checkpoint();
    if (pause) await pause;
    if (typeof e === 'string') {
      const f = at(e);
      if (f) index[key] = [f[0], f[1]];
      continue;
    }
    const meg = at(found.megs[e[0]]);
    if (meg) index[key] = [meg[0] + e[1], e[2]];
  }
  return index;
}

export async function assetsAvailable() {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return (await fetch('asset/Data/XML/GameObjectFiles.xml', { method: 'GET' })).status === 200;
    } catch {
      await new Promise(res => setTimeout(res, 400));
    }
  }
  return false;
}
