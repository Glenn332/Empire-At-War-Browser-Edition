// Writes public/mods/embedded.json: the mods this edition ships with and the files in each. Run it after changing what
// is in public/mods; with --check it only reports whether the list is current.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../public/mods/', import.meta.url)),
  target = path.join(root, 'embedded.json');

const filesIn = (directory, prefix = '') =>
  readdirSync(directory, { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : 1))
    .flatMap(entry => (entry.isDirectory() ? filesIn(path.join(directory, entry.name), prefix + entry.name + '/') : [prefix + entry.name]));

const mods = readdirSync(root, { withFileTypes: true })
  .filter(entry => entry.isDirectory())
  .map(entry => {
    const info = JSON.parse(readFileSync(path.join(root, entry.name, 'modinfo.json'), 'utf8'));
    return { id: entry.name, folder: info.name, name: info.name, summary: info.summary || '', version: info.version || '', order: info.order ?? 100, files: filesIn(path.join(root, entry.name)) };
  })
  .sort((a, b) => a.order - b.order || (a.name < b.name ? -1 : 1));
const text = JSON.stringify(mods, null, 2) + '\n';

if (process.argv.includes('--check')) {
  if (readFileSync(target, 'utf8').replaceAll('\r\n', '\n') !== text) {
    console.error('public/mods/embedded.json is out of date: run node tools/embedded-mods.mjs');
    process.exit(1);
  }
} else writeFileSync(target, text);
console.log(`${mods.length} embedded mods, ${mods.reduce((sum, mod) => sum + mod.files.length, 0)} files`);
