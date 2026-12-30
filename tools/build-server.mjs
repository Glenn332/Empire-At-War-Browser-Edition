// Packs the dedicated server into one zip for Windows and Linux (dist-server/). Its owner needs Node and the game.
// With --site <folder>, the finished files of a site, the zip has those files and is put on that site, where the servers
// of its channel (server/package/channel.mjs) find it.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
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

const siteAt = process.argv.indexOf('--site'),
  site = siteAt > 0 ? path.resolve(process.argv[siteAt + 1]) : null,
  pages = site ?? path.join(web, 'public');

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

rmSync(out, { recursive: true, force: true });
mkdirSync(folder, { recursive: true });

copy('server', 'server', source => source !== path.join(web, 'server', 'package'));
copy('server/package', '.');
copy('server/README.md', 'README.md');
copy('tools/megfs.mjs');
copy('LICENSE');
for (const part of ['js', 'mods', 'vendor'])
  cpSync(path.join(pages, part), path.join(folder, 'public', part), {
    recursive: true,
    filter: source => !LEFT_OUT.includes(path.relative(pages, source))
  });
if (!site) stampBuild(path.join(folder, 'public'), buildName(web));
for (const name of LIBRARIES) copy(`node_modules/${name}`, `node_modules/${name}`, source => !LIBRARY_SOURCES.test(source));
for (const name of SYSTEMS)
  cpSync(await systemPart(name), path.join(folder, 'node_modules', '@node-datachannel', name), { recursive: true });

const { BUILD: build } = await import(pathToFileURL(path.join(folder, 'public', 'js', 'build.js')).href),
  files = filesIn(folder).map(file => ({ name: path.relative(out, file).replaceAll('\\', '/'), data: readFileSync(file) })),
  zip = Buffer.from(await (await makeZip(files)).arrayBuffer());
writeFileSync(path.join(out, `${NAME}.zip`), zip);
if (site) {
  const offered = path.join(site, 'server');
  mkdirSync(offered, { recursive: true });
  writeFileSync(path.join(offered, `${NAME}.zip`), zip);
  const sha256 = createHash('sha256').update(zip).digest('hex');
  writeFileSync(path.join(offered, 'latest.json'), JSON.stringify({ build, file: `${NAME}.zip`, sha256 }) + '\n');
}
console.log(`built ${NAME}.zip (${build}): ${files.length} files, ${(zip.length / 1048576).toFixed(1)} MB`);
