// Packs the dedicated server into one zip for Windows and Linux (dist-server/). Its owner needs Node and the game.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { makeZip } from '../public/js/zipwriter.js';
import { buildName, stampBuild } from './buildstamp.mjs';

const NAME = 'EmpireAtWarServer',
  // the parts of direct links that are made for one system
  SYSTEMS = ['win32-x64-msvc', 'linux-x64-gnu'],
  LIBRARIES = ['node-datachannel', 'detect-libc'],
  // (what a page needs and a server does not)
  LEFT_OUT = [path.join('vendor', 'ffmpeg')],
  LIBRARY_SOURCES =
    /[\\/]node-datachannel[\\/](?:src|API\.md|BULDING\.md|CMakeLists\.txt|jest\.config\.ts|rollup\.config\.mjs|tsconfig\.json|dist[\\/](?:types|cjs))$/;

const web = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'),
  out = path.join(web, 'dist-server'),
  folder = path.join(out, NAME),
  downloads = path.join(web, 'node_modules', '.cache', 'server-package');

const copy = (from, to = from, filter = () => true) =>
  cpSync(path.join(web, from), path.join(folder, to), { recursive: true, filter: source => filter(source) });

// npm installs the part for this system only. The others are fetched as the lock file has them.
async function systemPart(name) {
  const place = `node_modules/@node-datachannel/${name}`,
    installed = path.join(web, place);
  if (existsSync(installed)) return installed;
  const { resolved, integrity, version } = JSON.parse(readFileSync(path.join(web, 'package-lock.json'), 'utf8')).packages[place],
    kept = path.join(downloads, `${name}-${version}`);
  if (existsSync(path.join(kept, 'package', 'package.json'))) return path.join(kept, 'package');
  const response = await fetch(resolved);
  if (!response.ok) throw new Error(`${resolved} answered ${response.status}`);
  const archive = Buffer.from(await response.arrayBuffer()),
    [algorithm, expected] = integrity.split(/-(.*)/);
  if (createHash(algorithm).update(archive).digest('base64') !== expected) throw new Error(`${resolved} is not the file of the lock file`);
  mkdirSync(kept, { recursive: true });
  writeFileSync(path.join(kept, 'package.tgz'), archive);
  execFileSync('tar', ['-xzf', 'package.tgz'], { cwd: kept });
  return path.join(kept, 'package');
}

function filesIn(root) {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => path.join(entry.parentPath, entry.name))
    .sort();
}

const build = buildName(web);
rmSync(out, { recursive: true, force: true });
mkdirSync(folder, { recursive: true });

copy('server', 'server', source => source !== path.join(web, 'server', 'package'));
copy('server/package', '.');
copy('server/README.md', 'README.md');
copy('tools/megfs.mjs');
copy('LICENSE');
copy('public/js');
copy('public/mods');
copy('public/vendor', 'public/vendor', source => !LEFT_OUT.includes(path.relative(path.join(web, 'public'), source)));
stampBuild(path.join(folder, 'public'), build);
for (const name of LIBRARIES) copy(`node_modules/${name}`, `node_modules/${name}`, source => !LIBRARY_SOURCES.test(source));
for (const name of SYSTEMS)
  cpSync(await systemPart(name), path.join(folder, 'node_modules', '@node-datachannel', name), { recursive: true });

const files = filesIn(folder).map(file => ({ name: path.relative(out, file).replaceAll('\\', '/'), data: readFileSync(file) })),
  zip = path.join(out, `${NAME}.zip`);
writeFileSync(zip, Buffer.from(await (await makeZip(files)).arrayBuffer()));
console.log(`built ${path.relative(web, zip)} (${build}): ${files.length} files, ${(readFileSync(zip).length / 1048576).toFixed(1)} MB`);
