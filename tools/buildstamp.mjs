// The version players and dedicated servers compare: the same for everything that is built from one revision.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';

const LOBBY = 'https://lobby.playeaw.com',
  SITE = 'https://playeaw.com',
  FFMPEG = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm/ffmpeg-core.js';

export function buildName(web) {
  const git = (...words) => execFileSync('git', words, { cwd: web, encoding: 'utf8' }).trim();
  return git('rev-parse', '--short', 'HEAD') + (git('status', '--porcelain', '--', 'public') ? '-dirty' : '');
}

// Writes the version and the addresses of the services into a copy of public/.
export function stampBuild(folder, build) {
  writeFileSync(path.join(folder, 'js', 'build.js'), `export const BUILD = '${build}';\n`);
  writeFileSync(
    path.join(folder, 'js', 'deploy.js'),
    `export const LOBBY = ${JSON.stringify(LOBBY)};\nexport const SITE = ${JSON.stringify(SITE)};\nexport const FFMPEG = ${JSON.stringify(FFMPEG)};\n`
  );
}
