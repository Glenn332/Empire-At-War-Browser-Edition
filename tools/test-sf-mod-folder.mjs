// The build runs from a mod folder of another Browser Edition (/mods/starfighter/): nothing it loads names the site's root,
// the way back leads to the host, and what the two pages both store in the browser is left whole for the host.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const pub = fileURLToPath(new URL('../public/', import.meta.url));

// nothing starts at the root of the site
const ABSOLUTE = [
  /\b(?:src|href|action)\s*=\s*["']\/(?!\/)/,
  /\burl\(\s*["']?\/(?!\/)/,
  /\b(?:from|import)\s*\(?\s*["'`]\/(?!\/)/,
  /\b(?:fetch|fetchHere|Worker|URL|register|importScripts|leaveTo|assign|open|replace)\(\s*["'`]\/(?!\/)[\w.-]/,
  /\.(?:src|href)\s*=\s*["'`]\/(?!\/)/,
  /"(?:src|start_url|scope|id)"\s*:\s*"\//
];
const found = [];
let files = 0;
const scan = dir => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== 'vendor' && e.name !== 'test') scan(file);
    } else if (/\.(js|html|css|webmanifest)$/.test(e.name)) {
      files++;
      fs.readFileSync(file, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          if (ABSOLUTE.some(rx => rx.test(line))) found.push(`${path.relative(pub, file)}:${i + 1} ${line.trim().slice(0, 120)}`);
        });
    }
  }
};
scan(pub);
assert.ok(files > 100, 'the pages and scripts are read');
assert.deepEqual(found, [], 'every address is relative to the build');
for (const bad of ['fetch("/asset/x")', "new Worker('/js/w.js')", '<link href="/style.css">', 'url(/icons/a.png)', "import x from '/js/a.js'"])
  assert.ok(ABSOLUTE.some(rx => rx.test(bad)), `${bad} would be caught`);

// the host, from the build's own address
const { hostOf, hostMenu, OWN_STORE } = await import('../public/js/game/sfhost.js');
assert.equal(hostOf('https://x.test/mods/starfighter/'), 'https://x.test/');
assert.equal(hostOf('https://x.test/repo/mods/starfighter/'), 'https://x.test/repo/');
for (const own of ['https://x.test/', 'https://x.test/repo/', 'https://x.test/mods/', 'https://x.test/submods/a/', 'file:///x/mods/starfighter/'])
  assert.equal(hostOf(own), null, `${own} is a site of its own`);
assert.equal(new URL(hostOf('https://x.test//evil.test/mods/a/') + 'play.html').host, 'x.test', 'never another site');
assert.equal(hostMenu(), null);
assert.equal(OWN_STORE, '');

// the service worker: which address a game file is asked from, and which caches it clears
async function worker(scope) {
  const on = {},
    asked = [],
    gone = [];
  const ctx = vm.createContext({
    URL, Map, Set, Headers, Response, console, setTimeout,
    Request: class { constructor(url, from) { this.url = new URL(url, scope).href; this.headers = from.headers; } },
    fetch: async r => (asked.push(new URL(r.url ?? r).pathname), new Response('ok')),
    location: new URL('sw.js', scope),
    navigator: {},
    caches: { keys: async () => ['swr-shell-v3', 'swr-shell-v4', 'swr-shell-v9', 'swr-starfighter-v1', 'swr-starfighter-v4'], delete: async k => gone.push(k), open: async () => ({ put() {}, match() {} }) }
  });
  ctx.self = { registration: { scope }, addEventListener: (k, fn) => (on[k] = fn), skipWaiting() {}, clients: { claim: async () => {} } };
  vm.runInContext(fs.readFileSync(path.join(pub, 'sw.js'), 'utf8'), ctx);
  const get = async rel => {
    asked.length = 0;
    let answer = null;
    on.fetch({ request: { method: 'GET', url: scope + rel, mode: 'cors', destination: '', headers: new Headers() }, respondWith: p => (answer = p), waitUntil() {} });
    await answer;
    return asked[0] ?? null;
  };
  let done;
  on.activate({ waitUntil: p => (done = p) });
  await done;
  return { get, gone };
}
assert.equal(await (await worker('https://x.test//evil.test/mods/a/')).get('asset/x'), '//evil.test/asset/x', 'on this site, whatever the path');
const hosted = await worker('https://x.test/repo/mods/starfighter/');
assert.equal(await hosted.get('asset/Data/XML/GameObjectFiles.xml'), '/repo/asset/Data/XML/GameObjectFiles.xml', "the host's server has the game files");
assert.equal(await hosted.get('api/find?q=x'), '/repo/api/find');
assert.equal(await hosted.get('api/mounted'), '/repo/api/mounted');
assert.deepEqual(hosted.gone, ['swr-starfighter-v1'], "the host's caches are left alone");
const alone = await worker('https://x.test/repo/');
assert.equal(await alone.get('asset/Data/XML/GameObjectFiles.xml'), null, 'a site of its own without an imported game leaves it to the browser');
assert.deepEqual(alone.gone, ['swr-shell-v3', 'swr-shell-v9']);

// the keys: a player's flight keys are kept apart, and actions only the host knows are kept
const store = new Map([['swr-keys', JSON.stringify({ STOP: ['KeyJ'], FLIGHT_BOOST: ['KeyP'], HOSTS_NEW_ACTION: ['KeyU'] })]]);
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
const kb = await import('../public/js/game/keybinds.js');
assert.deepEqual(kb.keysOf('FLIGHT_BOOST'), ['KeyP'], 'flight keys saved before they had their own store are read');
kb.setBindings({ ...kb.bindings(), FLIGHT_LEVEL: ['KeyO'] });
const shared = JSON.parse(store.get('swr-keys'));
assert.deepEqual(JSON.parse(store.get('swr-sf-keys')), { FLIGHT_BOOST: ['KeyP'], FLIGHT_LEVEL: ['KeyO'] });
assert.deepEqual(shared.HOSTS_NEW_ACTION, ['KeyU']);
assert.ok(!Object.keys(shared).some(id => id.startsWith('FLIGHT_')));
store.set('swr-keys', '{}');
const again = await import('../public/js/game/keybinds.js?again');
assert.deepEqual(again.keysOf('FLIGHT_LEVEL'), ['KeyO'], 'the flight keys live through the host page saving its own');

console.log(`mod folder ok: ${files} files with relative addresses`);
