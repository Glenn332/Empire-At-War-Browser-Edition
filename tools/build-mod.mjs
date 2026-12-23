// Makes the folder another Browser Edition serves as a mod: node tools/build-mod.mjs [folder] [--list]
// It is public/ without what Starfighter Command never loads, with the build named (players in one online battle need the
// same build). Copy it to <site>/mods/starfighter/ and link to its play.html. Without a folder it goes to
// dist/mods/starfighter. What goes in is worked out from the files themselves, so nothing is listed here when a file is
// added: a file is taken when the pages, or a file already taken, name it. --list prints what stayed out.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const pub = path.join(root, 'public');

// The game's own page, the game and mod page, and the service worker, which pack.js registers.
const PAGES = ['play.html', 'index.html', 'sw.js'];
// Named by a file that goes in, and left out all the same: the movie decoder comes from the address the site's own build
// (build.mjs) gives it. sw.js keeps a copy of it in the browser.
const ELSEWHERE = 'vendor/ffmpeg/';
const decoder = () => /const FFMPEG = '([^']+)'/.exec(readFileSync(path.join(root, 'tools', 'build.mjs'), 'utf8'))[1];

const slashed = file => file.split(path.sep).join('/');
export const listFiles = dir =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter(e => e.isFile())
    .map(e => slashed(path.relative(dir, path.join(e.parentPath ?? e.path, e.name))))
    .sort();

const TEXT = /\.(?:js|html|css|webmanifest)$/;
const NAMED = /(["'`])((?:[\w@.-]+\/)*[\w@.-]+\.[a-z]\w*)(?:\?[^"'`]*)?\1|url\(\s*([\w@./-]+)\s*\)/g;

// Every file under `dir` that its pages reach. A quoted name counts when it is a file, seen from the file that has it or
// from the pages; the packages' names come from play.html's import map.
export function neededFiles(dir) {
  const files = new Set(listFiles(dir)),
    packages = JSON.parse(/<script type="importmap">([\s\S]*?)<\/script>/.exec(readFileSync(path.join(dir, 'play.html'), 'utf8'))[1]).imports,
    taken = new Set(PAGES);
  for (const file of taken) {
    if (!TEXT.test(file)) continue;
    const text = readFileSync(path.join(dir, file), 'utf8'),
      take = name => {
        for (const from of [path.posix.dirname(file), '.']) {
          const named = path.posix.normalize(path.posix.join(from, name));
          if (files.has(named) && !named.startsWith(ELSEWHERE)) taken.add(named);
        }
      };
    for (const m of text.matchAll(NAMED)) take(m[2] || m[3]);
    for (const m of text.matchAll(/\b(?:from|import)\s*\(?\s*["']([^."'][^"']*)["']/g))
      for (const [name, at] of Object.entries(packages))
        if (m[1] === name) take(path.posix.relative(path.posix.dirname(file), path.posix.normalize(at)));
        else if (name.endsWith('/') && m[1].startsWith(name)) take(path.posix.relative(path.posix.dirname(file), path.posix.normalize(at + m[1].slice(name.length))));
  }
  // a package's licence goes where the package goes
  for (const file of files)
    if (/(?:^|\/)(?:LICENSE|COPYING|NOTICE)[^/]*$/i.test(file) && [...taken].some(t => t.startsWith(path.posix.dirname(file) + '/'))) taken.add(file);
  return [...taken].sort();
}

export function buildMod(out) {
  const inside = (dir, of) => !path.relative(of, dir).startsWith('..') && !path.isAbsolute(path.relative(of, dir));
  if (inside(out, pub) || inside(root, out)) throw new Error(`cannot build into ${out}`);
  // (only a folder this script made is replaced)
  if (existsSync(out)) {
    if (!existsSync(path.join(out, 'build.json'))) throw new Error(`${out} is there already and is not a build: remove it first`);
    rmSync(out, { recursive: true });
  }
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  const build = git('rev-parse', '--short', 'HEAD') + (git('status', '--porcelain', '--', 'public') ? '-dirty' : '');

  const taken = neededFiles(pub);
  for (const file of taken) {
    mkdirSync(path.dirname(path.join(out, file)), { recursive: true });
    cpSync(path.join(pub, file), path.join(out, file));
  }
  cpSync(path.join(root, 'LICENSE'), path.join(out, 'LICENSE'));
  const deploy = path.join(out, 'js', 'deploy.js'),
    text = readFileSync(deploy, 'utf8'),
    line = /^export const FFMPEG = .*;/m;
  if (!line.test(text)) throw new Error('js/deploy.js does not name the movie decoder as expected');
  writeFileSync(deploy, text.replace(line, `export const FFMPEG = ${JSON.stringify(decoder())};`));
  writeFileSync(path.join(out, 'js', 'build.js'), `export const BUILD = '${build}';\n`);
  writeFileSync(path.join(out, 'build.json'), JSON.stringify({ build }) + '\n');
  return { build, taken, left: listFiles(pub).filter(file => !taken.includes(file)) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = path.resolve(process.argv.slice(2).find(arg => !arg.startsWith('--')) || path.join(root, 'dist', 'mods', 'starfighter')),
    { build, left } = buildMod(out),
    size = (dir, files) => (files.reduce((n, file) => n + statSync(path.join(dir, file)).size, 0) / 1048576).toFixed(1) + ' MB',
    files = listFiles(out);
  console.log(`built ${out} (${build}): ${files.length} files, ${size(out, files)}`);
  console.log(`left out ${left.length} files, ${size(pub, left)}`);
  if (process.argv.includes('--list')) for (const file of left) console.log(`  ${(statSync(path.join(pub, file)).size / 1024).toFixed(0)} KB  ${file}`);
}
