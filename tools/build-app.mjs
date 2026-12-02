import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const LOBBY = 'https://lobby.playeaw.com';

const web = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(web, 'public'),
  dist = path.join(web, 'dist-app');
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { cwd: web, encoding: 'utf8', shell: process.platform === 'win32', ...opts });

const commit = run('git', ['rev-parse', '--short', 'HEAD']).trim();
const dirty = run('git', ['status', '--porcelain', '--', 'public', 'src-tauri']).trim();
let build = commit;
if (dirty) {
  // Two uncommitted builds can differ even when they have the same HEAD. The multiplayer
  // admission check uses BUILD, so distinguish their source contents rather than only "dirty".
  const hash = createHash('sha256');
  hash.update(run('git', ['diff', '--binary', 'HEAD', '--', 'public', 'src-tauri']));
  const added = run('git', ['ls-files', '--others', '--exclude-standard', '-z', '--', 'public', 'src-tauri'])
    .split('\0')
    .filter(Boolean)
    .sort();
  for (const file of added) {
    hash.update(file + '\0');
    hash.update(readFileSync(path.join(web, file)));
  }
  build += '-dirty-' + hash.digest('hex').slice(0, 12);
}

const skip = new Set(['sw.js', 'test', 'game.tar.gz', 'game.tar']);
rmSync(dist, { recursive: true, force: true });
cpSync(pub, dist, { recursive: true, filter: src => !skip.has(path.relative(pub, src)) });
writeFileSync(path.join(dist, 'js', 'build.js'), `export const BUILD = '${build}';\n`);
writeFileSync(
  path.join(dist, 'js', 'deploy.js'),
  `export const LOBBY = ${JSON.stringify(LOBBY)};\nexport const SITE = 'https://playeaw.com';\nexport const FFMPEG = new URL('../vendor/ffmpeg/ffmpeg-core.js', import.meta.url).href;\n`
);
console.log(`staged dist-app/ (${build})`);

// arguments after -- go to tauri build (the release build passes the macOS universal target)
const separator = process.argv.indexOf('--'),
  tauriArgs = separator >= 0 ? process.argv.slice(separator + 1) : [];
if (!process.argv.includes('--stage')) run('npx', ['tauri', 'build', ...tauriArgs], { stdio: 'inherit', encoding: undefined });
