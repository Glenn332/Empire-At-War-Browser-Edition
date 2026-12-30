// The guide to dedicated servers names every setting there is, the page and the game lead to it, and both ask first
// whether the site has a server to download.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { KNOWN } from '../server/config.mjs';

const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'),
  guide = read('public/dedicated-server.html'),
  found = (text, pattern) => [...text.matchAll(pattern)].map(match => match[1]);

const rows = found(guide, /<dt><code>(\w+)<\/code><\/dt>/g);
assert.deepEqual([...rows].sort(), [...KNOWN].sort(), 'the settings of the guide');
const manual = read('server/README.md');
for (const name of KNOWN) assert(manual.includes('`' + name + '`'), `the README has ${name}`);
const ids = new Set(found(guide, /\bid="([^"]+)"/g));
for (const target of found(guide, /href="#([^"]+)"/g)) assert(ids.has(target), '#' + target);
assert(read('public/index.html').includes('href="dedicated-server.html"'));

let answer = null;
globalThis.location = { href: 'https://site.example/play.html?x' };
globalThis.fetch = async address => {
  assert.equal(address, 'server/latest.json');
  if (!answer) throw new Error('offline');
  return answer;
};
const { offeredServer, serverGuide } = await import('../public/js/serveroffer.js');
assert.equal(await serverGuide(), null);
answer = { ok: false };
assert.equal(await offeredServer(), null, 'a site without a server');
answer = { ok: true, json: async () => ({ build: 'b1', file: 'EmpireAtWarServer.zip', size: 12081777 }) };
assert.deepEqual(await offeredServer(), { build: 'b1', size: 12081777, url: 'https://site.example/server/EmpireAtWarServer.zip' });
assert.equal(await serverGuide(), 'https://site.example/dedicated-server.html');
// the app has no server of its own to offer, and sends its player to the site
answer = null;
globalThis.window = { __TAURI_INTERNALS__: {} };
assert.equal(await serverGuide(), 'https://playeaw.com/dedicated-server.html');
console.log('server guide: ok');
