// Answers the game's file requests straight from the player's install and its mods, as the dev server does for a page.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openGame } from '../tools/megfs.mjs';
import { PAGE } from './standins.mjs';

const found = (body, headers = {}, status = 200) => new Response(body, { status, headers });
const missing = () => new Response(null, { status: 404 });

function readRange(archive, key, range) {
  const { size } = archive.index.get(key),
    start = range[1] ? +range[1] : Math.max(0, size - +range[2]),
    end = range[1] && range[2] ? Math.min(+range[2], size - 1) : size - 1;
  if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  return found(archive.readPart(key, start, end - start + 1), { 'Content-Range': `bytes ${start}-${end}/${size}` }, 206);
}

export function installGameFiles({ gameFolder, mods = [] }) {
  const archives = new Map();
  const archiveFor = (query, path) => {
    const original = query.get('game') === 'eaw',
      withoutMods = query.has('base'),
      name = `${original}|${withoutMods}`;
    if (!archives.has(name)) archives.set(name, openGame(gameFolder, withoutMods ? [] : mods, original ? { expansion: false } : undefined));
    const archive = archives.get(name);
    return path.startsWith('asset/') && query.has('language') ? archive.forLanguage(query.get('language')) : archive;
  };
  const networkFetch = globalThis.fetch;

  globalThis.fetch = async (input, options) => {
    const asked = String(input?.url ?? input),
      address = asked.startsWith(PAGE) ? asked.slice(PAGE.length) : asked;
    if (/^(https?|data|blob):/.test(address)) return networkFetch(input, options);
    if (address.startsWith('file:')) {
      try {
        return found(readFileSync(fileURLToPath(address.split('?')[0])));
      } catch {
        return missing();
      }
    }
    const [path, search = ''] = address.split('?'),
      query = new URLSearchParams(search),
      archive = archiveFor(query, path);
    if (path === 'api/find') {
      const pattern = new RegExp(query.get('q') || '.', 'i');
      return found(JSON.stringify([...archive.index.keys()].filter(name => pattern.test(name)).sort()));
    }
    if (!path.startsWith('asset/')) return missing();
    const key = archive.resolve(decodeURIComponent(path.slice('asset/'.length)));
    if (!key) return missing();
    const range = /^bytes=(\d*)-(\d*)$/.exec(new Headers(options?.headers).get('range') || '');
    return range ? readRange(archive, key, range) : found(archive.read(key));
  };
}
