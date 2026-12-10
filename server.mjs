import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openGame } from './tools/megfs.mjs';
import { NativeFonts } from './tools/native-fonts.mjs';
import zlib from 'node:zlib';
import crypto from 'node:crypto';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const GAME = process.env.SWR_GAME || path.resolve(HERE, '..', 'Star Wars Empire at War');
const portArg = process.argv.indexOf('--port');
const PORT = Number((portArg > 0 && process.argv[portArg + 1]) || process.env.PORT || 8377);
const PUBLIC = path.join(HERE, 'public');
const MODS = process.argv
  .flatMap((a, i) => (a === '--mod' && process.argv[i + 1] ? [process.argv[i + 1]] : []))
  .concat((process.env.SWR_MOD || '').split(';').filter(Boolean));

function readModInfo(root) {
  try {
    const file = fs.readdirSync(root).find(name => name.toLowerCase() === 'modinfo.json');
    return file ? JSON.parse(fs.readFileSync(path.join(root, file), 'utf8').replace(/^﻿/, '')) : null;
  } catch {
    return null;
  }
}

function mountedMod(root) {
  const folder = path.basename(path.resolve(root));
  const info = readModInfo(root);
  return {
    name: info?.name || info?.steamdata?.title || folder,
    folder,
    workshop: /^\d+$/.test(folder) ? folder : undefined,
    version: info?.version ? String(info.version) : undefined
  };
}

let game = null;
const STATIC = !!process.env.SWR_STATIC || process.argv.includes('--static');
if (fs.existsSync(GAME) && !STATIC) {
  const t0 = Date.now();
  game = openGame(GAME, MODS);
  console.log(
    `indexed ${game.index.size} game files in ${Date.now() - t0} ms from ${GAME}${MODS.length ? ' with ' + MODS.join(', ') : ''}`
  );
} else {
  console.log('no game install mounted: serving static files only (assets come from the imported archive)');
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.xml': 'text/xml; charset=windows-1252',
  '.txt': 'text/plain; charset=windows-1252',
  '.lua': 'text/plain; charset=windows-1252',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.gz': 'application/gzip',
  '.wasm': 'application/wasm',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json'
};
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\]|[a-z0-9-]+\.localhost)(:\d+)?$/i;
const mime = p => MIME[path.extname(p).toLowerCase()] || 'application/octet-stream';

function send(res, code, body, type = 'text/plain; charset=utf-8', extra = {}) {
  res.writeHead(code, { 'Content-Type': type, 'Content-Length': Buffer.byteLength(body), ...extra });
  res.end(body);
}

// A game file has the same address whatever game folder and mods are mounted, and browsers keep it for a day. So each
// browser holds a cookie naming what was mounted when it last opened a page here, and one that names anything else (or
// has none) is told to clear its cache before the page loads. Cookies are shared between ports, so each port has its own.
const MOUNTED_ID = crypto.createHash('sha1').update(JSON.stringify([GAME, ...MODS].map(dir => path.resolve(dir)))).digest('hex').slice(0, 16);
const MOUNTED_COOKIE = `swr-mounted-${PORT}=${MOUNTED_ID}`;
function clearOtherFiles(req) {
  if ((req.headers.cookie || '').split(/;\s*/).includes(MOUNTED_COOKIE)) return {};
  return { 'Clear-Site-Data': '"cache"', 'Set-Cookie': `${MOUNTED_COOKIE}; Path=/; Max-Age=31536000; SameSite=Lax` };
}

function serveStatic(req, res, rel) {
  const file = path.normalize(path.join(PUBLIC, rel));
  if (file !== PUBLIC && !file.startsWith(PUBLIC + path.sep)) return send(res, 403, 'forbidden');
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, 'not found: ' + rel);
    res.writeHead(200, {
      'Content-Type': mime(file),
      'Content-Length': st.size,
      'Cache-Control': 'no-cache',
      ...(/\.html$/i.test(file) ? { 'Document-Policy': 'js-profiling', ...(STATIC ? {} : clearOtherFiles(req)) } : {}),
      ...(/consolelog\.js$/i.test(file) ? { SourceMap: 'consolelog.js.map' } : {})
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

const games = { foc: game && { game, fonts: new NativeFonts(game) }, eaw: null, baseFoc: null, baseEaw: null };
// ?base: the install's own file, without the mounted mods (to tell a mod's changed file from a copy of the original)
function baseGameFor(url) {
  const eaw = url.searchParams.get('game') === 'eaw',
    slot = eaw ? 'baseEaw' : 'baseFoc';
  if (!games[slot]) {
    const g = openGame(GAME, [], eaw ? { expansion: false } : undefined);
    games[slot] = { game: g, fonts: null };
  }
  return games[slot];
}
function gameFor(url) {
  if (game && MODS.length && url.searchParams.has('base')) return baseGameFor(url);
  if (!game || url.searchParams.get('game') !== 'eaw') return games.foc;
  if (!games.eaw) {
    const g = openGame(GAME, MODS, { expansion: false });
    games.eaw = { game: g, fonts: new NativeFonts(g) };
    console.log(`indexed ${g.index.size} files of the original game`);
  }
  return games.eaw;
}
const handle = async (req, res) => {
    // only answer pages on this machine: a site that rebinds its name to 127.0.0.1 can't read the game files or tie up the server
    if (!LOCAL_HOST.test(req.headers.host || '')) return send(res, 403, 'forbidden host');
    if (!STATIC) {
      res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
      res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    }
    const url = new URL(req.url, 'http://x');
    if (url.searchParams.has('jsprofile')) res.setHeader('Document-Policy', 'js-profiling');
    let p;
    try {
      p = decodeURIComponent(url.pathname);
    } catch {
      return send(res, 400, 'bad path');
    }
    // a NUL byte makes fs throw synchronously, which would take the whole server down
    if (p.includes('\0')) return send(res, 400, 'bad path');

    if (p.startsWith('/asset/')) {
      const which = gameFor(url),
        nativeFonts = which && which.fonts;
      const assets = which && (url.searchParams.has('language') ? which.game.forLanguage(url.searchParams.get('language')) : which.game);
      let key = assets && assets.resolve(p.slice(7));
      // rasterising runs a GDI worker: only for the game's own pages, not a request another site makes
      if (!key && nativeFonts && /^Data\/Fonts\/Raster\//i.test(p.slice(7)) && req.headers['sec-fetch-site'] !== 'cross-site') {
        try {
          const bytes = await nativeFonts.asset(p.slice(7));
          if (bytes)
            return send(res, 200, zlib.gzipSync(bytes), MIME['.json'], { 'Content-Encoding': 'gzip', 'Cache-Control': 'max-age=86400' });
        } catch (error) {
          console.warn('font raster:', error.message);
        }
      }
      if (!key) return send(res, 204, '');
      const size = assets.index.get(key).size,
        range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
      if (range && (range[1] || range[2])) {
        const a = range[1] ? +range[1] : Math.max(0, size - +range[2]),
          b = range[1] && range[2] ? Math.min(+range[2], size - 1) : size - 1;
        if (a > b || a >= size) return send(res, 416, '', 'text/plain', { 'Content-Range': `bytes */${size}` });
        return send(res, 206, assets.readPart(key, a, b - a + 1), mime(key), {
          'Content-Range': `bytes ${a}-${b}/${size}`,
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'max-age=86400'
        });
      }
      return send(res, 200, assets.read(key), mime(key), { 'Accept-Ranges': 'bytes', 'Cache-Control': 'max-age=86400' });
    }
    // the search API runs a caller's regex: only the game's own pages may use it, not another site's
    if (p.startsWith('/api/') && req.headers['sec-fetch-site'] === 'cross-site') return send(res, 403, 'forbidden');
    if (p === '/api/find') {
      if (!game) return send(res, 404, 'no game mounted');
      let rx;
      try {
        const q = url.searchParams.get('q') || '.';
        if (q.length > 512) return send(res, 400, 'bad regex');
        rx = new RegExp(q, 'i');
      } catch {
        return send(res, 400, 'bad regex');
      }
      const out = [];
      for (const k of gameFor(url).game.index.keys()) if (rx.test(k)) out.push(k);
      return send(res, 200, JSON.stringify(out.sort()), MIME['.json']);
    }
    if (p === '/api/mounted') {
      return send(res, 200, JSON.stringify(MODS.map(mountedMod)), MIME['.json']);
    }
    if (p === '/api/modinfo') {
      const e = game && gameFor(url).game.index.get((url.searchParams.get('key') || '').replace(/\//g, '\\').toUpperCase());
      const at = e && e.file && path.resolve(e.file).toLowerCase(),
        root =
          at &&
          MODS.map(r => path.resolve(r))
            .filter(r => at.startsWith(r.toLowerCase() + path.sep))
            .pop();
      return send(res, 200, JSON.stringify(root ? readModInfo(root) : null), MIME['.json']);
    }
    serveStatic(req, res, p === '/' ? 'index.html' : p.slice(1));
};
// one bad request answers 500 instead of ending the server for the whole session
http
  .createServer((req, res) =>
    handle(req, res).catch(error => {
      console.warn('request failed:', req.url, error?.message || error);
      if (!res.headersSent) send(res, 500, 'error');
      else res.destroy();
    })
  )
  .listen(PORT, '127.0.0.1', () => console.log(`http://localhost:${PORT}/`));
