// Packs the dedicated server into one zip (dist-server/). Its owner needs Node and the game.
// With --site <folder>, the finished files of a site, the zip has those files and is put on that site, where the servers
// of its channel (server/package/channel.mjs) find it. --channel says which channel that is (stable if left out).
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import path from 'node:path';
import { brotliCompress, constants } from 'node:zlib';
import { makeZip } from '../public/js/zipwriter.js';
import { buildName, stampBuild } from './buildstamp.mjs';
import { SITES } from '../server/package/channel.mjs';
import { PACKED } from '../server/systemparts.mjs';

const NAME = 'EmpireAtWarServer',
  // the parts of direct links that are made for one system. Any other system runs the server without direct links
  SYSTEMS = ['win32-x64-msvc', 'win32-arm64-msvc', 'linux-x64-gnu', 'linux-arm64-gnu', 'darwin-x64', 'darwin-arm64'],
  PART = 'node_datachannel.node',
  // (what the owner of a server uses is at the top of the zip)
  OWNERS = ['start.bat', 'start.sh', 'start.mjs', 'server.example.json', 'package.json'],
  // (what the host of the site takes for one file)
  LARGEST = 25 * 1024 * 1024,
  LIBRARIES = ['node-datachannel', 'detect-libc'],
  // (what a page needs and a server does not)
  LEFT_OUT = [path.join('vendor', 'ffmpeg')],
  LIBRARY_SOURCES =
    /[\\/]node-datachannel[\\/](?:src|API\.md|BULDING\.md|CMakeLists\.txt|jest\.config\.ts|rollup\.config\.mjs|tsconfig\.json|dist[\\/](?:types|cjs))$/;

const web = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'),
  out = path.join(web, 'dist-server'),
  folder = path.join(out, NAME),
  downloads = path.join(web, 'node_modules', '.cache', 'server-package');

const { values: options } = parseArgs({ options: { site: { type: 'string' }, channel: { type: 'string', default: 'stable' } } }),
  site = options.site ? path.resolve(options.site) : null,
  pages = site ?? path.join(web, 'public');

const copy = (from, to = from, filter = () => true) =>
  cpSync(path.join(web, from), path.join(folder, to), { recursive: true, filter: source => filter(source) });

// Packing takes long, so the result is kept for the next build.
async function packSystemPart(name) {
  const from = await systemPart(name),
    to = path.join(folder, 'node_modules', '@node-datachannel', name),
    { version } = JSON.parse(readFileSync(path.join(from, 'package.json'), 'utf8')),
    kept = path.join(downloads, `${name}-${version}${PACKED}`);
  if (!existsSync(kept)) {
    const params = { [constants.BROTLI_PARAM_LGWIN]: constants.BROTLI_MAX_WINDOW_BITS },
      packed = await promisify(brotliCompress)(readFileSync(path.join(from, PART)), { params });
    mkdirSync(downloads, { recursive: true });
    writeFileSync(kept, packed);
  }
  cpSync(from, to, { recursive: true, filter: source => path.basename(source) !== PART });
  cpSync(kept, path.join(to, PART + PACKED));
}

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

// The settings the first start makes are for the players of the site the zip is from.
function setChannel() {
  if (!SITES[options.channel]) throw new Error(`There is no channel "${options.channel}"`);
  const file = path.join(folder, 'server.example.json'),
    settings = JSON.parse(readFileSync(file, 'utf8'));
  writeFileSync(file, JSON.stringify({ ...settings, channel: options.channel }, null, 2) + '\n');
}

function filesIn(root) {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => path.join(entry.parentPath, entry.name))
    .sort();
}

rmSync(out, { recursive: true, force: true });
mkdirSync(folder, { recursive: true });

copy('server', 'server', source => !OWNERS.includes(path.relative(path.join(web, 'server', 'package'), source)));
for (const name of OWNERS) copy(`server/package/${name}`, name);
setChannel();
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
await Promise.all(SYSTEMS.map(packSystemPart));

const { BUILD: build } = await import(pathToFileURL(path.join(folder, 'public', 'js', 'build.js')).href),
  files = filesIn(folder).map(file => ({ name: path.relative(out, file).replaceAll('\\', '/'), data: readFileSync(file) })),
  zip = Buffer.from(await (await makeZip(files)).arrayBuffer());
writeFileSync(path.join(out, `${NAME}.zip`), zip);
if (zip.length > LARGEST) throw new Error(`${NAME}.zip has ${zip.length} bytes, and the site takes no file over ${LARGEST}`);
if (site) {
  const offered = path.join(site, 'server'),
    { engines } = JSON.parse(readFileSync(path.join(folder, 'package.json'), 'utf8'));
  mkdirSync(offered, { recursive: true });
  writeFileSync(path.join(offered, `${NAME}.zip`), zip);
  const sha256 = createHash('sha256').update(zip).digest('hex');
  writeFileSync(
    path.join(offered, 'latest.json'),
    JSON.stringify({ build, file: `${NAME}.zip`, size: zip.length, sha256, node: engines.node }) + '\n'
  );
}
console.log(`built ${NAME}.zip (${build}): ${files.length} files, ${(zip.length / 1048576).toFixed(1)} MB`);
