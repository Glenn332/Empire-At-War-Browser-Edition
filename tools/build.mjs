import { cpSync, rmSync, writeFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { buildName, stampBuild } from './buildstamp.mjs';

const web = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(web, 'public'),
  dist = path.join(web, 'dist');
const run = (cmd, args) => execFileSync(cmd, args, { cwd: web, encoding: 'utf8', shell: process.platform === 'win32' }).trim();
const esbuild = args => run('npx', ['--yes', 'esbuild@0.25.10', '--minify', '--allow-overwrite', '--log-level=error', ...args]);

execFileSync(process.execPath, [path.join(web, 'tools', 'test-module-graph.mjs')], { cwd: web, stdio: 'inherit' });

const build = buildName(web);

const skip = new Set([path.join('vendor', 'ffmpeg')]);
rmSync(dist, { recursive: true, force: true });
cpSync(pub, dist, { recursive: true, filter: src => !skip.has(path.relative(pub, src)) });

stampBuild(dist, build);
writeFileSync(path.join(dist, 'build.json'), JSON.stringify({ build }) + '\n');
writeFileSync(path.join(dist, '_headers'), '/*\n  Cross-Origin-Opener-Policy: same-origin\n  Cross-Origin-Embedder-Policy: require-corp\n');
writeFileSync(path.join(dist, '404.html'), '<!doctype html><meta charset="utf-8"><title>Not found</title><p>Not found.</p>\n');

esbuild(['dist/js/**/*.js', '--format=esm', '--outdir=dist/js', '--outbase=dist/js']);
esbuild(['dist/vendor/three/**/*.js', 'dist/test/**/*.js', '--keep-names', '--outdir=dist', '--outbase=dist']);
esbuild(['dist/vendor/fengari/**/*.js', '--outdir=dist', '--outbase=dist']);
esbuild(['dist/sw.js', '--format=iife', '--outfile=dist/sw.js']);
esbuild(['dist/style.css', '--outfile=dist/style.css']);
run('node', [
  'tools/minify-html.mjs',
  ...readdirSync(dist)
    .filter(f => f.endsWith('.html'))
    .map(f => path.join('dist', f))
]);

run('node', ['tools/build-server.mjs', '--site', 'dist']);

console.log(`built dist/ (${build})`);
