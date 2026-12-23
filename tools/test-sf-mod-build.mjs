// The folder build-mod.mjs makes holds every file its pages, scripts, workers and styles name, and names nothing it left out.
// It is read here in its own way, not with the build's: imports, workers, addresses in the pages, styles and the manifest.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildMod, listFiles } from './build-mod.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'swr-mod-folder-'));
process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
const out = path.join(dir, 'starfighter'),
  { left, taken } = buildMod(out),
  files = listFiles(out),
  has = new Set(files),
  read = file => fs.readFileSync(path.join(out, file), 'utf8'),
  packages = JSON.parse(/<script type="importmap">([\s\S]*?)<\/script>/.exec(read('play.html'))[1]).imports;

for (const file of ['play.html', 'index.html', 'sw.js', 'manifest.webmanifest', 'LICENSE', 'build.json', 'js/main.js', 'js/game/sfbattleworker.js', 'js/renderworker.js', 'vendor/fengari/LICENSE'])
  assert.ok(has.has(file), `${file} is in the folder`);
for (const file of ['test/planet-audit.js', 'planet-audit.html', 'land.html', 'viewer.html', 'vendor/ffmpeg/ffmpeg-core.wasm', 'bonus/missions.xml'])
  assert.ok(left.includes(file), `${file} is left out`);
assert.deepEqual(left.filter(file => has.has(file)), []);
assert.match(read('js/deploy.js'), /^export const FFMPEG = "https:/m, 'the movie decoder comes from outside');
assert.match(read('js/deploy.js'), /^export const LOBBY = 'https:/m, 'the rest of deploy.js is as it was');

// Named as a folder, and only read by the campaigns, which have no way in here.
const FOLDERS = new Set(['js/game/bonusmissions.js: bonus/']);

const missing = [];
let named = 0;
const need = (file, name, from = path.posix.dirname(file)) => {
  if (/^(?:[a-z]+:|#|\/\/|(?:\.\.?\/)*$)/i.test(name)) return;
  const at = path.posix.normalize(path.posix.join(from, name.replace(/[?#].*$/, '')));
  named++;
  if (!has.has(at) && !FOLDERS.has(`${file}: ${at}`)) missing.push(`${file}: ${name}`);
};
const scripts = (file, text) => {
  const names = [
    ...text.matchAll(/(?:^|[;}\n])\s*(?:import|export)\b[\w$\s{},*]*?\bfrom\s*['"]([^'"\n]+)['"]/g),
    ...text.matchAll(/(?:^|[;}\n])\s*import\s*['"]([^'"\n]+)['"]/g),
    ...text.matchAll(/\bimport\(\s*['"`]([^'"`$]+)['"`]/g)
  ].map(m => m[1]);
  for (const name of names) {
    if (name.startsWith('.')) need(file, name);
    else if (packages[name]) need(file, packages[name], '.');
    else {
      const at = Object.keys(packages).find(p => p.endsWith('/') && name.startsWith(p));
      if (at) need(file, packages[at] + name.slice(at.length), '.');
      else assert.match(name, /^node:/, `${file} imports ${name}`);
    }
  }
  for (const m of text.matchAll(/new URL\(\s*['"`]([^'"`$]+)['"`]\s*,\s*import\.meta\.url/g)) need(file, m[1]);
};
for (const file of files) {
  if (/\.js$/.test(file)) scripts(file, read(file));
  else if (/\.css$/.test(file)) for (const m of read(file).matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) need(file, m[1]);
  else if (/\.webmanifest$/.test(file)) for (const icon of JSON.parse(read(file)).icons) need(file, icon.src);
  else if (/\.html$/.test(file)) {
    const text = read(file);
    for (const m of text.matchAll(/\s(?:src|href)="([^"]*)"/g)) need(file, m[1]);
    for (const m of text.matchAll(/<script(?: type="module")?>([\s\S]*?)<\/script>/g)) scripts(file, m[1]);
  }
}
assert.ok(named > 1000, 'the names are read');
assert.deepEqual(missing, [], 'every file that is named is there');

// Nothing names a page or script that stayed out, however it is loaded.
const gone = left.filter(file => /\.(?:html|js|wasm)$/.test(file)).map(file => path.posix.basename(file)),
  links = [];
for (const file of files)
  if (/\.(?:js|html|css)$/.test(file))
    for (const m of read(file).matchAll(/["'`]([^"'`\s]*?)([\w.-]+\.(?:html|js|wasm))(?:\?[^"'`]*)?["'`]/g))
      if (gone.includes(m[2]) && !/^https:/.test(m[1])) links.push(`${file}: ${m[1]}${m[2]}`);
assert.deepEqual(links, []);

console.log(`mod folder build ok: ${files.length} files, ${named} names, ${left.length} left out of ${taken.length + left.length}`);
