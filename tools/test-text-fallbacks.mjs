// A text the game does not have comes out in the words of this edition, in the player's language, not as its own name in capitals.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';
import { db, loadGameData } from '../public/js/gamedata.js';

const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)), []);
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.fetch = async input => {
  const url = String(input);
  if (url.startsWith('api/find?q=')) {
    const pattern = new RegExp(decodeURIComponent(url.slice(11)), 'i');
    return new Response(JSON.stringify([...archive.index.keys()].filter(name => pattern.test(name))));
  }
  const found = archive.resolve(decodeURIComponent(url.replace(/^asset\//, '').split('?')[0])),
    bytes = found && archive.read(found);
  return new Response(bytes ? new Uint8Array(bytes) : null, { status: bytes ? 200 : 404 });
};
await loadGameData();

assert.equal(db.known('TEXT_NOT_IN_THE_GAME'), undefined);
assert.equal(db.known(''), undefined);
assert.equal(db.known(' text_button_cancel '), db.text.get('TEXT_BUTTON_CANCEL'));
assert.ok(db.known('TEXT_BUTTON_CANCEL'));
assert.equal(db.t('TEXT_NOT_IN_THE_GAME'), 'NOT IN THE GAME');

// db.t() answers every name, so nothing after an || there is ever used: that is only right for a text the game has
const js = fileURLToPath(new URL('../public/js', import.meta.url)),
  unused = [];
for (const name of readdirSync(js, { recursive: true })) {
  if (!name.endsWith('.js') || /^(?:labels|vendor)\b/.test(name)) continue;
  const code = readFileSync(path.join(js, name), 'utf8'),
    asked = [...code.matchAll(/(?<!\bdb\.t\('\w+'\) \|\| )\bdb\.t\(\s*'(\w+)'\s*\)\s*\|\|/g)];
  if (/\bconst T = \(id, fallback[^)]*\) => db\.t\(id\) \|\|/.test(code)) asked.push(...code.matchAll(/\bT\(\s*'(\w+)'\s*,/g));
  for (const [, id] of asked) if (!db.known(id)) unused.push(`${path.basename(name)}: ${id}`);
}
assert.deepEqual(unused, [], 'texts the game does not have, whose own words are never used');
console.log('text fallbacks: ok');
